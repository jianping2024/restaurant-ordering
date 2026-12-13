'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ensureTableQrCodes,
  generateTableQrDataUrl,
  generateStaffLoginQrDataUrl,
  type TableQrTarget,
} from '@/lib/table-menu-qr';

export function useTableQrCodes(targets: readonly TableQrTarget[], webOrigin: string) {
  const [qrCodes, setQrCodes] = useState<Record<string, string>>({});
  const targetKey = useMemo(
    () => targets.map((t) => `${t.id}:${t.short_code}`).join('|'),
    [targets],
  );

  useEffect(() => {
    let cancelled = false;

    setQrCodes((prev) => {
      const next: Record<string, string> = {};
      for (const target of targets) {
        if (prev[target.id]) next[target.id] = prev[target.id];
      }
      return next;
    });

    void (async () => {
      await Promise.all(
        targets.map(async (target) => {
          const dataUrl = await generateTableQrDataUrl(target, webOrigin);
          if (cancelled) return;
          setQrCodes((prev) =>
            prev[target.id] === dataUrl ? prev : { ...prev, [target.id]: dataUrl },
          );
        }),
      );
    })();

    return () => {
      cancelled = true;
    };
  }, [targetKey, targets, webOrigin]);

  const ensureAll = useCallback(async () => {
    const codes = await ensureTableQrCodes(targets, webOrigin);
    setQrCodes((prev) => ({ ...prev, ...codes }));
    return codes;
  }, [targets, webOrigin]);

  return { qrCodes, ensureAll };
}

export function useStaffLoginQr(slug: string, webOrigin: string) {
  const [staffLoginQr, setStaffLoginQr] = useState('');

  useEffect(() => {
    let cancelled = false;
    void generateStaffLoginQrDataUrl(slug, webOrigin).then((dataUrl) => {
      if (!cancelled) setStaffLoginQr(dataUrl);
    });
    return () => {
      cancelled = true;
    };
  }, [slug, webOrigin]);

  return staffLoginQr;
}
