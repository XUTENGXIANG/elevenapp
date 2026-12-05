package com.eleven.personal

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import java.io.File

/**
 * 拉起系统安装器安装本地 APK。
 *
 * 必须走 FileProvider：Android 7 之后 `file://` URI 跨应用会抛 FileUriExposedException。
 * manifest 里的 `${applicationId}.fileprovider` 已经映射了整个 cacheDir（见 file_paths.xml），
 * 所以 Rust 只要把包下到 cache 目录就能直接拿到可共享的 content:// URI。
 *
 * 被 Rust 侧通过 JNI 以静态方法调用，签名不能随意改：
 *   install(Landroid/app/Activity;Ljava/lang/String;)V
 */
object ApkInstaller {
    @JvmStatic
    fun install(activity: Activity, path: String) {
        val file = File(path)
        require(file.exists() && file.length() > 0) { "安装包不存在或为空" }

        val uri: Uri = FileProvider.getUriForFile(
            activity,
            "${activity.packageName}.fileprovider",
            file,
        )

        val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
        }

        // 安装器必须从主线程拉起
        activity.runOnUiThread { activity.startActivity(intent) }
    }

    /** 是否已授权「安装未知应用」。未授权时系统安装器会弹自己的引导页，这里提前告知前端 */
    @JvmStatic
    fun canInstall(activity: Activity): Boolean =
        Build.VERSION.SDK_INT < Build.VERSION_CODES.O ||
            activity.packageManager.canRequestPackageInstalls()

    /** 跳到本应用的「安装未知应用」授权页，用户拒绝后可以再引导一次 */
    @JvmStatic
    fun openInstallPermission(activity: Activity) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val intent = Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES)
                .setData(Uri.parse("package:${activity.packageName}"))
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            activity.startActivity(intent)
        }
    }

    /** 当前安装包的 versionCode，作为「是否需要更新」的权威依据 */
    @JvmStatic
    fun versionCode(activity: Activity): Long {
        val info = activity.packageManager.getPackageInfo(activity.packageName, 0)
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            info.longVersionCode
        } else {
            @Suppress("DEPRECATION")
            info.versionCode.toLong()
        }
    }
}
