-- DailyPlate accounts: one synced document per user.
-- Run once in the Supabase SQL Editor (Item 48). Safe to read: every user can only reach their own row.

create table if not exists public.user_data (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  doc jsonb not null,
  revision bigint not null default 1,
  schema_version int not null default 1,
  updated_at timestamptz not null default now(),
  constraint user_data_doc_size check (pg_column_size(doc) < 5000000)
);

-- Row-level security: without a matching policy nobody can read or write a row.
alter table public.user_data enable row level security;

create policy "user_data_select_own" on public.user_data
  for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "user_data_insert_own" on public.user_data
  for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "user_data_update_own" on public.user_data
  for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "user_data_delete_own" on public.user_data
  for delete to authenticated
  using ((select auth.uid()) = user_id);

-- Signed-out visitors (the anon role) get no access at all.
revoke all on table public.user_data from anon;
grant select, insert, update, delete on table public.user_data to authenticated;

-- Keep updated_at current on every change.
create or replace function public.user_data_touch()
  returns trigger
  language plpgsql
  set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger user_data_touch
  before update on public.user_data
  for each row execute function public.user_data_touch();

-- Delete account: removes the signed-in user's login; their user_data row goes with it (on delete cascade).
-- Runs with the owner's rights so no secret key is needed, but only ever deletes the caller (auth.uid()).
create or replace function public.delete_my_account()
  returns void
  language plpgsql
  security definer
  set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'not signed in';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;

revoke execute on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
