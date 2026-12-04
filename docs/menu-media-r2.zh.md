# 菜品媒体：列表小图 + 云端 R2（运维手册）

适用范围：`menu-images` 里的所有对象（菜品原图、列表小图 `-list.webp`、菜品动图视频、门店封面和 logo）。

## 1. 现在的规则

| 环境 | `MENU_MEDIA_STORAGE` | 存在哪里 | 数据库里存的地址 |
|---|---|---|---|
| 店机（Mode B） | 不设 | 本机 Supabase Storage | `/storage/v1/object/public/menu-images/…` |
| 本地开发 | 不设 | 本地 Docker Supabase | 同上 |
| 云端（Vercel） | `r2` | Cloudflare R2 | `https://media.farvoo.com/…` |

- 读写只走一个入口：`createMenuMediaStorage`（`@mesa/shared/menu-media-storage`）。代码里不要再直接写 `storage.from('menu-images')`。
- 列表小图在服务端用 sharp 生成：最长边 320px，webp，按 EXIF 方向转正，去掉元数据。GIF 不另生成小图，小图地址直接用原图地址。
- 小于等于 160 CSS px 的位置都用小图：访客菜单卡片、推荐栏、购物车、账单、厨房看板和备餐托盘、后台列表。只有详情大图用原图。
- 老菜补小图：调 `GET /api/cron/menu-list-images`（需要 `CRON_SECRET`），每次最多跑 45 秒，返回 `remaining:true` 就接着调。
  - 店机：每天的 `daily-cutover.sh` 第 4 步会自动调；失败不影响当天切日。
  - 云端：Vercel Cron 每天 04:30。
  - 手动只补一家店：在地址后面加 `?restaurant_id=<uuid>`。
- 店机升级只用平常的源码小包，不需要额外步骤。升级后第一次切日会把老菜的小图补齐；想马上补齐，就手动 curl 一次上面的接口。

## 2. 店机：Cloudflare 缓存规则（只缓存图片）

店机通过 Cloudflare Tunnel 对外提供服务时，`/storage/v1/object/public/menu-images/*` 目前是 `cf-cache-status: BYPASS`，也就是每次访问都回源到店机。建议在该店域名的 Zone 上加一条 Cache Rule：

- 条件：`URI Path` 以 `/storage/v1/object/public/menu-images/` 开头，**并且**扩展名是 `jpg`、`jpeg`、`png`、`webp` 或 `gif` 之一。
- 动作：Eligible for cache；Edge TTL 选 "Use cache-control header if present"。对象自带 `max-age=94608000`，而且每次上传的 key 都不同，所以不会出现缓存旧图的问题。
- **不要缓存 `mp4`。** Cloudflare 自助套餐的条款不允许用 CDN 缓存大量视频。视频继续回源到店机；只在局域网里访问时，这条规则也用不上。

## 3. 云端：恢复和切到 R2

前提：Supabase 的流量额度已经恢复（或者已升级套餐），云端能正常读写。

1. **R2 准备**（在 Cloudflare 控制台）
   - 建 bucket `mesa-menu-media`。
   - 绑定自定义域名 `media.farvoo.com`，打开公开访问。
   - 建一个只对这个 bucket 有 Object Read & Write 权限的 API Token。
   - 配置 CORS。后台的菜品表单（MenuItemPhotoField）和批量动图（MenuManager）会在浏览器里 `fetch` 原图来编码：
     ```json
     [{ "AllowedOrigins": ["https://farvoo.com", "https://*.farvoo.com"], "AllowedMethods": ["GET", "HEAD"], "AllowedHeaders": ["*"], "MaxAgeSeconds": 86400 }]
     ```
     按实际的后台域名调整 `AllowedOrigins`。
2. **复制，先不切换**：在本机准备一个 env 文件（只放本机，不要提交）：
   - Supabase：`NEXT_PUBLIC_SUPABASE_URL`、`SUPABASE_SERVICE_ROLE_KEY`。
   - R2：`R2_ENDPOINT`、`R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY`、`R2_BUCKET`、`R2_PUBLIC_BASE_URL`。

   然后执行：
   ```bash
   npx tsx scripts/menu-media-r2-migrate.mjs --env .env.cloud-r2 --dry-run
   npx tsx scripts/menu-media-r2-migrate.mjs --env .env.cloud-r2
   ```
   脚本会逐个对象复制到 R2，然后核对大小，再改写 6 个地址字段（`menu_items.image_url / list_image_url / video_url / rail_video_url`、`restaurants.cover_url / logo_url`），最后刷新访客菜单版本。Supabase 里的原对象不会删除。
3. **切换**：在 Vercel 环境变量里加 `MENU_MEDIA_STORAGE=r2` 和上面 5 个 `R2_*` 变量，然后重新部署。本机用 `npm run cloud` 联调时，把同样的变量放进 `.env.local`。
4. **补漏**：切换前那段时间里新上传的文件还在 Supabase，再跑一遍第 2 步就能补上（脚本是幂等的）。
5. **补小图**：手动调一次 `/api/cron/menu-list-images`，直到返回 `remaining:false`。之后每天由 Vercel Cron 自动补。
6. **验证**：访客菜单的图片请求应该都指向 `media.farvoo.com`，列表位置是 `-list.webp`。Supabase 用量页的 Storage Egress 应该明显下降。

**回退**：在 Vercel 去掉 `MENU_MEDIA_STORAGE`（或改成 `supabase`），然后重新部署，再执行：
```bash
npx tsx scripts/menu-media-r2-migrate.mjs --env .env.cloud-r2 --reverse
```
这会把地址改回 Supabase，R2 上传过的新对象也会复制回去。

## 4. 相关脚本

| 脚本 | 媒体怎么处理 |
|---|---|
| `scripts/menu-media-r2-migrate.mjs` | 云端在 Supabase 和 R2 之间互相迁移（唯一的迁移工具） |
| `scripts/pull-restaurant-setup-to-local.mjs` | 云端的一家店拉到本地：从云端读（Supabase 或 R2），写入本地 Supabase，6 个字段改成本地地址 |
| `scripts/restaurant-catalog-transfer.mjs`、`scripts/copy-menu-to-baiyun.mjs` | 通过统一入口读写；导入的菜品 `list_image_url` 为空，由小图补齐接口生成 |
| `scripts/sync-cloud-to-local.sh`、`scripts/sync-cloud-to-staging.sh` | 只复制云端 Supabase bucket。云端切到 R2 后，复制过去的数据里的地址仍是 `media.farvoo.com`，图片直接从 R2 加载 |
