import type { ReactNode } from 'react';

/** Sole guest fullscreen notice chrome (maintenance + load failure). */
export function CustomerFullscreenNotice({
  title,
  body,
  detail,
  action,
}: {
  title: string;
  body: string;
  detail?: string | null;
  action?: ReactNode;
}) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-brand-bg p-6">
      <div className="max-w-md text-center">
        <h1 className="text-2xl font-semibold text-brand-text">{title}</h1>
        <p className="mt-4 text-brand-text-muted">{body}</p>
        {detail ? <p className="mt-3 text-sm text-brand-text-muted">{detail}</p> : null}
        {action ? <div className="mt-6">{action}</div> : null}
      </div>
    </div>
  );
}
