-- ============================================================================
-- Nexvar Studio — migration 0007: RLS tightening (Arena review, Dec 7, 2026)
--
-- Live verification on 2026-12-07 (Management API, project fjihuucawmqyosxrxvee)
-- found, with public sign-up ENABLED (disable_signup=false):
--   1. agent_runs still carried the 0003 stub policy "stub: owner full access"
--      (using(true) / with check(true), role public) and anon held full table
--      grants — any anonymous caller with the public anon key could read,
--      insert, update and DELETE every agent_runs row.
--   2. profiles.role DEFAULTED to 'owner' and anon/authenticated held
--      INSERT/UPDATE grants on the role column, while the profiles policies
--      allow inserting/updating one's own row — a self-registered user could
--      obtain an 'owner' profile, which is the key that unlocks the
--      credit_ledger and subscription_periods policies.
--   3. facts allowed ANY signed-in user to write/delete global facts
--      (channel_id is null) under the "global or owned channel" FOR ALL policy.
--
-- Snapshot of the pre-change live state:
--   supabase/snapshots/2026-12-07-pre-0007-policies.json
--
-- This migration follows the 0002 owner-scoped pattern. Worker writes go
-- through the service role, which bypasses RLS and is unaffected.
-- ============================================================================

-- --- 1. agent_runs: owner-role only, nothing for anon -----------------------
drop policy if exists "stub: owner full access" on public.agent_runs;

create policy "agent_runs: owner all" on public.agent_runs
  for all
  using (exists (select 1 from public.profiles p
                 where p.id = auth.uid() and p.role = 'owner'))
  with check (exists (select 1 from public.profiles p
                      where p.id = auth.uid() and p.role = 'owner'));

revoke all on table public.agent_runs from anon;

-- --- 2. profiles: role can no longer be self-assigned ------------------------
-- Least-privilege default for any future self-inserted profile row.
alter table public.profiles alter column role set default 'producer';

-- The app never writes profiles through a user session (profiles are created
-- by operator SQL / seeds), so end-user roles lose the role column entirely.
revoke insert (role), update (role) on table public.profiles from anon, authenticated;

-- Belt and braces: even if grants change again, a non-privileged database
-- role can never create an 'owner' profile or change any profile's role.
create or replace function public.profiles_guard_role()
returns trigger
language plpgsql
as $$
begin
  if current_role in ('anon', 'authenticated') then
    if tg_op = 'INSERT' then
      new.role := 'producer';
    elsif tg_op = 'UPDATE' and new.role is distinct from old.role then
      raise exception 'profile role is managed by the operator';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists profiles_guard_role on public.profiles;
create trigger profiles_guard_role
  before insert or update on public.profiles
  for each row execute function public.profiles_guard_role();

-- --- 3. facts: global facts are read-shared, owner-written ------------------
drop policy if exists "facts: global or owned channel" on public.facts;

create policy "facts: select global or owned" on public.facts
  for select
  using (channel_id is null
         or exists (select 1 from public.channels c
                    where c.id = facts.channel_id and c.owner_id = auth.uid()));

create policy "facts: insert owned or owner-global" on public.facts
  for insert
  with check ((channel_id is not null
               and exists (select 1 from public.channels c
                           where c.id = facts.channel_id and c.owner_id = auth.uid()))
              or (channel_id is null
                  and exists (select 1 from public.profiles p
                              where p.id = auth.uid() and p.role = 'owner')));

create policy "facts: update owned or owner-global" on public.facts
  for update
  using ((channel_id is not null
          and exists (select 1 from public.channels c
                      where c.id = facts.channel_id and c.owner_id = auth.uid()))
         or (channel_id is null
             and exists (select 1 from public.profiles p
                         where p.id = auth.uid() and p.role = 'owner')))
  with check ((channel_id is not null
               and exists (select 1 from public.channels c
                           where c.id = facts.channel_id and c.owner_id = auth.uid()))
              or (channel_id is null
                  and exists (select 1 from public.profiles p
                              where p.id = auth.uid() and p.role = 'owner')));

create policy "facts: delete owned or owner-global" on public.facts
  for delete
  using ((channel_id is not null
          and exists (select 1 from public.channels c
                      where c.id = facts.channel_id and c.owner_id = auth.uid()))
         or (channel_id is null
             and exists (select 1 from public.profiles p
                         where p.id = auth.uid() and p.role = 'owner')));
