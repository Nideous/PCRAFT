-- Run in the Supabase SQL editor.
create table if not exists public.saved_builds (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  build_name text not null,
  total_price numeric not null,
  budget numeric,
  currency text not null default 'PHP',
  use_case text,
  build_data jsonb not null,
  created_at timestamptz not null default now()
);

alter table public.saved_builds enable row level security;

create policy "Users can read own builds"
  on public.saved_builds for select
  using (auth.uid() = user_id);

create policy "Users can insert own builds"
  on public.saved_builds for insert
  with check (auth.uid() = user_id);

create policy "Users can delete own builds"
  on public.saved_builds for delete
  using (auth.uid() = user_id);


-- Allow logged-in users to use the table (RLS policies above limit them to their own rows)
grant usage on schema public to authenticated;
grant select, insert, delete on public.saved_builds to authenticated;
