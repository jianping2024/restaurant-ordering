'use client';

import type { ReactNode } from 'react';
import type {
  CustomerSplitRowDisplay,
  CustomerTableSettlementSummary,
} from '@/lib/customer-bill-split-display';
import type { GuestCalledTicket } from '@/lib/guest-claim';
import { formatGuestClaimQtyLabel } from '@/lib/guest-claim-qty-stack';
import type { UILanguage } from '@/lib/i18n';
import type { DishFeedbackReasonKey } from '@/lib/dish-feedback-reasons';
import type { GuestReviewableItem } from '@/lib/guest-reviewable-items';
import type { DishFeedbackVote } from '@/types';
import { CheckoutSubmittedHeroIllustration } from '@/components/menu/CheckoutSubmittedHeroIllustration';
import { CustomerSplitResultList } from '@/components/menu/CustomerSplitResultList';
import { CustomerOrderingHeader } from '@/components/menu/CustomerOrderingHeader';
import { GuestBillBottomDock } from '@/components/menu/GuestBillBottomDock';
import { Button } from '@/components/ui/Button';
import { MenuItemListThumb } from '@/components/dashboard/MenuItemListThumb';
import { customerMenuShellRootClass } from '@/lib/customer-menu-chrome-layout';

export type BillCheckoutSubmittedCopy = {
  checkoutSubmittedHint: string;
  totalLabel: string;
  splitResult: string;
  splitResultAmountNote: string;
  splitPaid: string;
  splitPartialPaid: string;
  splitAmountBreakdown: string;
  feedbackTitle: string;
  feedbackHint: string;
  feedbackSkip: string;
  feedbackSubmit: string;
  feedbackThanks: string;
  thumbsUp: string;
  thumbsDown: string;
  noFeedbackItems: string;
};

interface Props {
  restaurantName: string;
  displayName: string;
  tableLabel: string;
  lang: UILanguage;
  copy: BillCheckoutSubmittedCopy;
  total: number;
  splitRows: CustomerSplitRowDisplay[];
  /** By-item only: whole-table collected / called / unclaimed under the total. */
  tableSummary: CustomerTableSettlementSummary | null;
  tableSummaryCopy: { collected: string; called: string; unclaimed: string; mine: string };
  /** Whole table with coupons: what the total was made of. */
  couponSummary: { originalLabel: string; original: number; couponLabel: string; saved: number } | null;
  /** Membership card slot under the total. */
  memberCard?: ReactNode;
  /** By-item only: dishes of this phone's current unpaid called ticket, above the total. */
  calledTicket: GuestCalledTicket | null;
  /** `{name}` template, e.g. `{name} 的账单`. */
  calledTicketTitle: string;
  /** `{adults}` / `{children}` template for buffet headcount lines. */
  buffetGuestCounts: string;
  backHref: string;
  backLabel: string;
  /** This phone called its ticket — ordering paused until staff unlocks. */
  heldHint?: string | null;
  showFeedback: boolean;
  reviewableItems: GuestReviewableItem[];
  feedbackDraft: Record<string, { vote?: DishFeedbackVote; reasons: DishFeedbackReasonKey[] }>;
  feedbackReasonLabels: Record<DishFeedbackReasonKey, string>;
  feedbackReasonKeys: readonly DishFeedbackReasonKey[];
  feedbackHydrating: boolean;
  feedbackSubmitted: boolean;
  feedbackSubmitting: boolean;
  selectedFeedbackCount: number;
  onVote: (menuItemId: string, vote: DishFeedbackVote) => void;
  onToggleReason: (menuItemId: string, reason: DishFeedbackReasonKey) => void;
  onSkipFeedback: () => void;
  onSubmitFeedback: () => void;
}

function SummaryLine({ label, amount }: { label: string; amount: number }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <dt className="text-brand-text-muted">{label}</dt>
      <dd className="mesa-money text-brand-text">
        {amount < 0 ? '−' : ''}€{Math.abs(amount).toFixed(2)}
      </dd>
    </div>
  );
}

export function BillCheckoutSubmittedScreen({
  restaurantName,
  displayName,
  tableLabel,
  lang,
  copy,
  total,
  splitRows,
  tableSummary,
  tableSummaryCopy,
  couponSummary,
  memberCard = null,
  calledTicket,
  calledTicketTitle,
  buffetGuestCounts,
  backHref,
  backLabel,
  heldHint = null,
  showFeedback,
  reviewableItems,
  feedbackDraft,
  feedbackReasonLabels,
  feedbackReasonKeys,
  feedbackHydrating,
  feedbackSubmitted,
  feedbackSubmitting,
  selectedFeedbackCount,
  onVote,
  onToggleReason,
  onSkipFeedback,
  onSubmitFeedback,
}: Props) {
  return (
    <div
      data-guest-bill-page=""
      className={`min-h-screen bg-brand-bg ${customerMenuShellRootClass} pb-[calc(6rem+var(--mesa-customer-menu-bottom-safe))]`}
    >
      <CustomerOrderingHeader
        restaurantName={restaurantName}
        displayName={displayName}
        tableLabel={tableLabel}
        staffAssisted={null}
        headingSize="bill"
      />

      <main className="px-4 py-6 space-y-4">
        <section className="pt-2 text-center">
          <div className="mx-auto mb-4 flex justify-center">
            <CheckoutSubmittedHeroIllustration />
          </div>
          <p className="font-heading text-lg text-brand-gold leading-snug px-1">{copy.checkoutSubmittedHint}</p>
          {heldHint ? (
            <p className="mt-2 text-[14px] text-brand-text-muted leading-snug px-1">{heldHint}</p>
          ) : null}
        </section>

        {calledTicket ? (
          <section className="bg-brand-card border border-brand-border rounded-xl overflow-hidden">
            <div className="flex items-baseline justify-between gap-3 px-4 py-2.5 border-b border-brand-border">
              <h3 className="min-w-0 truncate text-[13px] font-medium text-brand-text">
                {calledTicketTitle.replace('{name}', calledTicket.name)}
              </h3>
              <span className="mesa-money shrink-0 text-brand-gold font-medium">
                €{calledTicket.amount.toFixed(2)}
              </span>
            </div>
            {calledTicket.lines.map((line) => (
              <div
                key={line.lineKey}
                className="flex items-center gap-3 px-4 py-2.5 border-b border-brand-border last:border-0"
              >
                <MenuItemListThumb item={{ image_url: line.imageUrl, emoji: line.emoji }} />
                <p className="min-w-0 flex-1 line-clamp-2 break-words text-sm text-brand-text">
                  {line.name}
                </p>
                <span className="shrink-0 text-[13px] tabular-nums text-brand-text-muted">
                  {line.mode === 'menu'
                    ? `×${formatGuestClaimQtyLabel(line.qty)}`
                    : buffetGuestCounts
                        .replace('{adults}', String(line.adults))
                        .replace('{children}', String(line.children))}
                </span>
                <span className="mesa-money shrink-0 w-16 text-right text-sm text-brand-text">
                  €{line.amount.toFixed(2)}
                </span>
              </div>
            ))}
          </section>
        ) : null}

        <section className="bg-brand-card border border-brand-border rounded-xl px-4 py-5 text-center">
          <p className="text-[13px] font-medium text-brand-text">{copy.totalLabel}</p>
          <p className="mesa-money text-3xl text-brand-gold mt-1">€{total.toFixed(2)}</p>
          {tableSummary ? (
            <dl className="mt-4 space-y-1.5 border-t border-brand-border pt-3 text-[13px]">
              <SummaryLine label={tableSummaryCopy.collected} amount={tableSummary.collected} />
              {tableSummary.called > 0 ? (
                <SummaryLine label={tableSummaryCopy.called} amount={tableSummary.called} />
              ) : null}
              {tableSummary.unclaimed > 0 ? (
                <SummaryLine label={tableSummaryCopy.unclaimed} amount={tableSummary.unclaimed} />
              ) : null}
            </dl>
          ) : null}
          {couponSummary ? (
            <dl
              className="mt-4 space-y-1.5 border-t border-brand-border pt-3 text-[13px]"
              data-testid="bill-coupon-summary"
            >
              <SummaryLine label={couponSummary.originalLabel} amount={couponSummary.original} />
              <SummaryLine label={couponSummary.couponLabel} amount={-couponSummary.saved} />
            </dl>
          ) : null}
        </section>

        {memberCard}

        <CustomerSplitResultList
          rows={splitRows}
          lang={lang}
          copy={{
            splitResult: copy.splitResult,
            splitResultAmountNote: copy.splitResultAmountNote,
            splitPaid: copy.splitPaid,
            splitPartialPaid: copy.splitPartialPaid,
            splitAmountBreakdown: copy.splitAmountBreakdown,
            mine: tableSummaryCopy.mine,
          }}
        />

        {showFeedback ? (
          <section className="bg-brand-card border border-brand-border rounded-xl p-4">
            <h3 className="text-brand-text font-medium">{copy.feedbackTitle}</h3>
            <p className="text-brand-text-muted text-[13px] mt-1">{copy.feedbackHint}</p>
            {reviewableItems.length === 0 ? (
              <p className="mt-3 text-[13px] text-brand-text-muted">{copy.noFeedbackItems}</p>
            ) : (
              <div className="mt-3 space-y-3">
                {reviewableItems.map((item) => {
                  const draft = feedbackDraft[item.menu_item_id];
                  const reasons = draft?.reasons ?? [];
                  return (
                    <div key={item.menu_item_id} className="rounded-lg border border-brand-border p-3">
                      <div className="flex items-center gap-3">
                        <MenuItemListThumb item={item} />
                        <p className="min-w-0 flex-1 line-clamp-2 break-words text-sm text-brand-text">
                          {item.name}
                        </p>
                        <span className="shrink-0 text-[13px] tabular-nums text-brand-text-muted">
                          ×{item.qtyLabel}
                        </span>
                      </div>
                      <div className="mt-3 grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => onVote(item.menu_item_id, 'up')}
                          className={`min-h-9 rounded-full border px-2 text-[13px] transition-colors ${
                            draft?.vote === 'up'
                              ? 'mesa-badge-success'
                              : 'border-brand-border text-brand-text-muted hover:text-brand-text'
                          }`}
                        >
                          👍 {copy.thumbsUp}
                        </button>
                        <button
                          type="button"
                          onClick={() => onVote(item.menu_item_id, 'down')}
                          className={`min-h-9 rounded-full border px-2 text-[13px] transition-colors ${
                            draft?.vote === 'down'
                              ? 'mesa-badge-danger'
                              : 'border-brand-border text-brand-text-muted hover:text-brand-text'
                          }`}
                        >
                          👎 {copy.thumbsDown}
                        </button>
                      </div>
                      {draft?.vote === 'down' ? (
                        <div className="mt-2 flex flex-wrap gap-2">
                          {feedbackReasonKeys.map((reason) => (
                            <button
                              key={reason}
                              type="button"
                              onClick={() => onToggleReason(item.menu_item_id, reason)}
                              className={`text-[13px] px-2 py-0.5 rounded-full border ${
                                reasons.includes(reason)
                                  ? 'mesa-badge-warning'
                                  : 'border-brand-border text-brand-text-muted hover:text-brand-text'
                              }`}
                            >
                              {feedbackReasonLabels[reason]}
                            </button>
                          ))}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}

            {feedbackSubmitted ? (
              <p className="mt-3 text-[13px] text-brand-text">{copy.feedbackThanks}</p>
            ) : null}

            {!feedbackHydrating && !feedbackSubmitted && reviewableItems.length > 0 ? (
              <div className="mt-4 flex items-center gap-2">
                <Button
                  variant="outline"
                  onClick={() => void onSkipFeedback()}
                  loading={feedbackSubmitting}
                  disabled={feedbackSubmitting}
                >
                  {copy.feedbackSkip}
                </Button>
                <Button
                  onClick={() => void onSubmitFeedback()}
                  loading={feedbackSubmitting}
                  disabled={feedbackSubmitting || selectedFeedbackCount === 0}
                >
                  {copy.feedbackSubmit}
                </Button>
              </div>
            ) : null}
          </section>
        ) : null}
      </main>

      <GuestBillBottomDock backHref={backHref} backLabel={backLabel} />
    </div>
  );
}
