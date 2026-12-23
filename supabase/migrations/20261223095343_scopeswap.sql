-- Behaviour here mirrors src/server/sqlite/repository.ts. tests/contract runs against both.
create schema scopeswap;
create extension if not exists pgcrypto with schema extensions;

create table scopeswap.workspaces (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references auth.users(id),
  settings jsonb not null check (jsonb_typeof(settings) = 'object'),
  updated_at timestamptz not null default now()
);

create table scopeswap.proposals (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references scopeswap.workspaces,
  status text not null default 'draft' check (status in ('draft','published','viewed','accepted','declined')),
  share_token text not null unique check (length(share_token) >= 32)
    default translate(encode(extensions.gen_random_bytes(24),'base64'),'+/','-_'),
  archived_at timestamptz,
  draft jsonb not null check (jsonb_typeof(draft) = 'object'),
  revision integer not null default 1 check (revision > 0),
  draft_dirty boolean not null default true,
  revision_open boolean not null default false,
  current_version_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check ((status = 'draft') = (current_version_id is null))
);
create index on scopeswap.proposals(workspace_id, updated_at desc);
create index on scopeswap.proposals(current_version_id);

create table scopeswap.proposal_versions (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references scopeswap.proposals on delete cascade,
  number integer not null check (number > 0),
  content jsonb not null check (jsonb_typeof(content) = 'object'),
  studio jsonb not null check (jsonb_typeof(studio) = 'object'),
  suggested_total_minor bigint not null check (suggested_total_minor >= 0),
  full_total_minor bigint not null check (full_total_minor >= 0),
  published_at timestamptz not null default now(),
  unique (proposal_id, number),
  unique (proposal_id, id),
  unique (proposal_id, id, number)
);
alter table scopeswap.proposals add foreign key (id,current_version_id)
  references scopeswap.proposal_versions(proposal_id,id);

create table scopeswap.configurations (
  id uuid primary key default gen_random_uuid(),
  seq bigint generated always as identity,
  proposal_id uuid not null references scopeswap.proposals on delete cascade,
  version_id uuid not null,
  version_number integer not null,
  client_name text not null,
  message text not null,
  snapshot jsonb not null,
  total_minor bigint generated always as ((snapshot->>'totalMinor')::bigint) stored not null check (total_minor >= 0),
  created_at timestamptz not null default now(),
  foreign key (proposal_id,version_id,version_number)
    references scopeswap.proposal_versions(proposal_id,id,number) on delete cascade
);
create index on scopeswap.configurations(proposal_id,seq desc);
create index on scopeswap.configurations(version_id);

create table scopeswap.acceptances (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references scopeswap.proposals on delete restrict,
  version_id uuid not null unique,
  version_number integer not null,
  client_name text not null check (client_name <> ''),
  snapshot jsonb not null,
  total_minor bigint generated always as ((snapshot->>'totalMinor')::bigint) stored not null check (total_minor >= 0),
  accepted_at timestamptz not null default now(),
  foreign key (proposal_id,version_id,version_number)
    references scopeswap.proposal_versions(proposal_id,id,number) on delete restrict
);
create index on scopeswap.acceptances(proposal_id,accepted_at desc);

create table scopeswap.activity (
  id bigint generated always as identity primary key,
  proposal_id uuid not null references scopeswap.proposals on delete cascade,
  type text not null check (type in ('created','duplicated','published','viewed','configuration_sent',
    'accepted','declined','archived','restored','revision_opened','link_replaced')),
  detail text not null,
  created_at timestamptz not null default clock_timestamp()
);
-- Handed out under the proposal's row lock, so activity ids and configuration seq follow real order.
create index on scopeswap.activity(proposal_id,id desc);

create function scopeswap.prevent_mutation() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  -- FK cascades run after the parent row disappears.
  if tg_op = 'DELETE' and tg_table_name <> 'acceptances'
     and not exists (select from scopeswap.proposals where id = old.proposal_id) then
    return old;
  end if;
  raise exception '% is immutable', tg_table_name using errcode = '23514';
end $$;
create trigger immutable before update or delete on scopeswap.proposal_versions
  for each row execute function scopeswap.prevent_mutation();
create trigger immutable before update or delete on scopeswap.acceptances
  for each row execute function scopeswap.prevent_mutation();
create trigger immutable before update or delete on scopeswap.activity
  for each row execute function scopeswap.prevent_mutation();

do $$
declare t text;
begin
  foreach t in array array['workspaces','proposals','proposal_versions','configurations','acceptances','activity'] loop
    execute format('alter table scopeswap.%I enable row level security', t);
    execute format('alter table scopeswap.%I force row level security', t);
  end loop;
  foreach t in array array['proposal_versions','configurations','acceptances','activity'] loop
    execute format('create policy owner_read on scopeswap.%I for select to authenticated
      using (proposal_id in (select id from scopeswap.proposals))', t);
  end loop;
end $$;
create policy owner_read on scopeswap.workspaces for select to authenticated
  using (owner_id = (select auth.uid()));
create policy owner_read on scopeswap.proposals for select to authenticated
  using (workspace_id in (select id from scopeswap.workspaces));

-- Internal helpers have no role grants. Writers take the lock first and read the clock second:
-- now() is fixed when a transaction starts, so one that waited would write a time in the past.
create function scopeswap.lock_owned(p_id uuid, p_owner uuid) returns scopeswap.proposals
language sql security definer set search_path = '' as $$
  select p.* from scopeswap.proposals p join scopeswap.workspaces w on w.id = p.workspace_id
  where p.id = p_id and w.owner_id = p_owner for update of p
$$;

create function scopeswap.log_event(p_id uuid, p_type text, p_detail text default '') returns void
language sql security definer set search_path = '' as $$
  insert into scopeswap.activity(proposal_id,type,detail) values (p_id,p_type,p_detail)
$$;

/* Workspace. Anonymous Supabase users also hold the authenticated role, so they are refused by name.
   Everything else an owner can do needs a workspace first. */
create function scopeswap.require_account() returns uuid
language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or coalesce(((select auth.jwt())->>'is_anonymous')::boolean,false) then
    raise exception 'a permanent account is required' using errcode = '42501';
  end if;
  return (select auth.uid());
end $$;

-- Creates the caller's workspace on their first visit and returns it on every later one.
create function scopeswap.ensure_workspace(p_settings jsonb) returns scopeswap.workspaces
language plpgsql security definer set search_path = '' as $$
declare
  v_owner uuid := scopeswap.require_account();
  w scopeswap.workspaces;
begin
  insert into scopeswap.workspaces(owner_id,settings) values (v_owner,p_settings) on conflict (owner_id) do nothing;
  select * into strict w from scopeswap.workspaces where owner_id = v_owner;
  return w;
end $$;

create function scopeswap.update_settings(p_settings jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into scopeswap.workspaces(owner_id,settings) values (scopeswap.require_account(),p_settings)
  on conflict (owner_id) do update set settings = excluded.settings, updated_at = now()
$$;

create function scopeswap.create_proposal(p_content jsonb, p_copied_from text default null)
returns scopeswap.proposals language plpgsql security definer set search_path = '' as $$
declare p scopeswap.proposals;
begin
  insert into scopeswap.proposals(workspace_id,draft)
    select id,p_content from scopeswap.workspaces where owner_id = (select auth.uid())
    returning * into p;
  if not found then raise exception 'no workspace' using errcode = '42501'; end if;
  perform scopeswap.log_event(p.id,case when p_copied_from is null then 'created' else 'duplicated' end,
    coalesce('Copied from ' || p_copied_from,''));
  return p;
end $$;

create function scopeswap.write_draft(p_id uuid, p_content jsonb, p_expected_revision integer, p_unlock boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  p scopeswap.proposals := scopeswap.lock_owned(p_id,(select auth.uid()));
begin
  if p.id is null then return '{"ok":false,"reason":"not_found"}'; end if;
  if not p_unlock and p.status = 'accepted' and not p.revision_open then return '{"ok":false,"reason":"locked"}'; end if;
  if p.revision is distinct from p_expected_revision then return '{"ok":false,"reason":"conflict"}'; end if;
  update scopeswap.proposals set draft = p_content, revision = revision + 1,
    draft_dirty = p_content is distinct from (select content from scopeswap.proposal_versions where id = p.current_version_id),
    revision_open = revision_open or (p_unlock and status = 'accepted'),
    updated_at = clock_timestamp() where id = p_id returning * into p;
  if p_unlock then perform scopeswap.log_event(p_id,'revision_opened'); end if;
  return jsonb_build_object('ok',true,'revision',p.revision,'savedAt',p.updated_at);
end $$;
create function scopeswap.save_draft(p_id uuid, p_content jsonb, p_expected_revision integer) returns jsonb
language sql security definer set search_path = '' as $$
  select scopeswap.write_draft(p_id,p_content,p_expected_revision,false)
$$;
create function scopeswap.open_revision(p_id uuid, p_content jsonb, p_expected_revision integer) returns jsonb
language sql security definer set search_path = '' as $$
  select scopeswap.write_draft(p_id,p_content,p_expected_revision,true)
$$;

create function scopeswap.set_archived(p_id uuid, p_archived boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare p scopeswap.proposals := scopeswap.lock_owned(p_id,(select auth.uid()));
begin
  if p.id is null or p_archived is null then return false; end if;
  if (p.archived_at is not null) = p_archived then return true; end if;
  update scopeswap.proposals set archived_at = case when p_archived then clock_timestamp() end where id = p_id;
  perform scopeswap.log_event(p_id,case when p_archived then 'archived' else 'restored' end);
  return true;
end $$;

create function scopeswap.delete_proposal(p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare p scopeswap.proposals := scopeswap.lock_owned(p_id,(select auth.uid()));
begin
  if p.id is null then return 'not_found'; end if;
  if exists (select from scopeswap.acceptances where proposal_id = p_id) then return 'has_acceptance'; end if;
  delete from scopeswap.proposals where id = p_id;
  return 'deleted';
end $$;

create function scopeswap.replace_share_token(p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare p scopeswap.proposals := scopeswap.lock_owned(p_id,(select auth.uid()));
begin
  if p.id is null then return null; end if;
  update scopeswap.proposals set share_token = default where id = p_id returning * into p;
  perform scopeswap.log_event(p_id,'link_replaced');
  return p.share_token;
end $$;

-- Server only. It vouches for the totals and names the owner, whom it has authenticated.
create function scopeswap.publish(p_owner uuid, p_id uuid, p_expected_revision integer, p_studio jsonb,
  p_suggested_total_minor bigint, p_full_total_minor bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  p scopeswap.proposals := scopeswap.lock_owned(p_id,p_owner);
  v scopeswap.proposal_versions;
  v_at timestamptz := clock_timestamp();
begin
  if p.id is null then return '{"ok":false,"reason":"not_found"}'; end if;
  if p.status = 'accepted' and not p.revision_open then return '{"ok":false,"reason":"locked"}'; end if;
  if p.revision is distinct from p_expected_revision then return '{"ok":false,"reason":"conflict"}'; end if;
  insert into scopeswap.proposal_versions(proposal_id,number,content,studio,suggested_total_minor,full_total_minor,published_at)
    select p_id,coalesce(max(number),0)+1,p.draft,p_studio,p_suggested_total_minor,p_full_total_minor,v_at
    from scopeswap.proposal_versions where proposal_id = p_id returning * into v;
  update scopeswap.proposals set status = 'published', current_version_id = v.id, revision = revision + 1,
    draft_dirty = false, revision_open = false, updated_at = v_at where id = p_id returning * into p;
  perform scopeswap.log_event(p_id,'published','Version ' || v.number);
  return jsonb_build_object('ok',true,'version',to_jsonb(v),'revision',p.revision);
end $$;

-- Client side, server only. The share token travels in the request body, never in a URL that gets logged.
-- Reads through a token reach that proposal alone: another proposal's version id finds nothing.
create function scopeswap.open_link(p_token text, p_version_id uuid default null) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('proposal',to_jsonb(p),'version',to_jsonb(v),'acceptance',to_jsonb(a))
  from scopeswap.proposals p
  join scopeswap.proposal_versions v on v.proposal_id = p.id and v.id = coalesce(p_version_id,p.current_version_id)
  left join scopeswap.acceptances a on a.version_id = v.id
  where p.share_token = p_token
$$;

create function scopeswap.record_view(p_token text, p_version_id uuid) returns void
language sql security definer set search_path = '' as $$
  with seen as (
    update scopeswap.proposals set status = 'viewed'
    where share_token = p_token and current_version_id = p_version_id and status = 'published' and archived_at is null
    returning id
  )
  insert into scopeswap.activity(proposal_id,type,detail)
    select seen.id,'viewed','Version ' || v.number from seen join scopeswap.proposal_versions v on v.id = p_version_id
$$;

-- Every client decision locks the same row as publishing, archiving and link replacement.
create function scopeswap.decide(p_kind text, p_token text, p_version_id uuid, p_today date,
  p_client_name text, p_text text, p_snapshot jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  p scopeswap.proposals;
  v scopeswap.proposal_versions;
  v_at timestamptz;
  result_id uuid;
begin
  select * into p from scopeswap.proposals where share_token = p_token for update;
  v_at := clock_timestamp();
  if p.id is null or p.current_version_id is null or (p.archived_at is not null and p.status <> 'accepted') then
    return '{"ok":false,"reason":"not_found"}';
  end if;
  if p.current_version_id is distinct from p_version_id then return '{"ok":false,"reason":"stale"}'; end if;
  if p.status in ('accepted','declined') then return jsonb_build_object('ok',false,'reason',p.status); end if;
  select * into strict v from scopeswap.proposal_versions where id = p_version_id;
  if p_today is null or (v.content->>'expiresOn')::date < p_today then return '{"ok":false,"reason":"expired"}'; end if;

  case p_kind
    when 'accepted' then
      insert into scopeswap.acceptances(proposal_id,version_id,version_number,client_name,snapshot,accepted_at)
        values (p.id,v.id,v.number,p_client_name,p_snapshot,v_at) returning id into result_id;
      -- An unpublished draft is kept but locked. The studio can pick it up again in a new revision.
      update scopeswap.proposals set status = 'accepted', revision_open = false, revision = revision + 1,
        updated_at = v_at where id = p.id;
      perform scopeswap.log_event(p.id,'accepted',p_client_name || ' accepted version ' || v.number);
    when 'declined' then
      result_id := p.id;
      update scopeswap.proposals set status = 'declined', updated_at = v_at where id = p.id;
      perform scopeswap.log_event(p.id,'declined',
        p_client_name || case when coalesce(p_text,'') = '' then ' declined' else ': ' || p_text end);
    when 'configuration_sent' then
      if (select count(*) from scopeswap.configurations where version_id = v.id) >= 20 then
        return '{"ok":false,"reason":"limit"}';
      end if;
      insert into scopeswap.configurations(proposal_id,version_id,version_number,client_name,message,snapshot,created_at)
        values (p.id,v.id,v.number,p_client_name,p_text,p_snapshot,v_at) returning id into result_id;
      update scopeswap.proposals set updated_at = v_at where id = p.id;
      perform scopeswap.log_event(p.id,'configuration_sent',p_client_name || ' sent a configuration');
  end case;
  return jsonb_build_object('ok',true,'id',result_id,'at',v_at);
end $$;

create function scopeswap.accept_proposal(p_token text, p_version_id uuid, p_today date, p_client_name text, p_snapshot jsonb)
returns jsonb language sql security definer set search_path = '' as $$
  select scopeswap.decide('accepted',p_token,p_version_id,p_today,p_client_name,null,p_snapshot)
$$;
create function scopeswap.decline_proposal(p_token text, p_version_id uuid, p_today date, p_client_name text, p_reason text)
returns jsonb language sql security definer set search_path = '' as $$
  select scopeswap.decide('declined',p_token,p_version_id,p_today,p_client_name,p_reason,null)
$$;
create function scopeswap.add_configuration(p_token text, p_version_id uuid, p_today date,
  p_client_name text, p_message text, p_snapshot jsonb)
returns jsonb language sql security definer set search_path = '' as $$
  select scopeswap.decide('configuration_sent',p_token,p_version_id,p_today,p_client_name,p_message,p_snapshot)
$$;

revoke all on schema scopeswap from public, anon, authenticated, service_role;
revoke all on all tables in schema scopeswap from public, anon, authenticated, service_role;
revoke all on all functions in schema scopeswap from public, anon, authenticated, service_role;
grant usage on schema scopeswap to authenticated, service_role;
grant select on scopeswap.workspaces, scopeswap.proposals, scopeswap.proposal_versions,
  scopeswap.acceptances, scopeswap.configurations, scopeswap.activity to authenticated;
-- The secret key gets these functions and no tables.
grant execute on function scopeswap.ensure_workspace, scopeswap.update_settings, scopeswap.create_proposal,
  scopeswap.save_draft, scopeswap.open_revision, scopeswap.set_archived, scopeswap.delete_proposal,
  scopeswap.replace_share_token to authenticated;
grant execute on function scopeswap.publish, scopeswap.open_link, scopeswap.record_view,
  scopeswap.accept_proposal, scopeswap.decline_proposal, scopeswap.add_configuration to service_role;
