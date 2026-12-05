# ElevenApp 更新镜像（Cloudflare Worker）

GitHub 的 `api.github.com` 与 Release 下载在国内时通时不通。这个 Worker 把
Release 资产转发到自己的域名，客户端只认镜像，直连 github.com 作为回退。

## 为什么不是 jsDelivr

jsDelivr 只代理**仓库内文件**（`cdn.jsdelivr.net/gh/user/repo@tag/path`），
不代理 Release 资产；而把 18MB 的 APK 塞进仓库又会撞它 20MB 的单文件上限，
仓库也会被历史版本撑爆。所以只能自己反代。

## 部署

```bash
npm i -g wrangler
wrangler login

cd infra/cf-worker
wrangler deploy
```

`wrangler.toml` 里已经写好路由规则，部署后拿到 `https://elevenapp-update.<你的子域>.workers.dev`。

**关键一步**：`workers.dev` 在国内基本打不开。必须绑一个自己的域名：

1. 把域名托管到 Cloudflare（NS 指向 CF）；
2. Workers → 你的 Worker → Settings → Domains & Routes → Add → Custom domain，
   填 `update.你的域名.com`；
3. 等证书签发完成（通常几分钟）。

## 接入客户端

改 `src/lib/updater.ts` 里的这一个常量：

```ts
const MIRROR = 'https://update.你的域名.com'
```

然后重新打包（客户端只在自己构建时读这个常量）。之后所有版本——
清单、安装包——都走镜像，直连 GitHub 只作为镜像挂掉时的回退。

## 验证

```bash
curl -sI https://update.你的域名.com/latest.json | head -5   # 期望 200 + content-type json
curl -s  https://update.你的域名.com/latest.json | head -20  # 期望看到 version / apkUrl / sha256
```

若返回 404，说明仓库还没有 Release（镜像上游固定为 `releases/latest`）。

## 费用与限制

- 免费版：10 万次请求/天，CPU 10ms/次。这里是流式透传，CPU 占用接近 0。
- 18MB 的包从 GitHub 拉一次后会被边缘缓存 24 小时，同一地区后续请求不再回源。
- 清单只缓存 5 分钟，改完说明能较快生效。
