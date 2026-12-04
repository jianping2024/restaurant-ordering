'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { GeoOrderRestrictionFields } from '@mesa/shared';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { useLanguage } from '@/components/providers/LanguageProvider';
import {
  queryBrowserGeoPermissionState,
  subscribeBrowserGeoPermissionChange,
} from '@/lib/browser-geolocation';
import {
  guideStepsForCustomerGeoPlatform,
  messageForCustomerGeoFailure,
} from '@/lib/customer-geo-menu-access';
import {
  isCustomerGeoLocalDevHost,
  resolveCustomerGeoForOrder,
  type CustomerGeoOrderFailureDetail,
} from '@/lib/customer-geo-order';
import { detectCustomerGeoPlatform } from '@/lib/customer-geo-platform';
import type { OrderingChannel } from '@/lib/instore-takeaway';
import { MENU_PAGE_MESSAGES } from '@/lib/i18n/menu-page-messages';

type Props = {
  open: boolean;
  failure: CustomerGeoOrderFailureDetail | null;
  restaurant: GeoOrderRestrictionFields & { order_radius_meters?: number | null };
  orderingChannel?: OrderingChannel | string | null;
  onClose: () => void;
  /** Called immediately after a fresh location check succeeds inside the fence. */
  onResolved: () => void;
};

/**
 * Sole guest interactive geolocation recovery modal when order/round submit is blocked.
 * Supports gesture retry (re-triggers browser prompt when still askable), platform-specific
 * enable steps when remembered-denied, and automatic re-check on return from system/site settings.
 */
export function CustomerGeoPromptModal({
  open,
  failure,
  restaurant,
  orderingChannel,
  onClose,
  onResolved,
}: Props) {
  const { lang } = useLanguage();
  const t = MENU_PAGE_MESSAGES[lang];
  const [liveFailure, setLiveFailure] = useState<CustomerGeoOrderFailureDetail | null>(failure);
  const [retrying, setRetrying] = useState(false);
  const retryingRef = useRef(false);
  const wasHiddenRef = useRef(false);
  const onResolvedRef = useRef(onResolved);
  onResolvedRef.current = onResolved;

  useEffect(() => {
    setLiveFailure(failure);
    wasHiddenRef.current = false;
  }, [failure, open]);

  const platform = useMemo(() => detectCustomerGeoPlatform(), []);
  const active = liveFailure ?? failure;
  const reason = active?.reason ?? 'permission_denied';

  const runLocateCheck = useCallback(async () => {
    if (!open || retryingRef.current) return;
    retryingRef.current = true;
    setRetrying(true);
    try {
      const result = await resolveCustomerGeoForOrder({
        restaurant,
        isWaiterFlow: false,
        orderingChannel,
        isLocalDevHost: isCustomerGeoLocalDevHost(),
      });
      if (result.ok) {
        onResolvedRef.current();
        return;
      }
      setLiveFailure({
        reason: result.reason,
        distanceMeters: result.distanceMeters,
        maxRadiusMeters: result.maxRadiusMeters,
      });
    } finally {
      retryingRef.current = false;
      setRetrying(false);
    }
  }, [open, orderingChannel, restaurant]);

  useEffect(() => {
    if (!open || reason === 'not_supported') return;

    let cancelled = false;
    let unsubscribePerm = () => {};
    void subscribeBrowserGeoPermissionChange((state) => {
      if (cancelled) return;
      if (state === 'granted') {
        void runLocateCheck();
      }
    }).then((unsub) => {
      if (cancelled) {
        unsub();
        return;
      }
      unsubscribePerm = unsub;
    });

    const maybeAutoRetryOnReturn = async () => {
      if (cancelled) return;
      const perm = await queryBrowserGeoPermissionState();
      if (cancelled) return;
      if (perm === 'granted' || wasHiddenRef.current) {
        wasHiddenRef.current = false;
        void runLocateCheck();
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        wasHiddenRef.current = true;
        return;
      }
      if (document.visibilityState === 'visible') {
        void maybeAutoRetryOnReturn();
      }
    };

    const onPageShow = () => {
      void maybeAutoRetryOnReturn();
    };

    const onWindowBlur = () => {
      wasHiddenRef.current = true;
    };

    const onWindowFocus = () => {
      void maybeAutoRetryOnReturn();
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('blur', onWindowBlur);
    window.addEventListener('focus', onWindowFocus);

    return () => {
      cancelled = true;
      unsubscribePerm();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('blur', onWindowBlur);
      window.removeEventListener('focus', onWindowFocus);
    };
  }, [open, reason, runLocateCheck]);

  if (!open || !active) return null;

  const heading =
    reason === 'too_far'
      ? t.locationTooFar
      : reason === 'not_supported'
        ? t.locationNotSupported
        : t.locationPromptModalTitle;

  const primaryLabel =
    reason === 'permission_denied'
      ? t.locationPromptRetryAction
      : t.locationPromptRelocateAction;

  const guideSteps =
    reason === 'permission_denied' ? guideStepsForCustomerGeoPlatform(lang, platform) : [];

  const tooFarMessage =
    active.distanceMeters != null && active.maxRadiusMeters != null
      ? t.locationPromptTooFarDetail
          .replace('{distance}', String(active.distanceMeters))
          .replace('{radius}', String(active.maxRadiusMeters))
      : t.locationPromptTooFarNoDetail;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={heading}
      size="sm"
      footer={
        <div className="flex w-full flex-col gap-2">
          {reason !== 'not_supported' ? (
            <Button
              type="button"
              variant="gold"
              size="action"
              className="w-full"
              loading={retrying}
              onClick={() => void runLocateCheck()}
            >
              {primaryLabel}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            size="action"
            className="w-full"
            disabled={retrying}
            onClick={onClose}
          >
            {t.locationPromptCancel}
          </Button>
        </div>
      }
    >
      <div className="space-y-3 text-sm leading-relaxed text-brand-text">
        {reason === 'too_far' ? (
          <p>{tooFarMessage}</p>
        ) : reason === 'not_supported' ? (
          <p className="text-brand-text-muted">{messageForCustomerGeoFailure(lang, reason)}</p>
        ) : reason === 'check_failed' ? (
          <>
            <p className="font-medium">{t.locationCheckFailed}</p>
            <p className="text-brand-text-muted">{t.locationPromptCheckFailedHint}</p>
          </>
        ) : (
          <>
            <p className="font-medium">{t.locationPermissionDenied}</p>
            <p className="text-brand-text-muted">{t.locationPromptDeniedIntro}</p>
            <div className="rounded-xl border border-brand-border bg-brand-bg/60 p-3 text-[13px] text-brand-text">
              <ol className="space-y-1.5">
                {guideSteps.map((step) => (
                  <li key={step}>{step}</li>
                ))}
              </ol>
            </div>
            <p className="text-[13px] text-brand-text-muted">{t.locationPromptAutoReturnHint}</p>
          </>
        )}
      </div>
    </Modal>
  );
}
