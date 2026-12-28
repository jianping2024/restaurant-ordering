-- Pre-bills signed by the fiscal agent (consulta de mesa, CM). They are asked for before payment, so
-- there is no invoice ticket: the job itself carries the bill.
-- Contract: docs/technical/farvoo-fiscal-bill-sync-api.zh.md §7.

alter table public.bill_sync_jobs
  add column consulta_session_id uuid references public.table_sessions (id) on delete cascade,
  add constraint bill_sync_jobs_ticket_or_consulta
    check (ticket_id is null or consulta_session_id is null);

comment on column public.bill_sync_jobs.consulta_session_id is
  'Set on pre-bill (CM) jobs only: the meal whose bill is printed.';

create index bill_sync_jobs_consulta_idx
  on public.bill_sync_jobs (consulta_session_id, created_at desc)
  where consulta_session_id is not null;

-- Asking again before the agent picked the job up replaces its content, so one sheet comes out.
create unique index bill_sync_jobs_consulta_pending_uidx
  on public.bill_sync_jobs (consulta_session_id)
  where consulta_session_id is not null and status = 'pending';

-- The table page listens to its own meal's jobs (filter on consulta_session_id).
alter table public.bill_sync_jobs replica identity full;
