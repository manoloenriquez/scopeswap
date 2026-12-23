begin;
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
  is_demo boolean not null default false,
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

-- Only the server prepares PublishInput. This slot has no API read/write grants.
create table scopeswap.publish_inputs (
  proposal_id uuid primary key references scopeswap.proposals on delete cascade,
  revision integer not null,
  studio jsonb not null check (jsonb_typeof(studio) = 'object'),
  suggested_total_minor bigint not null check (suggested_total_minor >= 0),
  full_total_minor bigint not null check (full_total_minor >= 0)
);

create table scopeswap.configurations (
  id uuid primary key default gen_random_uuid(),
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
create index on scopeswap.configurations(proposal_id,created_at desc);
create index on scopeswap.configurations(version_id);

create table scopeswap.acceptances (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references scopeswap.proposals on delete restrict,
  version_id uuid not null unique,
  version_number integer not null,
  client_name text not null,
  snapshot jsonb not null,
  total_minor bigint generated always as ((snapshot->>'totalMinor')::bigint) stored not null check (total_minor >= 0),
  accepted_at timestamptz not null default now(),
  foreign key (proposal_id,version_id,version_number)
    references scopeswap.proposal_versions(proposal_id,id,number) on delete restrict
);
create index on scopeswap.acceptances(proposal_id,accepted_at desc);

create table scopeswap.activity (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references scopeswap.proposals on delete cascade,
  proposal_title text not null,
  type text not null check (type in ('created','duplicated','published','viewed','configuration_sent',
    'accepted','declined','archived','restored','revision_opened','link_replaced')),
  detail text not null,
  created_at timestamptz not null default now()
);
create index on scopeswap.activity(proposal_id,created_at desc);
create index on scopeswap.activity(created_at desc);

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
  foreach t in array array['workspaces','proposals','publish_inputs','proposal_versions','configurations','acceptances','activity'] loop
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

-- Internal helpers have no role grants.
create function scopeswap.lock_owned(p_id uuid) returns scopeswap.proposals
language sql security definer set search_path = '' as $$
  select p.* from scopeswap.proposals p join scopeswap.workspaces w on w.id = p.workspace_id
  where p.id = p_id and w.owner_id = (select auth.uid()) for update of p
$$;

create function scopeswap.append_event(p scopeswap.proposals, kind text, detail text)
returns uuid language sql security definer set search_path = '' as $$
  insert into scopeswap.activity(proposal_id,proposal_title,type,detail)
  values (p.id,coalesce(p.draft->>'title',''),kind,detail) returning id
$$;

create function scopeswap.update_settings(p_settings jsonb) returns void
language sql security definer set search_path = '' as $$
  update scopeswap.workspaces set settings = p_settings, updated_at = now()
  where owner_id = (select auth.uid())
$$;

create function scopeswap.create_proposal(p_content jsonb, p_activity text, p_is_demo boolean default false)
returns scopeswap.proposals language plpgsql security definer set search_path = '' as $$
declare p scopeswap.proposals;
begin
  insert into scopeswap.proposals(workspace_id,draft,is_demo)
    select id,p_content,p_is_demo from scopeswap.workspaces where owner_id = (select auth.uid())
    returning * into p;
  if not found then return null; end if;
  perform scopeswap.append_event(p,'created',p_activity);
  return p;
end $$;

create function scopeswap.save_draft(p_id uuid, p_content jsonb, p_expected_revision integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare p scopeswap.proposals := scopeswap.lock_owned(p_id);
begin
  if p.id is null then return '{"ok":false,"reason":"not_found"}'; end if;
  if p.archived_at is not null or (p.status = 'accepted' and not p.revision_open) then
    return '{"ok":false,"reason":"locked"}';
  end if;
  if p.revision is distinct from p_expected_revision then return '{"ok":false,"reason":"conflict"}'; end if;
  update scopeswap.proposals set draft = p_content, revision = revision + 1, draft_dirty = true,
    updated_at = now() where id = p_id returning * into p;
  return jsonb_build_object('ok',true,'revision',p.revision,'savedAt',p.updated_at);
end $$;

create function scopeswap.prepare_publish(p_id uuid, p_expected_revision integer, p_studio jsonb,
  p_suggested_total_minor bigint, p_full_total_minor bigint)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform from scopeswap.proposals where id = p_id and revision = p_expected_revision for update;
  if not found then return false; end if;
  insert into scopeswap.publish_inputs values
    (p_id,p_expected_revision,p_studio,p_suggested_total_minor,p_full_total_minor)
    on conflict (proposal_id) do update set revision = excluded.revision, studio = excluded.studio,
      suggested_total_minor = excluded.suggested_total_minor, full_total_minor = excluded.full_total_minor;
  return true;
end $$;

create function scopeswap.publish(p_id uuid, p_expected_revision integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  p scopeswap.proposals := scopeswap.lock_owned(p_id);
  frozen scopeswap.publish_inputs;
  v scopeswap.proposal_versions;
begin
  if p.id is null then return '{"ok":false,"reason":"not_found"}'; end if;
  if p.archived_at is not null or (p.status = 'accepted' and not p.revision_open) then
    return '{"ok":false,"reason":"locked"}';
  end if;
  delete from scopeswap.publish_inputs where proposal_id = p_id and revision = p_expected_revision
    and revision = p.revision returning * into frozen;
  if not found then return '{"ok":false,"reason":"conflict"}'; end if;
  insert into scopeswap.proposal_versions(proposal_id,number,content,studio,suggested_total_minor,full_total_minor)
    select p_id,coalesce(max(number),0)+1,p.draft,frozen.studio,frozen.suggested_total_minor,frozen.full_total_minor
    from scopeswap.proposal_versions where proposal_id = p_id returning * into v;
  update scopeswap.proposals set status = 'published', current_version_id = v.id, revision = revision + 1,
    draft_dirty = false, revision_open = false, updated_at = now() where id = p_id returning * into p;
  perform scopeswap.append_event(p,'published','Version ' || v.number);
  return jsonb_build_object('ok',true,'version',to_jsonb(v),'revision',p.revision);
end $$;

create function scopeswap.open_revision(p_id uuid, p_content jsonb, p_expected_revision integer) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare p scopeswap.proposals := scopeswap.lock_owned(p_id);
begin
  if p.id is null or p.archived_at is not null then return '{"ok":false,"reason":"not_found"}'; end if;
  if p.revision is distinct from p_expected_revision then return '{"ok":false,"reason":"conflict"}'; end if;
  update scopeswap.proposals set draft = p_content, revision = revision + 1, revision_open = true,
    draft_dirty = true, updated_at = now() where id = p_id returning * into p;
  perform scopeswap.append_event(p,'revision_opened','New revision');
  return jsonb_build_object('ok',true,'revision',p.revision,'savedAt',p.updated_at);
end $$;

create function scopeswap.set_archived(p_id uuid, p_archived boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
declare p scopeswap.proposals := scopeswap.lock_owned(p_id);
begin
  if p.id is null or p_archived is null then return false; end if;
  if (p.archived_at is not null) = p_archived then return true; end if;
  update scopeswap.proposals set archived_at = case when p_archived then now() end, updated_at = now()
    where id = p_id;
  perform scopeswap.append_event(p,case when p_archived then 'archived' else 'restored' end,'');
  return true;
end $$;

create function scopeswap.delete_proposal(p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare p scopeswap.proposals := scopeswap.lock_owned(p_id);
begin
  if p.id is null then return 'not_found'; end if;
  if exists (select from scopeswap.acceptances where proposal_id = p_id) then return 'has_acceptance'; end if;
  delete from scopeswap.proposals where id = p_id;
  return 'deleted';
end $$;

create function scopeswap.replace_share_token(p_id uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare p scopeswap.proposals := scopeswap.lock_owned(p_id);
begin
  if p.id is null then return null; end if;
  update scopeswap.proposals set share_token = default, updated_at = now() where id = p_id returning * into p;
  perform scopeswap.append_event(p,'link_replaced','');
  return p.share_token;
end $$;

create function scopeswap.log_activity(p_id uuid, p_type text, p_detail text) returns void
language sql security definer set search_path = '' as $$
  select scopeswap.append_event(p,p_type,p_detail) from scopeswap.proposals p where p.id = p_id
$$;

-- All client actions serialize on the same row as publication, archive and token rotation.
create function scopeswap.client_action(p_kind text, p_token text, p_version_id uuid, p_today date,
  p_client_name text, p_detail text, p_snapshot jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  p scopeswap.proposals;
  v scopeswap.proposal_versions;
  result_id uuid;
  event_id uuid;
  failure text;
begin
  select * into p from scopeswap.proposals where share_token = p_token for update;
  failure := case
    when p.id is null or p.archived_at is not null or p.current_version_id is null then 'not_found'
    when p.current_version_id is distinct from p_version_id then 'stale'
    when p.status in ('accepted','declined') then p.status
    when p.status not in ('published','viewed') then 'not_found'
  end;
  if failure is not null then return jsonb_build_object('ok',false,'reason',failure); end if;
  select * into strict v from scopeswap.proposal_versions where id = p.current_version_id;
  if p_kind = 'viewed' and p_today is null then
    p_today := (now() at time zone (v.studio->>'timezone'))::date;
  end if;
  if p_today is null or (v.content->>'expiresOn')::date < p_today then
    return '{"ok":false,"reason":"expired"}';
  end if;

  -- Use the live title, even if the owner has already started editing a new draft.
  p.draft := v.content;
  case p_kind
    when 'viewed' then
      if p.status = 'viewed' then return '{"ok":true}'; end if;
    when 'accepted' then
      insert into scopeswap.acceptances(proposal_id,version_id,version_number,client_name,snapshot)
        values (p.id,v.id,v.number,p_client_name,p_snapshot) returning id into result_id;
    when 'configuration_sent' then
      if (select count(*) from scopeswap.configurations where version_id = v.id) >= 20 then
        return '{"ok":false,"reason":"limit"}';
      end if;
      insert into scopeswap.configurations(proposal_id,version_id,version_number,client_name,message,snapshot)
        values (p.id,v.id,v.number,p_client_name,p_detail,p_snapshot) returning id into result_id;
    when 'declined' then null;
  end case;
  if p_kind <> 'configuration_sent' then
    update scopeswap.proposals set status = p_kind,
      revision_open = case when p_kind = 'accepted' then false else revision_open end,
      updated_at = now() where id = p.id;
  else
    update scopeswap.proposals set updated_at = now() where id = p.id;
  end if;
  -- COALESCE short-circuits, so always append before choosing the result ID.
  event_id := scopeswap.append_event(p,p_kind,concat_ws(' · ',p_client_name,nullif(p_detail,'')));
  return jsonb_build_object('ok',true,'id',coalesce(result_id,event_id),'at',now());
end $$;

create function scopeswap.record_view(p_token text, p_version_id uuid, p_today date default null)
returns jsonb language sql security definer set search_path = '' as $$
  select scopeswap.client_action('viewed',p_token,p_version_id,p_today,null,null,null)
$$;
create function scopeswap.accept_proposal(p_token text, p_version_id uuid, p_today date, p_client_name text, p_snapshot jsonb)
returns jsonb language sql security definer set search_path = '' as $$
  select scopeswap.client_action('accepted',p_token,p_version_id,p_today,p_client_name,null,p_snapshot)
$$;
create function scopeswap.decline_proposal(p_token text, p_version_id uuid, p_today date, p_client_name text, p_reason text)
returns jsonb language sql security definer set search_path = '' as $$
  select scopeswap.client_action('declined',p_token,p_version_id,p_today,p_client_name,p_reason,null)
$$;
create function scopeswap.add_configuration(p_token text, p_version_id uuid, p_today date,
  p_client_name text, p_message text, p_snapshot jsonb)
returns jsonb language sql security definer set search_path = '' as $$
  select scopeswap.client_action('configuration_sent',p_token,p_version_id,p_today,p_client_name,p_message,p_snapshot)
$$;

create function scopeswap.get_public_proposal(p_token text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'status',p.status, 'timezone',v.studio->>'timezone',
    'versionId',v.id, 'number',v.number, 'publishedAt',v.published_at,
    'studio',v.studio, 'content',(v.content - 'internalNotes') #- '{client,email}',
    'acceptance',case when a.id is not null then jsonb_build_object(
      'snapshot',a.snapshot,'clientName',a.client_name,'acceptedAt',a.accepted_at) end
  )
  from scopeswap.proposals p
  join scopeswap.proposal_versions v on v.id = p.current_version_id
  left join scopeswap.acceptances a on a.version_id = v.id
  where p.share_token = p_token and p.archived_at is null
$$;

revoke all on schema scopeswap from public, anon, authenticated, service_role;
revoke all on all tables in schema scopeswap from public, anon, authenticated, service_role;
revoke all on all functions in schema scopeswap from public, anon, authenticated, service_role;
grant usage on schema scopeswap to authenticated, service_role;
grant select on scopeswap.workspaces, scopeswap.proposals, scopeswap.proposal_versions,
  scopeswap.acceptances, scopeswap.configurations, scopeswap.activity to authenticated, service_role;
grant execute on function scopeswap.update_settings, scopeswap.create_proposal, scopeswap.save_draft,
  scopeswap.publish, scopeswap.open_revision, scopeswap.set_archived, scopeswap.delete_proposal,
  scopeswap.replace_share_token to authenticated;
grant execute on function scopeswap.prepare_publish, scopeswap.log_activity, scopeswap.record_view,
  scopeswap.accept_proposal, scopeswap.decline_proposal, scopeswap.add_configuration,
  scopeswap.get_public_proposal to service_role;
commit;
