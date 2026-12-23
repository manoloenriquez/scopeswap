\o /dev/null
set search_path = scopeswap, public;
insert into auth.users values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb');
insert into workspaces(owner_id,settings) select id,'{"timezone":"UTC"}' from auth.users;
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
select rejects('select scopeswap.get_public_proposal(''x'')','42501','anon RPC denied');

set role authenticated;
set request.jwt.claims = '{"sub":"bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"}';
select id as b,share_token as tok from create_proposal('{"title":"First"}','New') \gset
select check_true(:'tok' ~ '^[a-zA-Z0-9_-]{32}$','192 bit URL-safe token');
select rejects('update proposals set status=''accepted''','42501','direct status update denied');
select rejects('update proposals set current_version_id=null','42501','direct version switch denied');
select rejects('update proposals set share_token=share_token','42501','direct token change denied');
select rejects('insert into proposal_versions default values','42501','direct version insert denied');
select rejects('insert into acceptances default values','42501','direct acceptance insert denied');
select rejects('select accept_proposal(null,null,null,null,null)','42501','owner acceptance RPC denied');
select rejects('select prepare_publish(null,null,null,0,0)','42501','owner cannot supply totals');
select check_true(publish(:'b',1)->>'reason' = 'conflict','publication needs server totals');
set role service_role;
select check_true(prepare_publish(:'b',1,'{"timezone":"Asia/Manila"}',10,20),'server prepares publish');
set role authenticated;
select publish(:'b',1)#>>'{version,id}' as v1 \gset
select check_true(save_draft(:'b','{"title":"Second","internalNotes":"private","client":{"name":"Pat","email":"secret"},"expiresOn":"2030-01-01"}',2)->>'revision'='3','draft saved');
select check_true(save_draft(:'b','{}',2)->>'reason'='conflict','stale draft rejected');
set role service_role;
select prepare_publish(:'b',3,'{"timezone":"Asia/Manila"}',20,30);
set role authenticated;
select publish(:'b',3)#>>'{version,id}' as v2 \gset
select check_true((select number=2 and suggested_total_minor=20 from proposal_versions where id=:'v2'),'second publication');
select check_true(open_revision(:'b','{"title":"Work in progress"}',4)->>'revision'='5','draft opened before decision');
select set_archived(:'b',true);
set role service_role;
select check_true(get_public_proposal(:'tok') is null and
  accept_proposal(:'tok',:'v2','2030-01-01','Pat','{}')->>'reason'='not_found','archived link disabled');
set role authenticated;
select set_archived(:'b',false);
select replace_share_token(:'b') as fresh \gset
set role service_role;
select check_true(accept_proposal(:'tok',:'v2','2030-01-01','Pat','{}')->>'reason'='not_found','replaced token rejected');
select check_true(doc->>'versionId'=:'v2' and doc->>'timezone'='Asia/Manila' and doc#>>'{content,client,name}'='Pat'
  and doc::text !~ 'private|secret|internalNotes|email|activity|First|versions','public response contains only sanitized current version')
  from get_public_proposal(:'fresh') doc;
select check_true(accept_proposal(:'fresh',:'v1','2030-01-01','Pat','{}')->>'reason'='stale','stale acceptance rejected');
select check_true(accept_proposal(:'fresh',:'v2','2030-01-02','Pat','{}')->>'reason'='expired','expired acceptance rejected');
select record_view(:'fresh',:'v2','2030-01-01');
select record_view(:'fresh',:'v2','2030-01-01');
select check_true(count(*)=1,'first view logged once') from activity where type='viewed';
select check_true(bool_and(add_configuration(:'fresh',:'v2','2030-01-01','Pat',n::text,'{"totalMinor":10}')->>'ok'='true'),
  '20 configurations allowed') from generate_series(1,20) n;
select check_true(add_configuration(:'fresh',:'v2','2030-01-01','Pat','','{}')->>'reason'='limit','configuration cap');
select rejects(format('select accept_proposal(%L,%L,date ''2030-01-01'',%L,%L)',:'fresh',:'v2','Pat','{"totalMinor":-1}'),
  '23514','negative acceptance total blocked');
select check_true(accept_proposal(:'fresh',:'v2','2030-01-01','Pat','{"totalMinor":10}')->>'ok'='true','accepted on expiry date');
select check_true(accept_proposal(:'fresh',:'v2','2030-01-01','Pat','{}')->>'reason'='accepted','double acceptance rejected');

set role authenticated;
set request.jwt.claims = '{"sub":"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"}';
select check_true((select count(*)=1 from workspaces) and not exists(select from proposals)
  and not exists(select from proposal_versions) and not exists(select from activity)
  and not exists(select from configurations) and not exists(select from acceptances),'A cannot read B rows');
select check_true(save_draft(:'b','{}',5)->>'reason'='not_found' and delete_proposal(:'b')='not_found'
  and not set_archived(:'b',true) and replace_share_token(:'b') is null
  and open_revision(:'b','{}',5)->>'reason'='not_found' and publish(:'b',5)->>'reason'='not_found','A cannot mutate B');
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
select check_true(save_draft(:'b','{}',5)->>'reason'='locked','accepted draft locked');
select check_true(open_revision(:'b','{}',3)->>'reason'='conflict','stale revision opening rejected');
select check_true(open_revision(:'b','{}',5)->>'revision'='6','revision opens and increments');
select check_true((select status='accepted' and current_version_id=:'v2' from proposals where id=:'b'),'accepted version remains live');
set role service_role;
select prepare_publish(:'b',6,'{"timezone":"UTC"}',0,0);
set role authenticated;
select check_true(publish(:'b',6)->>'ok'='true','republication succeeds');
select check_true(delete_proposal(:'b')='has_acceptance','historical acceptance prevents deletion');
select id as a,share_token as link from create_proposal('{}','Temporary') \gset
set role service_role;
select prepare_publish(:'a',1,'{"timezone":"UTC"}',0,0);
set role authenticated;
select publish(:'a',1)#>>'{version,id}' as v \gset
set role service_role;
select add_configuration(:'link',:'v',current_date,'Pat','','{"totalMinor":0}');
select decline_proposal(:'link',:'v',current_date,'Pat','Pass');
select check_true(accept_proposal(:'link',:'v',current_date,'Pat','{}')->>'reason'='declined','decline is final');
set role authenticated;
select check_true(delete_proposal(:'a')='deleted','unaccepted proposal deleted');
reset role;
select check_true(not exists(select from proposal_versions where proposal_id=:'a')
  and not exists(select from activity where proposal_id=:'a') and not exists(select from configurations where proposal_id=:'a'),
  'versions, activity and configurations cascade');
