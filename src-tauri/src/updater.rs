use serde::Serialize;
use sha2::{Digest, Sha256};
use std::io::{BufWriter, Read, Write};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

/// 下载进度，前端订阅 `apk-update-progress` 事件消费。
#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgress {
    pub received: u64,
    /// 服务端没给 Content-Length 时为 None，前端只能显示不确定进度
    pub total: Option<u64>,
}

/// 只保留安全字符，防止 URL 里带的文件名做路径穿越
fn safe_file_name(raw: &str) -> String {
    let cleaned: String = raw
        .chars()
        .map(|c| {
            if c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-') {
                c
            } else {
                '_'
            }
        })
        .collect();
    let trimmed = cleaned.trim_matches('.').to_string();
    if trimmed.is_empty() {
        "update.apk".to_string()
    } else {
        trimmed
    }
}

/// 把 APK 下到应用缓存目录并校验 sha256，返回可供安装器读取的本地路径。
///
/// 为什么放 cache 目录：manifest 里的 FileProvider 映射了整个 cacheDir，
/// 所以这里的文件天然能拿到 content:// URI；放外部存储反而要额外申请权限。
///
/// 先写 `.part` 再改名：下载中途被杀进程时，不会留下一个「看起来完整」的坏包。
#[tauri::command]
pub fn apk_download(
    app: AppHandle,
    url: String,
    sha256: Option<String>,
    file_name: String,
) -> Result<String, String> {
    let dir = app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("取缓存目录失败：{e}"))?
        .join("updates");
    std::fs::create_dir_all(&dir).map_err(|e| format!("创建缓存目录失败：{e}"))?;

    let dest = dir.join(safe_file_name(&file_name));
    let part = dest.with_extension("apk.part");

    let response = ureq::get(&url)
        .call()
        .map_err(|e| format!("下载请求失败：{e}"))?;
    if response.status() != 200 {
        return Err(format!("下载失败，服务端返回 {}", response.status()));
    }

    let total = response
        .header("content-length")
        .and_then(|v| v.parse::<u64>().ok());

    let mut reader = response.into_reader();
    let mut writer =
        BufWriter::new(std::fs::File::create(&part).map_err(|e| format!("写入失败：{e}"))?);

    let mut hasher = Sha256::new();
    let mut buffer = vec![0u8; 64 * 1024];
    let mut received: u64 = 0;
    let mut last_emit = Instant::now();

    loop {
        let read = reader.read(&mut buffer).map_err(|e| {
            let _ = std::fs::remove_file(&part);
            format!("下载中断：{e}")
        })?;
        if read == 0 {
            break;
        }
        writer
            .write_all(&buffer[..read])
            .map_err(|e| format!("写入失败：{e}"))?;
        hasher.update(&buffer[..read]);
        received += read as u64;

        // 限频：18MB 的包如果每次 read 都发事件，前端会收到几百次无意义的刷新
        if last_emit.elapsed() >= Duration::from_millis(200) {
            let _ = app.emit(
                "apk-update-progress",
                DownloadProgress {
                    received,
                    total,
                },
            );
            last_emit = Instant::now();
        }
    }

    writer.flush().map_err(|e| format!("写入失败：{e}"))?;
    drop(writer);

    let digest = hex::encode(hasher.finalize());
    if let Some(expected) = sha256.as_ref().filter(|s| !s.trim().is_empty()) {
        if !digest.eq_ignore_ascii_case(expected.trim()) {
            let _ = std::fs::remove_file(&part);
            return Err(format!(
                "安装包校验不通过（期望 {expected}，实际 {digest}），已丢弃"
            ));
        }
    }

    std::fs::rename(&part, &dest).map_err(|e| format!("保存失败：{e}"))?;
    let _ = app.emit(
        "apk-update-progress",
        DownloadProgress {
            received,
            total: Some(received),
        },
    );

    Ok(dest.to_string_lossy().to_string())
}

/// 拉起系统安装器。安装动作必须由 Kotlin 侧的 FileProvider + Intent 完成。
#[tauri::command]
pub fn apk_install(app: AppHandle, path: String) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        android::install(&app, &path)
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = (app, path);
        Err("桌面端不支持在应用内安装 APK".to_string())
    }
}

/// 是否已获得「安装未知应用」授权。未授权时安装器还会弹系统引导，但提前告知体验更好。
#[tauri::command]
pub fn apk_can_install(app: AppHandle) -> bool {
    #[cfg(target_os = "android")]
    {
        android::can_install(&app).unwrap_or(true)
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        false
    }
}

/// 跳到本应用的「安装未知应用」设置页
#[tauri::command]
pub fn apk_open_install_settings(app: AppHandle) -> Result<(), String> {
    #[cfg(target_os = "android")]
    {
        android::open_install_settings(&app)
    }
    #[cfg(not(target_os = "android"))]
    {
        let _ = app;
        Err("仅 Android 支持".to_string())
    }
}

#[cfg(target_os = "android")]
mod android {
    use jni::objects::{GlobalRef, JObject, JValue};
    use jni::JavaVM;
    use std::sync::mpsc;
    use std::time::Duration;
    use tauri::Manager;

    const CLASS: &str = "com/eleven/personal/ApkInstaller";

    /// 取到 activity 的全局引用后在当前线程调它。
    ///
    /// `exec` 是把闭包投递到 WebView 线程执行、没有返回值，所以要用 channel 把
    /// JavaVM + activity 带回来：JNI 里 startActivity 必须在主线程，但「取引用」
    /// 本身可以在这里同步完成，避免整个命令被投递进 UI 线程后再等回包。
    fn with_activity<R>(
        app: &tauri::AppHandle,
        action: impl FnOnce(&mut jni::JNIEnv, &JObject) -> Result<R, String>,
    ) -> Result<R, String> {
        // 拿 activity 的唯一公开路径是 with_webview：它给出 PlatformWebview，
        // 再从中取 jni_handle（Webview / WebviewWindow 本身都不暴露这两者）。
        let window = app
            .get_webview_window("main")
            .ok_or_else(|| "找不到主窗口".to_string())?;

        let (tx, rx) = mpsc::channel::<(JavaVM, GlobalRef)>();
        window
            .with_webview(move |platform| {
                platform.jni_handle().exec(move |env, activity, _webview| {
                    if let (Ok(vm), Ok(activity)) =
                        (env.get_java_vm(), env.new_global_ref(activity))
                    {
                        let _ = tx.send((vm, activity));
                    }
                });
            })
            .map_err(|e| format!("获取 webview 失败：{e}"))?;

        let (vm, activity) = rx
            .recv_timeout(Duration::from_secs(5))
            .map_err(|_| "获取 Android 上下文超时".to_string())?;

        let mut env = vm.attach_current_thread().map_err(|e| e.to_string())?;
        action(&mut env, activity.as_obj())
    }

    pub fn install(app: &tauri::AppHandle, path: &str) -> Result<(), String> {
        with_activity(app, |env, activity| {
            let class = env
                .find_class(CLASS)
                .map_err(|e| format!("找不到 ApkInstaller：{e}"))?;
            let jpath = env.new_string(path).map_err(|e| e.to_string())?;
            env.call_static_method(
                class,
                "install",
                "(Landroid/app/Activity;Ljava/lang/String;)V",
                &[JValue::Object(activity), JValue::Object(&jpath)],
            )
            .map_err(|e| format!("拉起安装器失败：{e}"))?;
            Ok(())
        })
    }

    pub fn can_install(app: &tauri::AppHandle) -> Result<bool, String> {
        with_activity(app, |env, activity| {
            let class = env
                .find_class(CLASS)
                .map_err(|e| format!("找不到 ApkInstaller：{e}"))?;
            let result = env
                .call_static_method(
                    class,
                    "canInstall",
                    "(Landroid/app/Activity;)Z",
                    &[JValue::Object(activity)],
                )
                .map_err(|e| format!("查询安装权限失败：{e}"))?;
            result.z().map_err(|e| e.to_string())
        })
    }

    pub fn open_install_settings(app: &tauri::AppHandle) -> Result<(), String> {
        with_activity(app, |env, activity| {
            let class = env
                .find_class(CLASS)
                .map_err(|e| format!("找不到 ApkInstaller：{e}"))?;
            env.call_static_method(
                class,
                "openInstallPermission",
                "(Landroid/app/Activity;)V",
                &[JValue::Object(activity)],
            )
            .map_err(|e| format!("打开设置页失败：{e}"))?;
            Ok(())
        })
    }
}
