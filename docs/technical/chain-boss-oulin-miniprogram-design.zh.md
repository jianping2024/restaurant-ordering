# 老板在欧邻（oulin）小程序看门店数据：设计

> 状态：步骤 1（本仓）已实现，步骤 2–5 未开始（2026-12-26）。
> 涉及两个仓库：本仓（中央机上的 web 和 Ops）和 `oulin`（API + 小程序）。
> 基线：本仓 `b909ab40`，oulin `6a71c6a`。文中的「现状」都从这两个版本的代码核实；没核实的集中列在 §10。

## 1. 目标和范围

老板在微信里打开欧邻小程序，绑定一次后，就能看自己名下各店的营业额和客数。

**第一期做**（内容和布局对齐现有 `/chain` 手机版的上半部分）

- 绑定、解绑。
- 汇总：营业额、堂食 / 外卖占比、客流（成人 / 儿童）、桌数、桌均、人均。
- 门店切换：全部门店或某一家。
- 日期选择：今日、昨日、近 7 天、本月、自定义。`/chain` 原来没有「昨日」，两边一起加上，方便早上看前一天。
- 各店营业对比（看全部门店时）和每日营业额趋势图（看单店时）。
- 每家店的数据截止时间，同步中断时有提示。

**第一期不做**

- 桌台账单、菜品排行、异常操作和它们的详情（第二期，见 §9）。汇总里的「异常记录」一格也随第二期加上。
- 任何写操作。小程序里不能改餐厅的数据。
- 云店。`/chain` 所在的中央机数据库和云端数据库是分开的，第一期只有把数据同步到中央机的本地店。
- 推送和订阅消息。

## 2. 整体结构

```text
小程序 ──微信登录态──▶ oulin API ──服务器密钥──▶ 中央机 web（app.oulin.eu）──▶ 中央机数据库
                        │                                                    ▲
                        └─ 只存「用户 → linkId」                    店机每 15 分钟同步
```

| 谁 | 负责什么 |
|---|---|
| 中央机 | 老板是谁、能看哪些店、绑定是否有效、所有营业数据和统计口径 |
| oulin API | 确认当前微信用户是谁，找到他的 `linkId`，转发请求 |
| 小程序 | 显示。不碰服务器密钥，也不直接请求中央机 |

原则：

1. oulin 数据库**不存**营业数据、店铺名单、老板账号名。
2. 权限只在中央机判断，每次请求都重新查。在 Ops 停用老板或取消某家店，下一次请求就生效。
3. 小程序和现有 `/chain` 用同一份统计代码，不写第二套口径。
4. 小程序不能运行 `/chain` 的网页代码，所以界面用小程序的写法重写；数据、口径、布局、颜色和文案沿用。

## 3. 绑定

### 3.1 流程

1. 老板用现有账号登录 `https://app.oulin.eu/chain`，打开「小程序绑定」，点「生成绑定码」。
2. 页面显示 8 位绑定码和倒计时。有效 10 分钟，只能用一次。再次生成时，旧码立即作废。
3. 老板打开欧邻小程序 → 我的 → 门店数据，输入绑定码。
4. oulin API 把码发给中央机。中央机核对后新建一条绑定，返回随机的 `linkId`。
5. oulin API 保存「当前用户 → `linkId`」，小程序直接显示数据。

餐厅的账号密码全程不进入小程序和 oulin。

### 3.2 规则

- 一个欧邻用户只能绑一个老板账号。要换，先解绑。
- 一个老板账号最多绑 5 个微信，方便合伙人或家人看。每个绑定看到的店相同。
- 绑定不过期，直到解绑或停用。
- 绑定码用去掉易混字符（0/O、1/I/L）的 31 个字符随机生成。数据库只存哈希，不存原文。

### 3.3 解绑和失效

| 情况 | 处理 |
|---|---|
| 老板在小程序解绑 | oulin 请中央机撤销，成功后删除本地 `linkId` |
| 老板在 `/chain` 解绑 | 中央机撤销。小程序下次请求收到 `link_not_found`，oulin 删除本地 `linkId`，页面回到绑定界面 |
| 手机丢失 | 在 `/chain` 解绑那一条 |
| Ops 停用老板 | 返回 `owner_disabled`。**不删除绑定**，恢复账号后自动可用 |
| Ops 重置老板密码 | 不影响绑定。怀疑泄露时，要在 `/chain` 另外解绑 |
| 欧邻账号注销 | 在 `deleteAccount` 的同一事务里删除 `linkId`（现在是软删除，不能靠外键级联）；事务后再请中央机撤销，失败不阻止注销 |
| 欧邻账号被封 | oulin API 查到用户不是 `ACTIVE` 就拒绝 |

### 3.4 欧邻账号合并

欧邻已有「网页账号绑定微信」和「小程序关联邮箱」，合并时会**删除其中一个用户**（`AccountMergeService`）。如果中央机按欧邻用户 ID 记绑定，合并后绑定就断了。所以中央机只认 `linkId`，不保存欧邻用户 ID。

合并时，在 `transferRecords` 的同一事务里处理：

- 只有被删的一方有绑定：转给保留的一方。
- 两方都有：保留目标账号的绑定，删除另一条。事务后请中央机撤销被删的那条，失败时它会留在 `/chain` 列表里，老板可手动解绑。

## 4. 数据库改动

### 4.1 本仓：一个新迁移

```sql
-- 绑定码：只存哈希，每个老板同时最多一个
create table public.chain_owner_link_codes (
  owner_user_id uuid primary key
    references public.chain_owner_accounts(user_id) on delete cascade,
  code_hash text not null unique,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

-- 绑定：id 就是 linkId
create table public.chain_owner_links (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null
    references public.chain_owner_accounts(user_id) on delete cascade,
  created_at timestamptz not null default now(),
  last_used_at timestamptz null,
  revoked_at timestamptz null
);
create index idx_chain_owner_links_owner
  on public.chain_owner_links (owner_user_id) where revoked_at is null;

-- 真正的同步时间，见 §6.3
alter table public.restaurant_installations
  add column last_chain_sync_at timestamptz null;
```

- 两张表都开启 RLS，不给 `anon` 和 `authenticated` 任何策略，只有服务端能读写。
- 兑换绑定码用一个数据库函数 `claim_chain_owner_link(p_code_hash)`，在一个事务里完成：删除未过期的码 → 检查老板未停用 → 锁住老板行并检查不到 5 条 → 新建绑定。这样同一个码并发提交也只会成功一次。检查不通过时整体回滚，码仍可用。
- 函数要 `REVOKE EXECUTE … FROM PUBLIC, anon, authenticated`，只授权 `service_role`。
- 同步更新 `docs/ai-schema.md`。迁移顺序：本地 Docker → 云端 → 中央机。云端和店机会有这些空表，但不会用到。

### 4.2 oulin：一个新模型

```prisma
model ChainOwnerLink {
  userId    String   @id @db.Uuid
  linkId    String   @unique @db.Uuid
  createdAt DateTime @default(now())

  user User @relation(fields: [userId], references: [id], onDelete: Cascade)
}
```

`User` 加对应的反向关系。不存店名、老板名和金额。

## 5. 接口

### 5.1 中央机：给 `/chain` 网页用（老板登录态）

| 接口 | 作用 |
|---|---|
| `POST /api/chain/link-codes` | 生成绑定码，返回 `{ code, expiresAt }` |
| `GET /api/chain/links` | 有效绑定列表：绑定时间、最近使用时间 |
| `DELETE /api/chain/links/[id]` | 解绑。只能解自己的 |

### 5.2 中央机：给 oulin API 用（服务器密钥）

| 接口 | 作用 |
|---|---|
| `POST /api/partner/chain-links` | `{ code }` → `{ linkId }` |
| `GET /api/partner/chain-links/[id]/summary` | 取概览数据，参数见 §6.1 |
| `DELETE /api/partner/chain-links/[id]` | 撤销。已撤销时也返回成功 |

- 验证：`Authorization: Bearer <CHAIN_PARTNER_SECRET>`，用固定时间比较。密钥至少 32 字节随机数。
- **没配密钥就返回 404**。同一份 web 代码也跑在云端和每台店机上，只有中央机配置密钥，其他地方等于没有这组接口。
- `/api/partner` 加进 `middleware-session-policy.ts` 的 `SESSION_BYPASS_PREFIXES`，由接口自己验证。
- 中央机入口日志已经删除 `Authorization`，密钥不会写进日志。

### 5.3 oulin API：给小程序用（微信登录态）

| 接口 | 作用 |
|---|---|
| `POST /api/v1/chain/link` | `{ code }`，绑定 |
| `GET /api/v1/chain/summary` | 概览，参数原样转给中央机。未绑定返回 `CHAIN_NOT_LINKED` |
| `DELETE /api/v1/chain/link` | 解绑 |

- 走现有 `JwtAuthGuard`，另外从数据库查用户是 `ACTIVE`。现有守卫只验证令牌，不查用户状态。
- `POST` 按用户限制为 10 分钟 10 次。绑定码约有 8.5 千亿种组合且 10 分钟过期，限流只是第二道防线。
- 请求中央机超时设为 8 秒。只有 `summary` 遇到网络错误时重试一次，绑定不重试。
- 新环境变量 `CHAIN_API_BASE`、`CHAIN_PARTNER_SECRET`。两个都没配表示功能关闭；只配一个则启动报错。

### 5.4 错误码

| 中央机返回 | oulin 返回 | 小程序文案 |
|---|---|---|
| `code_invalid`（错误、过期或已用，不区分） | `CHAIN_CODE_INVALID` | 绑定码无效或已过期，请重新生成 |
| —（oulin 先查本地，不请求中央机） | `CHAIN_ALREADY_LINKED` | 你已绑定一个老板账号，请先解绑 |
| `link_limit` | `CHAIN_LINK_LIMIT` | 该账号已绑定 5 个微信，请先解绑一个 |
| `owner_disabled` | `CHAIN_OWNER_DISABLED` | 老板账号已停用，请联系客服 |
| `range_invalid` | `CHAIN_RANGE_INVALID` | 日期范围不正确，最多选 92 天 |
| `link_not_found` | `CHAIN_NOT_LINKED`，并删除本地记录 | 显示绑定界面 |
| 超时、5xx、密钥错误 | `CHAIN_UNAVAILABLE` | 暂时取不到数据，请稍后再试 |

密钥错误要在 oulin 后台记错误日志，不能只当成普通超时。注意中央机没配密钥时返回的是普通 404，oulin 只有看到响应体里的 `link_not_found` 才能删除本地记录，**不能只凭 404 状态码删除**。

## 6. 概览数据

### 6.1 参数和返回格式

| 参数 | 取值 |
|---|---|
| `range` | `today`、`yesterday`、`7d`（默认，含今天）、`month`（本月 1 日到今天）、`custom` |
| `from`、`to` | 只在 `custom` 时使用，格式 `YYYY-MM-DD`，最多 92 天，不能晚于今天 |
| `storeId` | 不传表示全部门店 |

```json
{
  "generatedAt": "2026-12-26T14:05:00Z",
  "ownerName": "示例老板",
  "range": "7d",
  "from": "2026-12-20",
  "to": "2026-12-26",
  "storeId": "a1…",
  "totals": {
    "revenue": 12890.40, "dineInRevenue": 11020.40, "takeawayRevenue": 1870.00,
    "adults": 640, "children": 104, "tables": 250
  },
  "missingStoreCount": 0,
  "stores": [
    {
      "id": "a1…", "name": "示例店",
      "syncedAt": "2026-12-26T13:58:00Z", "stale": false,
      "revenue": 12890.40, "guests": 744, "tables": 250
    }
  ],
  "trend": [
    { "date": "2026-12-20", "revenue": 2010.00, "guests": 118, "tables": 40 }
  ]
}
```

- `totals` 是当前所选范围（全部或单店）的合计。桌均、人均、占比由小程序用它算，分母为 0 时显示 0，和 `/chain` 一致。
- `stores` 始终是名下全部店，按营业额从高到低，供切换和对比使用。
- `trend` 只在选单店时返回，按日期升序；看全部门店时为 `null`。
- `storeId` 不在名下（例如刚被 Ops 取消）时，按全部门店返回，且返回的 `storeId` 为 `null`，小程序跟着切回「全部门店」。

### 6.2 口径

- 全部来自 `analytics_daily_restaurant_stats`，字段和 `/chain` 相同：营业额 `revenue`，堂食 / 外卖 `dine_in_revenue` / `takeaway_revenue`，客流为 `adult_count` + `child_count`，桌数 `qualifying_session_count`。
- 今天的数字**只含已结账的桌**，范围包含今天时页面要写明。
- 快捷日期由中央机按**每家店自己的** `restaurants.timezone` 换算。现有 `/chain` 的「今天」固定用里斯本时间，亚速尔的店每天有 1 小时会算错日期；`/chain` 的快捷日期改用同一个换算函数，一起改正。返回的 `from` / `to` 只用于显示：选单店时按该店，全部门店时按里斯本。
- 某店在所选范围内没有任何记录时：范围开始之后同步过，返回 0；没有同步过，返回 `null`，页面显示「—」，不冒充 0。
- 合计只加有数的店，`null` 的店数写在 `missingStoreCount`，页面标「不含 N 家未同步的店」。
- 趋势图只画有记录的日期，平均线按有记录的天数算，和 `/chain` 一致。

### 6.3 数据截止时间

现有 `/chain` 的同步时间读的是 `last_checkin_at`，但**授权打卡和数据同步都会更新它**。同步坏了、打卡正常时，页面仍会显示「刚同步」。

改法：数据同步接口成功后写 `last_chain_sync_at`，`/chain` 和小程序都改读它。超过 30 分钟没同步即 `stale: true`，沿用 `/chain` 现在标黄的界限。

上线后，每家店首次同步前该值为空，按「尚未同步」显示，正常 15 分钟内恢复。

### 6.4 共用代码

从 `api/chain/dashboard/route.ts` 抽出这些函数，放到 `apps/web/src/lib/chain/`：

- `loadActiveChainOwner(ownerUserId)`、`loadChainOwnerStores(ownerUserId)`：老板状态；可看的店和同步时间。
- `resolveChainDateRange(range, timezone, now)`：快捷日期换算。
- `loadChainDailyStats(windows)`：每家店按自己的日期范围取每日统计。要分页取完：数据接口可能限制单次返回行数（Supabase 默认 1000 行），92 天乘以 11 家店就会超过，漏行会让合计偏小且没有报错。

现有看板和新概览都调用它们。概览不能直接转发现有看板接口：那个接口还会带上最多 500 张账单和 500 条异常记录。

## 7. 页面

### 7.1 小程序

- 「我的」页加一行「门店数据」，登录后所有人可见，副文案「餐饮商家查看经营数据」。不按人隐藏，审核员看到的和普通用户一样。
- 新增一个页面 `pages/chain/chain`，三种状态：
  - **未绑定**：一句说明、绑定码输入框、「绑定」按钮。
  - **已绑定**：从上到下为
    1. 筛选栏：门店切换、日期选择。门店超过 5 家时可搜索。
    2. 汇总卡片：营业额大字、堂食 / 外卖占比条、客流、桌数（含桌均）、人均。
    3. 看全部门店：各店营业对比，含排名、金额、占比条、客数、桌数和同步状态；点一家店进入单店。
    4. 看单店：每日营业额趋势图，点一根柱子显示当天的营业额、客数和桌数；有「返回全部汇总」。
    5. 底部「解绑」，需二次确认。
  - **取不到数据**：提示和「重试」。本次已显示的数字保留，并标明截止时间。
- 顶部栏用欧邻现有的 `app-nav`，日期用微信自带的选择器，这两处外观和 `/chain` 不同。
- 趋势图用普通 `view` 画柱子，不引入图表库。柱顶金额、平均线、日期刻度的规则照搬 `ChainDailyRevenueTrendChart`：10 天以内每根都标金额，更多时只标部分日期。
- 进入页面、切换筛选和下拉时请求数据，不做定时轮询。快速切换时只采用最后一次请求的结果。
- 金额不写进手机本地存储，退出登录后也不会残留。
- 请求走现有 `api()`，错误文案加进现有 `ERROR_COPY`。

### 7.2 `/chain` 网页

顶栏加「小程序」按钮，打开「小程序绑定」弹窗：生成绑定码、倒计时、复制，以及已绑定列表和解绑按钮。

### 7.3 Ops

不加新页面。停用老板和调整可看的店，继续用现有「连锁老板」页面。

## 8. 安全和隐私

- 密钥只在中央机 `.env` 和 oulin API 的生产环境变量里，不进 git，也不进小程序。更换时先换中央机再换 oulin，中间会短暂取不到数据。
- `linkId` 单独泄露没有用，必须同时有服务器密钥。
- 欧邻用户 ID、手机号、微信 openid 都不传给中央机。
- 两边日志不记录绑定码和返回的金额。
- 营业数据会经过 oulin 服务器和微信客户端。上线前要检查欧邻隐私政策和微信后台的隐私保护指引是否需要补充。

## 9. 实施顺序

| 步骤 | 内容 | 完成标准 |
|---|---|---|
| 1. 本仓（同时在微信后台查可选类目） | 迁移、共用代码、§5.1 和 §5.2 的 6 个接口、`/chain` 弹窗；Ops 的数据同步接口写 `last_chain_sync_at` | 本地验收通过，除 §6.2、§6.3 说明的两处修正外，`/chain` 原有数字不变 |
| 2. 中央机 | 升级 web 和 Ops、跑迁移、配密钥 | 用密钥能取到数据，不带密钥返回 401 |
| 3. oulin API | 模型、接口、账号合并和注销处理 | 本地接假的中央机跑通全部错误码 |
| 4. 小程序 | 入口、绑定页、汇总、筛选、门店对比、趋势图，先发体验版 | 一位真实老板用体验版看一周，数字和 `/chain` 一致 |
| 5. 提审 | 功能说明写明「餐饮商家查看自己门店的经营数据」，附测试绑定方式 | 审核通过后发布；被拒则按拒绝理由调整，步骤 1、2 的成果仍可用 |

提审用的测试老板只绑**演示店**，数据是假的，不能给审核员看真实客户。绑定码 10 分钟就过期，所以要提前把审核用的欧邻账号绑好；如果审核员只能用自己的微信，就需要另外设计一个只对演示店有效的长期码，这一点在提审前定。

oulin 仓库还要新增一条 ADR：ADR-041 规定小程序「只浏览」，这个功能不涉及发布，但属于新的能力，要写清楚边界；同时更新 `docs/web-miniprogram-parity.zh.md`（网页端暂不做，属于刻意不对齐）。

第二期：桌台账单、菜品排行、异常操作和各自的详情。每块单独一个分页接口，列表上滑加载更多，详情打开新页面。之后再考虑云店：由 oulin API 同时请求云端，或让云店也同步到中央机，到时另行设计。

## 10. 还没核实的事

1. **微信类目**：商家查看自己的数据没有合规问题，要确认的只是境外主体有没有对应的可选类目。2026-12-08 被拒是因为「发布」类目，和这个功能不同。没有查到明确规定，以微信后台可选项和提审结果为准。
2. **网络**：oulin API 部署在 Vercel，中央机在 Cloudflare Tunnel 后面。需要实测请求会不会被 Cloudflare 的防机器人规则拦截，以及耗时。
3. **店铺时区**：中央机里每家店的 `timezone` 是否填对，尤其是亚速尔的 Han Ponta Delgada。
4. **中央机版本**：线上中央机目前跑的是哪个版本，没有登录查看。

中央机是单台主机，关机或断网时小程序看不到数据，页面会提示稍后再试，不影响欧邻其他功能。

## 11. 验收场景

**绑定**
- 正确的码绑定成功；同一个码第二次使用失败；过期码失败；重新生成后旧码失败。
- 两个微信同时提交同一个码，只有一个成功。
- 第 6 个微信绑定被拒，且那个码还能在解绑一个后继续使用。
- 已绑定的用户再次绑定，提示先解绑，且不消耗绑定码。

**权限**
- 老板 A 看不到老板 B 的店；老板 A 不能解绑老板 B 的绑定。
- Ops 取消一家店后，下次刷新该店消失，合计同步减少。
- Ops 停用老板后看不到数据；恢复后不用重新绑定。
- 不带密钥、密钥错误时都取不到数据；没配密钥的云端和店机返回 404。

**数据**
- 同一时刻，小程序和 `/chain` 在今日、昨日、近 7 天、本月、自定义日期下，汇总、各店和趋势图的数字都一致。
- 切换单店后，汇总和趋势图都只含该店；返回全部后恢复。
- 自定义超过 92 天、结束早于开始、晚于今天，都给出提示，不返回数据。
- 每日统计超过 1000 行时，合计不少算。
- 连续快速切换门店和日期，最后显示的数字与筛选条件一致。
- 正在看的店被 Ops 取消后，刷新自动回到全部门店。
- 停掉一家店的数据同步、保留授权打卡，超过 30 分钟后显示过期；停到第二天，今日显示「—」而不是 0。
- 亚速尔店在里斯本 00:00–01:00 之间，仍按当地前一天统计。
- 名下没有店时显示空状态，不报错。

**账号和故障**
- 网页账号与小程序账号合并后，绑定仍有效；两边都有绑定时保留目标账号的。
- 欧邻账号注销后，用同一微信重新登录是未绑定状态。
- 中央机关机时，8 秒左右出现提示和重试，绑定记录没有被误删。
