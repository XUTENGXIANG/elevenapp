use serde::Serialize;
use tauri_plugin_sql::{Builder, Migration, MigrationKind};

mod updater;

fn migrations() -> Vec<Migration> {
    vec![Migration {
        version: 1,
        description: "create_notes_and_todos",
        sql: "CREATE TABLE IF NOT EXISTS notes (
                id TEXT PRIMARY KEY NOT NULL,
                title TEXT NOT NULL,
                content TEXT NOT NULL DEFAULT '',
                updated_at INTEGER NOT NULL
              );
              CREATE TABLE IF NOT EXISTS todos (
                id TEXT PRIMARY KEY NOT NULL,
                title TEXT NOT NULL,
                done INTEGER NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL
              );",
        kind: MigrationKind::Up,
    }]
}

/// 应用 / 清除 Windows 11 的 Mica 原生毛玻璃。
///
/// 与 A:/tenent 相同的做法：走 Tauri 的 `set_effects`，不直接调 DWM。
/// 失焦时系统会自动回退为纯色，不需要额外处理。
#[tauri::command]
fn set_glass_bg(app: tauri::AppHandle, enabled: bool, dark: bool) -> Result<(), String> {
    #[cfg(target_os = "windows")]
    {
        use tauri::window::{Effect, EffectsBuilder};
        use tauri::Manager;

        let Some(window) = app.get_webview_window("main") else {
            return Ok(());
        };
        if enabled {
            let effect = if dark { Effect::MicaDark } else { Effect::MicaLight };
            window
                .set_effects(EffectsBuilder::new().effect(effect).build())
                .map_err(|e| e.to_string())?;
        } else {
            window
                .set_effects(None::<tauri::utils::config::WindowEffectsConfig>)
                .map_err(|e| e.to_string())?;
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        // macOS / Linux / Android：没有 Mica，前端会自动退回不透明背景
        let _ = (app, enabled, dark);
    }
    Ok(())
}

/// Mica 是 Windows 11（build >= 22000）才有的效果。
/// Win10 22H2 = 19045、Server 2022 = 20348 都排除。
fn mica_supported_by_build(build: u32) -> bool {
    build >= 22000
}

/// 系统能力探测结果，字段名与前端 `OsCapabilities` 一一对应（serde camelCase）。
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct OsCapabilities {
    platform: &'static str,
    /// 读不到时为 None（探测失败，不等于"不支持"）
    windows_build: Option<u32>,
    supports_mica: bool,
}

#[cfg(target_os = "windows")]
fn read_windows_build() -> Option<u32> {
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::ERROR_SUCCESS;
    use windows::Win32::System::Registry::{
        RegCloseKey, RegOpenKeyExW, RegQueryValueExW, HKEY, HKEY_LOCAL_MACHINE, KEY_READ, REG_SZ,
        REG_VALUE_TYPE,
    };

    let subkey: Vec<u16> = "SOFTWARE\\Microsoft\\Windows NT\\CurrentVersion\0"
        .encode_utf16()
        .collect();
    let mut opened = HKEY::default();
    let rc = unsafe {
        RegOpenKeyExW(
            HKEY_LOCAL_MACHINE,
            PCWSTR(subkey.as_ptr()),
            None,
            KEY_READ,
            &mut opened,
        )
    };
    if rc != ERROR_SUCCESS {
        return None;
    }

    let value: Vec<u16> = "CurrentBuildNumber\0".encode_utf16().collect();
    let mut ty = REG_VALUE_TYPE::default();
    let mut size: u32 = 0;
    let rc = unsafe {
        RegQueryValueExW(
            opened,
            PCWSTR(value.as_ptr()),
            None,
            Some(&mut ty),
            None,
            Some(&mut size),
        )
    };
    if rc != ERROR_SUCCESS || size == 0 || ty != REG_SZ {
        unsafe {
            let _ = RegCloseKey(opened);
        }
        return None;
    }

    // size 是字节数；多留一个 u16 给终止符
    let mut buf = vec![0u8; size as usize + 2];
    let rc = unsafe {
        RegQueryValueExW(
            opened,
            PCWSTR(value.as_ptr()),
            None,
            Some(&mut ty),
            Some(buf.as_mut_ptr()),
            Some(&mut size),
        )
    };
    unsafe {
        let _ = RegCloseKey(opened);
    }
    if rc != ERROR_SUCCESS {
        return None;
    }

    let u16s: Vec<u16> = buf
        .chunks_exact(2)
        .map(|c| u16::from_ne_bytes([c[0], c[1]]))
        .take_while(|c| *c != 0)
        .collect();
    String::from_utf16_lossy(&u16s).trim().parse().ok()
}

/// 启动时问一次：这台机器支持 Mica 吗？
///
/// 必须用构建号判断：Win11 的 ProductName 仍可能写着 "Windows 10"，
/// 浏览器 UA 对 Win10/Win11 也都报 "Windows NT 10.0"。
#[tauri::command]
fn get_os_capabilities() -> OsCapabilities {
    #[cfg(target_os = "windows")]
    {
        let build = read_windows_build();
        OsCapabilities {
            platform: "windows",
            windows_build: build,
            supports_mica: build.map(mica_supported_by_build).unwrap_or(false),
        }
    }
    #[cfg(not(target_os = "windows"))]
    {
        OsCapabilities {
            platform: std::env::consts::OS,
            windows_build: None,
            supports_mica: false,
        }
    }
}

/// 在 127.0.0.1:1420 上托管打包后的前端资源。
///
/// 为什么需要这一层：云服务按 Origin 精确匹配发放数据面权限，只放行
/// `http://localhost:<任意端口>` 与应用的发布域名。Tauri 生产窗口的 Origin 是
/// `http://tauri.localhost`（Windows 上由内置协议决定，改不了），直接请求会拿到
/// 403。把窗口改成从 `http://localhost:1420` 加载，Origin 就落进白名单，
/// 同时数据库、对象存储、大模型三条线不用做任何代理或改写。
///
/// 所有构建都启动：Android 的 WebView Origin 同样是 `http://tauri.localhost`，
/// 白名单照样 403，只有从 localhost 加载才能用云服务。debug 桌面开发时 vite
/// 已占着 1420，绑定会失败，函数静默退出即可，不影响 dev 流程。
fn start_frontend_server(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        // 端口被占用（例如同时开着 dev server）就安静放弃，窗口会连到那个服务上
        let Ok(server) = tiny_http::Server::http("127.0.0.1:1420") else {
            return;
        };

        for request in server.incoming_requests() {
            let url = request.url().to_string();
            let path = url.split('?').next().unwrap_or("/");
            let key = if path.is_empty() || path == "/" {
                "index.html".to_string()
            } else {
                path.trim_start_matches('/').to_string()
            };

            let resolver = app.asset_resolver();
            // 找不到就回退到 index.html：这个应用是单页，没有服务端路由
            let asset = resolver
                .get(key)
                .or_else(|| resolver.get("index.html".to_string()));

            let response = match asset {
                Some(asset) => {
                    let mut response = tiny_http::Response::from_data(asset.bytes.to_vec());
                    let mime = asset.mime_type;
                    if let Ok(header) =
                        tiny_http::Header::from_bytes(&b"Content-Type"[..], mime.as_bytes())
                    {
                        response = response.with_header(header);
                    }
                    response
                }
                None => tiny_http::Response::from_string("not found").with_status_code(404),
            };

            let _ = request.respond(response);
        }
    });
}

/// 移动端入口标记。
///
/// Android / iOS 的 Rust 库必须导出 `tauri::mobile_entry_point` 生成的符号，
/// 否则 Gradle 侧校验会报 "does not include required runtime symbols"。
/// 桌面端这个属性不生效，入口仍是 main.rs。
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(
            Builder::default()
                .add_migrations("sqlite:elevenapp.db", migrations())
                .build(),
        )
        .setup(|app| {
            // setup 早于配置文件里的窗口创建，所以服务在窗口发起请求前就已就绪
            start_frontend_server(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            set_glass_bg,
            get_os_capabilities,
            updater::apk_download,
            updater::apk_install,
            updater::apk_can_install,
            updater::apk_open_install_settings
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

#[cfg(test)]
mod tests {
    use super::mica_supported_by_build;

    #[test]
    fn mica_boundary() {
        assert!(!mica_supported_by_build(19045));
        assert!(!mica_supported_by_build(20348));
        assert!(!mica_supported_by_build(21999));
        assert!(mica_supported_by_build(22000));
        assert!(mica_supported_by_build(22621));
        assert!(mica_supported_by_build(26200));
    }
}
