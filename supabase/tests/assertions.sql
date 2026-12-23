\o /dev/null
set search_path = scopeswap, public;
\set A '\'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa\''
\set B '\'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb\''
insert into auth.users values (:A), (:B), ('cccccccc-cccc-cccc-cccc-cccccccccccc');
insert into workspaces(owner_id,settings) select id,'{"timezone":"UTC"}' from auth.users where id = :A;
select check_true(bool_and(relrowsecurity and relforcerowsecurity),'all tables force RLS')
  from pg_class where relnamespace = 'scopeswap'::regnamespace and relkind = 'r';
select check_true(not has_schema_privilege('anon','scopeswap','usage') and
  not exists(select from pg_class where relnamespace = 'scopeswap'::regnamespace and relkind = 'r'
    and has_table_privilege('anon',oid,'select,insert,update,delete,truncate')),'anon has no table access');
select check_true(bool_and(not has_function_privilege('anon',oid,'execute')),'anon cannot execute any function')
  from pg_proc where pronamespace = 'scopeswap'::regnamespace;
set role anon;
select check_true(current_user = 'anon','anonymous role active');
select rejects('select * from scopeswap.proposals','42501','anon read denied');
select rejects('select scopeswap.open_link(''x'')','42501','anon RPC denied');

set role authenticated;
set request.jwt.claims = '{"sub":"cccccccc-cccc-cccc-cccc-cccccccccccc","is_anonymous":true}';
select rejects('select ensure_workspace(''{}'')','42501','anonymous user gets no workspace');
select rejects('select update_settings(''{}'')','42501','anonymous user cannot save settings');
select rejects('select create_proposal(''{}'')','42501','no workspace, no proposal');
set request.jwt.claims = '{}';
select rejects('select ensure_workspace(''{}'')','42501','a token without a user gets no workspace');
set request.jwt.claims = '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"}';
select check_true((ensure_workspace('{"n":1}')).settings='{"n":1}' and (ensure_workspace('{"n":2}')).settings='{"n":1}','workspace created once');
select update_settings('{"n":3}');
select check_true((select settings from workspaces)='{"n":3}','settings saved');
select id as b,share_token as tok from create_proposal('{"title":"First"}') \gset
-- A token from before the user got a permanent account still says anonymous.
set request.jwt.claims = '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb","is_anonymous":true}';
select check_true(not exists(select from workspaces) and not exists(select from proposals) and not exists(select from activity),
  'anonymous token reads nothing, even for its own user');
select check_true(save_draft(:'b','{}',1)->>'reason'='not_found' and delete_proposal(:'b')='not_found'
  and not set_archived(:'b',true) and replace_share_token(:'b') is null,'anonymous token changes nothing, even for its own user');
select rejects('select create_proposal(''{}'')','42501','anonymous token creates nothing, even for its own user');
select rejects('select update_settings(''{}'')','42501','anonymous token keeps settings as they are');
set request.jwt.claims = '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"}';
select check_true((select type||detail from activity)='created','creation logged');
select check_true(:'tok' ~ '^[a-zA-Z0-9_-]{32}$','192 bit URL-safe token');
select rejects('update proposals set status=''accepted''','42501','direct status update denied');
select rejects('update proposals set current_version_id=null','42501','direct version switch denied');
select rejects('update proposals set share_token=share_token','42501','direct token change denied');
select rejects('insert into proposal_versions default values','42501','direct version insert denied');
select rejects('insert into acceptances default values','42501','direct acceptance insert denied');
select rejects('select accept_proposal(null,null,null,null,null)','42501','owner acceptance RPC denied');
select rejects('select publish(null,null,1,null,0,0)','42501','owner cannot supply totals');
select rejects('select open_link(''x'')','42501','owner cannot look up by token');
select rejects('select write_draft(null,null,1,true)','42501','internal helpers are not callable');
set role service_role;
select check_true(publish(:A,:'b',1,'{}',10,20)->>'reason'='not_found','the server cannot publish for the wrong owner');
select check_true(publish(:B,:'b',9,'{}',10,20)->>'reason'='conflict','stale publication rejected');
select publish(:B,:'b',1,'{"timezone":"Asia/Manila"}',10,20)#>>'{version,id}' as v1 \gset
set role authenticated;
select check_true(not draft_dirty,'published draft is clean') from proposals;
select check_true(save_draft(:'b','{"title":"Second","internalNotes":"private","client":{"name":"Pat","email":"secret"},"expiresOn":"2030-01-01"}',2)->>'revision'='3','draft saved');
select check_true(save_draft(:'b','{}',2)->>'reason'='conflict','stale draft rejected');
select check_true(draft_dirty,'edited draft is dirty') from proposals;
set role service_role;
select publish(:B,:'b',3,'{"timezone":"Asia/Manila"}',20,30)#>>'{version,id}' as v2 \gset
set role authenticated;
select check_true((select number=2 and suggested_total_minor=20 from proposal_versions where id=:'v2'),'second publication');
select check_true(open_revision(:'b','{"title":"Work in progress"}',4)->>'revision'='5','draft opened before decision');
select check_true(not revision_open,'only an accepted proposal needs unlocking') from proposals;
select set_archived(:'b',true);
set role service_role;
select check_true(accept_proposal(:'tok',:'v2','2030-01-01','Pat','{}')->>'reason'='not_found','archived link disabled');
set role authenticated;
select check_true(save_draft(:'b','{"title":"Work in progress"}',5)->>'revision'='6','archived draft can still be edited');
select set_archived(:'b',false);
select replace_share_token(:'b') as fresh \gset
select check_true(length(:'fresh')=32 and :'fresh'<>:'tok','link replaced');
set role service_role;
select check_true(accept_proposal(:'tok',:'v2','2030-01-01','Pat','{}')->>'reason'='not_found','replaced token rejected');
select check_true(open_link(:'tok') is null and open_link(:'fresh')#>>'{proposal,id}'=:'b' and open_link(:'fresh')#>>'{version,id}'=:'v2'
  and open_link(:'fresh',:'v1')#>>'{version,id}'=:'v1' and open_link(:'fresh',gen_random_uuid()) is null,'a link opens its own versions only');
select check_true(not exists(select from pg_class where relnamespace='scopeswap'::regnamespace and relkind='r'
  and has_table_privilege('service_role',oid,'select,insert,update,delete,truncate')),'the secret key has no table access');
select check_true(accept_proposal(:'fresh',:'v1','2030-01-01','Pat','{}')->>'reason'='stale','stale acceptance rejected');
select check_true(accept_proposal(:'fresh',:'v2','2030-01-02','Pat','{}')->>'reason'='expired','expired acceptance rejected');
select record_view(:'fresh',:'v1');
select record_view(:'fresh',:'v2');
select record_view(:'fresh',:'v2');
set role authenticated;
select check_true(count(*)=1 and min(detail)='Version 2','first view of the live version logged once') from activity where type='viewed';
set role service_role;
select check_true(bool_and(add_configuration(:'fresh',:'v2','2030-01-01','Pat',n::text,'{"totalMinor":10}')->>'ok'='true'),
  '20 configurations allowed') from generate_series(1,20) n;
select check_true(add_configuration(:'fresh',:'v2','2030-01-01','Pat','','{}')->>'reason'='limit','configuration cap');
select rejects(format('select accept_proposal(%L,%L,date ''2030-01-01'',%L,%L)',:'fresh',:'v2','Pat','{"totalMinor":-1}'),
  '23514','negative acceptance total blocked');
select check_true(accept_proposal(:'fresh',:'v2','2030-01-01','Pat','{"totalMinor":10}')->>'ok'='true','accepted on expiry date');
set role authenticated;
select check_true(revision=7 and draft_dirty and status='accepted','acceptance bumps the revision and keeps the draft') from proposals;
select check_true(detail='Pat accepted version 2','acceptance logged') from activity where type='accepted';
set role service_role;
select check_true(accept_proposal(:'fresh',:'v2','2030-01-01','Pat','{}')->>'reason'='accepted','double acceptance rejected');

set role authenticated;
set request.jwt.claims = '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"}';
select check_true((select count(*)=1 from workspaces) and not exists(select from proposals)
  and not exists(select from proposal_versions) and not exists(select from activity)
  and not exists(select from configurations) and not exists(select from acceptances),'A cannot read B rows');
select check_true(save_draft(:'b','{}',5)->>'reason'='not_found' and delete_proposal(:'b')='not_found'
  and not set_archived(:'b',true) and replace_share_token(:'b') is null
  and open_revision(:'b','{}',5)->>'reason'='not_found','A cannot mutate B');
reset role;
select rejects('update proposal_versions set content=content','23514','immutable versions');
select rejects('delete from proposal_versions','23514','direct version delete blocked');
select rejects('update acceptances set snapshot=snapshot','23514','immutable acceptances');
select rejects('delete from acceptances','23514','direct acceptance delete blocked');
select rejects('update activity set detail=detail','23514','immutable activity');
select rejects('delete from activity','23514','direct activity delete blocked');
select rejects('delete from proposals','23503','accepted proposal protected by FK');
set role authenticated;
set request.jwt.claims = '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"}';
select check_true(save_draft(:'b','{}',7)->>'reason'='locked','accepted draft locked');
select check_true(open_revision(:'b','{}',3)->>'reason'='conflict','stale revision opening rejected');
select check_true(open_revision(:'b','{}',7)->>'revision'='8','revision opens and increments');
select check_true((select status='accepted' and current_version_id=:'v2' from proposals where id=:'b'),'accepted version remains live');
set role service_role;
select check_true(publish(:B,:'b',8,'{}',0,0)->>'ok'='true','republication succeeds');
set role authenticated;
select check_true(delete_proposal(:'b')='has_acceptance','historical acceptance prevents deletion');
select id as a,share_token as link from create_proposal('{}','First') \gset
select check_true(type='duplicated' and detail='Copied from First','copy logged') from activity where proposal_id=:'a';
set role service_role;
select publish(:B,:'a',1,'{}',0,0)#>>'{version,id}' as v \gset
select add_configuration(:'link',:'v',current_date,'Pat','','{"totalMinor":0}');
select check_true(decline_proposal(:'link',:'v',current_date,'Pat','Pass')->>'id'=:'a','decline returns the proposal');
select check_true(accept_proposal(:'link',:'v',current_date,'Pat','{}')->>'reason'='declined','decline is final');
set role authenticated;
select check_true(array_agg(detail order by id)=array['Copied from First','Version 1','Pat sent a configuration','Pat: Pass'],'history reads as in SQLite') from activity where proposal_id=:'a';
select check_true(delete_proposal(:'a')='deleted','unaccepted proposal deleted');
reset role;
select check_true(not exists(select from proposal_versions where proposal_id=:'a')
  and not exists(select from activity where proposal_id=:'a') and not exists(select from configurations where proposal_id=:'a'),
  'versions, activity and configurations cascade');
