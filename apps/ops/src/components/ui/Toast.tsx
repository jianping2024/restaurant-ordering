'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

export type ToastType = 'success' | 'error' | 'info';

interface ToastProps {
  message: string;
  type?: ToastType;
  duration?: number;
  onClose: () => void;
}

const TOAST_STYLES: Record<ToastType, string> = {
  success: 'border-ops-success-border/60 bg-ops-success-bg/95 text-ops-success-soft',
  error: 'border-ops-danger-border/70 bg-ops-danger-bg/95 text-ops-danger-soft',
  info: 'border-ops-accent-border/45 bg-ops-surface/95 text-ops-text',
};

const TOAST_ICONS: Record<ToastType, string> = {
  success: '✓',
  error: '!',
  info: 'i',
};

const TOAST_ICON_STYLES: Record<ToastType, string> = {
  success: 'bg-emerald-500/20 text-ops-success-soft',
  error: 'bg-red-500/20 text-ops-danger-soft',
  info: 'bg-amber-500/20 text-ops-accent-soft',
};

function Toast({ message, type = 'info', duration = 3000, onClose }: ToastProps) {
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    const fadeTimer = setTimeout(() => {
      setVisible(false);
    }, duration);
    const closeTimer = setTimeout(onClose, duration + 250);
    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(closeTimer);
    };
  }, [duration, onClose]);

  return (
    <div
      role={type === 'error' ? 'alert' : 'status'}
      className={`inline-flex min-w-[12rem] max-w-[calc(100vw-2rem)] items-center justify-center gap-2 rounded-lg border px-3.5 py-2.5 shadow-2xl transition-all duration-200 ${
        TOAST_STYLES[type]
      } ${visible ? 'translate-y-0 opacity-100' : 'translate-y-1 opacity-0'}`}
    >
      <span
        aria-hidden
        className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-bold ${TOAST_ICON_STYLES[type]}`}
      >
        {TOAST_ICONS[type]}
      </span>
      <p className="text-sm font-medium">{message}</p>
    </div>
  );
}

interface ToastItem {
  id: number;
  message: string;
  type: ToastType;
}

let nextToastId = 1;
let toastListeners: Array<(items: ToastItem[]) => void> = [];
let toasts: ToastItem[] = [];

export function showToast(message: string, type: ToastType = 'info') {
  const item: ToastItem = { id: nextToastId++, message, type };
  toasts = [...toasts, item];
  toastListeners.forEach((fn) => fn(toasts));
}

export function ToastContainer() {
  const [items, setItems] = useState<ToastItem[]>([]);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    toastListeners.push(setItems);
    setMounted(true);
    return () => {
      toastListeners = toastListeners.filter((fn) => fn !== setItems);
    };
  }, []);

  const remove = (id: number) => {
    toasts = toasts.filter((t) => t.id !== id);
    toastListeners.forEach((fn) => fn(toasts));
  };

  if (!mounted) return null;

  return createPortal(
    <div className="pointer-events-none fixed inset-x-0 bottom-6 z-[2147483647] flex flex-col items-center gap-2 px-4">
      {items.map((item) => (
        <div key={item.id} className="pointer-events-auto">
          <Toast message={item.message} type={item.type} onClose={() => remove(item.id)} />
        </div>
      ))}
    </div>,
    document.body,
  );
}
