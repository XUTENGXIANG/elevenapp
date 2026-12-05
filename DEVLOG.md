# ElevenApp 变更日志

> 规则：每次改动后立即在**顶部**追加一条记录，只追加不覆盖。
> 每条记录必须包含 **【已完成】/【待办】/【问题】** 三栏；没有问题时写“无”。
> 时间使用本地时间（GMT+8）。结构、约束等当前事实写在 [`PROJECT.md`](PROJECT.md)，不要写进日志。

## 日志模板

```markdown
## YYYY-MM-DD HH:mm — 简短标题

- **【已完成】** 具体做了什么，列出文件或功能。
- **【待办】** 还没做、下一步要做的事。
- **【问题】** 遇到的错误、阻塞、未复验项；没有写“无”。
```

---

## 2026-12-06 02:25 — 废弃 GitHub Release 在线更新方案

- **【已完成】** 用户已有其他更新方案，按「全部清掉 + 仓库保留公开」收尾：`gh release delete v0.2.0 --yes --cleanup-tag` 删掉唯一 Release，本地 tag 一并清掉；远程现在既无 Release 也无 tag。
- **【已完成】** 移除代码：`src-tauri/src/updater.rs`（ureq 流式下载 + sha256 + JNI 调 Kotlin）、`ApkInstaller.kt`（FileProvider + 安装 Intent）、`src/lib/updater.ts`、`src/components/UpdatePrompt.tsx`、`scripts/release.mjs`、`infra/cf-worker/`；`AndroidManifest.xml` 撤掉 `REQUEST_INSTALL_PACKAGES`；`Cargo.toml` 撤掉 `ureq` / `sha2` / `hex` / `jni`；版本号退回 0.1.0。
- **【已完成】** 回退后三端验证：`npm run build` 产物的 hash 回到移除前的 `index-CfBtaI4A.js`，桌面 `cargo check` 与 `aarch64-linux-android` 交叉 check 均通过。改动以 `revert:` 单提交推上 main，历史里仍能查到当时实现（`be1f3ac`）。
- **【待办】** 等新更新方案落地；届时确认它是否也需要签名一致 + versionCode 递增这两个硬约束。
- **【问题】** 发版脚本踩了两处 Windows 坑：① `execFileSync` 加 `shell: true` 时多行中文说明与 `-m "release: v0.2.0"` 里的空格会被拆成多个参数，git 报 `pathspec did not match`；② `gh release create --notes <多行>` 同理。结论：真 exe（git / gh）一律 `shell: false`，多行说明写文件走 `--notes-file`。

## 2026-12-06 01:50 — 提示词接入云端：改提示词不再发版

- **【已完成】** 新建云表 `prompts`（主键 `(key, version)`，`active` 标记生效版本）；`GRANT SELECT TO authenticated, anon`，并显式 `REVOKE ALL` 收掉新建表默认继承的 DML 权限；RLS 策略 `prompts_read_active` 只放行 active 行。
- **【已完成】** 种子数据 v1 = 原 `ocr.ts` 里的硬编码提示词；v2 补了一条「手绘表格用 markdown 表格还原」（原提示词完全没提表格，是真实场景的漏项），已切为 active。
- **【已完成】** 新增 `src/lib/prompts.ts`：`resolvePrompt()` 三级取值 云端 → localStorage → 内置 `BUILTIN`，永不抛错；内存缓存 5 分钟 TTL、同 key 并发共享一次请求、`invalidatePrompt()` 手动失效。同时把 `temperature` / `response_format` 一并托管到云端，调参也不发版。
- **【已完成】** `ocr.ts` 删掉 `SYSTEM_PROMPT` / `USER_PROMPT` 常量，改为识别前 `resolvePrompt('scan.handwriting')`；`database.types.ts` 补 `prompts` 表类型。
- **【已完成】** 真实验证（Edge 无头 + CDP，Origin `http://localhost:1420`）：未登录即可读到 v1（anon 策略生效）→ 切 v2 后读到 558 字含表格规则 → 回滚 v1 生效 → 再切回 v2。用 CDP `Network.emulateNetworkConditions` 真实断网：有缓存回退 `cache/v1/514 字`，清缓存后回退 `builtin/v0/514 字`，恢复联网回到 `cloud/v2`。
- **【已完成】** 重打 arm64 release APK，`release/elevenapp-0.1.0-arm64.apk` 已更新（构建时重跑 `npm run build`，dist 早于 APK，新代码在包内）。
- **【已完成】** Android 端实测（x86_64 debug 包装进 `wordapp_pixel`，CDP 直连 `/.cloud/database/rest/prompts`）：`200`、`__TAURI_INTERNALS__` 可用、不带 `active` 条件查询只回 1 行 v2——说明 RLS 的行级过滤确实生效，v1 对客户端不可见。
- **【待办】** 提示词运营小工具（目前改文案要写 SQL）。
- **【问题】** mock `window.fetch` 无效——SDK 内部持了自己的引用，只能靠 CDP 真实断网来测回退路径。云表新建表默认给 `authenticated` 继承了 INSERT/UPDATE，必须显式 `REVOKE`，不能只靠 RLS。模拟器这台 AVD 的 adbd 会间歇性掉到 offline，`adb forward` 必须和 `pidof` 写在同一条命令里，否则前后两次调用之间 server 重启会把转发清掉。

## 2026-12-06 00:40 — 打通 Android 后端并产出可安装 APK

- **【已完成】** 环境：`JAVA_HOME` 指到 `C:/Program Files/Java/jdk-21.0.11`（默认 Java 25 对 Gradle 9/AGP 9 太新）；用新版 `android sdk install` 装 NDK `27.2.12479018`；`rustup target add` 四个 Android target。
- **【已完成】** `npx tauri android init` 生成 `src-tauri/gen/android`（Gradle 9.6.1 + AGP 9.3.1，compileSdk 37 / minSdk 24 / targetSdk 37）。
- **【已完成】** Gradle wrapper 的 `distributionUrl` 换成腾讯镜像：services.gradle.org 在本机只有 ~5KB/s，134MB 的 distribution 会卡死；镜像 ~4MB/s。
- **【已完成】** `lib.rs`：`start_frontend_server` 去掉 `not(debug_assertions)` 门禁，所有构建都起；Android 的 WebView Origin 同样是 `http://tauri.localhost`，不这么做云服务照样 403。`run()` 加 `#[cfg_attr(mobile, tauri::mobile_entry_point)]`，否则 Gradle 校验报 `does not include required runtime symbols`。
- **【已完成】** `src-tauri/tauri.android.conf.json`：移动端窗口关掉 `transparent` / `shadow`，避免 WebView 底色透出来。
- **【已完成】** `gen/android/app/src/main/res/xml/network_security_config.xml` + Manifest 引用：只在 `localhost` / `127.0.0.1` 放行明文 HTTP，其余域名仍禁止；release 的 `usesCleartextTraffic=false` 不再挡住本机服务。
- **【已完成】** `buildSrc/.../BuildTask.kt`：Gradle 里 `npm` 起不来（`npm.bat` 不存在、`npm.cmd` 也启动失败），改成 `node node_modules/@tauri-apps/cli/tauri.js android android-studio-script`，并向上找 `package.json` 定位仓库根，不再依赖 `rootDirRel` 差一级的相对路径。
- **【已完成】** `gen/android/app/build.gradle.kts` 增加 release 签名：读 `~/.tauri/elevenapp-android.properties`（密钥与口令都在用户目录，不进仓库）；文件里的 `storeFile` 必须是正斜杠 Windows 路径，反斜杠会被 Properties 当转义吃掉。
- **【已完成】** 验证（模拟器 android-35 x86_64）：debug 与 release 均能启动；WebView 加载的是 `http://localhost:1420`；`__TAURI_INTERNALS__` 可用，`plugin:sql|select` 返回 `notes` / `todos` 两张表；`/.cloud/llm/models` 返回 200 并带回模型列表，即 Origin 白名单在 Android 上成立。release 包内 `elevenapp.db` 迁移已执行。
- **【已完成】** 产出 `release/elevenapp-0.1.0-arm64.apk`（18MB，arm64-v8a，`apksigner` 校验签名通过，证书 CN=Eleven）。
- **【已完成】** `.gitignore` 补 `gen/android` 的 gradle/构建产物、`jniLibs`、`.tmp`；`index.html` 的 viewport 加 `viewport-fit=cover`，方便后续 UI 用 `env(safe-area-inset-*)`。
- **【待办】** 真机复验：手机验证码登录、拍照上传、多端可见性都还没在真实设备上跑过（模拟器没有手机号）。
- **【待办】** 现有 UI 是桌面三栏布局，手机竖屏下侧栏挤压、标题栏压在状态栏下方；等 OpenDesign 的移动 UI 接进来后再看是否需要原生 inset 处理。
- **【问题】** 若 127.0.0.1:1420 被别的应用占用，本机服务会静默放弃绑端口，窗口就是白屏；目前只在日志里体现，没有兜底端口。
- **【问题】** 重新执行 `tauri android init` 会覆盖 `gen/android` 下的手工改动（network_security_config、BuildTask、签名脚本），必须重新打补丁。

---

## 2026-12-05 21:10 — 柔光玻璃：环境色感知 + 指针光效

- **【已完成】** 新增 `src/lib/ambient.ts`：把 `.app-bg` 的五个径向色团解析成数据，`sampleAmbient(x, y, light)` 在给定视口百分比上按椭圆归一化距离求值（CSS 渐变在 stop 处线性衰减到透明，合成按 source-over 从底层往上叠）。不截图、不碰 DOM、随窗口尺寸天然正确。
- **【已完成】** `tintOf(color, baseline)` 只借色相不借亮度：色相保留、饱和度 ×1.7、亮度重锚到 0.58 再以低 alpha 叠回玻璃。直接拿采样色当蒙版会把深色背景压到面板上，玻璃立刻变灰。
- **【已完成】** 强度判据从「色度」改成「到同亮度中性灰的距离，减去调色板底色基线」。原因见【问题】第一条。
- **【已完成】** `LiquidGlass` 新增 `ambient` / `interactive` 两个 prop（默认开）。环境色在面板中心 + 四角内缩共五点取样、取染色最强的一处写入 `--glass-ambient` / `--glass-ambient-alpha`；`ResizeObserver` + `resize` + `MutationObserver(data-theme)` 三个触发源，全部只写自定义属性、不触发 React 重渲染。
- **【已完成】** 指针光效：`pointermove` 用 rAF 合并写 `--light-x/y`，`enter/up/cancel` 0.26 + 96px、`down` 0.6 + 112px、`leave` 0。`.glass-fill::before` 用两层径向渐变（宽柔光 + 亮核）配 `plus-lighter` 加色混合，靠 `opacity` 过渡——渐变本身不可过渡。
- **【已完成】** `index.css` 的 `.glass-fill` 增加环境染色层（`alpha` 默认 0，未开感知的玻璃观感不变）。
- **【已完成】** 验证：`npm run build` 通过（425 KB / gzip 131 KB）；用 node + CDP 实测三块玻璃——顶部工具栏 `67 215 229 @0.129` 偏青、右侧栏 `73 73 223 @0.194` 偏紫、左侧栏无染色；按下后 `--light-power` 0.6、`::before` opacity 0.6、`plus-lighter` 生效；深浅两套主题均截图确认。
- **【待办】** 真实 Tauri 窗口未复验（改动纯前端，WebView2 即 Chromium，headless Edge 有代表性但不等价）；Mica 开启时 `.app-bg` 只剩 80% 薄纱，环境色采样仍读 CSS 色团、未读窗口材质。
- **【问题】** 底色 `#0b0d13` 自带一点蓝，色度恒为 0.031，用它当强度会让每块玻璃都染上 0.028 的假蓝。必须减去调色板基线。
- **【问题】** `--glass-ambient` 与 `.app-bg` 是两份手工同步的数据，改背景必须同步 `ambient.ts`，否则染色和肉眼所见对不上。
- **【问题】** 浅色主题下光效几乎不可见：白玻璃已经是 `#fbfcfd`，`plus-lighter` 加白无空间。这是物理限制不是 bug，`--light-tint` 抬到 0.18 也只到勉强。要保持 `::before` 的 `z-index: 1` 盖在文字上（强度压在 0.34 内，10–12px 小字提亮后仍可读），想彻底避开洗字就得把背景搬到负 `z-index` 伪元素，代价是 `.glass-surface` 的 inset 边光要一起搬。
- **【问题】** 左侧栏采不到环境色是正确行为：那块区域背景就是纯暗底，`blob3`（`70% 55% at 42% -6%`）在左栏顶部衰减到 0.087，`delta` 不足 1。不是采样没跑。

---

## 2026-11-28 19:45 — 新增「手写笔记」：拍照识别、自动纠错整理、思维导图、跨端同步

- **【已完成】** 开通 WorkBuddy 云服务（应用 `wbapp_oY4K60OWl3fp8ICGWtZ66T`，域名 `elevenapp.app.workbuddy.host`），数据库建 `scan_notes` 表：`owner_id TEXT DEFAULT auth.uid()` + 唯一索引 `(owner_id, client_id)`，RLS 按 owner 隔离读写，`deleted_at` 留软删除位供多端同步。
- **【已完成】** 数据模型与原有笔记解耦：`src/types.ts` 新增 `ScanNote` / `OutlineNode` / `ScanImage` / `ScanDraft`，用前端生成的 `clientId` 做稳定标识，不用数据库自增主键——多端合并时主键没有意义。
- **【已完成】** `src/lib/cloud-config.ts` + `cloud.ts`：单一云客户端（Auth/DB/Storage/LLM 共用），`describeCloudError` 按 `error.code` 前缀把配额、鉴权、网关、断流翻成人话，不读 message 文本。`database.types.ts` 手写表结构给 SDK 泛型用，否则 `insert` 参数类型是 `never`。
- **【已完成】** `src/features/scan/scan-api.ts`：列表/保存/软删除/上传/批量签名。保存不用 `upsert`——`owner_id` 由数据库默认值填充、客户端拿不到，ON CONFLICT 没有显式冲突目标；改成按 `client_id` 先查后写，并用 `.select()` 返回行数识别被 RLS 过滤掉的写入。
- **【已完成】** `ocr.ts` 识别管线：canvas 压到长边 1600（手机原图 2MB → 数百 KB），一次多模态调用同时完成认字、纠错、分层、出大纲，`response_format: json_object` 流式累积。JSON 解析失败退回纯文本 + 从 markdown 推导大纲，不至于整条链路断掉。
- **【已完成】** `MindMap.tsx` 自研 SVG 导图（不引 markmap）：后序遍历定叶子行、父节点居中于子区间；各层取左右最大节点宽做列对齐；根的直接子节点平分左右；点击节点折叠、滚轮缩放、拖拽平移。
- **【已完成】** 页面：`ScanPage`（工具栏 + 卡片网格 + 右侧详情）、`AuthDialog`（手机 OTP，发码与校验分离、60s 倒计时）、`RecognizeDialog`（左原图右电子版，可编辑、可看模型原始输出、展示 warnings）。导航新增「手写笔记」，**未改动 NotesPage**。
- **【已完成】** 实测识别：用生成的手写样张（含编号、缩进、圈注、箭头、划掉内容）跑 `deepseek-v4-pro`，7.5s 返回，标题/层级/圈注/箭头全部读对，还主动指出原文「方用」疑为「方法」笔误并写进 `warnings`。
- **【已完成】** 解决 Tauri 与云服务的 Origin 冲突：探测确认云服务只放行 `http://localhost:<任意端口>` 和发布域名，`http://tauri.localhost` 返回 **403**。方案是 release 构建在 `127.0.0.1:1420` 托管内嵌前端资源（`tiny_http` + `asset_resolver`），窗口 URL 改为 `http://localhost:1420`，capability 加 `remote.urls` 让 IPC 继续可用。
- **【已完成】** 验证：`npm run build` 通过（421 KB / gzip 130 KB）；`cargo check --release` 必须单独跑——debug 下 `#[cfg(not(debug_assertions))]` 那段代码根本不参与编译；release 二进制启动后 `curl localhost:1420` 返回 200，窗口正常渲染，SQLite 数据照常读取，证明 remote origin 下 IPC 没被掐。
- **【待办】** 手机验证码登录的真实链路没跑过（需要真人手机收码），登录后的上传、建行、多端可见性仍是未复验项。
- **【待办】** Android 构建、微信小程序（`/miniprogram` 子路径复用同一套 SDK）。
- **【待办】** 离线缓存与冲突合并：当前手写笔记是纯云端读写，断网不可用；`deleted_at` 已预留墓碑位。
- **【问题】** `PrintWindow` 在窗口处于后台时抓到的是旧帧（WebView2 停止渲染），会误判成「面板透明、工具栏消失」。截图前必须先 `SetForegroundWindow` 等 2 秒，否则看到的是假象。

---

## 2026-11-22 17:40 — 小字可读性：去掉 antialiased、字号抬一档、文字提亮

- **【已完成】** 量化：深色面板 `rgb(30,32,41)` 上，`zinc-600` 文字对比度只有 **2.1:1**、`zinc-700` 只有 **1.56:1**，WCAG AA 对小字要求 4.5:1——这是"看不清"的主因，不是错觉。
- **【已完成】** 删掉 `index.css` 里的 `-webkit-font-smoothing: antialiased` / `-moz-osx-font-smoothing: grayscale`。这两条只在 macOS 有意义；在 Windows 的 Chromium/WebView2 上会关掉次像素渲染，把 10–12px 中文的笔画削细削淡。Windows 交给系统 ClearType。
- **【已完成】** 字号整体抬一档：`text-[10px]` → `text-[11px]`（标签、计数、按钮、输入框）；卡片角标与日期 `9px` → `10px`；摘要、详情正文、搜索输入框、设置说明 `11px` → `12px`。
- **【已完成】** 颜色提亮：`text-zinc-700` → `500`、`text-zinc-600` → `400`（批量）；需要阅读的 `zinc-500` 再提到 `400`——底部设置/帮助/账户、数据/云同步标签、面板标题"工作区"、标题栏产品名、Info 标签与值、空态提示、筛选未选中态、待办时间戳。
- **【已完成】** 刻意保留 `zinc-500` 的地方：窗口三键、面板收起键、删除键等纯图标，以及"已完成"的删除线文字——图标和失效内容比正文弱才对，压平反而丢层级。
- **【已完成】** 复验：深色 1:1 截图核对，卡片标题/摘要/日期均无换行裁切，工具栏与面板底部按钮未被挤压；浅色主题下 `zinc-400` 在近白底上对比更高，没有发灰。`npm run build` 通过（314.27 KB / gzip 95.95 KB）。
- **【待办】** 真实窗口的浅色主题还没亲眼确认（原因见下），需要人工点一次标题栏右上角的太阳图标。
- **【问题】** 用合成鼠标事件（`SetCursorPos` + `mouse_event`）点主题键没有反应：已确认 `GetForegroundWindow` 就是 ElevenApp，坐标按截图里图标实际像素位置（窗口内 x≈1148、y≈17）取的，仍无响应。无法确定是"合成输入被 WebView2 忽略"还是"按钮落在 `data-tauri-drag-region` 里失效"，需要真人点一下区分。

---

## 2026-11-22 17:35 — 修深色模式「发白」：玻璃材质色改为主题变量，Mica 之上恢复极光层

- **【已完成】** 定位问题。数值：深色面板 `rgb(40,43,51)`，背景 `rgb(11,13,19)`；真实 Tauri 窗口（Mica 开）里窗口底 `rgb(32,32,32)`、面板 `rgb(41,43,48)`——面板比底色亮一大截，整屏没有一处彩色，读起来就是一块灰白纸板。
- **【已完成】** 根因一：`LiquidGlass` 用固定白色蒙版（`tint 0.16 / 0.17`），深色主题下等于给每块面板刷 16% 白，再靠一层很弱的 `.glass-scrim` 压回来，压不住。
- **【已完成】** 根因二：开着 Mica 时 `AppShell` 直接跳过 `.app-bg`。Mica 的深色底是**中性灰**，没有色彩也没有梯度，玻璃背后没有任何可弯之物，面板退化成一块纯色板。
- **【已完成】** `index.css` 新增玻璃材质变量 `--glass-fill` / `--glass-fill-alpha` / `--glass-sheen-top` / `--glass-sheen-bottom` / `--glass-opaque`，按 `data-theme` 取值（深色 `38 42 52 @ 0.5`，浅色 `255 255 255 @ 0.6`）；新增 `.glass-fill` 负责底色 + 上亮下暗渐变；删除 `.glass-scrim` 及其浅色覆写。
- **【已完成】** `liquid-glass.tsx` 删掉 `tint` prop 与内联白色 `backgroundColor`，改挂 `.glass-fill`；`prefers-reduced-transparency` 降级态改用 `--glass-opaque`；`backdrop-filter` 去掉 `brightness()`、`saturate` 1.5 → 1.3，避免整体提亮。
- **【已完成】** `AppShell` 让 `.app-bg` 常驻：Mica 开启时用 `opacity-80` 压成薄纱（桌面模糊仍透出 20%），关闭时 `opacity-100`；同步改设置页 Mica 说明文案。
- **【已完成】** 笔记 / 待办搜索框从 `bg-zinc-800` 实色改为 `bg-zinc-800/60` + `border-zinc-700/70`，不再在玻璃上出现一块比玻璃更亮的浅色贴片。
- **【已完成】** 复验：浏览器深色面板 `40→28`，浅色仍为 253（白磨砂不变）；真实窗口窗口底 `32→15/16`、面板 `41→30/32`，标题栏重新出现青色光晕，圆角发丝边干净、无彩色条纹。`npm run build` 通过（314.30 KB / gzip 95.99 KB）。
- **【已完成】** `PROJECT.md` 新增约束 16（玻璃材质色只走主题变量，禁止硬编码白色 tint）与约束 17（Mica 之上必须叠极光层）。
- **【待办】** 真实窗口的浅色主题、以及「Mica 关闭」两种组合还没逐一看过，需要手动点设置里的主题 / 毛玻璃开关核对。
- **【问题】** `PrintWindow` 抓不到 DWM 的 Mica 材质，抓图里窗口底显示为平灰 `rgb(32,32,32)`；颜色判断以采样数值为准，实际观感（桌面透出）仍需人眼确认。

---

## 2026-11-22 17:05 — 换成 shuding/liquid-glass 的位移模型

- **【已完成】** 按 `github.com/shuding/liquid-glass` 重写 `src/components/ui/liquid-glass.tsx`：改为「采样点函数」模型——逐像素算出该从画面哪个位置取色，把偏移写进位移贴图的 R/G，再用**单次** `feDisplacementMap` 弯折背景。砍掉原来的 φ 积分表、`REFRACT_STACK` 双道叠加、B 通道镜面高光、三条色散通道，滤镜原语从 12 个降到 2 个（`feImage` + `feDisplacementMap`）。
- **【已完成】** 位移量自动归一化：先扫全图取 `max(|dx|,|dy|)`，据此反推 `feDisplacementMap` 的 `scale` 属性（`2 × maxAbs`）并归一化 R/G，保证 8 bit 通道不削顶。好处是同一套参数在任意面板尺寸上都成立，不需要按尺寸调数值。
- **【已完成】** 组件 props 换成本模型语义：`bevelDepth` / `scale` → `refract`（折射带宽 px）/ `strength`（位移 = strength × refract）；`aberration` / `frost` 保留但默认 0，为 0 时不生成对应滤镜原语。`FloatingPanel` 用 `refract 26 / strength 0.7 / tint 0.16`，`CollapsibleBar` 用 `refract 22 / strength 0.65 / tint 0.17`。
- **【已完成】** 用「硬边测试」证实滤镜真实生效（背景临时改为 x=150 处深色→亮绿硬分界，`strength 1.2 / refract 110`）：面板右侧 203px 之后整片转暗，因为该处像素被向内拉 53px 采样到 x<150 的暗区；左缘 18px 位移把 x=30 的采样点拉到 x=122。位移方向、量级与 SDF 计算全部对得上。
- **【已完成】** `.glass-surface` 增加一圈 `inset 0 0 0 1px rgba(255,255,255,0.06)` 发丝边（浅色主题为黑色 7%）。这是背景再平也能让玻璃立住的关键——单靠折射，平滑背景下什么也看不出来。
- **【已完成】** `.glass-scrim` 暗底大幅放松（深色 0.26/0.44 → 0.06/0.16），白色 tint 抬到 0.16。面板实测 `#282b33`（40,43,51），背景 `#0b0d13`（11,13,19），明度差足够读成一块玻璃而不是深色贴纸。
- **【已完成】** `.app-bg` 加两个更紧凑、梯度更陡的色团（30% 4% 的 teal、64% 20% 的 sky），落点在工具栏背后而不是侧栏背后——试过放在 7% 24%，会把侧栏整体染绿并压掉 emerald 选中态。
- **【已完成】** 验证：`npm run build` 通过（314.41 KB / gzip 95.99 KB）；深浅两套主题截图核对，浅色为白磨砂 + 发丝边 + 淡彩底，深色为中性暗玻璃 + 细亮边 + 青蓝透光；`tauri dev` HMR 无报错。
- **【待办】** 背景仍是无高频结构的柔和渐变，折射在视觉上贡献接近零。想真看到透镜效果只有两条路：换成真实照片/壁纸当背景，或让玻璃压在有内容的滚动列表上（笔记卡片滚过工具栏时）。
- **【问题】** 起初按 0.6 强度、18px 位移调好参数后截图，面板边缘完全看不出折射，误以为滤镜没生效。实际是「连续渐变被弯 18px 之后仍是连续渐变」——物理上必然如此。以后判断折射是否工作，一律用硬边测试，不要靠肉眼看柔和背景。
- **【问题】** 面板外层是 12px 内边距 + `overflow-hidden`，滤镜区域必须用 `filterUnits="userSpaceOnUse"` 显式给负的 x/y 和放大的宽高（`pad = scale/2 + aberration + 2`），否则边缘取不到外部像素，会退化成一条被夹断的平色带。

## 2026-11-22 16:45 — 加自绘极光背景，撤掉假色光与点阵

- **【已完成】** 新增 `.app-bg`：一层绝对定位背景（深底 `#0b0d13` + 四团大型柔光——顶部偏左 teal、右侧 indigo、底部 violet、左下 cyan），深浅主题各一套取值。这是折射真正的弯折对象。
- **【已完成】** 删除 `.glass-aura`（假环境光 + 22px 细点阵）及 `FloatingPanel` / `CollapsibleBar` 里的两处挂载。上一版把色光和点阵塞进面板内部硬凑折射，看起来像贴纸，是"丑"的主因。
- **【已完成】** 新增 `.glass-scrim`：玻璃内一层 `background-image` 线性暗底（深色 0.26→0.44，浅色 0.58→0.38 白），压住背景色保证文字对比；画在内联白色 tint 之上、内容之下。
- **【已完成】** `AppShell` 根容器加 `relative isolate`，背景层用 `-z-10`；Mica 开启时不渲染 `.app-bg`（让桌面当背景），关闭时用自绘背景。
- **【已完成】** 验证：`npm run build` 通过（315.79 KB / gzip 96.56 KB）；深色 / 浅色两套主题分别截图核对——浅色为薄荷+periwinkle+薰衣草柔和底、白玻璃面板带投影，深色为暗底极光、面板呈中性暗玻璃且边缘有被压亮的折射边。`tauri dev` HMR 无报错。
- **【待办】** 背景目前是纯 CSS 静态渐变，若要动态（缓慢漂移）需先评估：`backdrop-filter` 每帧都会重跑 6 次位移，动起来可能掉帧。
- **【问题】** 第一版把 `.app-bg` 直接放在根容器里（无 `isolate`、无负层级），结果它作为绝对定位元素盖住了普通流里的 `TitleBar`——左上角 `ElevenApp` 标题和主题切换按钮直接消失。必须 `isolate` + `-z-10` 才能压到内容之下、背景色之上。
- **【问题】** 背景色团一开始用高饱和 emerald/indigo/violet（alpha 0.2 以上）且铺满全屏，观感像 RGB 灯效、面板与背景糊成一片。改为低 alpha + 色团收到四角/边缘、中心留暗，并配 `.glass-scrim` 才立得住。

## 2026-11-22 16:20 — 玻璃加投影、折射叠成两道、补环境光

- **【已完成】** 折射改为**两道叠加**：`liquid-glass.tsx` 里 `buildFilterSvg` 新增 `REFRACT_STACK = 0.45`，`lens()` 对同一张位移图连做两次 `feDisplacementMap`（第二段强度 = 第一段 × 0.45）。第二遍弯的是已经弯过的像素，边缘被再压一次，从「薄磨砂」变成有厚度的透镜。滤镜区域按 `scale × (1 + STACK) + aberration + 6` 重新留边。
- **【已完成】** 接回镜面高光：位移图 B 通道（原版算了但没接入合成链路）经 `feColorMatrix` 提成白色 + alpha，用 `feComposite operator="in"` 以 map 自身 alpha 遮罩（防止高光漏到形状外），模糊 0.9px 后 screen 叠到主体上。
- **【已完成】** 新增 `.glass-aura`：垫在玻璃背后的一层极淡环境光（左上 emerald 10%、右下 violet 8%），外加 22px / 3.5% 的细点阵。玻璃背后原本是纯色 `#09090b`，没有内容可弯，折射等于零；这层被面板完全盖住，只透过玻璃显色，并在边缘被压出条纹。
- **【已完成】** 新增 `.glass-shadow`：外投影**单独一层绝对定位元素**，不挂在玻璃上。原因见【问题】第 1 条。`.glass-surface` 只保留两道 inset（顶边高光 / 底边暗边）。
- **【已完成】** `FloatingPanel`：新增投影层（`open` 时淡入）、`glass-aura` 层；被裁剪的 flex 容器补 `relative` 以压在投影层之上；折射参数 `bevelDepth 26→30 / scale 36→40`。
- **【已完成】** `CollapsibleBar`：同样加投影层（`expanded` 时淡入）与 `glass-aura`；`Collapse` 外再包一层 `relative`，保证玻璃画在投影之上。
- **【已完成】** 深浅两套主题都给 `.glass-shadow` / `.glass-aura` 单独取值：深色投影用 0.4–0.6 黑，浅色降到 0.06–0.18；浅色点阵改黑点 3.5%。
- **【已完成】** 验证：`npm run build` 通过（产物 315.87 KB / gzip 96.54 KB）。深色截图采样：面板边缘 `#3f4345` → 内部 `#2c2c2f` 有约 25px 渐变带，说明位移贴图在弯环境光；浅色采样面板右缘外 `226→235→243→249`（背景 250）、下缘 197→218，投影成立。`tauri dev` HMR 无报错。
- **【待办】** 双位移 + 双 blur 后每块玻璃的滤镜链变长（三条通道各两次位移，共 6 次 `feDisplacementMap`），窗口拉伸/缩放时的帧率未实测；若卡顿，先把 `REFRACT_STACK` 降到 0.25 或只保留单通道叠加。
- **【问题】** 1. 外投影一开始直接写在 `.glass-surface` 上，被面板外层 `overflow-hidden` + 12px 内边距裁掉，浅色下只剩 6 级灰度（249→243），实测等于没有阴影。改为独立绝对定位层后正常。2. 深色主题下背景本身是 `#09090b`，黑色投影没有下探空间，几乎不可见，深色的「浮起」全靠边缘高光与色光撑住——这是色彩空间限制，不是配置问题。
- **【问题】** 点阵纹理是我加的试验项，不是需求：它在 1x 下基本看不见，只在边缘被折射成条纹。如果觉得面板里多了纹理，删掉 `.glass-aura` 的第三层 `background-image` 即可。

## 2026-11-22 15:45 — 移除液态玻璃演示页

- **【已完成】** 删除 `src/components/liquid-glass-demo.tsx`；`App.tsx` 去掉 `lazy` / `Suspense` / `#glass` hash 路由与同步逻辑，恢复为 `notes | todos` 二选一。
- **【已完成】** `AppShell` 的 `Route` 去掉 `glass`，左栏「液态玻璃」导航项删除，`items.count` 恢复为必填，渲染回 `{item.count}`。
- **【已完成】** 清理因此变死的 `sparkle` 图标（`ui/icon.tsx` 的类型联合与路径表各一处）。
- **【已完成】** `motion` 不再被任何模块引用，产物恢复单 chunk：314.79 KB（gzip 96.36 KB），147 KB 的 `liquid-glass-demo` chunk 消失。
- **【已完成】** `npm run build` 通过；Edge headless 截图确认左栏只剩「笔记 / 待办」，玻璃面板与工具栏样式未受影响。
- **【待办】** 无。
- **【问题】** `motion` 当初是装进 `node_modules` 但没写进 `package.json` 的，所以没有可移除的依赖声明，只在磁盘上留了残留目录。不影响构建，未处理。

## 2026-11-22 10:40 — 浮层改用液态玻璃

- **【已完成】** 接入 Aceternity Liquid Glass：`src/components/ui/liquid-glass.tsx`（`LiquidGlass` / `LiquidGlassProps`，位移贴图 + `backdrop-filter: url(#id)` 折射，含 Safari / 无 url() 支持 / `prefers-reduced-transparency` 三种回退）与演示页 `src/components/liquid-glass-demo.tsx`。两者上一轮已落地，本轮补齐可达性与接入。
- **【已完成】** `FloatingPanel`（左工作区 + 右详情）表面由实色 `bg-zinc-900` 换成 `LiquidGlass`：`radius=16 / bevelDepth=26 / scale=36 / aberration=7 / frost=0.35 / tint=0.14`。
- **【已完成】** `CollapsibleBar`（笔记 / 待办顶部工具栏）同样换成液态玻璃：`radius=16 / bevelDepth=22 / scale=32 / aberration=6 / frost=0.35 / tint=0.16`。
- **【已完成】** 修掉演示页不可达：`Route` 补 `glass`、左栏加「液态玻璃」导航项（sparkle 图标）；`App.tsx` 支持 `#notes` / `#todos` / `#glass` 初始路由并在切换时同步 hash，方便直接打开演示页。
- **【已完成】** 演示页改 `React.lazy` + `Suspense`：`motion` 单独出 147 KB chunk，主包从 463 KB 回落到 315 KB（gzip 96.6 KB）。
- **【已完成】** `LiquidGlass` 尺寸监听加 140ms 防抖：面板宽度有 300ms 过渡，不防抖会逐帧重算位图（逐像素 JS + PNG 编码），主线程直接卡死。这是对源码的唯一功能性改动。
- **【已完成】** 验证：`npm run build` 通过（488 modules）；Edge headless 在 1280×820 下截图深色 / 浅色两套主题，实测背景 `#09090b`、面板 `#2c2c2f`、工具栏 `#313134`，对比充足、文字可读、浅色为白玻璃且边框清晰；演示页圆内背景图明显被压扁反相，确认折射生效；`tauri dev` HMR 已同步，无报错。
- **【已完成】** 新增 `scripts/sample_png.py`（纯 Python 采样 PNG 像素，无 Pillow），用于客观核对对比度。
- **【待办】** 面板背后是纯色 + 点阵，折射几乎看不出，开启 Mica 后在真实桌面背景上才有明显折射效果；窗口拖拽缩放后的位图重建耗时未实测。
- **【问题】** 位移贴图里算出的镜面高光（B 通道）在 `buildFilterSvg` 中没有接入合成链路，只在 R/G 通道做位移，所以源码本身没有可见的边缘高光——照抄未改，记录在此以免误判为改造失误。

## 2026-11-22 10:32 — 重启桌面端并清理残留 Vite 进程

- **【已完成】** 排查上次后台 `tauri dev` 退出（exit 1）：`elevenapp.exe` 已不在进程表，但 `node.exe`（PID 21552，命令行指向本仓库 `node_modules/vite/bin/vite.js`）仍占着 `[::1]:1420`。确认身份后仅终止该 PID，端口释放。
- **【已完成】** 重新 `npm run tauri dev`：Vite `ready in 1011 ms`，Rust 增量 `Finished` 1.20s，`target\debug\elevenapp.exe` 常驻（PID 12348，约 63 MB），stdout/stderr 无报错。
- **【待办】** 无。
- **【问题】** 后台 shell 被终结时，Tauri 的 BeforeDevCommand 子进程（Vite）会变成孤儿继续占 1420；下次启动 `strictPort` 直接失败。处理方式：先用 `Get-NetTCPConnection -LocalPort 1420` 定位 PID，核对命令行确认是本仓库的 vite 再 `Stop-Process`，不要按名字批量杀 node。

## 2026-11-22 09:50 — 面板展开按钮改为圆形悬浮球

- **【已完成】** `FloatingPanel` 收起态按钮重构：原来的 24×40 方角贴边竖条（`rounded-r-2xl` / `border-l-0`）改为 32px 圆形悬浮球（`rounded-full` + 全边框 + `shadow-lg shadow-black/25`）。
- **【已完成】** 定位改为骑在「24px 槽位与内容区的接缝」上：左面板 `right-0 translate-x-1/2`，右面板 `left-0 -translate-x-1/2`；32px 比槽位宽，向内容区溢出 16px，同时距窗口边缘留 8px，避免贴边被裁。
- **【已完成】** 交互补齐：`hover:scale-105` + 底色/文字变亮 + 阴影加深，`active:scale-95`，`focus-visible` emerald 外环；箭头图标 10 → 13，更清晰。
- **【已完成】** `npm run build` 通过（55 modules，CSS 43.36 kB）。Edge headless 在 900×600 与 1280×820 两个视口截图核对右侧收起态：完整圆形、距右边框 8px、无裁切、垂直居中；`tauri dev` 的 HMR 已同步到桌面窗口。
- **【待办】** 左面板收起态未实机点击验证（代码与右侧对称）；hover / press 动效未截图留证。
- **【问题】** 无。

## 2026-11-22 09:36 — 启动复验：桌面端跑通

- **【已完成】** 冷启动检查：`node_modules`、`dist`、`src-tauri/target` 均在，1420 端口空闲。
- **【已完成】** `npm run tauri dev` 启动成功：BeforeDevCommand 拉起 Vite（`[::1]:1420` LISTENING），Rust 增量编译 `Finished` 1.28s，`target\debug\elevenapp.exe` 进程常驻（PID 43384，约 63 MB），stdout/stderr 无报错、无 panic。
- **【已完成】** 与上一轮 Mica 改动合并生效：本次启动包含 `set_glass_bg` / `get_os_capabilities` 与设置弹窗，属于代码零改动下的运行复验。
- **【待办】** Android 目标仍未初始化（缺 `JAVA_HOME`、NDK、rustup android targets）；玻璃不透明度滑杆未做。
- **【问题】** 无。本次未修改任何源码，日志仅记录运行验证结果。

## 2026-11-22 00:36 — 标题栏背景与主背景统一

- **【已完成】** `TitleBar` 移除独立的 `--glass-bg` / `bg-zinc-900` 底色，以及不再需要的 `glass` prop；标题栏直接继承 `AppShell` 根背景：Mica 开启时透明，关闭时与主背景同为 zinc-950。
- **【已完成】** 删除 `index.css` 中不再使用的 `--glass-opacity` / `--glass-bg` / `--glass-fade` 令牌。
- **【已完成】** `npm run build` 通过（55 modules）；在运行中的 Tauri 窗口截图核对，标题栏与主背景连续。
- **【待办】** 无。
- **【问题】** 无。

## 2026-11-22 00:32 — 接入 Windows 11 原生 Mica 毛玻璃

- **【已完成】** Rust 新增 `set_glass_bg`（Tauri `set_effects` + `Effect::MicaDark / MicaLight`）与 `get_os_capabilities`（读注册表 `CurrentBuildNumber`，build ≥ 22000 才支持 Mica），并注册到 `invoke_handler`。
- **【已完成】** `Cargo.toml` 增加 `serde` 与目标平台限定的 `windows 0.62.2`，只启用 `Win32_System_Registry` / `Win32_Foundation` 两个 feature，复用 Tauri 已锁定的同一版本，不引第二个大版本。
- **【已完成】** 前端新增 `src/lib/os-capabilities.ts`；`main.tsx` 在渲染前探测一次系统能力，避免先画一帧错误背景再纠正。
- **【已完成】** `AppShell` 增加毛玻璃状态与持久化（`elevenapp-glass`）：开启时根背景透明、标题栏使用 `--glass-bg`，Mica 从面板间隙与中心点阵区透出；关闭或系统不支持时退回实色 zinc-950。
- **【已完成】** 设置弹窗新增「毛玻璃（Mica）」开关；Win10 / 非桌面窗口自动置灰并说明原因；主题切换时重新应用 MicaDark / MicaLight。
- **【已完成】** 验证：`cargo check` 与 `cargo test --lib` 通过；`npm run build` 通过（55 modules）；运行中的 Tauri 窗口查询 `DWMWA_SYSTEMBACKDROP_TYPE`：开启 = 2（Mica）、关闭 = 1（无）、再开 = 2；浅色主题 backdrop=2 / dark=0，切回深色 dark=1；自绘标题栏与窗口三键实机可见。
- **【待办】** 玻璃不透明度滑杆未做（当前固定 70%）；Android 没有 Mica。
- **【问题】** 无。运行中的 `tauri dev` 在 Rust 改动后自动重编译并重启，未手动 kill 进程。

## 2026-11-22 00:20 — 左栏底部改为设置 / 帮助 / 账户入口

- **【已完成】** `AppShell` 移除“本地数据 · 已就绪”状态行，改为固定在左栏底部的三个按钮：设置 / 帮助 / 账户。
- **【已完成】** `FloatingPanel` 新增 `footer` 槽位，底部区域不随内容滚动；按钮为 10px 文案 + 13px 图标，常规态 zinc-500、悬停 zinc-300、圆角悬停底色。
- **【已完成】** 主题状态上提到 `AppShell`，`TitleBar` 改为受控组件；设置弹窗可直接切换深/浅主题，与标题栏按钮共用同一份状态。
- **【已完成】** 新增三个模态框：设置（主题 + 存储信息）、帮助（笔记 / 待办 / 界面用法）、账户（本地模式状态与未开放的登录入口）。
- **【已完成】** `npm run build` 通过（54 modules）；用 Edge headless 核对深浅主题下的底部栏与三个弹窗，临时截图已删除。
- **【待办】** 登录与云同步仍未实现；账号按钮当前只展示本地模式说明。
- **【问题】** 无。

## 2026-11-22 00:15 — 按 A:/tenent 复刻 UI 视觉语言

- **【已完成】** 重写 `src/index.css`：移植 tenent 的设计令牌——Geist Variable + 系统中文字体、zinc 中性色阶、emerald 语义色、glass 变量、shadcn 语义令牌、浅色主题 zinc 反转、点阵背景、press-row 按下反馈、圆角 tooltip、减少动效。
- **【已完成】** 新增 `@fontsource-variable/geist` 依赖（理由：复刻 tenent 的拉丁字体；字体随包本地打包，不请求网络）。`index.html` 增加主题预加载脚本，避免深浅色闪烁。
- **【已完成】** 新增 `FloatingPanel`、`CollapsibleBar`、`Collapse`、`Tip`、`ui/dialog`、`ui/info`；重写 `TitleBar` 为 36px 玻璃标题栏，右侧图标按钮 + 窗口三键。
- **【已完成】** 重写 `AppShell`：左侧 256px 浮动工作区面板（导航 / 状态 / 底部状态行），中间点阵区，右侧详情面板默认收起、选中条目后自动展开。
- **【已完成】** 笔记页：浮动可折叠工具栏（搜索 / 新建）、emerald 选中描边卡片、详情面板、编辑模态框。
- **【已完成】** 待办页：分段筛选、内联添加、emerald 选中行 + 左侧强调条、详情面板。
- **【已完成】** 用 Edge headless 核对深浅主题、笔记选中态、编辑弹窗、待办列表；临时 seed 页面与截图已删除，未留在仓库。
- **【已完成】** `npm run build` 通过（54 modules）。`A:/tenent` 全程只读，未修改。
- **【待办】** Windows 11 Mica 原生毛玻璃仍待接入（当前标题栏为 CSS 半透明玻璃）；在 `npm run tauri dev` 窗口内复验窗口三键与透明背景。
- **【问题】** 浏览器截图走 `platform.name !== 'tauri'` 分支，窗口最小化/最大化/关闭三键没有渲染，未做 Tauri 窗口内视觉复验；构建无报错。

## 2026-11-21 23:55 — 建立项目文档与强制日志约束

- **【已完成】** 新建 `PROJECT.md`：阅读索引、项目概览、技术栈、目录结构、关键配置、10 条项目约束、开发命令、路线图、参考项目说明。
- **【已完成】** 新建 `DEVLOG.md`（本文件），作为唯一变更日志；日志模板和“每次改动必写日志”规则已写入 `PROJECT.md` 第 5 节约束 5。
- **【待办】** 后续任何代码、配置、文档改动后，立即按模板追加日志。
- **【问题】** 无。

## 2026-11-21 23:45 — UI 按 ImageFilter 视觉语言改版

- **【已完成】** 重写 `index.css`：深浅主题令牌、点阵渐变背景、玻璃面板/卡片、字段样式、减少动效。
- **【已完成】** 新增 `src/components/TitleBar.tsx`：36px 自绘标题栏、主题切换、窗口最小化/最大化/关闭。
- **【已完成】** 重写 `src/components/AppShell.tsx`：侧边栏 + 中间内容区 + 右侧详情面板的三栏骨架。
- **【已完成】** 新增 `src/components/ui/icon.tsx`：内嵌 SVG 图标，不引图标库。
- **【已完成】** 重写笔记/待办页面：工具栏、卡片网格、筛选、详情面板、emerald 选中态。
- **【已完成】** `tauri.conf.json` 改为无边框透明窗口；capabilities 补窗口拖拽/最小化/最大化/关闭权限。
- **【已完成】** `vite.config.ts` 加入 watch 忽略 `src-tauri/**`、`android/**`，支持 `TAURI_DEV_HOST`；补装 `@types/node`。
- **【已完成】** `npm run build` 通过（48 modules）；重启 Tauri dev 加载新配置。
- **【待办】** Windows 11 Mica 原生毛玻璃尚未实现；当前只用 CSS backdrop blur。
- **【问题】** 无边框/透明窗口配置变更后必须重启 Tauri dev 才生效，已重启。

## 2026-11-21 23:15 — Tauri 项目骨架落地

- **【已完成】** 在 `A:/vibecoding/elevenapp` 生成 Tauri 2 + React 19 + TypeScript + Tailwind v4 项目。
- **【已完成】** `src-tauri/`：Rust 核心、SQL 插件、两条建表迁移、capabilities、窗口配置、生成图标。
- **【已完成】** `src/lib/db.ts`：Tauri 内 SQLite，浏览器中 localStorage 回退。
- **【已完成】** `scripts/generate_icons.py`：纯 Python 生成图标，不依赖 Pillow。
- **【已完成】** `npm install`、`npm run build` 通过；`tauri info` 确认 WebView2 / MSVC / Rust 可用。
- **【待办】** 复验 Rust 全量 `cargo check`；补齐 Android 构建环境后初始化 Android 目标。
- **【问题】** 首次 `cargo check` 报 `generate_context!` 缺 `serde_json`，已补进 Cargo.toml；随后二次 check 被沙箱策略拦截，未复验。`JAVA_HOME` 未设置、NDK 缺失，Android 目标暂不能初始化。

## 2026-11-21 19:48 — 技术路线确定

- **【已完成】** 需求确认：Windows + Android 优先，iOS/macOS 暂缓但保留平台适配接口；数据先本地；纯自用为主，保留上架可能。
- **【已完成】** 技术选型从 Flutter 改为 Tauri 2：WebView 前端 + Rust 核心，一套前端覆盖 Windows/Android，后续可加 macOS/iOS。
- **【已完成】** 明确 UI 使用 HTML/CSS/JS，不使用 Flutter/Dart 写界面。
- **【待办】** 生成可运行的项目骨架。
- **【问题】** 本机 Flutter SDK 未安装（已不采用该路线）；iOS/macOS 构建签名仍需 Mac，已暂缓。
