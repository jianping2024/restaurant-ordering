# Agent sole 索引（按域）

> 从 `AGENTS.md` Retrospectives 拆出。改某域产品代码前，**只读该域小节**；不要整篇灌进上下文。
> 新条目规则：同一 agent 错误被 Will 抓到**第二次**才追加一行到对应域；禁止把一次性失误堆进 `AGENTS.md` 正文。

导航：`AGENTS.md` → Checks / Retrospectives 指针；本文件是 sole 细则正文。

## 流程 / 门禁 / Git / 证据

### Commit without lint+typecheck

never — sole runner `scripts/agent-gates/gate.sh check` (policy in `scripts/agent-gates/README.md` + Checks above; production build paused on push — pack/on-prem still may build).

### Evidence, not fortune-telling

never present 多半/应该是/大概 as root cause; conclusions need checkable evidence (code/DB/log/repro); label gaps as 未证实 — see `.cursor/rules/evidence-based-conclusions.mdc`.

### 真机页面点击测试铁律（Will）

改动涉及的每个真实页面/组件，合并或宣称完成前必须在本地隔离端口（`.env.local.dev` `127.0.0.1:54321`）**真机登录、跑通完整页面并做非空数据验证**（亲手点击 + 核对 DB/API 与页面数值一致；演示页、空态点击、单测、HTTP 200/307 均不算）；缺账号或数据时可造临时本地数据测完即清，否则主动报 blocked，禁止跳过后宣称已测。

### Chrome / top-bar layout UAT

presence of copy or a CSS class is not enough — screenshot the bar and assert the new control shares the designed row/alignment with neighbors (e.g. same vertical mid as the account menu); stretched flex items with top-aligned text will look like a second row.

### Staff top-bar restaurant name

sole fit `fitStaffTopBarRestaurantName` + sole node `ProductTopBarRestaurantName` (drop words from the right, then ellipsis); never a parallel CSS `truncate` / second name calculator on the staff chrome brand.

### Staff top-bar zones

sole three zones `staffTopBarChrome` `brand` | `nav` | `trailing` — desktop nav fills brand→trailing (chips start after name); trailing flush right; never one `rightCluster` + `justify-end` that leaves a dead middle while chips hide in scroll.

### 顾头不顾腚

before “不用改 / 不用 push / 只重试某一步”, check the **whole producer→consumer path on what is actually running** (caller expectations vs deployed callee; local branch ahead of `origin`/prod = gap). Do not answer from one step’s happy path while the other side’s live contract is unverified.

### 顾头不顾腚 (protocol/deploy)

before “不用 push / 再签码即可”, verify the **full producer→consumer contract on what is actually deployed** (e.g. store build expects `leaseSecret` in claim JSON ⇒ `origin/main` + live Ops must already return it); local `main` ahead of `origin` is a deploy gap, not “recovery needs no Ops change.”

### Workspace root / 切分支

开发期切分支、进 worktree、合进 main **一律 shell**（`git checkout` / `worktree add|remove`）；**不要**为“切过去”调 `move_agent_to_root` / `move_agent_to_cloned_root`——二者会 `git fetch origin <对话先前分支>`，本地-only 分支必炸。主仓路径能 `checkout main` 就够；MCP root 挪不动就用绝对路径继续改，事后再报。

### 禁止 stash / restore / 带着 dirty 换分支搬旁路 WIP（Will）

每会话一任务分支/worktree；不得 `git stash` / `git restore` / 在脏主仓 `git checkout` 清掉或挪走其他分支或会话的未提交改动（含合进 main 收尾）；门禁须在目标 worktree 内跑 `gate.sh`（`cd`/`git -C`）；hook 看错树 → 停下来报，见 `.cursor/rules/feature-branch-before-code.mdc` + `scripts/agent-gates/README.md`。

### 合进 main 收尾

user-asked land/merge 后必须删本任务 feature worktree + 本地 feature 分支并更新本地 `main` tip（见 `git-local-merge-push.mdc`）；主仓有**旁路 dirty WIP** 时禁止 `git checkout main` / `git restore` / park-copy / stash 去强切——报停即过 done-gate；**禁止**为收尾调用 `move_agent_to_root` / `move_agent_to_cloned_root`（含“切回主仓”）——一律 shell；

### 测试端口冲突

`:3000` 只留给本地 `main`；功能分支 / worktree 测试即使 `:3000` 空闲也禁止占用，须 `3002+` + `MESA_UAT_BASE`；占用中的端口不要 kill（见 `.cursor/rules/dev-port-isolation.mdc`）。

### 同仓第二套 web

另起端口时必须 `MESA_NEXT_DIST_DIR=.next-uat`（或其它非默认 distDir）；禁止第二实例写默认 `apps/web/.next`（chunk 404 → 登录黑屏）；开票/其它仓不是同一 `.next`。

### Local web after human stop

never auto-restart `next`/`npm run dev` after Will kills a port or an aborted-shell notification — sole rule `.cursor/rules/local-dev-services.mdc`; restart only on explicit ask.

### 本地服务收尾

任务/UAT 期间可保留本线程 web 方便测；**合进 main 后必须停掉本线程起的 web/ops 监听端口**（Supabase 可留；禁止 kill 其他 session；禁止为清理而 `db reset`/删本地库）— 见 `.cursor/rules/local-dev-services.mdc`。

### 清冗余 before UAT (Will)

implement → 清冗余 → UAT → lint+typecheck → commit（build 留到 push）；sole gate `.cursor/rules/redundancy-cleanup-before-uat.mdc` — never start testing with confirmed dead/parallel/forward-only wrappers left “测完再清”.

### Best practice only (Will)

never lead analyze/plan with补丁/`hide-when-lying`/「小补丁 vs 最佳」并列；sole standing rule `.cursor/rules/best-practice-not-patches.mdc` — recommend one end-state that matches the real bill/UI truth.

### Accurate Chinese wording (Will)

hard gate `.cursor/rules/accurate-zh-wording.mdc` — no nonsense, no loose EN→ZH (e.g. never 「系统退回」 for missing `party_id`; write 有 id 用 id、没有用名字认票); chat/plan/JSONC comments same standard.

### 表单即时校验与顺序 (Will)

禁止把表单校验全部拖到点提交或把多个字段报错合并成一句：字段须在 `onBlur` 即时行内报错（触发后随 `onChange` 实时重验），提交时须加 `noValidate` 并严格按**表单从上到下顺序**逐项校验、聚焦第一个错误项；NIF 一律复用 `@/lib/pt-nif` 的 `validatePortugueseNif`。

### 门店时区 (sole zone)
唯一时区列 `restaurants.timezone`（仅 Europe/Lisbon|Atlantic/Madeira|Atlantic/Azores；SQL `restaurant_timezone(rid)`）；TS 一律显式传 `timeZone`（`zoned-time` 的 `calendarDateInTimezone`/`zonedDayStartUtcIso`/`zonedWallTimeToUtcIso`/`getZonedCalendarParts`，无默认参数），服务端只持 id 时用 `loadRestaurantTimeZone`，看板客户端用 `useDashboardStore().timeZone`。设置页单选 + 坐标建议 `suggestRestaurantTimeZoneFromGeo`。禁止 `'Europe/Lisbon'` 硬编码、`business_hours.timezone`、打印 `schedule.timezone` 存储副本（runtime-config 注入）或浏览器本地时间。例外：平台 license 日期仍按里斯本。

## 员工结账 / 收款 / 分单 UI

### Whole-table checkout amount

sole persist stamp is `normalizeCheckoutRequestPayload(..., { authoritativeWholeTableTotal })` from billable session total in `submitCheckoutRequestForTable`; guest/staff explicit whole_table body may use `buildWholeTableCheckoutPayload` (provisional ok) — never inline `{ name:'__whole_table__', amount:0 }` beside it, never trust client amount as persisted obligation.

### Staff floor「呼叫结账」/「关台结账」

sole toggle `quick_table_close` — off → `showCallCheckout` = `tables.checkout_close` ∧ open session; on → `showCheckoutClose` settled close (mutually exclusive with `bill_sync_to_fiscal`; guest call checkout unchanged); otherwise session closes on the last collect, or via 强制关台; sole `ensureStaffCheckoutEntryForTable` + `POST …/checkout/ensure-entry` + `loadActiveBillSplitForSession` (active split → reopen; none → mint whole_table); never `buildWholeTableCheckoutPayload` from `WaiterTableCallCheckoutControl` beside a preserved plan; fiscal tableId resolve reuses the same active-split loader.

### Staff took over checkout

sole marker `bill_splits.staff_checkout_requested_at` via `markBillSplitStaffCheckout` (ensure-entry + by-item collect held open; cleared by `resume_table_session_ordering`, or by by-item unlock once no called-unpaid ticket remains and nothing was collected; with a collection unlock calls `mark_bill_split_staff_checkout` so the table stays queued even if the marker was previously null). By-item 恢复点单 = `individual_checkout_apply(unlock)` deletes that unpaid ticket (persons + result + call row, dishes back to pool) and shifts later `session_collected_payments.person_index` in the same transaction — never leave an `unlocked` ticket for new unlocks; `individual_refresh_split_status` keeps `requested` while set — never re-derive queue membership from tickets alone (all-paid by-item with unallocated dishes otherwise vanishes from the queue while the table stays open).

### Checkout request error toast

sole `messageForCheckoutRequestError` (known codes → explicit copy; `callCheckoutFailed`/`actionFailed` fallback only) — never inline error switches in WaiterTableCallCheckout / StaffCheckoutSplitEditor / use-checkout-request-submit.

### Even draft roster

sole hydrate `resolveContinuationSplitShape` (null for `whole_table`) + sole pad `ensureSplitPersonNames` + sole size gate `splitDraftPersonCount` (min/default 2); never seed from `__whole_table__` sentinel; never parallel Math.max(2) beside that gate.

### Staff checkout by-item UI

sole `StaffByItemSplitWorkbench` (horizontal person rail: name+€amount from `calcByItemSplitResults`/`locateByItemSplitResult` + ✓ when locked; auto-scroll active; remount after partial pay: hydrate by-item from `persons` only after `lineSpecs` ready + mint next unpaid when current already locked; no due/progress beside chips — bill totals sole sticky `SettlementBar`; empty share = `staffByItemShareEmpty` + hide estimate/收款; no qty inputs on the staff right panel — mirrored `‹` return buttons + 44px trash); guest phone stays `ByItemSplitSection` — never embed guest cards in staff `split_edit`.

### Settle person progress

sole `CheckoutSettlePersonRail` ✓ when `settlementStatus==='settled'` (payment complete, not invoice).

### Checkout session footer

sole `CheckoutSessionActions` is path-back「取消」+「恢复点单」— never 关台/`CloseTableSessionAction` on checkout detail (floor/table detail owns close).

### Staff by-item collect

sole target `resolveByItemCollectTarget` (roster `result[]` index + live amount capped by bill pending); calc order via `personOrder` never localeCompare-sort for person_index; obligation floor `applyCollectedObligationFloors`; chip ✓ sole settled via `settledByItemPersonKeys`; pool-complete persist must amount-match (allowPartial only while pool open).

### Staff by-item collect obligation

sole `calcByItemSplitResults` (incomplete lines unit×qty) + `locateByItemSplitResult` for index/amount; never toast `staffByItemNeedName` for missing results; never parallel `staffByItemPersonEstimate` amount beside it.

### Staff by-item people

serial collect only — next unpaid chip minted after lock when pool remains; never a parallel「+添加人员」on `StaffByItemSplitWorkbench` (even `BillSplitPanel` has no add-person).

### Staff checkout detail

sole shell `/dashboard/checkout` list+detail → always `StaffCheckoutSplitEditor` (`BillSplitPanel` 结账方式 tabs); cancel sole `CheckoutPathChooserBackButton` → `waiterTableHref` (queue kept); no path_chooser/settle phase / WaiterBoardCheckoutSheet; mode freeze sole `isStaffCheckoutSplitModeFrozen` + `staffMayChangeCheckoutSplitMode` (even/by_item submitted locked; unpaid whole_table may switch); even min/default 1 via `splitDraftPersonCount`.

### Collect payment tender

sole enum `CASH|MULTIBANCO|MIXED` via `BILL_SYNC_PAYMENT_METHODS`/`parseBillSyncPaymentMethod` (no CARD/MBWAY/OTHER); sole tender UI `CheckoutPaymentTenderFields` in `CollectPaymentModal` (tender is fixed at collection; `PrintFiscalInvoiceModal` asks only NIF + name); sole normalize `resolveCollectPaymentTender` → `payment_lines`; sole `billSyncDocumentTypeForPayment` (CASH≤100→FS else FT); ledger `payment_method`+`payment_lines`; buffet headcount IVA sole `buffets.vat_rate` DEFAULT 13; cash drawer when CASH or MIXED cash>0 via `enqueueCashDrawerOpen` → Agent `KickCashDrawerOnLocalDefault` — never browser→Local open, never second ESC p in Mesa print-agent.

### Collect payment buyer name + auto fiscal

sole seed `collectPaymentInitialCustomerName` → `CollectPaymentModal.initialCustomerName`; sole auto-invoice gate `shouldAutoIssueFiscalAfterCollect` stamped as `CheckoutPrintAsk.autoIssueFiscal` (controller never re-derives); never leave parallel empty-name reset or always-ask dialog beside that.

### Checkout SettlementBar sticky

sole fill `brand-bg` (paper; no card ring on gold inset); `/dashboard/checkout` sole `checkoutSettlementBarStickyShellClass` (`belowStaffTopBar`); board sheet sole `checkoutSettlementBarSheetStickyShellClass` (`top-0` under sheet header); never bare `top-0` on the dashboard path.

### Checkout summary 待收

sole `buildCheckoutSettlementSummary.pending` / `customerBillCallAmount` = `outstandingAmount(payable|total, collected)`; never Σ person outstanding for bill-level pending (person「本次应收」stays `buildSplitSettlementRows`).

### Staff by-item share line meta

sole `staffByItemShareLineMetaParts` + `StaffByItemShareLineMeta` (always `qty × unit = amount` slots; ready → gold euro from share.amount; incomplete → muted `—` placeholder in the same slot, never fake `€0.00` / never mount-omit `=`); pool sole `StaffByItemPoolLineIdentity` (name row = label then adjacent unit price, not right-pinned; meta = remaining only — never `可分 … · €` on one line) — never reuse pool layout on share rows, never a second line-total beside share.amount.

### Staff by-item pool remaining

sole taken qty is `parseConsumerRows` (named only) inside `staffByItemPoolLines`/`addWhole`/`addHalf` — never count unnamed seed `qtyWhole=1` as allocated (that yields fake「菜品已分完」while progress/validate still incomplete); UAT must assert pool vs `byItemProgress` vs confirm gate agree.

### Staff by-item rail names

sole authoritative tickets `resolveStaffByItemRailPeople` + sync `syncStaffByItemRailPeople` (third arg `previousAuthoritative` drops unlock/server-departed tickets; seed/filter still `staffByItemLedgerPeople`/`staffByItemRailSeedPeople`; append-only via `appendStaffByItemRailPeople` only when overlap — never keep unlocked chips or early blank「客人 N」after hydrate; no mint while `awaitingRailHydrate`); sole edit/collect roster `resolveStaffByItemEditRoster`; rename lock = settled ∨ `lockedPersonNames` (collection history), not settled-only.

### Checkout resume mode gate

sole `isByItemPerTicketCheckoutPlan` (`by_item`); whole_table/even never stamp/attach `bill_split_ticket_calls` as per-ticket; session footer「恢复点单」omitted for by_item (`individual_session`) and even (`even_session`) via sole `omitsSessionResumeOrdering`; only whole_table may show session resume; staff by-item share-panel resume sole copy `checkout.resumeOrdering` / `resumeOrderingOperating` (same words as session resume; API still ticket unlock) — never a parallel unlockTicket label.

### Staff by-item unpaid hydrate

sole `billSplitDraftAuthorityKey` → `useByItemSplitState` wipe unpaid draft on authority/session change (same render already merges against `{}` — do not leave prior unpaid rows for append-only `mergeMissing`), then sole `pruneByItemDraftDroppedSeedTickets` (seen-seed keys stick after unlock so prune still fires when `setByItemAllocations` would otherwise append-keep deleted tickets) before `mergeMissingByItemDraftTickets` from unlocked persons seed (empty draft = full server unpaid reseed after guest re-call; same fingerprint keeps staff mid-edit); workbench remounts on that authority key + sync drops unlock leftovers; never one-shot seed by split id / fingerprint skip that drops unpaid tickets while a locked chip is present; never keep stale local unpaid over a newer server plan.

### Staff by-item delete/return

sole omit `byItemLineTicketOmitKey`+`recordStaffByItemShareOmit` via `mergeMissingByItemDraftTickets` omit set; trash and a return that empties the row (`StaffShareReturn.removed`) both record it — never resurrect trash from the same persons seed.

### Checkout queue progress

sole `formatCheckoutBillCollectionProgressLabel` + copy `checkout.billCollectionProgress`（已收 €collected / €payable from `buildCheckoutSettlementSummary`); never `checkoutPaymentProgress` / `N/N 人已收` / `paymentProgress` person-count beside it.

### Staff by-item unpaid plan persist

sole `mergeStaffByItemUnpaidDraftIntoLedger` (persons[i]↔result[i] same party key; paid amounts freeze; locked-unpaid amounts refresh from draftResults; order prefers existing result for person_index); staff「分单结果」+ persist draftResults sole `editRoster`/`byItemDisplayResults` — never zip allocation first-seen order with payment person_index; by-item draft calc sole `byItemPersonOrder`+`byItemPersonPartyIds` from ledger result via `persistByItemUnpaidPlan` for resume `beforeResume`/`onRegisterPersist` and collect after stamp — never `mergeCurrentByItemTicketForCollect` or resume without flush.

### Checkout discount display

sole money view `resolveCheckoutDiscountMoneyView` + labels `formatCheckoutDiscountLabel` / `formatCheckoutCollectDiscountDetail` / share `resolveCheckoutDiscountedShareDisplay`; SettlementBar + person chips + CollectPaymentModal all read that view — never a second discount € calculator beside `discountedObligationAmount`.

### Checkout split settlement obligation

sole dues `resolveCheckoutSeatDues` (SQL twin `checkout_seat_dues`): every payment stores `gross_amount` (menu price it covered, written only by the confirm RPCs); what is left of the discounted bill (`round(bill × rate) − collected`) is spread only over dishes no payment covers yet, unclaimed dishes hold their own share, a seat with nothing unpaid owes 0; sole rounding `allocateProportionalCents` (SQL twin `allocate_proportional_cents`, exact ties by cross-multiplication — change both together; `npm run test:checkout-parity` compares them and runs in `gate.sh check` when either side changes); a collection must equal the due exactly; settlement rows sole `buildSplitSettlementRows(rows, payments, discountRate, billTotalAmount)`; guest pages show menu price via `buildGuestSplitDisplayRows` — Host / `settledByItemPersonKeys` / `resolveByItemCollectTarget` / guest display / order-history; persist `result[].amount` stays pre-discount — never independent per-row `discountedObligationAmount` as multi-person settle truth, never compare discounted money with menu-price amounts to decide who has paid, never spread the whole bill over claimed seats only, never a second settled/partial calculator beside it.

### Checkout ticket money (dish lines per collection)

sole `lib/checkout-invoice-ticket`: `buildCheckoutSeatGrossLines` = one seat's dishes before discount (thermal split receipt + order history via `byItemPersonGrossLines`), `buildCheckoutInvoiceTicket` = those lines − earlier tickets, discount per line, every total equal to the amount collected or a named error; people matched by `party_id`, buffet adult/child are separate lines, `unit_price_gross` is always the menu price — never name matching, never amount ÷ qty, never adjust a total to fit. Plan: `docs/technical/checkout-invoice-ticket-plan.zh.md`.

### Checkout bill discount commit

sole decision `resolveCheckoutDiscountCommit` + hook `commitRate` + host `commitDiscountRate` wired as `onDiscountRateCommit` on IntegerInput onChange; never a parallel business onBlur that re-reads display draft after commit.

### Checkout take-away charge

sole line `buildTakeawayChargeItem` (`orders.items` kind `takeaway`, id `takeaway:<uuid>`, fixed `TAKEAWAY_LINE_NAME`, unit `price` + `qty` ≥1, item_status done) written only by `POST …/checkout/takeaway` body sole `lines:[{amount,qty}]` via `parseTakeawayLines` (`append_order_items` + append idempotency, `checkout.confirm_payment`); remove = same route `DELETE` → `decrementOrderItemWithAudit` / `applyOrderItemDecrement` **always voids whole takeaway charge** (even qty>1 — not peel-by-1; menu lines still peel) + `RowRemoveIconButton` large in `CheckoutTableItemsSection` + editor rows, no confirm; staff list instant drop sole `voidTakeawayChargeInOrders` (same decrement) then DELETE — fail restores; while `takeawayBusy` / `removingTakeawayLineId` sole `detailLocked` (blocks collect / resume / discount); entry sole `SettlementBar.onAddTakeaway` + `CheckoutTakeawayModal` on sole `RightPushPanel` `form` (continue-order = same panel `ordering`); paper qty+unit from same `OrderItem` via `buildPaperBillableSessionItems` / `buildReceiptLinesFromOrders`, fiscal via the invoice ticket; "is a menu dish" sole `isMenuCatalogItem` (kitchen / menu_items lookups / dish history / ranking / feedback); line IVA sole `vatPercentForOrderItem` + `loadOrderLineVatRates` (`restaurants.takeaway_vat_rate`); fiscal code `TAKEAWAY` (one product, many prices, never merged). Never a bill-level surcharge field, never per-line minted item codes, never parallel `amounts[]` without qty.

### Coupons on a bill

sole discount rule is `resolveCouponDiscounts` (`lib/coupons/bill-coupons.ts`; `priceBillCoupons` / `couponChoices` on top) for guest phone, till, ticket and pre-bill; amounts are never stored. Sole write is RPC `change_checkout_coupons` (staff `/checkout/coupons`; guest only inside the whole-table call). Leaving whole-table removes the coupons through that API first; `/checkout/request` only refuses. Money received = `totalCollectedAmount`; what is settled = `totalSettledAmount`; revenue = `sessionRevenue` (never includes coupons).

### Membership entry on other pages

sole entry link `MemberEntryLink`, sole in-page join card `MemberJoinCard` (opens in place, never a dialog); show only when `showsMemberEntry`.

## 顾客结账 / by-item / even

### Guest bill modes

chips `whole_table`|`by_item`|`even` (default `whole_table`, no custom) via `GUEST_SPLIT_MODE_ORDER` + `guest-bill-split-mode`; even sole `useGuestEvenSplit`; by-item sole `GuestClaimPanel` + `GuestClaimDishCard` over `useGuestClaim` / `guest-claim` (step ① name once, step ② per dish the portion buttons `+1|+1/2…+1/5` ARE the add action — no expand, no separate pick-size-then-plus step — with the line cut `fractionUnitOfLine` + stamped `unitDen`; − takes back the size last added; dish footer `我的 qty` + euro from sole `guestClaimLineAmounts` (same allocator as the pool, so dishes add up to the call amount to the cent — never `unit × qty` per dish); portion add chrome sole `GUEST_CLAIM_PORTION_CHIP_CLASS` (`buttonPressReliefSoftClass`) + minus sole `GUEST_CLAIM_PORTION_MINUS_CLASS` (`buttonPressReliefCompactClass`) in `guest-claim-portion-chip` — never flat `active:scale` / hand-copied shadow on the card; panel money me/others/unclaimed sole `guestClaimMoney` (unclaimed = table − mine − others; `剩下的 €X 都算我` = `claimAllRemaining`); euro preview before the name is typed runs on sole `guestClaimForDisplay` while the call payload (`buildMyTicket`) stays nameless-empty; others read-only with one status slot `已呼叫结账` → `已结清`); call sole `useGuestCallCheckout` (by_item → `submitIndividualCall`, whole/even → `submitCheckoutRequestForTable`); never multi-row name-combobox / `byItemEditor:'guest'` / any qty keyboard on guest cards.

### Guest bill call-checkout vs keyboard

sole yield rule is the CSS `[data-guest-bill-page]:has(<text field>:focus) [data-guest-call-checkout-dock] { display:none }` in `globals.css` (any text field on the guest bill page; claim name `enterKeyHint="done"` + Enter blurs) — iOS keyboard-dismiss (Safari ✓ bar / hide-keyboard icon) blurs only the window, not the field — sole fix is `GuestBillBottomDock`'s window-blur → bill text field `blur()` (else the next touch refocuses it, `:focus` returns and the dock hides before click); never visualViewport/innerHeight keyboard detection, never React hide state for the dock, never programmatic scroll on focus or before focus — the by-item CTA「填写名字」→ `askForClaimName` only calls plain `input.focus()` (same native iOS keyboard reveal as tapping the field; never `scrollIntoView` / `preventScroll`, which parked the field under the keyboard in 31461224) (the by-item dock shows sole summary + one CTA whose label is the next step claim→name→call, never a disabled `呼叫结账 — €0.00` while a name is missing) (fights the iOS keyboard: shake + ghost-painted fixed CTA; removed in 57030d1d, regressed in a4f99bd1).

### Guest bottom dock surface

sole `customerBottomDockSurfaceClass` (fixed bottom-0, opaque `bg-brand-card`, border-t, safe-area pad; no width) — menu footer = surface + `CUSTOMER_MENU_SHELL_WIDTH_CLASS`; guest bill sole `GuestBillBottomDock` (editing: call gold then outline「返回点单」; awaiting/settled: outline back only; no guest「恢复点单」/「刷新页面」) = surface + same shell width; never a floating `bottom-4 -translate-x-1/2` CTA over scrolling content; never nest the fixed dock under `mesa-menu-shell` / `container-type` (iOS WebKit traps `position:fixed` — width container stays on content host only). Menu footer euro sole `FooterAmount` always full `€X.XX` (never truncate); row priority icon → full amount → right CTA/success yields (`action` shrink + label truncate) — never ellipsis the total.

### By-item fraction unit (one cut per dish)

sole rule module `lib/by-item-fraction-unit` — a fractional share stores the unit it was picked in (`qty_unit_den` 2..5; `2/4` reads as `1/2`, so qty alone cannot say the cut); line cut = `fractionUnitOfLine` (explicit unit first, else inferred from dens; paid shares count); first writer to the server plan fixes it, later writers must follow (`fractionUnitConflict`, code `by_item_unit_mismatch`, 409 + `line_keys`). Checked only on lines the write touches: guest call = lines of my ticket (`validateIndividualCall`), staff write = `changedFractionLineKeys` in `submitCheckoutRequestForTable`; drafts (staff pool, guest phone) never occupy the cut. A staff draft may re-cut a dish the stored plan already cut (the first called guest's) **only on the collect write** (`allow_cut_change` → `submitCheckoutRequestForTable` `allowCutChange`); every other staff by-item write, incl. the 恢复点单 flush, keeps the stored cut (`fractionCutChangedLineKeys`, code `by_item_cut_change_at_collect`); after that collect the paid share fixes the cut. Staff pool `1/N`: free line → picker strip under the row (`fractionUnitChoices`), fixed line → direct `1/unit`; share rows mirror the pool buttons (`‹`, `returnMenuShareToPool`/`returnBuffetSeatToPool`) and have no qty/den inputs; never backfill a unit onto old shares (SQL rejects changed rows of other tickets), never a second den-lock helper or free-typed den.

### By-item ticket match/lock

sole key `splitPartyKey`/`splitResultTicketKey` (party_id first); ledger lock/floor via sole `ledgerPaymentTicketKey` (party_id first — never stale `person_index` when id set) into `allocationLockedTicketKeys`; claim floors compare menu price with `gross_amount`, never discounted money; SQL+TS `merge_by_item_split_result_with_ledger` must not name-collide distinct tickets; resume never treats `by_item` as `whole_table_paid` via row-count.

### By-item atomic ticket

sole id `mintSplitPartyId`/`splitPartyKey`; wire parse sole `parseOptionalPartyId`/`parseOptionalPartyIdFromRow` + `toWireSplitResult` (API/persist `party_id` only; camelCase `partyId` accepted on read then normalized) (optional `party_id` on wire); paid share money sole freeze via `frozenAmount`/`lockedAmount` in `allocateByItemShareAmounts`; settled chip cannot take pool adds; never name-only identity for new duplicate tickets.

### By-item obligation

sole `allocateByItemShareAmounts` (portion weights + cent remainder, paid shares keep their amount; never per-share `round(unit×qty)`); `calcByItemSplitResults` + staff share-row amounts both call it; collect = `resolveCheckoutSeatDues` only; paid shares are `paidLocked` rows (read-only, no merge) — new same dish = new row.

### By-item UI layers

staff sole committed=`extractByItemLockedAllocations` + draft via `mergeByItemCommittedAndDraft`/`useByItemSplitState`; submit wire still `buildSplitPersonsFromAllocations`; the guest phone never uses this dual-layer (see **Guest by-item claim**);

### by-item draft party ids

sole `normalizeByItemDraftPartyIds` (unpaid same-name coalesce then same-dish divergent-name split; guest+staff write/hydrate; never a second name-aggregate path).

### Custom (手填金额) split is removed

`SplitMode` is `whole_table|even|by_item`; no custom-amount editor and `parseSplitMode` rejects `custom` — do not reintroduce.

### Guest by-item called-checkout page

sole screen `BillCheckoutSubmittedScreen` (by_item only; whole_table/even keep total + split rows). Order: `guestCalledTicket` dish list of my unpaid ticket (euros from `guestClaimLineAmounts`, never unit×qty; hidden when mine is settled) → total = whole table via `buildCustomerTableSettlementSummary` (collected + called + unclaimed = table; zero called/unclaimed rows hidden) → split rows sole order `orderCustomerTableSplitRows` (mine unpaid → other unpaid → settled; newest `called_at` first per band) → feedback block (never merged with the dish list). Do not filter split rows to mine only, label my ticket amount as the total, or add a parallel dish-amount/sort/summary helper; time is `bill_split_ticket_calls.called_at` via `IndividualTicketInfo.called_at`. Closed table: the last collect closes the table in the same write, so the live read never has it — the page reads the closed session's final split/ledger/tickets once via `closed_session_id` (`loadCustomerBillContext` `closedSessionId`, `loadCustomerExistingSplit({includePaid})`; only this table's closed session, else empty) and recomputes; title `checkoutSettledHint` only when every ticket is settled, else `checkoutClosedUnpaidHint`. Never freeze the pre-close snapshot as the final truth, never mark everyone paid because the table closed. See `docs/guest-individual-checkout.zh.md` §15.

### Customer bill read-model

sole `useCustomerBillReadModel` + `syncCustomerBill` full (orders+split+ledger+session); never orders-only `live` half-shell or freeze `submitted`/payments from mount props. UI phase sole `resolveGuestBillSurfacePhase`; shared-plan awaiting sole `guestSharedPlanHoldsAwaiting` (whole/even requested|confirmed, or by-item `guestByItemPoolFullyCalled`) → same `BillCheckoutSubmittedScreen` for every phone; unlock that frees the pool returns to editing. Guest claim clamp sole `clampGuestClaimRows` (buffet + menu).

### By-item collect amount

sole `resolveByItemCollectTarget({ discountRate })` (discountedObligation − prior); open-modal and confirm both call it — never `discountedObligationAmount` again on that outstanding.

### By-item locked shares

continuation exact equality (`rationalsEqual` / buffet heads exact) + locked tickets must remain in incoming persons and result; never floor/`rationalGte` allow-increase on locked tickets.

### By-item merge missing paid

sole `mergeByItemSplitResultWithLedger` (TS+SQL + checkout queue `mergeBillSplitsFromRefresh`) keeps paid existing when incoming omits; unpaid missing may drop — never pad via `mergeSplitResultPaid` index max-length (resurrects unlocked tickets as €0 Resultado ghosts).

### By-item draft row gate

sole `validateByItemDraftRows` before parsed shares in `validateSplitDraft` (staff draft + submit); never enable call-checkout from parsed-only while rows still show `duplicate_names`.

### Bill-split local draft

sole persist `bill-split-local-draft` keyed by session; hydrate sole `resolveBillSplitDraftHydrateAction`+`billSplitDraftAuthorityKey` (authority change → reseed server; never keep stale whole-table draft after resume); by-item local apply sole `resolveByItemLocalDraftApplyAction` (`leave_reconcile`|`apply_local`; staff + server shares → leave, guest restorable + local draft → apply even after checkout→resume) — never `setByItemAllocations({})`; guest refresh restore sole `restoreGuestByItemLocalDraft` (local unpaid wins, server-locked overlay only, never whole-replace); persist gated by `billSplitLocalDraftOwnerKey`/`mayPersistBillSplitLocalDraft`; by-item working map resets on `draftOwnerKey` (guest+staff) — session change clears even/by_item memory (never write prior roster into the new session key).

### Checkout money lines (screen + paper + by-item pool)

sole `isBillableSessionRowOnPaper` / `buildPaperBillableSessionItems` (`billableLineAmount>0`) via `checkoutLinesFromOrders` + `buildByItemSplitOrderLines`; kitchen/floor「已点」/feedback stay on full `buildBillableSessionItems` — never a parallel `price===0` / `isByItemSplittable*` filter beside that gate.

## 顾客菜单 / 菜卡 / sushi round

sole 停止接单：`guest_order_stop_enabled` + `restaurants.guest_order_stop` + `resolveGuestOrderStop`（营业窗 + 关门后 grace；无 cron）；拦客人堂食加菜 `orders/append` / 寿司 submit·finalize；提示 sole `GuestOrderStopNoticeSheet`；编辑 sole `GuestOrderStopSettingsFields` in FeatureFlagsManager。

### 菜品按套餐取价

sole unit price `menuItemUnitPriceForChannel({ item, channel, buffetId, buffetPrices })` (takeaway 不看套餐配置；堂食 = 当前套餐配置价 else 原价；人数 0 仍按当前套餐 id 取价，不因归零改套餐); table-priced rows sole `menuItemWithChannelDisplayPrice` → brand `TablePriced<MenuItem>` — `resolveCustomerMenuCatalogView` / cart (`cartLineUnitPrice`, `upsertCartItemQty`, `upsertCartLineByConfig`) only accept priced rows; pages price the catalog once (`MenuOrderingController` / `SushiMenuPage`); server `resolveAppendCartItems` + `loadMenuItemForRoundLine` price by `currentTableBuffet(sessionOrders)`; sushi free = `isSushiRoundFreeMenuPrice(priced price)`. Config table sole `menu_item_buffet_prices` (map `loadMenuItemBuffetPriceMap`, catalog `menuItemBuffetPrices`), dish form sole `MenuItemBuffetPricesField` → `replace_menu_item_buffet_prices`. Never read `menu_items.price` / `menu.price !== 0` to decide a unit price or free.

### Guest geo fence browser position

sole `getBrowserPositionForGeoFence` (permission pre-check + stop immediately on `PERMISSION_DENIED`; settings anchor prefers high accuracy, guest checks coarse-within-fence first then high-accuracy refinement) for settings anchor + `resolveCustomerGeoForOrder`; default `order_radius_meters` 500; guest menu browse is unblocked (gate runs at order/round send via sole `CustomerGeoPromptModal`, `takeaway` channel exempt, silent warm-up only when `permissions === 'granted'`); dynamic guest HTML navigations (`/{slug}/menu`, `/{slug}/bill`, `/{slug}/reserve`) use `networkFirst` in `shell-sw.ts` (sole regex `DYNAMIC_CUSTOMER_NAV_PATH_REGEX_SOURCE` — a new live guest route goes there, never cache-then-network). Never a parallel guest-only `PositionOptions` beside `getBrowserPositionForGeoFence`.

### Menu dish list row

identity separate from actions (mobile stack / desktop identity-left + compact action cluster right); sole on-screen title `formatMenuCatalogItemLabel`; one cluster for unavailable badge (when off) + € + thin toggle + text edit/delete (`items-center` `gap-3`, extra `mr-1.5` after toggle so switch≠edit cramped) — never 已下架 on the name row / `items-baseline` vs €, never `justify-between` price∥controls desert, never switch jammed on 编辑, never name∥price/toggle on one band, never list `⋯` overflow, never PT·EN·ZH one-line title.

### On-screen dish name

sole picker `resolveMenuItemLocalizedName` (UI lang + snapshot trilingual); print stays `menuLocalizedName` + `print_locale`. Do not add `item.name || item.name_pt` beside it.

### Guest catalog card layout

sole `MenuItemCard` + `menu-item-card-layout` (`MENU_ITEM_CARD_SHELL_CLASS` = `mesa-menu-item-card`; pad/radius/thumb via CSS `--mesa-menu-card-thumb` — narrow **88** / ≥40rem host **112**, matching p-3/rounded-xl → p-4/rounded-2xl; no shell `overflow-hidden`; body sole `MENU_ITEM_CARD_BODY_CLASS` = **min-h** thumb (never fixed `h` lock — grows when name+flavor+foot exceed thumb so + stays inside pad); list cols sole `CUSTOMER_MENU_ITEM_LIST_HOST_CLASS` + `CUSTOMER_MENU_ITEM_LIST_CLASS` via container 1/≥40rem:2/≥62rem:3 — not viewport `xl:`; name≤2 / flavor≤1 when hints on incl. empty reserve / foot sole `MENU_ITEM_CARD_PRICE_CLASS` (truncate) + `MENU_ITEM_CARD_ACTION_SLOT_CLASS` (shrink-0); list qty sole one 36px gold circle `MENU_ITEM_CARD_GOLD_ACTION_CLASS` (`+` at 0, qty number after) → tap opens `MENU_ITEM_CARD_QTY_PILL_CLASS` −/n/+ over the whole price row (gold + stays put; idle/outside/0 collapses) so price is visible at rest — never `CartQtyStepper` on the list card; **no list description**); gold text `MenuItemFlavorChips` only — never a parallel card chrome, never list desc slot, never fixed empty 6.75rem action column for bare `+`.

### Menu dish time slot

sole column `menu_items.time_slot_id` (null = all day; composite FK to `buffet_time_slots`, slot delete → all day); sole rule `resolveMenuTimeSlotId` (nearest slot to the moment, restaurant `timezone` + weekday, same ladder as `resolve_buffet_prices` — never cut a dish at the slot's `end_time`) fixed per table by session `opened_at` via `resolveSessionMenuTimeSlotId` (no session → now); guest view filter sole `resolveCustomerMenuCatalogView({ menuTimeSlotId, orderingChannel })` (hides recommended + categories with no dishes left after channel/slot filters); write gate sole `menuItemsServedInSession` in `resolveAppendCartItems` + round lines (`menu_item_off_time_slot`). Dish form = single-select chips 全天 + slots. Do not add a per-session slot column, a grace-minutes setting, or a second filter beside the catalog view.

### Guest storefront band

sole mount `CustomerMenuStorefrontScroll` + `CustomerStorefrontBand` via `customerStorefrontShouldShow`/`buildCustomerStorefrontBandModel` (`cover_url`/`logo_url`/`business_hours`/`storefront_intro` + address/phone/geo); empty cover uses placeholder sole `resolveStorefrontCoverUrl` → `/storefront/default-cover.jpg`; classic+sushi guest page only (not staff-assisted/embedded/bill); page scroll sole `scrollMode="page"` on `CustomerMenuCategoryNav`; hours sole `restaurant-business-hours` (restaurant `timezone`, never print `schedule`); intro sole `restaurant-storefront-intro`; image compress sole `compressStorefrontImageFile` + `POST /api/restaurant/storefront-image` (`setRestaurantStorefrontImage`); settings sole `RestaurantStorefrontSettingsSection` in `SettingsForm` + `PATCH …/settings` hours/intro. Do not reuse print-agent schedule as guest hours, or put the band inside the right pane only.

### Customer chrome + submit feedback

language+theme sole `AppearanceChromeGroup` capsule (`appearanceChromeGroupClass`, segments `appearanceChromeButtonClass('segment')`, SVG `appearance-icons`) — never two loose 44px ghost buttons with a gap; footer icons sole `FooterIconSlot` (44 box, badge `right-0 top-0` inside — never negative offset under the summary `overflow-hidden`); guest submit success sole `useCustomerMenuSubmitFeedback` → footer ✓ pill + bag pop (no success toast on the menu page); `ToastContainer` centered at `--mesa-toast-bottom` (lifted by `[data-mesa-bottom-dock]`).

### Guest catalog card depth

sole CSS on `.mesa-menu-item-card` (lit top sheen + layered shadow, per-theme `--mesa-menu-card-hl/shade`; thumb has no inset hairline/`::after` well; list/rail wells use `clip-path` round + white `mesa-dish-motion-video` so Safari scroll does not fringe motion mp4 black); press-sink skips `.mesa-menu-item-card-action`; mouse hover lift + tilt via sole `menuItemCardTiltFromPointer` → `--mesa-menu-card-tilt-x/y` (no React state); reduced-motion off. Gold `+` / qty pill keep their own look — never add depth chrome to the action.

### 客人菜单按套餐收窄

sole 判定 `narrowMenuItemsToTableBuffet`（`instore-takeaway.ts`，与取价共用 `menuItemBuffetConfiguredPrice`；入参只收已过渠道+时段的菜：有 ≥1 道已上架菜配了本桌套餐价（含 0 元）→ 只留配价菜，否则全显；外卖/无套餐不收窄）；sole 挂载 `resolveCustomerMenuCatalogView` `tableBuffet`（渠道+时段之后、寿司 `dietaryPrefs` 之前，列表/推荐/分类/搜索跟 `servedItems`）；购物车 sole `repriceCartLines(…, view.buffetHiddenItemIds)` 移除被藏的菜；配料仍用全量菜品。仅客人 QR（经典+寿司）：员工代点 `staffAssisted: true`、店面预览 `tableBuffet: null` 不收窄；服务端不门禁（提交照常按价）。不要在页面另写 filter、不要在开台存收窄标记。

### Guest menu catalog categories

sole `resolveCustomerMenuCatalogView` — nav shows a category only when it still has ≥1 dish in `servedItems` after channel + time-slot filters; never keep empty shells or a second UI hide for takeaway-only.

### Staff menu dish search locate

sole `CustomerMenuDishSearch` + `matchGuestMenuDishSearch` / `buildGuestMenuDishSearchCandidates` + `useGuestMenuDishLocate` on staff-assisted `MenuOrderingController` only when `staff_menu_dish_search_enabled` (ordering module, default off; FeatureFlagsManager); guest QR / sushi guest page never mounts it; `Input` clearable only — never a parallel SearchInput or dashboard `DASHBOARD_COMPACT_SEARCH_CLASS`; locate = switch top + sub「全部」+ `scrollIntoView` + brief `mesa-menu-item-card-locate-hit` — never a second filtered-catalog list replacing category browse.

### Guest menu catalog freshness

sole durable signal `restaurants.menu_catalog_version` + client `ensureCustomerMenuCatalog` (knownVersion); SSR seeds version via `loadCustomerMenuCatalogForDisplay`; MenuPage always entry/attention reconcile (never disable the hook because SSR seed exists); live doorbell sole `menu_catalog_signals` via `CustomerMenuCatalogRealtime` (`restaurant_id` filter; upsert on invalidate — never CDC full `restaurants`, never poll, never `menu_items` CDC) → same ensure. Server cache key includes the version so a bump cannot serve a stale body.

### Customer recommended merchandising

sole `CustomerRecommendedRail` via `catalogLeading` (recommended → sticky sub chips → list); 4:3 + catalog label + price (+ photo-corner `VegetarianMark` thumb), tap opens detail; poster motion sole `.mesa-recommended-poster` (hover lift + press sink + focus-visible; **no** pointer tilt); do not keep a strip sentinel `recommended` or overlay the list gold action (`MenuItemCardAction`) / reuse `MenuItemCard` / `.mesa-menu-item-card` on the rail.

### Recommended add POST

sole `{ menu_item_ids }`; do not keep a parallel `menu_item_id` add body.

### Staff catalog list thumb

sole `MenuItemListThumb` (40×40 photo else emoji); do not inline a second 40×40 `Image` in MenuManager / recommended picker.

### Menu item allergens

sole `menu_items.allergen_codes` + `normalizeAllergenCodes` / `ALLERGENS` in `lib/allergens.ts` (EU 14); do not store contains-allergens on `note_preset_keys` or invent a parallel shellfish code.

### Menu item flavor hints

sole `menu_items.flavor_codes` + `lib/flavors.ts` + guest `MenuItemFlavorChips`; gate `menu_flavor_hints_enabled` (default off, module `flavor`); pick cap sole `FLAVOR_CODES_MAX_SELECTED` (3) via `normalizeFlavorCodes`/`toggleFlavorCodeInDraft`/`flavorDraftPickBlocked` — never a parallel max or truncate-compat beside it; list under name / detail hero bottom-left text gold chips only; no spice_none, no chili count, no print; do not mix with note presets or allergens.

### Menu dish motion video

sole columns `menu_items.video_url` (960×720 detail) + `rail_video_url` (480×360 rail) + `video_effect` (set/cleared together; DB CHECK); sole catalog `lib/menu-dish-video.ts` (effects, encode tiers, ≤ `DISH_VIDEO_MAX_BYTES` = photo 1MB, object path, device gate) + browser encoder `menu-dish-video-encode.ts` (WebCodecs + `mp4-muxer`, periodic loop, tier ladder) — no server encode, no AI; sole Cache-Control `MENU_MEDIA_CACHE_MAX_AGE_SECONDS` (three years, every media object via the sole storage adapter: photo/list thumb/video/storefront — keys are unique per upload); sole write `setMenuItemImage` (photo + video one request; any photo change clears videos unless new ones come with it; delete row → `removeMenuItemStorageObjects`); sole gate `resolveDishVideoAccess` = Pro `menu_dish_video` × manage cap / × `menu_dish_video_enabled` (`guestVisible`) and list add-on `guestListVisible` = guestVisible × `menu_dish_list_video` grant × `menu_dish_list_video_enabled` (list reuses `rail_video_url` via `MenuItemCard` + `DishMotionVideo` layer rail; catalog field `guestListMotionEnabled`); guest `MenuPage` + staff continue-order drawer share sole `customerMenuCatalogOrderingFields` (never hand-pick list-motion / choice on one surface only); never `platform_pro_settings.premium_keys`; guest catalog strips video fields in sole `loadCustomerMenuCatalogForDisplay` (`customer-menu-catalog-display.ts`); guest playback sole `DishMotionVideo` (children = still; rail/list = `rail_video_url`, detail = `video_url`; video face sole `mesa-dish-motion-video` + well `bg-white` so 4:3→square letterbox is not Safari-black; list/rail wells clip via `clip-path` round — never rely on overflow-only clip for motion or scroll paints a black fringe) + sole exclusivity `dishMotionCoversStill` (motion ready → still hidden; one visible media in the well — list + rail + detail) + sole policy `dishMotionVideoShouldPlay` (on screen + tab visible; rail yields while detail open — never a global concurrent cap) + sole element src sync `applyDishMotionVideoElementSrc` (catalog URL change must replace stale mp4; never keep first-mounted src); dish form sole `MenuItemPhotoField` (photo + free quality/sharpen `menu-image-quality.ts` + effect chips via sole `DISH_VIDEO_EFFECT_MESSAGE_KEYS`; open edit does not auto-encode — only pick photo / choose effect; no stored effect → chip `none`); batch sole `DishVideoBatchModal` (toolbar open; candidates = current `visibleItems` ∩ `menuItemEligibleForDishVideoBatch` — has photo, no video; one shared effect; confirm sole `Modal` `footer` + `ModalConfirmActions` — never nest confirm in scroll body or a second list `max-h`); batch progress sole toolbar chip (Spinner + `dishVideoBatchRunning` via `splitDishVideoBatchRunningTemplate` fixed digit slots + thin meter — never `Button` `loading` that hides the count); list motion label sole `menuItemDishVideoListEffectLabelKey` → effect name on thumb ▶ a11y + one muted meta chip after 出品档口 (else after 类型; never name-row; never gold vs price; never generic “has video”); Pro tag sole `ProFeatureBadge`. Do not add a parallel video upload route, a per-surface play/IO hook, keep still+motion both visible in the well, or a second effect-label map beside `DISH_VIDEO_EFFECT_MESSAGE_KEYS`.

### Customer menu SSR / Element type undefined

`MenuPage` 图里的 client 模块禁止 value-import `@supabase/supabase-js`（`serverComponentsExternalPackages` 会让 webpack 标成 async → `MenuPage` client ref `async:true` → RSC 报 `Element type is invalid` / got undefined，客户端再恢复）；只 `import type` + 订阅状态字面量。

### Selectable chips

sole chrome `mesaSelectionChipStrongClass`/`mesaSelectionChipSoftClass` + `mesaSelectionChipShellClass` (strong = block switch; soft = in-group pick with gold border); never hand-roll `bg-brand-gold/20` without border as selected.

### Menu note presets

sole dictionary is `menu_note_preset_groups` + `menu_note_presets` (seed via SQL `seed_default_menu_note_presets`); dish sole link `note_preset_group_ids` (groups only); guest chips via catalog + `toggleCartNotePresetSelection` / `composeCartLineNote` (one pick per group) — never hardcode `NOTE_PRESETS` / `note-presets.ts`, never dish-level preset-id checkboxes beside group ids.

### Dish order config (口味分组 + 加料)

sole dictionary `menu_choice_groups`/`menu_choice_options` + dish `choice_bindings` / `topping_binding` (`docs/product/menu-choice-topping.zh.md`; 人对人叫加料，库/代码仍 `topping_*`); delete group sole gate = no dish binds `group_id` (`choice_group_in_use`); unbound → delete options then group (never block on option rows alone); dashboard bind = **groups only** via `MenuItemOrderConfigFields` + `choiceBindingsForDishForm` (empty `option_ids` = whole group; never expand/check options on the dish form); gate list→detail via sole `dishNeedsOrderConfig` on **both** `MenuOrderingController` and `SushiMenuPage` (sushi must open detail + draft confirm — never silent list `+`); draft choice/topping warn sole `configuredDishDraftWarn` (never duplicate warn strings beside it); cart merge sole `cartConfigIdentityKey`/`cartLineIdentityKey` + `lineId`; append expand sole `appendCartLinesFromCart` (choice labels in main note + topping lines); cart read-only config sole `CustomerCartLineConfigSummary` (never editable `CustomerDishOrderConfigFields` in cart); guest detail add-on labels sole `MENU_PAGE_MESSAGES.itemDetailRelatedDishes*` (never inline 关联菜品/Related dishes beside it); guest「已点」note sole `CustomerSubmittedOrderLine.note`; waiter「已点」display merge sole `waiterOrderedDisplayMergeKey` (dish+price/limited + same note; money still `buildBillableSessionItems` ignores notes) + `WaiterOrderLine.note`. Never reuse `flavor_codes` or note presets as order-time options; add-ons = one category then item subset (empty `item_ids` = all in category); subset UI = selected chips only + Add picker (never dump whole category). No `/demo/dish-options` parallel surface.

### Sushi roundReview cart badge

sole `round.ownReviewQty` → footer `roundOwnQty` (本机本轮份数, `CustomerRoundTrayIcon` badge — never the cart glyph);整桌 `tableReviewQty` only drives footer phase (`roundTableQty`) + send guidance + round review — never the badge.

### Sushi send guidance

sole state `resolveSushiSendGuidance` (table round only, never cart) via one `useSushiSendGuidance` per page → `SushiSendGuidanceStrip` (footer `guidance` slot, height `--mesa-bottom-dock-extra`) + 核单 `SushiSendGuidanceNotice`; copy `formatSushiSendGuidanceMessage`; sticky slot is round limit only (`formatSushiStickyRoundLimit`) — never countdown/cooldown there again; footer CTA `去送厨 · N` only opens 核单 (send stays sole in 核单); cart submit label sole `resolveSushiCartSubmitLabel`; paid rows in 核单 sole `buildRoundPaidSentLines` (read-only); auto-open 核单 sole `shouldAutoOpenRoundReview` (submit / enter / visibility — never a second remind modal).

### Sushi free card qty

sole `sushiFreeItemDisplayQty` (cart draft only; never ownRoundQty on cards); round lines edited only in 核单 via `CartQtyStepper` + `setOwnRoundLineQty`; line identity `(item, guest, note)`; cart 下单 uses qtyMode add.

### 已点 badge

sole `countSubmittedDishPortions` (Σ dish qty, no buffet_base/voided) — never `items.length`.

### Sushi round guest free-qty preview

sole UI gates `previewGuestRoundCartDraftGates` (菜卡/详情/购物车加份 + 下单前) + `previewGuestRoundLineSetGates` (核单 set); each runs round-cap then meal (cap helpers + `previewGuestRound*MealGate`; same `checkSushiLimitForCartLine` as append); never parallel used+delta or meal-only beside those for those paths; write authority still RPC upsert/delete + `resolveRoundLineMealLimitApply`.

### Guest menu shell width

sole `CUSTOMER_MENU_SHELL_WIDTH_CLASS` = `w-full max-w-[68rem]` (page root / menu footer / bill dock / bottom sheets via `CustomerMenuBottomSheet` / storefront hours sheet) — never a parallel `max-w-mobile` + `lg:max-w-[68rem]` pair or bare `max-w-mobile` on those surfaces; dish detail panel stays full-bleed below `lg` / `max-w-lg` dialog at `lg+` (not the menu shell).

### Guest menu edge floats (peer float)

sole content host `customerMenuContentHostClass` = also sole `mesa-menu-shell` width container (rail 76→112; under header + guests/sushi sticky + gate); peer rail `customerMenuPeerFloatRailClass` `absolute inset-x-0 top-0` inside that host (left-inset `CUSTOMER_MENU_CATEGORY_RAIL_DODGE_PL_CLASS`); never viewport-fixed rem tops (`3.75rem` / safe-area stacks) or a second host/rail; never put `mesa-menu-shell` on the dual-pane page root that wraps the fixed bottom dock.

### Guest restaurant notice

sole entry `CustomerGuestOrderingNotice` = megaphone capsule (`appearanceChromeGroupClass` + segment button, gold unread dot) via `CustomerOrderingHeader` `notice` left of `AppearanceChromeGroup` (classic + sushi guest only); never an edge tab floating over the dish list (it covered the gold `+`).

### Menu vegetarian mark

sole `VegetarianMark` + `VegetarianLeafIcon` (status-success tokens): list card + recommended poster = `thumb` leaf disc `.mesa-veg-mark-thumb` at the photo top-left (word via sole `formatMenuItemOpenDetailAria`); guest detail + kitchen detail = `label` pill; sushi 素食 filter chip shows the same leaf as legend. Never a word pill in the name / flavor / price bands (drifts with name length, clips, steals name width per language), never `emerald-800` hand-rolled copies.

### Guest menu peer float

sole `CustomerMenuPeerFloats` + `customerMenuPeerFloatRailClass` (classic + sushi; chronological flex-col older-above; sushi = free round peers + paid appends; classic = order appends only with `includeZeroPriceOrderLines`) + sole dismiss `schedulePeerFloatDismiss` (`PEER_FLOAT_HOLD_MS` 10s then `customerMenuPeerFloatBubbleClass` CSS opacity fade `PEER_FLOAT_FADE_MS`/duration-300) + sole baseline `sushi-peer-float-baseline` with per-source catchup (`roundSnapshotReady` / `ordersSnapshotReady`) and paid `added_at` > baseline (merge history absorb; session+table reset); never one shared OR catchup across feeds, never viewport-only `left-*`, never content-`px-4` as the side edge, never a second float rail or bottom-left twin, never a parallel fade timer beside that schedule; sole guest dish thumb is `PeerFloatDishThumb` + `resolvePeerFloatThumb` (catalog photo else dish emoji) for peer floats, 已点, and cart; peer label `formatPeerFloatLabel` (name×qty); 已点 sole `buildCustomerSubmittedDisplayOrders` — name via `resolveMenuItemLocalizedName`, qty `formatOrderItemQuantityLabel`, unitPrice from `OrderItem.price` only when not `buffet_base` (buffet line total never shown as unit); cart name stays `formatLocalizedMenuItemLabel` — never `formatOrderItemListLabel` / leading emoji beside that thumb / never glue qty into 已点 `label`.

### Table headcount chrome

sole `formatCustomerMenuTableGuestsLabel` + `MENU_PAGE_MESSAGES.tableGuestsCap` + `CustomerMenuTableGuestsLabel`/`CustomerMenuTableGuestsChrome` (count via `sessionGuestCountForLimits` / `live_guest_count`); never parallel `stickyGuestsCap` or a second「本桌 N 人」string.

### Customer menu category chrome

sole top-category key = `.mesa-category-key` (+`-active` gold face, `-badge` red cart qty) in globals (dark :root + `[data-theme='light']` face/edge/lip vars; box-shadow lip, `:active` sinks 3px); qty sole `customerMenuNavTopCategories(view, label, cart)` via `view.topCategoryIdByItemId`; storefront preview mounts the same `CustomerMenuCategoryNav` — never a second rail button copy or the old 3px gold side bar.
sole `CustomerMenuCategoryNav` dual-pane (`customerMenuDualPaneRootClass` + nav shell `customerMenuCategoryNavShellClass`=`min-w-0 w-full overflow-hidden` + `customerMenuCategoryRailClass` / catalog `overflow-x-hidden`+`overscroll-y-contain`); page-scroll catalog sole `customerMenuCatalogPanePageScrollClass` has **no** overflow (vertical scroll + horizontal clip only on storefront `[data-mesa-storefront-menu-scroll]` — never `overflow-x-hidden` on the catalog or CSS will trap gestures); guest page and staff embedded share one independent left/right scroll in pane mode — never page sticky nested rail chained to document scroll; never omit nav-shell width containment (false 2-col / clipped list +).

### Guest menu bottom sheet height

sole `customer-menu-bottom-sheet-layout` (`max-h-[100dvh]` flex panel + `customerMenuBottomSheetBodyClass` scroller) via `CustomerMenuBottomSheet` (cart / 已点 / 本轮核单 / sushi allergen filter) — never a parallel hand-rolled allergen `fixed` sheet beside it; never body-only `max-h-[60vh]` without capping the panel (title/close clipped off-screen).

### Guest menu overlay scroll lock

sole `lockBodyScroll` / `useBodyScrollLock` freezes + restores guest menu scrollports (`MENU_SCROLLPORT_SELECTOR` = storefront `[data-mesa-storefront-menu-scroll]` + catalog `[data-mesa-menu-catalog-pane]`) with body/html overflow; sole skip `MENU_SCROLLPORT_LOCK_SKIP_CLOSEST` = open `[role=dialog][aria-modal=true]` so staff continue-order catalog stays scrollable — never freeze dialog-owned scrollports, never a CartDrawer-only scroll restore beside that lock.

### Cart line remove + clear

sole trash `RowRemoveIconButton` (cart + by-item/buffet shares); sole empty+close `clearSubmitCart`; cart header clear via `CustomerMenuBottomSheet` `headerActions` + `ConfirmModal` danger; remove-last/clear closes drawer; submit locks −/+ / trash / clear — never a second cart trash or parallel clear helper beside `clearSubmitCart`.

### Sushi round guest phone seats

sole `guestClientSeatLimit` (max(n+2, 2n); 0 = no cap) in `registerGuestClient` (round line upsert + submit-request); copy sole `messageForSushiRoundError` → `guestClientLimit` — never inline `floor(guestCount)` as the phone cap, never fall back to `submitFailed` for `guest_client_limit`; never tell staff to raise headcount to unblock a phone (headcount bills buffet).

### Sushi round cooldown settle

sole SQL `settle_expired_table_order_round_cooldown` + session clock `table_sessions.sushi_round_cooldown_until` (GET / upsert / submit); finalize closes the round immediately — cooldown blocks send only, not free-dish basket writes; never leave a live `cooldown` round occupying the active slot beside that settle.

### Sushi round due-submit settle

sole `settleDueTableOrderRoundSubmit` (empty → collecting; else `finalizeRound`); triggers = submit-request arm held by `waitUntil` (Vercel; no-op on long-lived Node) + lazy in-process sweep (long-lived Node only, skipped when `VERCEL`) + GET snapshot (client deadline = one GET, no finalize API) — never post-response timer work without `waitUntil` on Vercel (frozen instance strands the append claim → everyone `append_in_progress`), never a guest finalize POST, never a second due-submit branch, never instrumentation/crypto pull, never a second Vercel cron beside nightly-close.

## 厨房 / 楼面 / 权限

### 多店账号：店籍删除 / 末店注销 / 改密（多店方案 §3、§7）

sole `@mesa/shared` `staff-membership-removal`：店内删除 = `removeStaffMembership`（只删本店店籍；无剩余店籍且非任何店管理员才 `retireStaffAuthUser`）；ops 删店 / 2C 解除关联 = `retireAccountsWithoutStoreLeft`；改密规则 4 = `staffCredentialsEditableByStore`（API 与员工管理界面共用）。店内 / ops 的禁用、启用、改角色、改角色权限一律不封号、不踢会话（`setStaffUserBanned` 只剩 ops 平台管理员制裁）；不要在路由里再写 delete + `deleteUser` / ban 的并行路径。

### 多店账号：ops 关联（多店方案 §8.3）

sole 写入 `@mesa/shared` `staff-membership-link`：预览 `planStaffMembershipLinks`（按角色名不分大小写匹配本店启用角色；缺同名 → 逐店选或跳过，`linkPlanReady` 才能提交）+ 写入 `linkStaffMembership`（校验角色属本店、DB trigger 拒绝映射 `linkStaffMembershipErrorCode`）；唯一入口 ops `/ops/staff-links` + `/api/ops/staff-links`（GET 按登录名查、POST 关联、DELETE 批量解除走 `removeStaffMembership`），每店一条 `staff.link` / `staff.unlink` 平台审计。城市 sole `restaurantCityFromAddress`（`@mesa/shared` `restaurant-city`）。店内不能关联到别的店；不要另写店籍 insert 或按名字匹配角色的第二套逻辑。

### Kitchen ready-after minutes

sole `FeatureFlagsManager` + `PATCH /api/restaurant/features`; sushi round card + sushi PATCH writes only when `isSushiBuffetMode(buffet_service_mode)`; do not keep a Hub card or `…/staff/kitchen/settings`.

### Floor opener label

sole `table_sessions.opened_by_name` stamped at open via `resolveOpenedByNameForOpen` → `resolveStaffOperatorDisplayName` (**display_name** when set, else **login_name**); board/live/history read the column only — never resolve-on-read for opener display; fixed `cardOpenerSlot` (no card height change). same ladder for audit + order-history operator labels.

### 开台确认

idle confirm is one `POST …/buffet` with `intent=open`; occupied headcount sole autosave via `useWaiterBuffetOpenMutation` debounce `intent=save`, armed only by `scheduleAutosave` from a −/+ tap (never an effect on draft/orders/refs — load/refresh/Realtime realign once posted a lagging 0); total→0 on an occupied table is held behind the「人数改为 0？」confirm (`buffetDraftClearsHeadcount`), cancel = `resetDraftToAligned` (no「保存人数」button / no parallel `applyBuffetToTable`); stale guard is server `409 already_open` only — never a confirm-time GET table precheck. Floor buffet adult/child sole UI `BuffetGuestCounter` −/n/+ only (no typed qty / no `onQtyChange` on that counter). Open-time unit prices sole on `buffet_base.adult_unit_price`/`child_unit_price` via `resolvedBuffetPriceFromLockedLine` / `mergeBuffetPricesPreferLocked` (checkout adjust + headcount upsert reuse lock; never re-slot a package that already locked — RPC only when no lock yet).
套餐最少人数 + 价目成人/儿童开关：sole check `buffetGuestCountViolation`（先查关掉的一侧，再查 `min_guest_count`；`lib/buffet-order`）— pipeline 冷开台取价 + `assertOpenable` + 校验全在 `openTableSessionIfAbsent` 之前（拒绝不留空会话），已开台 save 409 `buffet_min_guest_count` / `buffet_side_disabled`（message `min=N total=M` / `side=…`，`parseBuffetGuestCountViolation` 读回）；client 预检 sole `buffetOpenSubmitBlockReason` + `useWaiterBuffetOpenMutation`（autosave 先查规则再走「人数改为 0？」）+ `CheckoutHeadcountAdjustModal` 确认；文案 sole `toastBuffetGuestCountViolation`。「价取锁定、开关取当前规则」只在 `mergeBuffetPricesPreferLocked`。See `docs/buffet-min-guest-and-side-toggle.zh.md`.
选套餐人数 sole `selectTableBuffetDraft` → `ensureTableBuffetDraftMinGuests`（不够最少人数则优先加成人，成人侧关则加儿童；已够不动）；idle 默认草稿也走同一 pick，不另写 0+0；occupied 对齐仍用服务端人数，不自动抬。

### 开台弹窗底栏

sole `WaiterBoardOpenTableSheet` → `Modal.footer` + `openTableSheetLayout.actionRow`（等宽铺满、确认保留 `WaiterTableIcon`）；正文只滚套餐/人数，不把取消/确认塞进可滚 `children`；勿改成普通 `ModalConfirmActions` 右对齐窄钮。

### 一桌一套餐

sole shape `TableBuffetSelection` `{ buffetId, adults, children }`（0+0 = 人数归零，**套餐仍在**；菜价仍按该套餐）; body `POST …/staff/waiter/buffet` `buffet: {buffet_id, adult_count, child_count}` (never a `buffets[]` array); sole TS「当前套餐」`currentTableBuffetLine`/`currentTableBuffet` (newest active buffet_base line，含 0+0 行); 开台确认后套餐固定 — floor/checkout `packageLocked` when current buffet exists; board summary sole `currentBuffetId` + headcount → occupied detail boot seeds locked package (`occupiedBootOrdersFromBoardSummary`) so first paint never shows unlocked multi-pick; open session without known package → detail skeleton (not chooser); occupied `intent=save` 换套餐 id → 409 `buffet_switch_locked`（与人数无关）; sole editor `WaiterBuffetPackagesEditor` radio + one headcount; writer voids every active buffet line then appends one (`applyTableBuffetLineToOrderItems`，0 人仍写 0+0 行) — never per-package snapshot / diff / sum helpers. Buffet PATCH fields sole whitelist `parseBuffetUpdatePatch` (name/is_active/vat_rate/description/min_guest_count 0–99 整数) — never `.update(body.patch)`. 开关只存 `buffet_price_rules.adult_enabled/child_enabled`（不复制进 `buffet_base` 行）；楼面编辑器按开关隐藏计数器，后台规则价格 sole `formatBuffetRulePrices`（列表/矩阵/试算）。

### 可开台套餐

sole SQL `buffet_openable_ids`（当前时段 = 全店当天离现在最近的时段 + 今天日历类型下有生效规则）; distance/calendar sole `buffet_slot_distance_seconds` / `buffet_calendar_kind`（`resolve_buffet_prices` 复用，不复制 CASE）; current-slot id sole `buffet_current_slot_id`; freshness sole `restaurants.buffet_config_version` + bump `invalidateBuffetConfig` / `afterBuffetConfigWrite`; gate only cold open in `runBuffetWaiterOpenPipeline`（409 `buffet_not_available_now`）；occupied 换套餐 id 直接 409 `buffet_switch_locked`；调人数/并台/转台不拦; client list sole `useWaiterOpenableBuffetIds` → `ensureWaiterOpenable`（knownVersion+knownSlotKey；paint cache first；单价跟同一份缓存，版本和时段没变不再 `resolve_buffet_prices`；完整名单已不含没价的套餐）+ `pickableBuffetOptions`（当前套餐始终保留）; 开台抽屉与桌台详情选项单价同一份 openable 缓存（详情对当前套餐再 `mergeBuffetPricesPreferLocked`；`useWaiterTableBuffetForm` 不再逐套餐 RPC/分钟轮询）; 选中边 sole `buffetPackageOptionClass` 固定 `border-2` 只变色; 外卖开台不走这份名单; 缺价提示 sole `findMissingBuffetPriceCells` → `BuffetMissingPricesBanner`; 套餐描述 sole `BuffetDescriptionInput`（≤40 字按 `Array.from` 计）+ `parseBuffetUpdatePatch`, only shown in `WaiterBuffetPackagesEditor`. 缓存价格项带 `adult_enabled/child_enabled`；楼面 `min_guest_count` sole 来源 = 同一份快照 `minGuestCountByBuffetId`（全部启用套餐，`CACHE_SCHEMA_VERSION` 4）经 `withOpenableMinGuestCount`（`pickableBuffetOptions` + 结账改人数）盖到选项上 — 看板 buffets select 不带该列，页面套餐列表的值永不在楼面读；看板快照经 `boardOpenable` 一个值下传，开台抽屉每次打开 `refreshOpenableBuffetIds` 比一次版本（生命周期一次，不轮询）.

### 套餐固定 + 菜价按套餐 + 并发核对

开台确认后禁止换套餐（楼面 `packageLocked` + pipeline 409 `buffet_switch_locked`）；人数 −/+ 不改 `buffet_id`。`switchTableBuffet` / RPC `switch_table_buffet` 已删除（`20261119120000`，无换套餐改价路径）。sole「是否进入结账」`hasEnteredCheckout` 仍供结账门禁（signals sole `loadCheckoutEntrySignals`）；line predicate sole SQL `order_item_is_buffet_priced`（`append_order_items` 用，无 TS twin）; every priced dish write declares `pricedBuffetId` (`writeAppendBatch` → `append_order_items` checks under lock, 409 `buffet_changed`) — never a version number; sushi round submit re-checks `isSushiRoundFreeMenuPrice` on resolved lines; merge rejects different buffets (`buffet_mismatch`) and any table that has collected money (`merge_after_payment`, decided only inside RPC `merge_table_sessions` under the confirm-payment lock; staff copy sole `mergeRefusedMessage`); open carts follow prices via `repriceCartLines`.

### 楼面 lane 条 + 同行组入口

sole strip `WAITER_BOARD_LANE_TABLIST_CLASS` / `.mesa-board-lane-tablist`（窄屏竖排满宽 `BoardLaneTab`，`sm+` 横滑；勿 `mesa-chip-scroll` 画楼面 lane）+ 楼面簇 `WAITER_BOARD_LANE_FLOOR_TABLIST_CLASS`；同行组仍同一条上的 tab → 整页 `WaiterBoardPartyListPage`（创建只在列表顶）+ 既有 `WaiterBoardPartySections` 详情；lane/list/详情 meta 唯一 `formatWaiterBoardLaneCountLabel`（`{n} 桌` ± ` · A… C…`，同源 `sumWaiterBoardDiningHeadcount`）；无下拉 / 无 `WaiterBoardPartyLaneMenu`；详情回列表 sole `WaiterBoardBackControl`（`←` + `partyMenu`，`onBackToList`；与桌台详情回看板同一 soft+action），不要手写小 `‹`、不要「返回看板」；组消失（解散/空组）sole 回列表（`isMissingPartyLaneKey` + `partyListSurfaceOpen`），不落到楼面；加人套餐 sole `resolvePartyBuffetLock` / `isTableBuffetAllowedForPartyAdd`（与并台同口径，`buffet_mismatch`），勾选后不同套餐灰显。

### 楼面跨端

一直亮着的桌面只靠 Realtime；手机回前台有 visibility 兜底。只修 published bridge 不够——`useRestaurantStaffEntryReconcile` 必须含 window focus catch-up（与 visibility 同一 resume 路径，勿在 Realtime transport 再挂一份 focus）。

### 楼面跨端 UAT

禁止用 `select_page` 在被动页断言前切走再切回当「同步证明」（会触发 focus/visibility catch-up，假通过）；被动页保持前台，用 API 改态，再 `wait_for`/`evaluate_script`。Docker 挂掉/本地库被清 ≠ 产品不同步——先 `ready`/登录，再谈 Realtime；绿场 `db reset` 会卡在残缺 `initial_schema`，需 cloud schema+data 恢复后再 `db push` 本地-only 迁移。

### 默认角色权限模板

sole `ROLE_TEMPLATES`（`@mesa/shared`，web 再导出）= Pirata 现场五套预制角色权限；开云店 `createRestaurantWithOwner` 立刻 `ensureRestaurantPresetRoles`；「恢复默认」同此；禁止平行第二套默认矩阵。

### 权限勾选文案

角色权限编辑器唯一 IA 为 `ROLE_PERMISSION_PAGE_TREE`（产品页面树）；设置子页（含后厨大屏）只作为「餐厅设置」子节点出现一次，label 读 `settingsHub`/`nav`。开台与保存人数唯一 key 为 `tables.open_session`；楼面看板唯一 key 为 `dashboard.waiter_board.view`。勿恢复已删除的死 key `orders.edit`（从未运行时校验）。

### 桌台详情金额

sole `dashboard.waiter_board.table_detail_amounts.view` → `canViewTableDetailAmounts` → panel `showAmounts` + board-card `amountText`（饮食/合计/行价/超出提示 € + 桌卡 €）；不控开台自助餐价、结账页；预结 sole `checkout.print_pre_bill`（与金额展示解耦）。

### 厨房权限唯一

进 `/{slug}/kitchen` 与员工顶栏厨房入口共用唯一 key `floor.kitchen_board.view`；禁止再挂平行 `dashboard.kitchen_shortcut.view` / 第二行「厨房看板」文案。

### 厨房备餐 401

与看板 refresh 同一写法——`classifyStaffBoardFetchFailure` → `unauthorized` → `handleSignOut()`；禁止再对 session 401 画「备餐失败，请重试」。

### Floor-card fixed slots

sole geometry is always-on `cardOpenerSlot` + `cardAmountSlot` + `cardStatusSlot` + status-rail `cardRailBelow*` (empty when idle) + title-row `cardDishQty` (`×N` via sole `orderedDishQty`/`sumBillableMenuCatalogQty`/`formatWaiterBoardOrderedDishQty`/`orderedDishQtyText` — beside table title, not a meta chip) + one-line `cardMeta` (seats ± time only); do not omit opener/status/rail bands by board state, put `×N` back in meta, or reintroduce `flex-wrap` meta that changes hall card height.

### Waiter table-detail session writes

sole mutex `useWaiterDetailSessionBusy` (kind discriminant); CallCheckout/SettledClose/force-close/transfer-merge/order-line/buffet-open/pre-bill/demo-close must tryBegin that lock — never parallel per-button `busy`/`operating`/`closingDemoTable` beside it.

### Waiter detail ordered sort

sole `sortBillableSessionItemsForWaiterDetail` (buffet headcount first, then on-paper, then €0; within each band `buildMenuCatalogBrowseRankByItemId` — category tree + dish sort_order; unknown/off-menu after ranked).

### Waiter detail ordered row

sole `WaiterTableOrderedItemsPanel` + `waiterDetailLayout` receipt grid: one list grid `orderedItemsList` owns the tracks, each dish `orderedItemLine` = `col-span-full grid-cols-subgrid` (note / chargeable hint `col-span-full` under it); code track `max-content` = longest code in this list, name one `gap-x-1.5` (≈ one space) after it, code as stored (no zero-pad, never truncated). Never a fixed `ch` code track (5ch→10ch→6ch each traded gap for truncation) or a per-line grid template · name+leader `1fr` · mid auto (`€`/`unitPrice` + status + qty + serve/minus); below `sm` three cols mid flush right (no balance); `sm+` balance `1fr` mid near center; never a parallel `orderedItemIdentity` or far-right-only qty column. Buffet headcount sole `buffetOrderedTitle` via `formatWaiterOrderedBuffetTitle` on the section title row — never a buffet_base row inside `orderLines`.

### Kitchen board row swipe prep

sole `react-swipeable-list` `Type.ANDROID` on `SwipeableListItem` (`LeadingActions`/`SwipeAction`, `destructive={false}`); sole cue `KITCHEN_SWIPE_PREP_CUE_CLASS` (`bg-brand-gold`+`text-brand-on-gold`, fill reveal, no `min-w` > maxSwipe); sole in-flight `prepInFlightKeys` + sole `Spinner` on those rows (footer prep loading same set; never optimistic status, never footer-only busy); never DIY `dragX`/`finishRowGesture`/Pointer capture beside it, never gold+`brand-ink` cue.

### Kitchen board ready-rail chrome

sole full-pane panel `KITCHEN_READY_RAIL_*` (`flex-1`, replacing workbench body between header and footer while open — never `max-h-64` mini strip) + `bottomRail` (`isKitchenReadyRailStatus`: `cooking` / `ready` / `done`, shared between `partitionStationLines`/`printEligible` and backend `applyKitchenPrint`; `done` stays on rail until table close; sorted `preppedAtMs ?? done_at ?? orderedAtMs` desc; `preppedAtMs` only records real `started_at`/`ready_at`, null when missing) in `partitionStationLines` + `fetchKitchenBoard` scoped strictly to active `open`/`billing` `session_id`s (`pending|cooking|done`, no `!o.session_id` orphan bypass, no date filter) + by-table `groupLinesByTable` (latest-prepped table and dish on top) + same `KitchenGroupHeader` (`surface="rail"` showing `formatKitchenPrepTime` `最近备餐 HH:mm`, never `最久 N 分` or hot-wait red) + `KitchenBoardLineRow` (`layout="ready"` showing `备餐 HH:mm`, never `等 N 分`; `statusTone`/`readyRailAccentClass` cover `done` in slate) + `groupSelectionFrac`/`toggleGroupSelection` mode `print` + `kitchenRowSurfaceClass`/`readyRailZoneTitle`; expand state sole `expandedReadyTables` (default all collapsed; cleared on rail open/close); open/close sole footer toggle via `railOpenStations`/`setRailOpen` — prep success (`runPrep`) never auto-opens; never status subheads (`groupBottomRailByStatus`), never inline `· N 桌` on ready rows, never paint bottom-rail rows with workbench `bg-brand-card` as the undifferentiated surface, never a second zone-title vocabulary beside `readyRailZoneTitle`.

### Kitchen board dish thumb/detail

sole thumb `MenuItemListThumb` (56 on board / 160 prep tray) via `resolveMenuImageThumbDisplayUrl` (wells ≤160 CSS px use `menuItemThumbRef` = `list_image_url` else `image_url`; detail uses full `image_url` — never `render/image`; emoji only when no photo / photo fails) + catalog map `menu_catalog_by_id` via `kitchen-board-menu-catalog`/`resolveKitchenBoardDishCatalogEntry`; sole modal `KitchenMenuItemDetailModal` (frozen at open; confirm close; full `image_url`) — never customer detail sheet, never a second board image map or inline kitchen `Image`. Prep write-path sole deadline `kitchenPrepRequestSignal` / `KITCHEN_PREP_REQUEST_TIMEOUT_MS` on POST prep + board refresh so the spinner cannot stick forever.

### Kitchen / checkout staff alert sound

sole chime `playStaffAlertChime` = do–mi–sol triangle mallet phrase (C4→E4→G4) + sole shared `AudioContext` (`unlockStaffAlertSound` on user gesture; never `new AudioContext` per play / close-after-chime); kitchen chime when screen pending line keys grow (`collectScreenPendingLineKeys` / `lineSelectionKey` — same-table加菜 must ring); kitchen toggle + `mesa-kitchen-sound` on `KitchenScreenBoard` header; checkout toggle + `mesa-checkout-sound` on checkout queue — never chime only on new `order.id`, never a second chime helper / parallel preview synth / shared one switch for both surfaces.

### Kitchen shared prep tray

sole flag `kitchen_screens.shared_prep_tray` (settings modal switch, shown with ≥2 stations); sole state `useKitchenPrepTrays` on the screen (panes and shared tray are views); shared prep sole `collectStationPrepBatches` → existing per-station prep API sequentially (same order spans stations; `updated_at` guard); narrow pane/tray two-line rows by container query (`mesa-kitchen-pane` ≤26rem, `mesa-kitchen-tray` ≤36rem), never by the shared flag; one `KitchenMenuItemDetailModal` per screen. Never keep a second per-pane tray state, a station colour palette, or a multi-station prep body.

### Kitchen prep tray card key

sole `prepTrayCardKey` / `buildPrepTrayCards` = dish + trimmed note (`lineNoteKey`); React key sole `card.cardKey` (cards never mix stations — shared tray groups them per station `sections`), expand key = station id + `card.cardKey`. Same dish + different/blank notes must not stack; never regroup tray cards by `menuItemId` alone.

### Kitchen note display

sole `KitchenLineNote` — list rows `variant="row"` (second line under primary title); prep tray `variant="tray"` + `noteLabel`; never inline `· {note}` inside a shared `truncate` with the dish name.

### Kitchen group header leading (chevron · select)

sole `KitchenGroupHeader` cluster in `KitchenStationPane` for workbench by-table/by-dish **and** ready-rail by-table (`surface="rail"`): 36×36 chevron + `gap-3` + `KitchenGroupSelectControl` (36 hit / 22 visual) · thumb only on the dish header (never on by-dish L2 rows) · title + `summarizeKitchenGroup` summary · «已选 n/m» (sticky); workbench row checkbox sits in the same 36 column, indent sole `.mesa-kitchen-group-row` (`3.75rem` ≥30rem pane = rail+pad+chevron+gap); sole group select `groupSelectionFrac`/`toggleGroupSelection` (`prep` workbench / `print` ready-rail); sole table title `t.tableTitle`; sole hot-wait gate `isKitchenWaitHot` (workbench only — ready rail shows `formatKitchenPrepTime` `备餐 HH:mm` / `最近备餐 HH:mm` without hot wait); «已选 n/m» / «N 桌» / «最久 N 分» copy is the one shared set `selectedOf`/`tableCount`/`longestWait` (header + prep tray; tray card tables = `selectedTableCount`, distinct tables, never chip count); workbench rows never show a status chip (all `pending`) — only the ready rail does. Never a second header select, never reintroduce 20px chevron + `2.5rem` indent, a `#` placeholder tile, `n/m` pill, `收起` text link, or `DishAggregate.totalQty`.

### 多店选店 / 切店

落地店唯一规则 `pickLandingRestaurant`（店自己的登录页 → 唯一可进店 → `mesa_last_restaurant_id` 上次所在店 → 选店页 `/dashboard/select-store`；登录、`/dashboard` 入口、旧接口别名共用）；员工进暂停店唯一拒绝点 `resolveRestaurantMembershipPrincipal`（管理员仍只读进入）；店铺列表唯一组件 `StoreList` + 模型 `store-list-model`（城市 / 搜索匹配只用 `@mesa/shared` 的 `restaurantCityFromAddress` / `storeMatchesSearch`，ops 关联页同源；收藏 → 最近 ≤5 → 全部按城市；选店页 >6 家与顶栏 `StoreSwitcher` 共用，≤6 家为卡片）；last cookie 唯一写入点 middleware（`parseStoreScopedPath`：后台 `/dashboard/r/[slug]`、工作台 `/[slug]/staff`、厨房 `/[slug]/kitchen` 三种店作用域网址）；工作台只在 `PersonalSettingsMenu` 加「切换店铺」跳选店页。不要另写第二套店铺列表 / 第一家店兜底。

## 后台看板 / 列表 / 分析

### 多店概览与首页同一批量 KPI 实现

首页「已收 / 未收 / 今日桌·人 / 当前用餐桌·人」唯一口径 `loadTodayKpisForRestaurants(admin, restaurantIds[])`（单店首页传 `[id]`，多店概览传全部）；营收原料唯一批量 RPC `dashboard_overview_revenue_bundles`（逐店调单店 `dashboard_overview_revenue_bundle`，SQL 不另写口径；GET 调用，网关可重试）；多店概览唯一 loader `loadMultiStoreOverview`（页面服务端与 `GET /api/multi-store/overview` 共用，KPI 缓存约 30 秒，授权每次重判）；批量授权唯一入口 `listAuthorizedRestaurantIdsWithPermission`（店籍 → 角色一次查出，与 principal 同一准入规则）。改首页数字前后跑 `scripts/verify-multi-store-kpi-parity.mts`（全部门店逐字段）。不要再写单店版 KPI 或逐店调 principal / 逐店串行计算。

多店概览页面唯一表格模型 `components/multi-store-overview/multi-store-overview-table.ts`（「—」= `kpis` 为空或 `revenueAvailable=false`，与首页同一可见规则；排序时暂停店与「—」恒在底部；合计只算筛选结果、不含暂停店，营收取不到的店不计入并标注家数）；范围筛选唯一 `MultiStoreScopeMenu`（全部 / 按城市 / 自选），城市与搜索只用 `@mesa/shared`；分页复用 `ListPaginationBar`（>50 家才出现）。入口与页面唯一门槛 `accountHasMultiStoreEntry`（可进入店 ≥2，仅 UX）：选店页底部卡片、切店下拉底部行（`MultiStoreOverviewEntry`）、顶栏导航末项（`buildDashboardTopNavItems({ multiStoreOverview })`）；无店页顶栏唯一 `StoreLessHeader`。不要另写一套筛选/合计或第二个入口判断。

### 自助餐价格规则有效期与审计

sole 结束日：`buffet_price_rules.valid_to` 可空 = 长期（`resolve_buffet_prices`：≥ `valid_from` 且无结束或 ≤ 结束）；新建默认空结束日；禁止再默认「今天→一年后」或假远日。sole 确认行：规则弹窗 `Modal` `footer` + `ModalConfirmActions`（不放可滚正文）。sole 配置审计：`BUFFET_PRICE_RULE` / `BUFFET_CALENDAR` / `BUFFET_FRIDAY_POLICY` → `operation_logs`（页面写入；迁移批量清空结束日不记）。

### 桌位二维码贴纸

sole face `composeTableQrSvg` + `TableQrCardContent` `{ displayName, restaurantName, qrUrl }`（60×60mm 透明底纯黑实心矢量 SVG，适配激光直刻；预览/打印/ZIP 同源，ZIP 导出 `.svg`）。桌号与店名只经 `outlineTableQrText` 转成 `<path>` 轮廓（Jost 固定字重 + 需要时才加载 Noto Sans SC，字体轮廓须已合并重叠）；禁止再写 `<text>` / `dominant-baseline`（激光软件不认，会移位换字体），缺字直接报错不画方框。弹窗「打开点餐页」只作电脑测试链接，禁止画进贴纸或另叠 HTML 店名。

### Dashboard native select chrome

sole shell `NativeSelect` + `NativeSelectChevron` (`appearance-none` face + absolute SVG); dashboard compact face `DASHBOARD_COMPACT_SELECT_CLASS`. ListPaginationBar / BuffetToolbarSelect / MenuManager filter / value-analytics period reuse that shell — never a second OS disclosure triangle or parallel ▾ span.

### Dashboard settings form controls & i18n

后台设置页与表单统一用 `@/components/ui` 现成组件（`Input` / `NativeSelect` / `Button` / `Modal`）、`@/lib/mesa-selection-chip`（`mesaSelectionChip*`）、`@/lib/form-control-text`（`FORM_CONTROL_*`）、`.mesa-alert-success` / `.mesa-alert-danger` 与 `i18n` 字典；图片统一用 `next/image` + `MENU_IMAGE_UNOPTIMIZED`。禁止裸写 `<input type="text">` / `<select>` / `<img>` / 手拼选中态样式 / `isZh ? ... : ...` 硬编码文案。

### Dashboard list pagination

sole Web footer is `ListPaginationBar` (icon first/prev/next/last + aria-labels; no visible prev/next text; no parallel pager in `TablesQrTable`); Ops sole `OpsListPagination` same four icons. MenuManager 菜品 tab 不分页，直接展示筛选排序后的全部 `visibleItems`（批量上下架/动图与拖拽排序均共用 `visibleItems`）。

### Dashboard list date-range & filterable queries

Dashboard list **date-range** UI is two `@mesa/ui` `DatePicker`s (start + end); do not add a parallel `DayPicker mode="range"` / `DashboardDateRangePicker` for the same filter job. Dashboard filterable lists (operation logs, abnormal ops, dish history) fetch only via `useDashboardListQuery` (one query snapshot, abortable, keep previous rows while loading) — do not reintroduce parallel `debouncedFilters` + `page` dual-trigger `load` effects.

### Menu category same-parent sort

sole `MenuCategorySortTree` + `reorderMenuCategories` / `menuCategorySiblingsInScope` + `SortOrderDragHandle` (`PATCH …/categories` `{ action:'reorder', parent_id, ordered_ids }`); never parallel `rc-tree` HTML5 drag for category order.

### Value-analytics dish ranking

sole month|quarter|year period + paginated list from `menu-item-consumption`; never Top10/`topItems` beside dashboard today top-selling; never bind ranking to overview day/week.

### Dashboard today amount card

settled gold + muted uncollected (`gold/40`) with 已收/未收 labels; hide `+`/未收 when uncollected is 0; uncollected only via `liveSessionUncollectedAmount` — never parallel floor `sessionTotal` sum, never flatten to one same-weight gold string. **已收 / 今日桌数 / 今日客人** 归属日 sole `sessionRevenueDateKey` = 门店时区 `opened_at`（与增值分析同口径；禁止再按 `closed_at` 分桶）。

### 历史订单列表

唯一 feed 路径是 SQL RPC `order_history_feed_page`（closed∪transfer 排序分页）+ 当页 `loadOrdersForOrderHistoryPage` hydrate；禁止全窗口 `.in(session_id)` 或应用层双源 merge 后再切片，禁止查询失败 `EMPTY_PAGE` 吞错（Kong `URI too long` 会伪装成「暂无历史订单」）。

### 当日菜品检索

唯一列表是门店时区当天 + `{ items, page, pageSize, total }` + 本店 `open`/`billing` 会话 Set 标 `session_open`；禁止 `.in('id', sessionIds)`（Kong `URI too long`）、cursor/`loadMore`、`LIST_PAGE_SIZES`（唯一档位 10/20/50）之外的平行档位。筛选条与操作记录同款横排工具条（无字段标题）；桌号筛选唯一 `DashboardTableMultiSelect` + `table_ids`；菜名/编号搜索唯一 `DASHBOARD_COMPACT_SEARCH_CLASS` 的 `type="search"`（与操作记录共用）；`q` 与桌号均走 `useDashboardListQuery` 防抖实时查，禁止平行搜索按钮、`Input` 大表单搜索或第二套桌号下拉。

### 超级管理员（`owner_id`）capabilities

唯一写法是 `resolveCapabilitiesForOwner() → '*'`；顶栏/中间件也只认 `can(capabilities)`（无平行 `OWNER_NAV_*` / owner path 白名单）；禁止再拼 `ROLE_TEMPLATES.owner` + settings 补丁列表；「店主」员工 preset 仍走 `restaurant_roles.permissions`（与其它角色一样看勾选，不是全开）。

### 角色权限页 × Pro 子项可见性

唯一写法：registry `PERMISSIONS[key].premiumKey` + `permissionKeysHiddenWithoutPremium` / `filterPermissionTreeByHiddenKeys`（编辑树隐藏）+ `mergePreservedHiddenPermissions`（无 Pro 保存时保留已勾、父项仍在则不洗掉）；禁止平行「硬编码藏某一项」或第二套 Pro 权限表。当前仅 `dashboard.menu.video.manage` → `menu_dish_video`。

### Landing (v2)

sole hero product proof is `LandingHeroStage` (value-analytics dashboard + guest phone drawn from demo data, `hero.stage` copy; never AI/stock device images, never a second hero preview); sole title lines `titleA`/`titleB` via `HeroTitleLine`; sole capability chips `hero.proofs` (exactly three); sole trial line `hero.offer`; sole launch offer `promo` (hero line + `LandingSwitchOffer` bar read the same object — when the first-30 quota ends, change it there only); sole demo label `demoNote`; sole demo dish art `LANDING_DEMO_DISHES`; agent entry `agentLead`+`agentCta` text link below proofs → `#agents` line in the contact block. Section order: hero → `LandingTrustStrip` → `LandingSwitchOffer` (zero-cost switch is only for restaurants with an existing system; new restaurants are quoted by need) → `LandingPainPoints` (seven problem→solution rows via `pain.items[]`) → `LandingFlow` (each step drawn by `LandingFlowScene`, one demo table A3 through all four) → `LandingFeatures` (two large cards `wechat`/`booking` + six `cards[]` rendered from one list) → `LandingTeam` → `LandingCaseStudy` → `LandingContact`; never parallel `LandingPillars` / a second pain block. Landing copy is authored for zh/en/pt only (es/fr/de read English); language chips show exactly PT·EN·中文. Dark panels use fixed palette via `landing-chrome` (never `bg-brand-ink`, which flips light in dark theme). Sole sales contact `LANDING_CONTACT_PEOPLE` is 李先生 only (`key:'li'`, WhatsApp+WeChat; name via `founderIndex` → `team.founders`) via `LandingAdvisorContact` (no advisor tabs); flat renew/Pro lists and `LANDING_WHATSAPP_URL` derive from that one person — never a second Chen contact beside it. Sole WhatsApp control is `LandingWhatsAppLink` (`isWeChatInAppBrowser` → guide + copy number; else `wa.me`) — Hero/Mobile CTA/`LandingWhatsAppButton`/Advisor/Channels must not keep a bare `LandingExternalLink` to WhatsApp beside it. Team intro may still show two founders + `/landing/team/*` photos. Case/team claims (170 tables, ~800 peak guests, first-30 offer, results) are owner-supplied — never invent numbers. Offline and WeChat owner-view claims always say 门店版 / in-store edition and staff-side only (cloud stores and guest phones are not covered offline); booking is a link to the store’s own page, never described as an official Google/Meta integration.

**连锁看板 / 欧邻小程序取数：** 可看门店与同步时间唯一 `loadChainOwnerStores`（只读 `last_chain_sync_at`，不读 `last_checkin_at`）；每日统计唯一 `loadChainDailyStats`（分页取完）；菜品排行唯一 RPC `chain_dish_ranking`（库内加总，不取明细行回来加）；账单 / 异常列表唯一 `loadChainBills` / `loadChainAbnormals`，条数只认 `loadChainLedgerTotals`，不数列表长度；partner 读取接口唯一入口 `chainPartnerGet`，返回字段唯一 `chain-partner-ledger`（时间按店里当地）；日期换算唯一 `resolveChainDateRange`（每店自己的时区）；过期判断唯一 `isChainStoreStale`（30 分钟）；小程序概览唯一 `buildChainSummary`；绑定码唯一 `chain-link-code` + RPC `claim_chain_owner_link`；`/api/partner/*` 只由 `rejectUnlessChainPartner` 放行。不要在 `/chain` 和 partner 接口各写一套统计或日期。

**店机 → 中央机同步：** 单位是一整个营业日（按开台时间）。店机唯一入口 `runChainSync`，补哪些天唯一 `pendingChainSyncDays`（中央没有，或店里改动晚于 `source_at`），当天数据唯一 `loadChainSyncDay`，营业额、人数、菜品只取 `sealRestaurantBusinessDay` / `computeRestaurantBusinessDayMetrics` 的结果；中央唯一写入 RPC `replace_chain_synced_day`（整天替换 + 对账，不符即回滚）；店由凭证对应的 `restaurantId` 决定。不要在同步里另算营业额、加天数窗口或 `--backfill` 参数、逐行 upsert、取「第一家店」，也不要把没记录的付款方式写成刷卡。

## 打印 / on-prem / agent

### On-prem 店主影子

sole owner restaurant load is `loadOwnerRestaurantForUser` (`owner_id` or claimed-store prem `admin`); do not keep `loadOwnerForSlug` owner_id-only beside it — staff APIs and dashboard share that one call.

### Store agent recommend/download (Will)

sole `resolveRecommendedAgentVersion` + Farvoo Fiscal Agent (`fiscal-agent-v*` / `FarvooFiscalAgent-*`); dashboard behind = `agentVersionOlderThan` only — never bake `apps/print-agent/VERSION` / `print-agent-v*` / string `!==` as the recommend or upgrade hint.

### Bill sync buffet item_code

sole mint `resolveBillSyncItemCode` → `BF########A`|`C` (buffet uuid + guest); never bare `BF########` shared by adult/child.

### Station ticket order_time

sole ISO `earliestOrderItemAddedAtIso` (auto batch via `stationTicketOrderTimeIso` filter; kitchen prep via selected lines) → `formatStationTicketOrderTime` — never stamp prep slips with bare `orders.created_at` beside the line `added_at`.

### Print fiscal invoice

one collection = one `checkout_invoice_tickets` row = at most one invoice: sole write = `collectWithInvoiceTicket` → confirm payment RPC in the same transaction (`bill_changed` → re-read once); sole issue path `runStaffPrintFiscalInvoice` sends only `ticket_id` + buyer → `enqueueInvoiceTicketJob` (server decides issue vs reprint, fills empty item code / VAT, never money; NO table close); sole outcome copy `fiscalInvoiceOutcomeMessage`; history buttons from `lib/order-history/invoice-tickets`; never recompute invoice lines, scope ids or document type in the browser; UI label sole `checkout.printInvoice`（打印发票）; gate sole `mayFiscalBillQueue` = `checkout.sync_bill`∧`tables.checkout_close` (+ feature `bill_sync_to_fiscal`); buyer NIF sole `@/lib/pt-nif` + copy `bill.nifInvalid` (modal + `POST …/bill-syncs` `parsePortugueseNif`); do not keep `maySyncAndCheckoutClose` / sync-and-close / `checkout.syncBill` compound close beside it, never a parallel NIF regex beside `pt-nif`.

Pre-bill before payment (feature `consulta_via_fiscal`): sole gate inside `enqueueReceiptPrint` (`pre_bill` → `enqueueConsultaJob`; paid variants refused `unsigned_bill_disabled`); sole content `buildConsultaBill`, sharing `billContent` with `buildCheckoutInvoiceTicket`; sole session list `loadMealSessionIds`; sole failure read `loadConsultaFailure` → table page. Never a second pre-bill calculation, never CM through `print_jobs`.

### 门店发版与升级（唯一流程）

门店不收 zip、不编译：推标签 → CI 发布 → Ops 升级；新店用 `init-store-machine.sh` + `install-mesa.sh`；回滚从 Ops 下发，店机执行 `rollback.sh`。读写版本信息只经 `deploy/on-prem/scripts/lib/release.sh`；发布前检查只在 `scripts/check-on-prem-release.sh`（写进文档不算数）。说明书 `docs/technical/on-prem-pack-install-upgrade.zh.md`。需要 `sudo` 的命令由用户执行，agent 给一行 `ssh -t`；`scp` 本地路径写绝对路径。

能否升级只看 `upgradeBlockReason`（页面、批量、接口同一条）；分批发布只由 `advanceRollout` 推进，完成与否看门店实际版本（`hasReachedRelease`），禁止数成功任务。能否回滚只由店机 `rollback.sh --check` 判断（文件、镜像、迁移账本），Ops 只显示（`rollbackBlockReason`），禁止在发布信息里另填兼容版本。店机切换前必须得到 Ops 确认（`progress`），结果只经 `finish` 上报；安装只收 `verify_release` 通过的发布包。接口回归：`scripts/test-ops-upgrades.mjs`。

### 字体与 CI 构建

`--font-jost` 只用 `next/font/local` + `apps/web/src/app/fonts/jost/`（CI 构建不得去 Google 下载）。`adjustFontFallback` 只能是 `false|'Arial'|'Times New Roman'`。

### Mode B 同源与登录 Cookie

同源地址必须配合 `getSupabaseAuthCookieOptions`（Cookie 名按 `kong` 主机），否则 Realtime 是匿名身份、收不到推送。

### Tunnel `X-Forwarded-Proto=http` / Mode B

claim `supabase_url` prefers agent `api_base` only when `NEXT_PUBLIC_MESA_SUPABASE_SAME_ORIGIN`; cloud claim always `getPublishedSupabaseUrl()`. Dashboard downloads use relative `/api/downloads/...` and pair `api=` uses `window.location.origin`.

### Pair success

sole browser exit is `location.replace('/configure')`; Connected re-pair uses in-process `rebindTrayAgentWork` (not process restart) after `/api/pair` flush — never paint `#err` after ok.

### Inno Setup upgrade

sole path is `PrivilegesRequired=admin` + `PrepareToInstall` taskkill of `MesaPrintAgent.exe` (no `AppMutex`, no CloseApplications yes/no) + `restartreplace` — do not leave `PrivilegesRequired=lowest` or `AppMutex` beside that story.

### On-prem claim

pack ships URL only; store `leaseSecret`/`checkinCredential` come from Ops claim → `license-state/platform.json` — do not require env lease secret for `/setup`.

### POS-80 / 80mm 纸

可打点宽 **576**（Font A 48 列 × **12** dots）；Han/GS v 0 画布必须 576。**禁止**把 `384=48×8` 当满纸——那会让 Qty 永远停在纸宽约 3/4 处（见 `docs/technical/print-agent-station-slip-han-canvas.zh.md`）。

### Central / On-prem Docker 构建与发布防坑

- **浏览器构建参数**：`apps/ops` 与 `apps/web` 新增 `NEXT_PUBLIC_*` 时，必须同步写入对应 `Dockerfile` 的 `ARG/ENV`，以及中央 `compose.yaml` 的 `build.args` 和门店 `on-prem-release.yml` 的 `build-args`；浏览器客户端缺失 env 时返回 `null` 降级，不得抛异常崩整页。
- **单文件 bind-mount**：`rsync` 覆盖 `Caddyfile` 会更换 inode；`install-central.sh` 必须在同步后执行 `stack.sh up --force-recreate edge`，否则运行中的 Caddy 继续挂载旧文件。店机 `edge/` 已改为目录挂载 + `stack.sh reload-edge`。
- **店机换 web 不断请求**：edge 对 web 设 `lb_try_duration`，容器替换期间留住请求（只重发没送达的）；`upgrade.sh` 只 `up` 一次；`MESA_WEB_VERSION` 只烤进镜像，`compose.yaml` 不得在运行时再设（2026-12-26：旧镜像挂新版本号，已打开的页面停在旧代码）。客人购物车有菜时 `holdWebAppReload`。
- **店机数据库权限**：唯一来源是迁移 → `baseline_public.sql`（导出必须带权限）；安装脚本不得再 `GRANT … TO anon`。新函数写 `REVOKE ALL … FROM PUBLIC, anon, authenticated` 再按需授权——只写 `FROM PUBLIC` 时登录用户仍能调用。
- **平台升级前置**：`oras` 由 `init-store-machine.sh` 装；检查任务和发布仓库地址由 `fleet-agent.sh install-timer`（unit 模板）设好，不在店机手工加 systemd override。
- **店机领任务与耗时**：店机只靠 `mesa-fleet-agent.timer`（30 秒）领任务，间隔不进网页代码；Ops「耗时」唯一算法 `fleetTaskDuration`（服务器记的各步时间），不用店机上报的秒数或百分比。没有任务变化的心跳最多 3 分钟刷新一次 Ops 页面（`bumpFleetUpgradeSignal` 第二个参数）。
- **历史包清理与 CI**：`install-central.sh` 成功后自动清理旧 `mesa-central-*`（保留最近 3 份）；GitHub Actions 步骤禁止在 `if:` 里直接读 `secrets.*`（一律经 `env:` 传进 shell 判断）；新增店机侧任务开关（如 `force_apply`）时须同步升级店机 `fleet-agent.sh`。

## 平台 / Realtime / PWA / 其它

### Pro commercial (pricing + grants)

sole base price `subscription_base_product` + Pro catalog `pro_feature_products` + entitlements `restaurant_pro_feature_grants` (persist via `sanitizePremiumKeyGrants` — list video grant requires dish-video parent); sole gate `canUsePremiumFeature` / `resolvePremiumGate` = effective Pro × grant (never `platform_pro_settings.premium_keys`); sole store quote `quoteRestaurantSubscriptionEur` = base + `quoteProFeaturesEur`; Ops `/ops/settings/pro` edits base+Pro prices; restaurant Pro panel = one save (`plan` + grants when pro) gated by `plan` (basic hides Pro UI; unexpired Pro→basic needs `confirmDowngradeFromActivePro` / `isProMembershipUnexpired`); sole grants write `replaceRestaurantProFeatureGrants` in `@mesa/shared` = one RPC transaction, unchanged set writes nothing and does not bump the menu catalog (2026-12-26: 先删后插两次请求，中间读到空授权 → 403；每个后台请求都写) (Ops + create/register seed + on-prem check-in/claim apply — platform payload `featureKeys`; omit/non-array → leave store grants); sole grants read `loadRestaurantProFeatureGrantKeys` — never stuff base into `pro_feature_products` / `PremiumKey`.

### LAN HTTP UUID

sole `mintBrowserUuid`; do not mint guest ids with `Date.now().toString(16)` beside the append getRandomValues path.

### Client IP for rate limits

sole `clientIpFromRequest` — prefer `CF-Connecting-IP`, else rightmost `X-Forwarded-For` hop, never leftmost-spoofable-first as the trusted visitor.

### Realtime RLS + 嵌套 EXISTS

顾客 anon 的 `postgres_changes` 若策略 `EXISTS (SELECT … FROM table_sessions …)`，会被 `table_sessions` 自身 RLS 挡成永远不可见 → 订阅成功但无 CDC 载荷；须 `SECURITY DEFINER` 会话态检查（如 `table_session_is_open_or_billing`），勿直接 EXISTS 读 sessions。

### Guest Realtime client

sole browser client for QR-menu Realtime + reads is `createGuestClient` (`lib/supabase/guest-client.ts`, anon, no auth-cookie session); `CustomerTableSessionRealtime`, `use-table-order-round`, `use-individual-checkout-signals` use it — never `createClient` (staff cookie) on a guest surface, and do not widen anon-only `orders`/`table_sessions` RLS to `authenticated` to compensate.

### PWA shell SW

sole script `buildPwaShellServiceWorkerScript` + route `/mesa-pwa-shell-sw.js` + `PwaShellSwRegister`; cache version only via `getWebAppBuildInfo()` (never a parallel MESA_PWA_* version); never cache `/api/*`; not offline POS. Page build ↔ live version sole gate `@mesa/shared/web-app-build-reconcile` (`startWebAppBuildReconcile`), mounted by a thin `WebAppBuildReconcile` in both web and Ops root layouts; version env in both images is `MESA_WEB_VERSION` (central: `VERSION` in the pack → `stack.sh`; never a constant default): only uncached `/api/health/live` decides; piggyback sole header `x-mesa-web-version` on same-origin fetch is just a hint to ask health (never feed it to the reload gate or clear the attempt marker from it — immutable assets replay an old build's header → 2026-12-26「桌位配置」reload loop); no timed poll; mismatch → `clearPwaShellCaches` then one reload (SW `controllerchange` / tab visible / mount / fetch 同门闩；空 version 或 health 失败不刷); unfinished work defers it — open overlay (`useBodyScrollLock` / Ops `Modal`) and unsaved forms call `holdWebAppReload`, plus writes in flight and fields typed since the last successful write; search boxes must be `type="search"` so a filter does not block it; the page's version is fixed at first render (`router.refresh()` re-renders the layout with the new build's version, which would make the old document look current).

账号边界（登录成功 / 登出）sole `clearPwaShellCaches` —— `useAuthLogin` 跳转前与 `signOutAndRedirect` 各调一次；否则导航先画上个账号的缓存页（旧 slug → 401 → auto-exit 把新登录踢掉，2026-10-31 luckytee 登录两次）。

### Menu media storage + list thumb

sole storage entry `createMenuMediaStorage` (`@mesa/shared/menu-media-storage`; app binder `menuMediaStorage(admin)` in `menu-media-storage-server.ts`) for every `menu-images` object (dish photo / list thumb / dish videos / storefront cover+logo): `put` / `get` / `remove` / `list` / `publicRef` / `keyFromPublicRef`; provider sole env `MENU_MEDIA_STORAGE` (unset = Supabase Storage — store machines + local; `r2` = Cloudflare R2 behind `R2_PUBLIC_BASE_URL`, cloud only); ref parse sole `menuMediaKeyFromPublicRef` (Supabase shape always, R2 shape with base). List thumb: sole generator `renderMenuImageListVariant` (server sharp: ≤320 px webp, rotate, metadata stripped, 40 MP decode cap; GIF → list ref = detail ref) + key `menuImageListObjectKey`; written by `setMenuItemImage` on upload and by the sole catch-up `backfillMenuListImages` (`GET /api/cron/menu-list-images`, CRON_SECRET; on-prem daily cutover Phase 4 + Vercel cron). Display sole `resolveMenuImageThumbDisplayUrl` (≤`MENU_IMAGE_LIST_WELL_MAX_PX` 160 → `menuItemThumbRef`) / lookups `menuItemThumbRefLookupFromRows`. Cloud move sole `scripts/menu-media-r2-migrate.mjs` (runbook `docs/menu-media-r2.zh.md`). Never call `admin.storage.from('menu-images')` beside the adapter, never a browser-side list thumb, never a second ref parser.

### Sign-out scope

sole `signOutThisDevice`（`scope:'local'`）；never bare `auth.signOut()`（auth-js 默认 global，会踢掉共用账号的其他设备）。踢全部会话只走 admin `kickStaffUserSessions`。

### PWA guest table install

sole JSON shape `buildGuestTableManifest` in `site-manifest.ts`; sole path + URL builders `PWA_GUEST_TABLE_MANIFEST_PATH` / `guestTableMenuStartUrl` / `guestTableManifestHref` in `guest-table-pwa-manifest.ts` (middleware + menu/route — keep out of client shell SW); sole HTTP `mesa-pwa-guest-table.webmanifest`; menu `generateMetadata` points install at that href — never a second start_url builder or client-supplied start_url.

### PWA guest window title

sole label `formatGuestTableWindowTitle` (`店名 · 桌号` / no table → 店名) for menu `document.title` + guest manifest `name`; never append `— 菜单`; standalone clears `document.title` via sole `GuestTableStandaloneTitle` so Chrome does not show `name - title` twice.

### Middleware 静态 matcher 与 Ops Realtime 门铃

- `src/middleware.ts` 的 `config.matcher` 必须是静态字面量（SWC 忽略 `CallExpression`），由单测强绑 `buildMiddlewareMatcher()` 并排除 `/_next/static` 与 `.woff`/`.woff2`；`/api/health/live` 必须声明 `export const dynamic = 'force-dynamic'`。
- 敏感表（`restaurant_installations` / `store_upgrade_tasks`）不放开浏览器 RLS；Ops 实时刷新统一订阅零 PII 门铃表（`fleet_upgrade_signals`）→ 重新 `GET`。反代 `/realtime/v1/*` 必须 `header_up -Cookie` 防止 Cookie 叠加触发 HTTP 431。
