/**
 * ElevenApp 更新镜像（Cloudflare Worker）
 *
 * 作用：把 GitHub Release 的资产转发到自己的域名，解决国内直连 GitHub 慢/断的问题。
 *
 * 路由（前缀随意，Worker 只看最后一段）：
 *   GET https://<你的域名>/latest.json                    → Release 里的版本清单
 *   GET https://<你的域名>/elevenapp-0.2.0-arm64.apk       → 对应的安装包
 *
 * 上游一律用 `releases/latest/download/<name>`，这个地址由 GitHub 自己维护，
 * 发新版本后不用改任何配置，永远指向最新资产。
 *
 * 部署见同目录 README.md。注意：`*.workers.dev` 免费域名在国内基本打不开，
 * 必须绑自定义域名才有意义。
 */

const OWNER = 'XUTENGXIANG'
const REPO = 'elevenapp'

/** 清单很短，改完要尽快生效；安装包用版本号做文件名，可以长缓存 */
const CACHE_MANIFEST = 300
const CACHE_ASSET = 86400

/** 只放行这两类文件，避免 Worker 变成任意 URL 的开放代理 */
const ALLOWED = [/^latest\.json$/, /^elevenapp-[\w.-]+\.apk$/]

export default {
  async fetch(request) {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return new Response('method not allowed', { status: 405 })
    }

    const url = new URL(request.url)
    const name = url.pathname.split('/').filter(Boolean).pop() ?? ''

    if (!ALLOWED.some((pattern) => pattern.test(name))) {
      return new Response('not found', { status: 404 })
    }

    const upstream = `https://github.com/${OWNER}/${REPO}/releases/latest/download/${name}`
    const ttl = name === 'latest.json' ? CACHE_MANIFEST : CACHE_ASSET

    const response = await fetch(upstream, {
      // 跟随 GitHub 到 objects.githubusercontent.com 的 302
      redirect: 'follow',
      headers: {
        // GitHub 对没有 UA 的请求会 403
        'User-Agent': 'elevenapp-updater',
      },
      cf: {
        cacheEverything: true,
        cacheTtl: ttl,
        cacheKey: upstream,
      },
    })

    if (!response.ok) {
      // 上游挂了就直说，别让客户端拿到一个 200 的空壳
      return new Response(`upstream ${response.status}`, { status: 502 })
    }

    const headers = new Headers()
    const type = response.headers.get('content-type')
    if (type) headers.set('Content-Type', type)
    const length = response.headers.get('content-length')
    if (length) headers.set('Content-Length', length)
    headers.set('Cache-Control', `public, max-age=${ttl}`)
    headers.set('Access-Control-Allow-Origin', '*')

    // 流式透传：18MB 的包不进 Worker 内存
    return new Response(response.body, { status: 200, headers })
  },
}
