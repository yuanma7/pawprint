-- Lets someone delete their own account, and everything in it. It can't be undone.
create extension if not exists pgcrypto with schema extensions;

-- Photo files can only be removed through Supabase's Storage, not from here. So with the right password
-- this first lists the files that are left, for the app to remove, and only deletes the account once
-- there are none. Dogs, walks, places and shares, anonymous ones too, are deleted along with the account.
create function public.delete_my_account(password text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  files jsonb;
begin
  if me is null then
    raise exception 'Not signed in';
  end if;
  if not exists (
    select 1 from auth.users
    where id = me and encrypted_password = extensions.crypt(password, encrypted_password)
  ) then
    return jsonb_build_object('status', 'wrong_password');
  end if;

  select jsonb_agg(jsonb_build_object('bucket', bucket_id, 'path', name)) into files
  from (
    select bucket_id, name from storage.objects
    where owner_id = me::text
      or (bucket_id = 'photos' and (storage.foldername(name))[1] = me::text)
    limit 500
  ) as mine;
  if files is not null then
    return jsonb_build_object('status', 'files', 'files', files);
  end if;

  delete from auth.users where id = me;
  return jsonb_build_object('status', 'deleted');
end;
$$;

revoke execute on function public.delete_my_account(text) from public, anon;
grant execute on function public.delete_my_account(text) to authenticated;

-- Stops here if the passwords can't be checked, rather than when someone needs it.
select extensions.crypt('test', extensions.gen_salt('bf', 4)) is not null as ready;
