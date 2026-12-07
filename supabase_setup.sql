-- =========================================================
-- IronLog — Setup Database Supabase (copia e incolla in SQL Editor)
-- Crea la tabella dati utente e attiva la sicurezza RLS
-- così ogni account vede e modifica SOLO i propri allenamenti.
-- =========================================================

create table if not exists public.user_gym_data (
  user_id uuid primary key references auth.users(id) on delete cascade,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- Attiva Row Level Security (fondamentale per privacy multi-utente!)
alter table public.user_gym_data enable row level security;

-- Ogni utente autenticato può leggere solo la propria riga
create policy "Utente legge i propri dati"
  on public.user_gym_data
  for select
  using (auth.uid() = user_id);

-- Ogni utente autenticato può inserire solo la propria riga
create policy "Utente inserisce i propri dati"
  on public.user_gym_data
  for insert
  with check (auth.uid() = user_id);

-- Ogni utente autenticato può aggiornare solo la propria riga
create policy "Utente aggiorna i propri dati"
  on public.user_gym_data
  for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
