-- Eventos de coordinación para la oficina visual de EvaluEdu.
-- No sustituye audit_events y no debe contener respuestas, notas, tokens ni datos de estudiantes.

create table if not exists public.agent_events (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null,
  sequence_no bigint generated always as identity,
  agent_id text not null check (agent_id in (
    'orchestrator', 'centinela', 'nexo', 'archivia', 'brujula',
    'sapiens', 'civitas', 'faro', 'fenix'
  )),
  event_type text not null check (event_type in (
    'task_assigned', 'working', 'result_ready', 'review_requested',
    'correction_required', 'blocked', 'approved', 'release_prepared'
  )),
  task_id text not null,
  message text not null default '',
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  unique (session_id, sequence_no)
);

create index if not exists agent_events_session_sequence_idx
  on public.agent_events (session_id, sequence_no);
create index if not exists agent_events_created_at_idx
  on public.agent_events (created_at desc);

create table if not exists public.agent_snapshots (
  session_id uuid not null,
  agent_id text not null check (agent_id in (
    'orchestrator', 'centinela', 'nexo', 'archivia', 'brujula',
    'sapiens', 'civitas', 'faro', 'fenix'
  )),
  status text not null check (status in ('idle', 'working', 'delivering', 'reviewing', 'blocked', 'approved')),
  task_id text,
  message text not null default '',
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default timezone('utc', now()),
  primary key (session_id, agent_id)
);

create index if not exists agent_snapshots_updated_at_idx
  on public.agent_snapshots (updated_at desc);

alter table public.agent_events enable row level security;
alter table public.agent_snapshots enable row level security;

-- La oficina puede observar eventos solo con una sesión autenticada de personal.
-- Los escritores reales usarán una Edge Function/RPC con validación de ATLAS; el cliente visual no inserta.
drop policy if exists "agent_events_staff_select" on public.agent_events;
create policy "agent_events_staff_select"
on public.agent_events for select to authenticated
using (
  exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and (p.role in ('admin', 'teacher') or 'admin' = any(p.roles) or 'teacher' = any(p.roles))
  )
);

drop policy if exists "agent_snapshots_staff_select" on public.agent_snapshots;
create policy "agent_snapshots_staff_select"
on public.agent_snapshots for select to authenticated
using (
  exists (
    select 1 from public.profiles p
    where p.id = auth.uid()
      and (p.role in ('admin', 'teacher') or 'admin' = any(p.roles) or 'teacher' = any(p.roles))
  )
);

-- Los eventos son históricos: no se actualizan ni se borran desde el cliente.
drop policy if exists "agent_events_no_client_insert" on public.agent_events;
drop policy if exists "agent_events_no_client_update" on public.agent_events;
drop policy if exists "agent_events_no_client_delete" on public.agent_events;
drop policy if exists "agent_snapshots_no_client_insert" on public.agent_snapshots;
drop policy if exists "agent_snapshots_no_client_update" on public.agent_snapshots;
drop policy if exists "agent_snapshots_no_client_delete" on public.agent_snapshots;

-- Realtime publica cambios, pero RLS sigue controlando la lectura.
alter table public.agent_events replica identity full;
alter table public.agent_snapshots replica identity full;

do $$
begin
  alter publication supabase_realtime add table public.agent_events;
exception when duplicate_object then null;
end $$;

do $$
begin
  alter publication supabase_realtime add table public.agent_snapshots;
exception when duplicate_object then null;
end $$;
