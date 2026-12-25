/**
 * Phase 4: verify close-table UI wiring (ConfirmModal, confirm_checkout_close, i18n, no kitchen block).
 * Usage: node scripts/phase4-table-session-close-ui.mjs
 */
import { readFileSync } from 'fs';

const ROOT = new URL('..', import.meta.url).pathname;

function read(rel) {
  return readFileSync(`${ROOT}/${rel}`, 'utf8');
}

function assertContains(name, text, pattern, pass) {
  const ok = pattern.test(text);
  pass.push({ check: name, pass: ok });
  return ok;
}

function assertNotContains(name, text, pattern, pass) {
  const ok = !pattern.test(text);
  pass.push({ check: name, pass: ok });
  return ok;
}

function main() {
  const pass = [];
  const waiter = read('apps/web/src/components/waiter/WaiterTableDetail.tsx');
  const waiterLayout = read('apps/web/src/components/waiter/WaiterTableDetailLayout.tsx');
  const owner = read('apps/web/src/components/dashboard/checkout/CheckoutRequestDetail.tsx');
  const closeAction = read('apps/web/src/components/dashboard/CloseTableSessionAction.tsx');
  const messages = read('apps/web/src/lib/i18n/messages.ts');
  const uiLib = read('apps/web/src/lib/close-table-session-ui.ts');

  assertContains('waiter CloseTableSessionAction', waiterLayout, /CloseTableSessionAction/, pass);
  assertContains('waiter isCheckoutPending prop', waiter, /isCheckoutPending=\{isCheckoutPending\}/, pass);
  assertNotContains('waiter shouldPromptCheckoutCloseConfirm', waiter, /shouldPromptCheckoutCloseConfirm/, pass);
  assertNotContains('waiter kitchen canCloseTableCard block', waiter, /canCloseTableCard/, pass);

  // Closing lives on the table page only; the checkout page must not grow a second close button.
  assertNotContains('checkout page has no close button', owner, /CloseTableSessionAction/, pass);
  assertNotContains('owner kitchen canClose block', owner, /card\.cooking > 0 \|\| card\.ready > 0/, pass);
  assertNotContains('owner force_reason (old phase3)', owner, /force_reason/, pass);
  assertNotContains('owner legacy checkout close modal state', owner, /setCheckoutCloseConfirmTableId/, pass);

  assertNotContains(
    'close action does not proactively open unpaid reason when checkout pending',
    closeAction,
    /reasonCloseEntry\s*=\s*[^;\n]*isCheckoutPending/,
    pass,
  );
  assertContains(
    'close action reasonCloseEntry comes only from closeConfirmEntry',
    closeAction,
    /const reasonCloseEntry = closeConfirmEntry === 'reason';/,
    pass,
  );
  assertContains('close action unpaid checkout message key', closeAction, /closeTableUnpaidReasonMessageCheckout/, pass);

  for (const key of ['closeTableConfirmTitle', 'closeTableConfirmMessage', 'closeTableUnpaidReasonMessageCheckout', 'closeTableConfirmButton', 'closeTableCancel']) {
    assertContains(`orderHistory i18n ${key}`, messages, new RegExp(`${key}:`), pass);
  }

  assertNotContains('legacy checkout-only confirm title in orderHistory zh', messages, /closeTableCheckoutConfirmTitle:/, pass);

  assertContains('ui lib interpretCloseTableSessionResponse', uiLib, /interpretCloseTableSessionResponse/, pass);
  assertNotContains('ui lib shouldPromptCheckoutCloseConfirm', uiLib, /shouldPromptCheckoutCloseConfirm/, pass);

  const summary = {
    phase: 4,
    date: new Date().toISOString(),
    phase4_scope: {
      changes: [
        'Checkout-pending close relies on server response to decide unpaid reason',
        'confirm_close:true on reason dialog confirm',
        'CloseTableSessionAction on the table page only',
        'Shared interpretCloseTableSessionResponse for response handling',
        'Removed kitchen-based close button disable',
      ],
      unchanged: [
        'Server guard rules (Phase 3)',
        'Operational cleanup',
        'Demo mode local Supabase close branch',
        'Success refresh/toast flow',
      ],
    },
    checks: pass,
    all_pass: pass.every((c) => c.pass),
  };

  console.log(JSON.stringify(summary, null, 2));
  process.exit(summary.all_pass ? 0 : 1);
}

main();
