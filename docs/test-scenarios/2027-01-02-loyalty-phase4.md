# 本次改动业务场景测试报告 — 会员第 4 期（整数积分账本 + 自助换券）

- **日期**：2027-01-02
- **分支**：`feat/loyalty-phase4`
- **环境**：隔离端口 `http://127.0.0.1:3006`（`MESA_NEXT_DIST_DIR=.next-uat`）+ 本地 Docker Supabase（`127.0.0.1:54321` / `:54322`）
- **测试门店**：`lucky-tea-mulcs62n`（Washoku Sushi，临时打开 `customer_program_enabled = true`，测完已还原为 `false`）
- **测试账号**：店主 `luckytea@gmail.com` / `123456`

## 1. 静态检查与单元测试

| 检查项 | 结果 | 证据 |
|---|---|---|
| 本地数据库迁移 `20270105120000_loyalty_phase4.sql` | **PASS** | `npx supabase db push --local --include-all` 成功，并补充 `restaurant_roles` 的 `loyalty.correct` 授予 `owner` |
| TypeScript 类型检查（`@mesa/web`） | **PASS** | `npm run typecheck -w @mesa/web` exit 0，0 错误 |
| ESLint（`@mesa/web`） | **PASS** | `npm run lint -w @mesa/web` exit 0，本次改动文件 0 错误 0 警告 |
| 单元测试（`loyalty-rules` / `permissions` / `coupon-rules`） | **PASS** | `34/34` 通过 |

## 2. 数据库核心不变量验证（本地 Postgres `BEGIN ... ROLLBACK`）

| 业务不变量 | 状态 | 验证结果 |
|---|---|---|
| `per_amount` 向下取整 + 最低门槛 | 【已验证】 | 门槛 €10 时，€9.99 得 `0` 分；€24.99 按每 €5 得 2 分算得 `8` 分 |
| 同一笔收款重复入账幂等 | 【已验证】 | 对 `v_pay1` 重复调 `award_dine_in_loyalty_points`，余额保持 `10` 不翻倍 |
| `per_visit` 同桌同会员最多 1 次 | 【已验证】 | `v_m1` 在同一桌第 2 笔 `v_pay2` 得 `0` 分；同桌另一会员 `v_m2` 得 `5` 分 |
| 手动调分（必填备注 / 上限 / 防负 / 幂等） | 【已验证】 | 空备注拒收 `note_required`；超上限拒收 `over_points_limit`；扣成负数拒收 `insufficient_points`；重复 `request_id` 返回 `duplicate: true` |
| 兑换扣分、防连点、不足拦截 | 【已验证】 | 扣 `40` 分余额 `60 → 20`；重复 `request_id` 返回 `duplicate: true` 余额不变；余额不足拒收 `insufficient_points` |
| 兑换档位改价后作废券退分 | 【已验证】 | 档位从 `40` 改到 `99` 后作废原券，按原扣分数退回 `40` 分（余额回到 `60`） |
| 当天扫错会员更正 + `per_visit` 补计 | 【已验证】 | `v_pay1` 从 `m1` 改给 `m2`，`m1` 扣回 `10` 分并在本桌另一笔达标收款 `v_pay2` 自动补计 `5` 分；`m2` 入账 `5` 分；收款行 `customer_id` 更新为 `m2` |
| 客户列表 `earn_count_30d` 直接查流水 | 【已验证】 | `search_customers` 对 `Alice Loyalty` 返回 `earn_count_30d = 1` |

## 3. API 端到端验证（`http://127.0.0.1:3006`）

| 场景 | 请求 | 预期 | 实际结果 |
|---|---|---|---|
| 保存积分规则 | `PATCH /api/restaurants/lucky-tea-mulcs62n/loyalty` | 200 `{status:'done'}` | **PASS**（`enabled=true, per_amount, 2pts/€5, min€10`） |
| 新增兑换档位 | `POST /api/restaurants/lucky-tea-mulcs62n/loyalty/tiers` | 200 返回新 `id` | **PASS**（`50分换€5现金券`） |
| 手动调分空备注 | `POST .../customers/{id}/loyalty`（空白 note） | 400 `note_required` | **PASS** |
| 手动调分 +120 | `POST .../customers/{id}/loyalty` | 200 `balance=120, duplicate=false` | **PASS** |
| 手动调分重复提交 | 同 `request_id` | 200 `balance=120, duplicate=true` | **PASS** |
| 手动调分超扣 -121 | `POST .../customers/{id}/loyalty` | 409 `insufficient_points` | **PASS** |
| 客户列表含近 30 天攒分 | `GET .../customers?q=UAT积分` | 含 `earn_count_30d: 0` | **PASS** |
| 后台客户积分详情 | `GET .../customers/{id}/loyalty` | `balance=120`，含 `+120` 流水 | **PASS** |
| 会员未登录访问积分 | `GET .../customer/member/loyalty`（无 Cookie） | 401 | **PASS** |
| 会员积分兑换 50 分 | `POST .../customer/member/loyalty/redeem` | 200 `balance=80`，返回 `coupon_id` | **PASS**（`130 → 80`） |
| 会员重复兑换幂等 | 同 `request_id` | 200 `duplicate=true, balance=80` | **PASS** |
| 会员「我的优惠券」读取 | `GET .../customer/member/coupons` | 含新兑 €5 现金券（`usable`） | **PASS** |
| 员工后台作废兑换券 | `POST .../coupons/{id}/void` | 200，DB 余额退回 `130` | **PASS**（`80 → 130`） |

## 4. 真机浏览器 UI 点击验收

| 页面 / 场景 | 状态 | 实测结果 |
|---|---|---|
| 登录 `/auth/login`（`luckytea@gmail.com`） | **PASS** | 正常登录并跳转到后台 |
| 优惠券页「积分规则」标签页 | **PASS** | 展示：`启用积分=checked`、`攒分方式=按实收消费金额`、`每次/每档获得积分=2`、`每满多少欧元=5`、`最低门槛=10`；兑换档位 `50分换€5现金券`（`50 分 · €5.00 现金券 · 30d`）与 DB 一致 |
| 优惠券页「设置」标签页 | **PASS** | `手动调分单次上限 = 100` 与 DB 一致 |
| 客户列表 `/customers` | **PASS** | 表头含 `近 30 天攒分` 列；找到 `UAT积分测试会员`（`会员`、订座 `0`、外卖 `0`、近 30 天攒分 `0`）并成功点进详情页 |
| 客户 360 详情页积分面板 | **PASS** | 初始展示 `120 分`、`近 30 天攒分: 0`、流水 `+120 手动调整 · UAT初始积分`；点击「手动调积分」输入 `10` 与备注 `浏览器调分验证` 保存后，弹出 `积分已调整` 提示，余额实时刷新为 **`130 分`**，流水顶部新增 `+10 手动调整 · 浏览器调分验证`，永久操作日志记录 `手动调整积分 luckytea`；零控制台错误、零 HTTP 4xx/5xx |
| 会员卡页 `/lucky-tea-mulcs62n/member`（未登录态） | **PASS** | 返回 200，正常展示领卡/找回入口 |
| 会员卡页登录后浏览器点「兑换」 | **BLOCKED (skip)** | 客观阻塞：`mesa_customer_session_*` 为 `HttpOnly` Cookie，内置浏览器沙箱不支持注入 Cookie；且本地未启动 Ops 邮件中继（`:3001`）发送 6 位登录验证码。对应后端接口（读取、兑换、幂等、券列表、作废退分）已在上节全部实测通过 |

## 5. 数据清理与收尾

- 已删除本次 UAT 产生的全部临时数据：`customers`（1）、`customer_wallet_passes`（1）、`customer_sessions`（1）、`coupons`（1）、`customer_loyalty_ledger`（4）、`loyalty_reward_tiers`（1）、`loyalty_rules`（1）、`operation_logs`（5）。
- 已将 `lucky-tea-mulcs62n` 的 `customer_program_enabled` 恢复为 `false`。
- 已停止临时启动的 `3006` 端口开发服务。
