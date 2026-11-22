-- Fix: deleting an auth user failed because workspaces.owner_id references
-- profiles ON DELETE RESTRICT. Before the auth user is removed, transfer every
-- owned workspace to another member (prefer owner/admin/member/viewer). If the
-- workspace has no other member, delete it and let the normal cascades clean up.
--
-- A transaction-local flag lets the internal ownership transfer bypass the
-- workspace_members owner-protection trigger; normal clients still cannot
-- promote/demote owners.

create or replace function public.protect_workspace_owner()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if current_setting('app.allow_owner_change', true) = '1' then
    if tg_op = 'DELETE' then
      return old;
    end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    if old.role = 'owner' then
      if not public.is_ws_owner(old.workspace_id) then
        raise exception 'only the owner can remove an owner';
      end if;
      if exists (
        select 1 from public.workspaces w
        where w.id = old.workspace_id and w.owner_id = old.user_id
      ) then
        raise exception 'transfer workspace ownership before leaving';
      end if;
      if not exists (
        select 1 from public.workspace_members m
        where m.workspace_id = old.workspace_id
          and m.user_id <> old.user_id
          and m.role = 'owner'
      ) then
        raise exception 'workspace must keep at least one owner';
      end if;
    end if;
    return old;
  end if;

  if new.role = 'owner' and old.role <> 'owner'
     and not public.is_ws_owner(old.workspace_id) then
    raise exception 'only the owner can grant owner';
  end if;

  if old.role = 'owner' and new.role <> 'owner' then
    if exists (
      select 1 from public.workspaces w
      where w.id = old.workspace_id and w.owner_id = old.user_id
    ) then
      raise exception 'transfer workspace ownership before changing the owner role';
    end if;
    if not exists (
      select 1 from public.workspace_members m
      where m.workspace_id = old.workspace_id
        and m.user_id <> old.user_id
        and m.role = 'owner'
    ) then
      raise exception 'workspace must keep at least one owner';
    end if;
  end if;

  return new;
end;
$$;

create or replace function public.handle_user_delete()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  ws record;
  new_owner uuid;
begin
  perform set_config('app.allow_owner_change', '1', true);

  for ws in
    select id from public.workspaces where owner_id = old.id
  loop
    new_owner := null;

    select m.user_id into new_owner
    from public.workspace_members m
    where m.workspace_id = ws.id
      and m.user_id <> old.id
    order by case m.role
      when 'owner' then 0
      when 'admin' then 1
      when 'member' then 2
      else 3
    end, m.joined_at
    limit 1;

    if new_owner is not null then
      update public.workspaces
      set owner_id = new_owner
      where id = ws.id;

      update public.workspace_members
      set role = 'owner'
      where workspace_id = ws.id
        and user_id = new_owner;
    else
      delete from public.workspaces where id = ws.id;
    end if;
  end loop;

  return old;
end;
$$;

drop trigger if exists on_auth_user_deleting on auth.users;
create trigger on_auth_user_deleting
  before delete on auth.users
  for each row execute function public.handle_user_delete();

revoke all on function public.handle_user_delete() from public, anon, authenticated;
