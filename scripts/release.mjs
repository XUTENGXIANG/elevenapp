#!/usr/bin/env node
/**
 * 一键发版：改版本号 → 打 arm64 APK → 生成清单 → 发 GitHub Release。
 *
 * 用法：
 *   node scripts/release.mjs patch          # 0.1.0 -> 0.1.1
 *   node scripts/release.mjs minor          # 0.1.0 -> 0.2.0
 *   node scripts/release.mjs 1.2.3          # 指定版本
 *   node scripts/release.mjs minor --notes "本次更新内容" --dry-run
 *
 * 为什么用脚本而不是 GitHub Actions：
 *   签名密钥在本机 ~/.tauri，Android 交叉编译还依赖本机 NDK 与几个环境变量。
 *   把密钥塞进 Actions secrets 只是把风险搬个地方，本地一条命令更省事。
 *   以后真要做 CI，把 buildApk() 换成 workflow 即可，其余步骤可以复用。
 */

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import process from 'node:process'

const ROOT = process.cwd()
const TAURI_CONF = join(ROOT, 'src-tauri', 'tauri.conf.json')
const APK_OUT = join(
  ROOT,
  'src-tauri/gen/android/app/build/outputs/apk/universal/release/app-universal-release.apk',
)
const RELEASE_DIR = join(ROOT, 'release')
const OWNER = 'XUTENGXIANG'
const REPO = 'elevenapp'

function parseArgs(argv) {
  const args = { target: '', notes: '', dryRun: false, skipPush: false }
  const rest = []
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--notes') args.notes = argv[++i] ?? ''
    else if (arg === '--dry-run') args.dryRun = true
    else if (arg === '--skip-push') args.skipPush = true
    else rest.push(arg)
  }
  args.target = rest[0] ?? ''
  return args
}

/**
 * Windows 上 npx / gh 是 .cmd 包装，必须过 shell；git 是真正的 exe，
 * 走 shell 反而会把 `-m "release: v0.2.0"` 里的空格拆成两个参数（pathspec 报错）。
 */
function run(cmd, cmdArgs, { env = {}, shell = false } = {}) {
  execFileSync(cmd, cmdArgs, {
    cwd: ROOT,
    stdio: 'inherit',
    env: { ...process.env, ...env },
    shell,
  })
}

/** Tauri 的 Android versionCode 规则：major * 1000000 + minor * 1000 + patch */
function toVersionCode(version) {
  const [major = 0, minor = 0, patch = 0] = version
    .replace(/^v/i, '')
    .split('.')
    .map((part) => Number.parseInt(part, 10) || 0)
  return major * 1_000_000 + minor * 1_000 + patch
}

function bump(current, target) {
  const [major, minor, patch] = current
    .replace(/^v/i, '')
    .split('.')
    .map((part) => Number.parseInt(part, 10) || 0)
  if (target === 'major') return `${major + 1}.0.0`
  if (target === 'minor') return `${major}.${minor + 1}.0`
  if (target === 'patch') return `${major}.${minor}.${patch + 1}`
  return target.replace(/^v/i, '')
}

function androidEnv() {
  const home = process.env.LOCALAPPDATA ?? ''
  const sdk = process.env.ANDROID_HOME ?? join(home, 'Android', 'Sdk')
  const ndkRoot = join(sdk, 'ndk')
  let ndk = process.env.NDK_HOME ?? ''
  if (!ndk && existsSync(ndkRoot)) {
    // 取版本号最大的那个 NDK
    const versions = readdirSync(ndkRoot).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true }),
    )
    ndk = versions.length ? join(ndkRoot, versions.at(-1)) : ''
  }
  return {
    JAVA_HOME: process.env.JAVA_HOME ?? 'C:/Program Files/Java/jdk-21.0.11',
    ANDROID_HOME: sdk,
    NDK_HOME: ndk,
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  if (!args.target) {
    console.error('用法：node scripts/release.mjs <patch|minor|major|x.y.z> [--notes "..."] [--dry-run]')
    process.exit(1)
  }

  const conf = JSON.parse(readFileSync(TAURI_CONF, 'utf8'))
  const previous = conf.version
  const version = bump(previous, args.target)

  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    console.error(`版本号格式不对：${version}`)
    process.exit(1)
  }

  const versionCode = toVersionCode(version)
  console.log(`\n=== 发版 ${previous} -> ${version}（versionCode ${versionCode}）===\n`)

  if (args.dryRun) {
    console.log('[dry-run] 只校验参数，不构建、不推送')
    return
  }

  // 版本号先落盘：Tauri 会用它生成 android versionName / versionCode
  conf.version = version
  writeFileSync(TAURI_CONF, `${JSON.stringify(conf, null, 2)}\n`)

  try {
    const env = androidEnv()
    if (!existsSync(join(env.NDK_HOME))) {
      throw new Error(`找不到 NDK：${env.NDK_HOME}，请设置 NDK_HOME`)
    }

    console.log('--- 构建 arm64 安装包 ---')
    run('npx', ['tauri', 'android', 'build', '--apk', '--target', 'aarch64'], {
      env,
      shell: true,
    })

    if (!existsSync(APK_OUT)) throw new Error(`构建没有产出 APK：${APK_OUT}`)

    const fileName = `elevenapp-${version}-arm64.apk`
    const dest = join(RELEASE_DIR, fileName)
    mkdirSync(RELEASE_DIR, { recursive: true })
    copyFileSync(APK_OUT, dest)

    const bytes = readFileSync(dest)
    const sha256 = createHash('sha256').update(bytes).digest('hex')

    const manifest = {
      version,
      versionCode,
      apkUrl: `https://github.com/${OWNER}/${REPO}/releases/download/v${version}/${fileName}`,
      sha256,
      size: bytes.length,
      notes: args.notes || `ElevenApp ${version}`,
      publishedAt: new Date().toISOString(),
    }
    writeFileSync(join(RELEASE_DIR, 'latest.json'), `${JSON.stringify(manifest, null, 2)}\n`)

    console.log(`--- APK ${(bytes.length / 1024 / 1024).toFixed(1)} MB, sha256 ${sha256.slice(0, 12)}… ---`)

    if (!args.skipPush) {
      console.log('--- 提交并推送 ---')
      run('git', ['add', 'src-tauri/tauri.conf.json'])
      run('git', ['commit', '-m', `release: v${version}`])
      run('git', ['tag', `-a`, `v${version}`, '-m', `v${version}`])
      run('git', ['push', 'origin', 'main', '--tags'])
    }

    console.log('--- 创建 Release ---')
    run(
      'gh',
      [
        'release',
        'create',
        `v${version}`,
        dest,
        join(RELEASE_DIR, 'latest.json'),
        '--title',
        `ElevenApp v${version}`,
        '--notes',
        manifest.notes,
        '--latest',
      ],
      { shell: true },
    )

    console.log(`\n完成：https://github.com/${OWNER}/${REPO}/releases/tag/v${version}\n`)
    console.log('客户端最迟 5 分钟（提示词缓存/CDN 缓存）内能检测到；首次启动即检查。')
  } catch (error) {
    // 构建失败要把版本号改回去，否则下次发版会跳号
    conf.version = previous
    writeFileSync(TAURI_CONF, `${JSON.stringify(conf, null, 2)}\n`)
    console.error(`\n发版失败，版本号已回滚到 ${previous}：${error.message}`)
    process.exit(1)
  }
}

main()
