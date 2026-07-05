-- ============================================================
--  UPLVL — Row-Level Security hardening
--  Run in Supabase → SQL Editor. Review first: the first block DROPS every
--  existing policy on these four tables and recreates a known-good set, so
--  no stale/over-permissive policy can survive.
--
--  Guarantees after running:
--   • app_state  — you can only read/write YOUR OWN private data
--                  (habits, journal, bible, workouts, photos, …).
--   • profiles   — signed-in users can read the public "leaderboard card"
--                  (name/level/rank/streak + invite code) so friends work,
--                  but nobody can create or edit a profile that isn't theirs.
--   • friendships— you can only see friendships you're part of, and can only
--                  create one where YOU are user_a (no faking others' friends).
--   • waitlist   — anyone may add their email (public sign-up), but NOBODY can
--                  read the list back through the API.
-- ============================================================

-- 1) Clean slate: drop all existing policies on these tables.
do $$
declare r record;
begin
  for r in
    select policyname, tablename
    from pg_policies
    where schemaname = 'public'
      and tablename in ('app_state', 'profiles', 'friendships', 'waitlist')
  loop
    execute format('drop policy if exists %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- 2) Make sure RLS is ON for every table (denies everything until a policy allows it).
alter table public.app_state   enable row level security;
alter table public.profiles    enable row level security;
alter table public.friendships enable row level security;
alter table public.waitlist    enable row level security;

-- ---------- app_state: your private data ----------
create policy "app_state_select_own" on public.app_state
  for select to authenticated using (auth.uid() = user_id);
create policy "app_state_insert_own" on public.app_state
  for insert to authenticated with check (auth.uid() = user_id);
create policy "app_state_update_own" on public.app_state
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "app_state_delete_own" on public.app_state
  for delete to authenticated using (auth.uid() = user_id);

-- ---------- profiles: public leaderboard card (no private data lives here) ----------
-- Read: any signed-in user (needed to resolve an invite code and show a friend's name/rank).
create policy "profiles_select_authenticated" on public.profiles
  for select to authenticated using (true);
-- Write: only your own row.
create policy "profiles_insert_own" on public.profiles
  for insert to authenticated with check (auth.uid() = id);
create policy "profiles_update_own" on public.profiles
  for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);
-- (no delete policy = profile rows can't be deleted via the API)

-- ---------- friendships ----------
create policy "friendships_select_mine" on public.friendships
  for select to authenticated using (auth.uid() = user_a or auth.uid() = user_b);
create policy "friendships_insert_self" on public.friendships
  for insert to authenticated with check (auth.uid() = user_a);
create policy "friendships_delete_mine" on public.friendships
  for delete to authenticated using (auth.uid() = user_a or auth.uid() = user_b);

-- ---------- waitlist: public sign-up form (write-only) ----------
-- Make sure the optional columns the landing form sends exist (safe if already present).
alter table public.waitlist add column if not exists first_name text;
alter table public.waitlist add column if not exists phone text;
-- Anyone (even logged-out) may add themselves...
create policy "waitlist_insert_public" on public.waitlist
  for insert to anon, authenticated with check (true);
-- ...but there is deliberately NO select/update/delete policy, so the list can't be
-- read, altered, or wiped through the public key. (This closes the anon-DELETE hole.)

-- ============================================================
-- Optional: stop unlimited new signups once your own accounts exist.
-- (Dashboard) Authentication → Providers → Email → turn OFF "Enable sign-ups".
-- ============================================================
