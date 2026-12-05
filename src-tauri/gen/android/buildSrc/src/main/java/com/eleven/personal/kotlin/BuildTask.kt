import java.io.File
import org.apache.tools.ant.taskdefs.condition.Os
import org.gradle.api.DefaultTask
import org.gradle.api.GradleException
import org.gradle.api.logging.LogLevel
import org.gradle.api.tasks.Input
import org.gradle.api.tasks.TaskAction
import javax.inject.Inject
import org.gradle.process.ExecOperations

abstract class BuildTask : DefaultTask() {
    @get:Inject
    abstract val execOperations: ExecOperations

    @Input
    var rootDirRel: String? = null
    @Input
    var projectDir: String? = null
    @Input
    var target: String? = null
    @Input
    var release: Boolean? = null

    @TaskAction
    fun assemble() {
        runTauriCli()
    }

    fun runTauriCli() {
        val rootDirRel = rootDirRel ?: throw GradleException("rootDirRel cannot be null")
        val target = target ?: throw GradleException("target cannot be null")
        val release = release ?: throw GradleException("release cannot be null")

        // 直接调 node + tauri.js：不经过 npm.cmd / npm.bat。
        // 部分环境（含沙箱）无法从 Java 进程里创建 cmd.exe 子进程，会报
        // "A problem occurred starting process 'command npm.bat'"。
        // rootDirRel 是相对 gen/android 算的，而 projectDir 是 app 目录，直接拼会差一级。
        // 往上找第一个带 package.json 的目录，避免依赖相对层级。
        var repoRoot = File(projectDir).absoluteFile
        while (!repoRoot.resolve("package.json").isFile) {
            repoRoot = repoRoot.parentFile ?: throw GradleException("找不到仓库根目录")
        }
        val tauriJs = repoRoot.resolve("node_modules/@tauri-apps/cli/tauri.js")
        if (!tauriJs.isFile) {
            throw GradleException("找不到 tauri CLI: $tauriJs")
        }

        val cliArgs = mutableListOf(
            tauriJs.absolutePath,
            "android",
            "android-studio-script",
        )
        if (release) cliArgs.add("--release")
        cliArgs.add("--target")
        cliArgs.add(target)

        execOperations.exec {
            workingDir(repoRoot)
            executable("node")
            args(cliArgs)
            if (logger.isEnabled(LogLevel.DEBUG)) {
                args("-vv")
            } else if (logger.isEnabled(LogLevel.INFO)) {
                args("-v")
            }
        }.assertNormalExitValue()
    }
}
