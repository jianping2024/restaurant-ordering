import { Suspense } from 'react';
import AuditLogClient from './AuditLogClient';

export default function AuditPage() {
  return (
    <Suspense fallback={<p className="text-ops-subtle">加载中…</p>}>
      <AuditLogClient />
    </Suspense>
  );
}
