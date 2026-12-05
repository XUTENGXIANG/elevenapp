# ElevenApp 项目说明

> 本地优先的个人跨端应用。当前目标平台：Windows + Android。macOS / iOS 暂缓，但架构保留扩展位。

## 阅读索引

- [1. 项目概览](#1-项目概览)
- [2. 技术栈](#2-技术栈)
- [3. 目录结构](#3-目录结构)
- [4. 关键配置](#4-关键配置)
- [5. 项目约束](#5-项目约束)
- [6. 开发命令](#6-开发命令)
- [7. 路线图与待办](#7-路线图与待办)
- [8. 参考项目](#8-参考项目)
- [9. 变更日志](#9-变更日志)

## 1. 项目概览

ElevenApp 是个人使用的效率应用，MVP 只做笔记和待办。数据先存本地，云同步和账号体系后期再加。UI 采用 WebView 渲染，通过 Tauri 2 打包为桌面和移动应用。

设计基调：**36px 自绘标题栏 + Windows 11 原生 Mica 毛玻璃 + 三栏浮动玻璃面板 + 点阵背景 + emerald 强调色 + rounded-2xl 大圆角 + 10–12px 紧凑字号 + 深浅双主题**。视觉语言逐项复刻自 `A:/tenent`（ImageFilter），只移植样式、布局与组件手法，不复制其业务代码。

## 2. 技术栈

| 层 | 选型 |
| --- | --- |
| 桌面/移动壳 | Tauri 2（Rust 核心 + 系统 WebView） |
| 前端 | React 19 + TypeScript + Vite 6 |
| 样式 | Tailwind v4（CSS-first tokens，无独立 tailwind.config） |
| 本地数据 | Tauri 内 `@tauri-apps/plugin-sql` + SQLite；浏览器回退 localStorage |
| 云端 | WorkBuddy 云服务（`@tencent-ai/workbuddy-cloud-sdk`）：PostgreSQL + RLS、对象存储、手机 OTP、免密钥多模态大模型。仅「手写笔记」模块使用 |
| 状态/路由 | 当前用 React state；模块增多后再评估 Riverpod/Zustand 或路由库 |
| 字体 | Geist Variable（`@fontsource-variable/geist`）+ 系统中文字体回退 |
| 图标 | `src/components/ui/icon.tsx` 内嵌 SVG，不引第三方图标库 |
| 特殊材质 | `src/components/ui/liquid-glass.tsx`：移植 shuding/liquid-glass 的位移模型——逐像素算「从哪采样」生成贴图，单次 `feDisplacementMap` 弯折背景 |
| 玻璃附件 | `index.css` 的 `.glass-surface`（inset 高光/暗边）、`.glass-shadow`（独立投影层）、`.glass-scrim`（暗底保文字对比）、`.app-bg`（自绘极光背景，折射的弯折对象） |
| 平台适配 | `src/platform/index.ts`，UI 不直接依赖平台 API |
| 系统集成 | Windows 11 Mica（Tauri `set_effects`）+ 构建号探测；非 Windows / Win10 自动退回实色背景 |

## 3. 目录结构

```text
elevenapp/
├─ .workbuddy/memory/            # 工作区记忆，非应用源码
├─ scripts/
│  ├─ generate_icons.py           # 纯 Python 生成应用图标，不依赖 Pillow
│  └─ sample_png.py               # 采样 PNG 像素（无 Pillow），用于核对对比度
├─ src/
│  ├─ main.tsx                    # React 入口
│  ├─ App.tsx                     # 页面切换与数据初始化
│  ├─ index.css                   # 主题令牌、背景、玻璃材质、基础样式
│  ├─ types.ts                    # Note / Todo 领域类型
│  ├─ vite-env.d.ts
│  ├─ components/
│  │  ├─ AppShell.tsx             # 三栏骨架 + 左栏底部设置/帮助/账户入口
│  │  ├─ TitleBar.tsx             # 自定义标题栏、受控主题切换、窗口控制
│  │  ├─ FloatingPanel.tsx        # 可收起的浮动面板（左/右侧），表面为液态玻璃
│  │  ├─ CollapsibleBar.tsx       # 浮在内容上的可折叠工具栏，表面为液态玻璃
│  │  ├─ Collapse.tsx             # grid-rows 高度过渡
│  │  ├─ Tip.tsx                  # 圆角 tooltip
│  │  └─ ui/
│  │     ├─ button.tsx
│  │     ├─ card.tsx
│  │     ├─ dialog.tsx
│  │     ├─ icon.tsx
│  │     ├─ info.tsx
│  │     ├─ input.tsx
│  │     └─ liquid-glass.tsx      # LiquidGlass / LiquidGlassProps
│  ├─ features/
│  │  ├─ notes/NotesPage.tsx      # 笔记：折叠工具栏、卡片网格、详情面板、编辑弹窗
│  │  ├─ todos/TodosPage.tsx      # 待办：分段筛选、内联添加、列表、详情面板
│  │  └─ scan/                    # 手写笔记（云端）：拍照 → 识别 → 纠错整理 → 思维导图
│  │     ├─ ScanPage.tsx          # 主页面：工具栏、卡片网格、详情面板
│  │     ├─ AuthDialog.tsx        # 手机验证码登录（发码与校验分离）
│  │     ├─ RecognizeDialog.tsx   # 识别结果审阅：原图与电子版对照、可编辑
│  │     ├─ MindMap.tsx           # 自研 SVG 思维导图：左右分布、折叠、缩放平移
│  │     ├─ ocr.ts                # 压缩、提示词、流式 JSON 解析、大纲兜底
│  │     └─ scan-api.ts           # 云端读写：列表/保存/软删除/上传/签名
│  ├─ lib/
│  │  ├─ db.ts                    # Store 抽象：SQLite / localStorage 双实现
│  │  ├─ cloud.ts                 # 云客户端单例 + 错误归一
│  │  ├─ cloud-config.ts          # 云服务公开配置（endpoint / publishableKey）
│  │  ├─ database.types.ts        # 云表结构，供 SDK 泛型使用
│  │  ├─ prompts.ts               # 提示词中心：云端 -> 缓存 -> 内置 三级取值
│  │  ├─ os-capabilities.ts       # 系统能力探测：Windows 构建号 / Mica
│  │  └─ utils.ts
│  └─ platform/
│     └─ index.ts                 # 平台适配接口，预留 iOS/macOS 扩展
├─ src-tauri/
│  ├─ Cargo.toml
│  ├─ build.rs
│  ├─ tauri.conf.json            # 桌面窗口配置
│  ├─ tauri.android.conf.json    # 移动端覆盖：不透明窗口、无投影
│  ├─ capabilities/default.json
│  ├─ icons/                      # 32/128/256/512 PNG + ICO
│  ├─ gen/android/                # Tauri 生成的 Android Studio 工程（手工补丁见约束 22）
│  └─ src/
│     ├─ lib.rs                   # Tauri builder、SQL 迁移、Mica/系统能力命令、内嵌前端服务
│     └─ main.rs
├─ release/                       # 打好的 Android 安装包（生成物，可删可重建）
├─ index.html
├─ package.json
├─ package-lock.json
├─ vite.config.ts
├─ tsconfig.json
├─ .gitignore
├─ PROJECT.md                     # 本文件：结构、配置、约束
└─ DEVLOG.md                      # 变更日志（每次改动必写）
```

`node_modules/`、`dist/`、`src-tauri/target/` 均为生成目录，已忽略。

## 4. 关键配置

- `tauri.conf.json`
  - 窗口 1280×820，最小 900×600。
  - **窗口 `url` 是 `http://localhost:1420`**（不是默认的内部协议页），原因见约束 19。
  - `decorations: false`、`transparent: true`、`shadow: true`：无边框自绘标题栏；透明窗口也是 Mica 生效的前提。
  - `frontendDist: "../dist"`，`devUrl: http://localhost:1420`。
  - SQL 插件预加载 `sqlite:elevenapp.db`。
- `src-tauri/Cargo.toml`
  - `windows` 依赖只在 Windows 目标编译，仅启用 `Win32_System_Registry` / `Win32_Foundation`，用于读取系统构建号。
  - `tiny_http` 只用于 release 构建托管内嵌前端资源。
  - `serde` 用于命令返回结构，字段名与前端 `OsCapabilities` 一一对应（camelCase）。
- `src-tauri/src/lib.rs`
  - 迁移版本 1：创建 `notes` 和 `todos` 两张表。
  - 新增迁移必须递增 version，不能修改已发布迁移。
  - `start_frontend_server`：**所有构建**都在 `127.0.0.1:1420` 起静态服务，用 `asset_resolver` 读打包后的资源；`setup` 早于窗口创建，所以窗口发起请求前服务已就绪。debug 桌面开发时 vite 已占着 1420，绑定失败即静默退出，不影响 dev。
  - `run()` 带 `#[cfg_attr(mobile, tauri::mobile_entry_point)]`：Android 的 Rust 库没有这个符号，Gradle 会拒绝打包。
  - `set_glass_bg`：用 Tauri `set_effects` 应用 / 清除 Mica（MicaDark / MicaLight）。
  - `get_os_capabilities`：读 `CurrentBuildNumber`，build ≥ 22000 才判定支持 Mica；读不到构建号时返回 `null`（探测失败，不等于不支持）。
  - 新增命令必须注册到 `invoke_handler`。
- `src-tauri/capabilities/default.json`
  - 最小权限：`core:default` + 窗口拖拽/最小化/最大化/关闭 + `sql:default` + `sql:allow-execute`。
  - `remote.urls: ["http://localhost:1420"]`：窗口加载本地服务器后仍要能用 IPC。不加这条，SQL 和 Mica 命令全部失联。Android 同理——移动端每个构建、每个插件都要这条权限才通。
  - 新增插件能力必须显式加权限，禁止通配放权。
- `src-tauri/gen/android/`
  - 由 `tauri android init` 生成，之后**手工维护**。Gradle 9.6.1 + AGP 9.3.1，compileSdk 37 / minSdk 24 / targetSdk 37。
  - `gradle/wrapper/gradle-wrapper.properties` 的 `distributionUrl` 指向腾讯镜像：官方源在本机只有 ~5KB/s。
  - `app/build.gradle.kts`：release 签名读 `~/.tauri/elevenapp-android.properties`（`storeFile` 必须写正斜杠 Windows 路径），文件不存在时退回 debug 签名以保证本地能出包。
  - `app/src/main/res/xml/network_security_config.xml`：只给 `localhost` / `127.0.0.1` 放行明文 HTTP，是 release 下本机前端服务能加载的前提。
  - `buildSrc/.../BuildTask.kt`：Gradle 的 rust 任务不再调 `npm`，改为 `node <repo>/node_modules/@tauri-apps/cli/tauri.js android android-studio-script`，并向上找 `package.json` 定位仓库根。
- `vite.config.ts`
  - 端口 1420，`strictPort: true`。
  - watch 忽略 `src-tauri/**`、`android/**`、临时文件，避免 Gradle/WebView 刷屏和 EBUSY。
  - 支持 `TAURI_DEV_HOST` 供移动端热更新。
- `index.css`
  - 设计令牌复刻自 `A:/tenent`：Geist 字体、zinc 色阶、emerald 语义色、shadcn 语义令牌、点阵背景、press-row / tooltip 等基础样式。
  - 浅色主题通过 `[data-theme="light"]` 反转 zinc 色板与 emerald 档位，组件继续写 zinc 类名即可自动适配。
  - 标题栏不单独设置底色，直接继承根背景（Mica 或 zinc-950）。
  - 组件只引用语义 token 或 zinc 色阶，不硬编码品牌色。
  - 玻璃材质四个工具类，深浅主题各有一套取值：`.glass-surface`（inset 发丝边 + 顶边高光 + 底边暗边，发丝边是背景再平时玻璃也能立住的关键）、`.glass-shadow`（**独立绝对定位层**，不能直接挂在玻璃上——面板外层 `overflow-hidden` + 12px 内边距会把投影裁掉）、`.glass-scrim`（`background-image` 渐变暗底，压住背景色保文字对比，画在内联 `backgroundColor` 之上、内容之下）、`.app-bg`（四团大型柔光，是折射唯一的弯折对象）。
- `index.html`
  - 首屏内联脚本读取 `elevenapp-theme`，在 React 挂载前设置 `.dark` / `data-theme`，避免主题闪烁。
- `src/lib/prompts.ts` + 云表 `prompts`
  - 提示词正文、`temperature`、`response_format` 全部放云表，客户端只读。主键 `(key, version)`，`active` 标记当前生效版本，历史版本留作回滚。
  - 取值三级：云端 active（同 key 里 version 最大的一条）→ localStorage 缓存 → 代码内置 `BUILTIN`。`resolvePrompt()` **永不抛错**，提示词服务挂掉不能拖垮识别。
  - 内存缓存 TTL 5 分钟：改完提示词最迟 5 分钟生效，想立刻看到结果调 `invalidatePrompt(key)`。同 key 并发调用共享一次请求。
  - 权限：`GRANT SELECT TO authenticated, anon`（提示词是公开配置，未登录也要能读），并显式 `REVOKE ALL` 收掉新建表默认继承来的 DML 权限——不要只靠 RLS 兜底。RLS 策略 `prompts_read_active` 只放行 `active = true` 的行。
  - 改提示词的正规路径：插入新 `version` → 把同 key 其他行 `active` 置 false → 只保留一个 active。回滚就是把老的切回来，不删任何历史行。

## 5. 项目约束

1. **技术栈锁定**：Tauri 2 + React + TypeScript + Tailwind v4。换栈必须先改本文件并记日志。
2. **平台范围**：当前只交付 Windows + Android。iOS/macOS 暂缓；平台相关能力必须放在 `src/platform/`，以后只加实现，不改业务代码。
3. **数据策略**：本地优先。Tauri 用 SQLite，浏览器回退 localStorage。云同步通过后替换 Store 实现接入，不改 UI 结构。
4. **UI 规范**：沿用 ImageFilter 视觉语言——三栏玻璃面板、点阵渐变、emerald 强调色、大圆角、深浅双主题。新增页面必须复用现有 UI 组件。
5. **每次改动必须写日志**：代码、配置、文档任何改动后，立即追加到 [`DEVLOG.md`](DEVLOG.md)。每条记录必须包含 **【已完成】/【待办】/【问题】** 三栏；日志只追加，不覆盖。格式见 DEVLOG.md 顶部模板。
6. **验证要求**：前端改动跑 `npm run build`；Tauri 配置或 Rust 改动跑 `npm run tauri dev` 或 `cargo check`。失败必须写进日志的【问题】。
7. **参考项目只读**：`A:/tenent`、`A:/dsh-desktop-shell` 仅作参考，未经明确要求不得修改。
8. **依赖最小化**：新增依赖必须写进日志并说明理由。能内嵌 SVG 就不引图标库，能用浏览器 API 就不加插件。
9. **凭据安全**：不把 token、密码、私钥写进仓库。云同步阶段用系统钥匙串或环境变量。
10. **文档同步**：目录结构、约束、配置变化时同步更新 `PROJECT.md`；本文件顶部的阅读索引随之维护。
11. **液态玻璃用法**：`LiquidGlass` 只用于浮层装饰（面板、工具栏），不铺大块内容区。它逐像素生成位移位图，尺寸变化必须防抖（内置 140ms）。几何参数只有 `refract`（折射带宽 px）和 `strength`（位移 = strength × refract），位移量按实际最大值自动归一化，换尺寸不用重调；`aberration` / `frost` 默认 0，开了才会多跑滤镜通道。每个实例一次 `feDisplacementMap`，成本随实例数线性增加。材质行为另有两个开关，默认都开：`ambient`（采样下方背景色、把色相染进玻璃，写 `--glass-ambient*`）、`interactive`（指针光效，写 `--light-x/y/power/size` 给 `.glass-fill::before`）。两者都只写自定义属性、不触发 React 重渲染，卡顿时可以单独关掉。
12. **投影必须独立成层**：面板外层有 `overflow-hidden` 和 12px 内边距，`box-shadow` 会直接被裁掉。需要外投影时用 `.glass-shadow` 的绝对定位层，并保证玻璃元素在有层叠关系的容器内（`relative`）画在它之上。
13. **折射依赖背景内容**：位移贴图弯的是背景。背景要么是纯色、要么是几百 px 尺度的连续渐变时，弯 18px 之后肉眼无差——这不是滤镜失效，是没有可弯之物。要验证折射是否生效，用「硬边测试」：临时给 `.app-bg` 加一条 `linear-gradient(90deg, 深 0 150px, 亮 150px)`，看面板内这条分界是否被搬走。
14. **背景层层级**：`.app-bg` 是绝对定位元素，必须放在 `isolate` 的根容器里并用 `-z-10`，否则会盖住静态的标题栏（绝对定位元素永远画在普通流之上）。
15. **日志时间**：日志使用本地时间 GMT+8，写在文件顶部。
16. **玻璃材质色只走主题变量**：`LiquidGlass` 不再接受 `tint` 之类的前景色参数，底色由 `index.css` 的 `--glass-fill` / `--glass-fill-alpha` / `--glass-sheen-*` 按 `data-theme` 给出，调用处只传 `refract` / `strength`。禁止在调用处硬编码白色蒙版：深色主题下 16% 白会把面板抬成灰白板（实测 rgb(40,43,51)，背景 rgb(11,13,19)），看起来就是「发白」。另：`src/lib/ambient.ts` 的色团数据是 `.app-bg` 的**手工副本**，改背景必须同步过去，否则玻璃染的颜色和肉眼所见对不上；染色强度要用「到同亮度中性灰的距离减去底色基线」，不能用色度——底色 `#0b0d13` 自带偏蓝，色度永远不为 0，拿它当判据会给每块玻璃都染上一层假蓝。
17. **Mica 之上必须叠极光层**：Mica 深色底是中性灰 rgb(32,32,32)，没有任何色彩和梯度。只用它当背景时玻璃没有可弯之物，整个界面会塌成同一块灰纸板。`.app-bg` 因此常驻，开 Mica 时用 `opacity-80` 压成薄纱，兼顾桌面透出与画面层次。
18. **小字可读性底线**：禁止 `-webkit-font-smoothing: antialiased`（Windows 上关掉次像素渲染，中文小字会削细发灰）。最小字号 11px，正文 12px；深色面板上文字最低用 `zinc-400`（`zinc-600` 在该底色上只有 2.1:1）。`zinc-500` 只留给图标和失效态（删除线），不要用来承载需要阅读的内容。
19. **云服务只认 localhost 与发布域名的 Origin**：实测 `OPTIONS` 预检，`http://localhost:<任意端口>` 与 `https://elevenapp.app.workbuddy.host` 返回 204，`http://tauri.localhost` / `https://tauri.localhost` 返回 **403**。Tauri 生产窗口的 Origin 由内置协议决定、改不了，所以窗口必须从 `http://localhost:1420` 加载（release 由 `start_frontend_server` 提供）。改动窗口加载方式时，同步检查 `capabilities/default.json` 的 `remote.urls`，否则 IPC 会全部失联；验证方法：启动后看 SQLite 数据能否读出。
20. **识别的图不要走 OCR**：手写笔记的信息量在缩进层级、圈框、箭头、划掉重写上，传统 OCR 全部读不懂。一律把图直接交给多模态模型，一次输出结构化 Markdown + 大纲 JSON。压缩尺寸定在长边 1600，再大只是烧 token。
21. **思维导图按 1:1 渲染，不做 viewBox 自适应**：自适应缩放会把 12px 的中文压到 9px 以下并发糊。超出视口就让用户拖拽，字号必须守住底线。节点宽度按「中日韩字符全宽 + 其他 0.56 倍」估算，不要为了量文字宽度引第三方库。
22. **Android 端前端必须从 localhost 加载**：Android WebView 的 Origin 同样是 `http://tauri.localhost`，云服务照样 403。做法与桌面 release 相同——App 内起 1420 端口的静态服务；release 需要在 network security config 里给 `localhost` / `127.0.0.1` 放行明文，否则系统直接拦掉请求。
23. **`gen/android` 是手工维护的生成物**：`tauri android init` 会覆写其中的 `BuildTask.kt`、`network_security_config.xml`、签名配置。重新 init 后必须按第 4 节重新打补丁，否则 Android 构建会重新失败。
24. **签名密钥不进仓库**：Android 密钥与口令在 `~/.tauri/elevenapp-android.{jks,properties}`；仓库里只有读它的 Gradle 代码。丢了这个 keystore 就无法覆盖升级已安装的包。
25. **提示词不进安装包**：手写识别这类提示词需要反复调，写死在代码里意味着改一句就要重新出包、重装，桌面和 Android 还得各来一遍，老版本用户永远拿不到改进。一律放云表 `prompts`，前端只读 + 本地缓存兜底。改提示词 = 插一行新 version + 切 active；回滚 = 把老的切回来。

## 6. 开发命令

```bash
npm install                 # 安装前端依赖
npm run dev                 # 仅浏览器调试，数据走 localStorage
npm run tauri dev           # Windows 桌面窗口，数据走 SQLite
npm run build               # TypeScript 检查 + Vite 构建
npm run tauri build         # 打桌面安装包（MSI / NSIS）
npm run icons               # 重新生成图标
```

Android 已初始化，命令如下（三个环境变量缺一不可，`JAVA_HOME` 必须用 JDK 21，默认的 JDK 25 跑不动 Gradle 9 + AGP 9）：

```bash
export JAVA_HOME="C:/Program Files/Java/jdk-21.0.11"
export ANDROID_HOME="$LOCALAPPDATA/Android/Sdk"
export NDK_HOME="$LOCALAPPDATA/Android/Sdk/ndk/27.2.12479018"

npx tauri android build --apk --target aarch64   # 真机包 → gen/android/app/build/outputs/apk/universal/release/
npx tauri android build --apk --target x86_64    # 模拟器包
npx tauri android build --apk --debug --target x86_64
npx tauri android dev                            # 热更新到已连接设备
```

打好的真机包会复制到 `release/elevenapp-<version>-arm64.apk`。

## 7. 路线图与待办

**已完成**

- Tauri 2 + React + Tailwind 项目骨架。
- 笔记 / 待办 MVP，本地 SQLite + 浏览器回退。
- 按 `A:/tenent`（ImageFilter）复刻 UI：Geist + zinc/emerald 令牌、36px 标题栏、三栏浮动面板、可折叠工具栏、笔记/待办双页面、深浅主题。
- Windows 11 Mica 原生毛玻璃：Tauri `set_effects` + 构建号探测 + 设置开关；Win10 / 非 Windows 自动退回实色背景。
- 手写笔记模块：云端存储 + 手机 OTP 登录；拍照 → 多模态识别 → 人工校对的电子版 → 自研 SVG 思维导图；多端同一份数据。
- 解决云服务 Origin 限制：release 在 `127.0.0.1:1420` 托管内嵌前端，窗口从 localhost 加载，IPC 走 `remote.urls`。
- Android 目标：构建环境（JDK 21 / NDK 27.2 / 四个 Rust target）、`gen/android` 工程、移动端口子、SQLite 迁移、云服务 Origin 全部在模拟器上验证通过；产出 arm64 release APK。
- 提示词中心：识别提示词迁到云表 `prompts`（v1 → v2 已发），三级取值（云端 / 缓存 / 内置）在真实断网下逐级验证通过；改提示词与回滚都不需要重新发版。

**待办**

- Android 真机复验：手机验证码登录、拍照上传、多端数据可见性。
- 提示词运营台：目前改提示词要写 SQL，需要一个小工具（列表 / 编辑 / 切 active / 对比版本）。
- 提示词版本回填：识别结果里记下用的是哪一版，便于按版本对比识别质量。
- 移动端 UI：现有三栏桌面布局在竖屏下不可用，等 OpenDesign 的移动版 UI 接入；接好后确认状态栏 / 手势条的安全区处理。
- 端口兜底：1420 被占用时本机服务会静默退出（白屏），需要换端口重试。
- 离线缓存与冲突合并（`deleted_at` 墓碑位已预留）。
- 笔记 / 待办的云端同步（目前只有手写笔记上云）。
- 微信小程序：复用 `/miniprogram` SDK 子路径做「拍照采集 + 查阅」，不做重度编辑。
- 记账 / 习惯追踪模块。
- macOS / iOS 目标（需 Mac）。
- 自动化测试与错误上报。

## 8. 参考项目

| 路径 | 用途 | 状态 |
| --- | --- | --- |
| `A:/tenent` | ImageFilter v1.3.0，UI 与 Tauri 配置参考 | 只读，禁止修改 |
| `A:/dsh-desktop-shell` | DeepSeek Harness 壳，托盘/日志/进程管理参考 | 只读，禁止修改 |

## 9. 变更日志

所有变更记录见 [`DEVLOG.md`](DEVLOG.md)。本文件只保留当前事实，不记录历史流水。
