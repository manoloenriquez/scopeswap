create role anon;
create role authenticated;
create role service_role bypassrls;
create schema auth;
create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$
  select (current_setting('request.jwt.claims',true)::jsonb->>'sub')::uuid
$$;
create function auth.jwt() returns jsonb language sql stable as $$
  select nullif(current_setting('request.jwt.claims',true),'')::jsonb
$$;
grant usage on schema auth to authenticated;
create schema extensions;
create extension pgcrypto schema extensions;

create function public.check_true(ok boolean, label text) returns void language plpgsql as $$
begin
  if ok is not true then raise exception 'FAIL %',label; end if;
  raise notice 'PASS %',label;
end $$;

create function public.rejects(command text, expected text, label text) returns void language plpgsql as $$
begin
  begin
    execute command;
  exception when others then
    if sqlstate = expected then raise notice 'PASS %',label; return; end if;
    raise exception 'FAIL %: unexpected % %',label,sqlstate,sqlerrm;
  end;
  raise exception 'FAIL %: succeeded',label;
end $$;
