-- Cotações diárias X -> BRL usadas só para EXIBIR métricas convertidas (ver lib/fx.ts).
-- RLS ligado e sem policies: só o servidor (service_role) lê e grava.
create table if not exists public.fx_rates (
  pair text not null,
  rate_date date not null,
  rate numeric not null,
  created_at timestamptz not null default now(),
  primary key (pair, rate_date)
);
alter table public.fx_rates enable row level security;
