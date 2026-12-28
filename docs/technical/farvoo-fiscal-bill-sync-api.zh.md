# Farvoo ↔ 发票程序：开票任务

**契约版本：** 第 2 版（`contract_version: 2`，2026-12-25）。第 1 版（整桌 / 分单草稿）已删除，发票程序收到会拒绝 `unsupported_contract`。
**方案与算法：** [`checkout-invoice-ticket-plan.zh.md`](./checkout-invoice-ticket-plan.zh.md)

一次收款 = 一份票据 = 最多一张发票。餐厅系统负责分单和算钱；发票程序只核对、算税、编号、签名、打印，金额对不上就拒绝，不改数。

## 1. 流程

```text
收款成功（同一个数据库事务里保存票据 checkout_invoice_tickets）
  → 店员点「打印发票」或自动开票：POST /api/restaurants/{slug}/bill-syncs { ticket_id, request_id, customer_nif, customer_name }
  → 服务器读出票据，写入 bill_sync_jobs（pending）
  → 发票程序经 Realtime 门铃 / 兜底拉取：GET /api/print-agent/pending-bill-syncs
  → 核对、开票或重打 → POST /api/print-agent/bill-syncs/{id}/ack
  → 收银端显示结果（不关台；关台只由最后一笔收款触发）
```

功能开关 `bill_sync_to_fiscal`（默认关闭）；权限 `mayFiscalBillQueue`；全店一台发票程序。

## 2. 员工接口

```http
POST /api/restaurants/{slug}/bill-syncs
{ "ticket_id": "<uuid>", "request_id": "<uuid>", "customer_nif": "", "customer_name": "" }

GET  /api/restaurants/{slug}/bill-syncs?ticket_id=<uuid>
```

- 浏览器不传金额、菜品、付款方式、证件类型；都来自票据。
- 服务器决定开票还是重打：该票据已有 `document_id` → 重打，否则开票。
- 一份票据同时只有一个未完成任务（数据库唯一索引），重复点击返回同一个任务。
- 收款时菜品没有编号或税率不挡收款；开票时按当前菜单补上，**只补空着的编号和税率，不改金额**；仍缺 → 409 `invoice_fields_missing`，`missing[]` 写明哪道菜缺什么。
- 没有票据的旧收款不能开发票，界面不显示按钮。

## 3. 载荷（`bill_sync_jobs.payload`）

金额是两位小数的字符串，数量最多四位小数，税率是百分数两位小数（`"13.00"`，不是 `"0.13"`）。

```json
{
  "contract_version": 2,
  "request_id": "8f3c1a2e-6b14-4d90-9c2a-1b7e0d4a9f21",
  "ticket_id": "11111111-1111-4111-8111-111111111111",
  "source_system": "farvoo",
  "source_sale_id": "<bill_splits.id>",
  "table_display_name": "018",
  "document_type": "FT",
  "customer_nif": "",
  "customer_name": "",
  "lines": [
    {
      "item_code": "006",
      "name": "Bacalhau",
      "vat_rate": "13.00",
      "qty": "1",
      "unit_price_gross": "50.00",
      "line_before_discount": "50.00",
      "discount_amount": "5.00",
      "line_gross": "45.00"
    }
  ],
  "gross_before_discount": "50.00",
  "discount_total": "5.00",
  "gross_total": "45.00",
  "table_session_ids": ["<本餐 table_sessions.id>", "<并进来的桌次 id>"],
  "payment_method": "MULTIBANCO",
  "payment_lines": [{ "method": "MULTIBANCO", "amount": "45.00" }]
}
```

`table_session_ids`：当前桌次在前，后面是并进来的全部桌次（多次并桌一层层找全），唯一取法 `loadMealSessionIds`。发票程序靠它把发票和这一餐的预结单关联起来。

重打只带前六个身份字段加 `reprint_document_id`。

必须成立（数据库和发票程序都会检查）：

- 每行：原价 − 优惠 = 实付。
- 各行合计 = 票据的原价、优惠、实付合计。
- 付款明细合计 = 实付；`MIXED` 至少两行。
- 实付大于 0。

`unit_price_gross` 是菜单价；分到的数量除不尽时，`qty × 单价` 可以和原价差几分，金额以 `line_before_discount` 为准。

`document_type`：现金且实付 ≤ €100 → `FS`，其余 → `FT`（见 [`../product/collect-payment-receipt-iva.zh.md`](../product/collect-payment-receipt-iva.zh.md)）。

## 4. 幂等

- 发票程序按 `ticket_id` 去重：同一票据再发，返回原来那张发票，不会开第二张。
- 发票程序离线：任务留在 `pending`，恢复后继续；已领取但 2 分钟没有回执的 `processing` 任务会重新下发。
- 失败后改正再开：新的 `request_id`、同一个 `ticket_id`。

## 5. 回执

```json
{ "status": "succeeded", "document_id": "…", "invoice_no": "FT 2026/12" }
{ "status": "failed", "error_code": "saft_text_invalid", "error_message": "…" }
```

发票程序的 `error_code`：`unsupported_contract`、`validation_failed`、`item_code_conflict`（同编号但名称或税率不同）、`invalid_vat_rate`、`empty_item_code`、`saft_text_invalid`（名称含税务文件不支持的文字，如只有中文名）、`persist_failed`、`clock_unverified`（主机日期或时间可能不对）、`clock_rollback`（已有日期更晚的单据）、`series_missing`（没有注册这种单据的系列）。收银端按代码显示店员语言的提示，未知代码显示通用提示。

## 6. 管道规则

- 鉴权复用打印的 `agentjwt`；Realtime 与 `print_jobs` 同一条连接，加订 `bill_sync_jobs`。
- 不另起第二套 Realtime 或轮询，不把开票任务放进 `print_jobs`，浏览器不直连发票程序。
- `pending` → `processing` → `succeeded` | `failed`；开票成功后才能回 `succeeded`。
- 退款、贷记单（NC）等只在发票程序本地办理。

## 7. 预结单（consulta de mesa，CM）

付款前给客人看的账单。开关 `consulta_via_fiscal`（默认关闭，须先开 `bill_sync_to_fiscal`）打开后，由发票程序编号、签名、打印；关闭时仍走 `print_jobs`。两条路只在 `enqueueReceiptPrint` 一处分开。

- 只有付款前的 `pre_bill` 变成 CM，且只有整桌一种。付款后的 `checkout_bill` / `split_payment` / `final` 一律拒绝：409 `unsigned_bill_disabled`；付款后只能打印发票。
- 内容按打印时的订单现算（`buildConsultaBill`），与票据共用折扣分摊和写行的算法，因此与随后整桌付款的发票逐行一致。已有人付款时仍显示整桌总额。
- 载荷同 §3，区别：`document_type` 为 `CM`；没有 `customer_nif`、`customer_name`、`payment_method`、`payment_lines`；`source_sale_id` = 当前桌次 id；`ticket_id` = `request_id`（每次请求一个新的，不指向票据，数据库列 `ticket_id` 为空）。
- 任务行用 `consulta_session_id` 标明是哪一餐。同一餐同时只有一个 `pending`：发票程序还没取走时再次请求，直接换成最新内容，只出一张。
- 自动打印（呼叫结账）：内容和上一张相同就不再打；店员手动打印每次都出纸。内容没变时重打原单、变了时开新单，由发票程序决定。
- `pending` 超过 10 分钟不再打印，标为失败 `consulta_expired`（发票程序来取任务时写入；它一直没来时，读取最近一次任务也按过期算，所以店员照样看得到）。发票任务永不过期。
- 菜品缺编号或税率：任务直接存为失败 `invoice_fields_missing`，不下发。
- 失败原因显示在桌台详情页（最近一次预结单失败时），唯一读取 `loadConsultaFailure`；页面经 Realtime 更新，不轮询。
