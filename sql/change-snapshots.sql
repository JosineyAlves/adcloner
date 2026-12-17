-- "Últ. atualização": números exatos da campanha/conjunto no instante de cada alteração feita pelo
-- vmetrics (orçamento, ligar/pausar, lance). Ver lib/change-snapshots.ts.
-- RLS ligado e sem policies: só o servidor (service_role) lê e grava.
create table if not exists public.change_snapshots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  account_id text not null,
  entity_type text not null check (entity_type in ('campaign','adset')),
  entity_id text not null,
  action text not null check (action in ('budget','status','bid')),
  detail jsonb,
  currency text,
  spend numeric,
  revenue numeric,
  sales integer,
  profit numeric,
  roi numeric,
  created_at timestamptz not null default now()
);
create index if not exists change_snapshots_entity_idx
  on public.change_snapshots (user_id, entity_type, entity_id, created_at desc);
alter table public.change_snapshots enable row level security;
