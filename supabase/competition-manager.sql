-- FatBrackets Competition Manager v1. Run after existing schema and admin-image-library.sql.
begin;
create table if not exists public.competitions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  source_bracket_id uuid references public.tournaments(id) on delete set null,
  source_name text not null,
  name text not null check (char_length(trim(name)) between 1 and 100),
  description text not null default '' check (char_length(description) <= 1000),
  size integer not null check (size in (4,8,16,32,64)),
  mode text not null check (mode in ('prediction','community','hybrid')),
  visibility text not null check (visibility in ('public','unlisted')),
  status text not null default 'draft' check (status in ('draft','registration','live','completed','cancelled')),
  current_round integer not null default 0,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz
);
create table if not exists public.competition_entries (
  competition_id uuid not null references public.competitions(id) on delete cascade,
  seed integer not null,
  name text not null,
  details text,
  image_url text,
  image_asset_id uuid references public.image_assets(id) on delete set null,
  primary key(competition_id,seed)
);
create table if not exists public.competition_predictions (
  competition_id uuid not null references public.competitions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  picks jsonb not null,
  submitted_at timestamptz not null default now(),
  primary key(competition_id,user_id)
);
create table if not exists public.competition_votes (
  competition_id uuid not null references public.competitions(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  round_number integer not null,
  match_number integer not null,
  seed integer not null,
  primary key(competition_id,user_id,round_number,match_number)
);
create table if not exists public.competition_results (
  competition_id uuid not null references public.competitions(id) on delete cascade,
  round_number integer not null,
  match_number integer not null,
  seed integer not null,
  first_votes integer not null default 0,
  second_votes integer not null default 0,
  method text not null,
  resolved_at timestamptz not null default now(),
  primary key(competition_id,round_number,match_number)
);
create index if not exists competition_owner_idx on public.competitions(owner_id);
create index if not exists competition_public_idx on public.competitions(visibility,status,created_at desc);
create index if not exists competition_vote_round_idx on public.competition_votes(competition_id,round_number,match_number,seed);
create index if not exists competition_entry_asset_idx on public.competition_entries(image_asset_id);
alter table public.competitions enable row level security;
alter table public.competition_entries enable row level security;
alter table public.competition_predictions enable row level security;
alter table public.competition_votes enable row level security;
alter table public.competition_results enable row level security;
-- RPC only: no client may directly modify state, results, ballots, or picks.
revoke all on public.competitions,public.competition_entries,public.competition_predictions,public.competition_votes,public.competition_results from public,anon,authenticated;

-- Mirrors App.tsx firstRoundSlotOrder (regional seeding for 32/64).
create or replace function public.competition_slot_order(p_size integer)
returns integer[] language plpgsql immutable set search_path = '' as $$
declare a integer[] := array[1,2]; b integer[] := '{}'; n integer := 4; s integer; r integer; limit_size integer := least(p_size,16);
begin
  while n <= limit_size loop
    b := '{}';
    foreach s in array a loop b := b || array[s,n+1-s]; end loop;
    a := b; n := n*2;
  end loop;
  b := '{}';
  for r in 0..(p_size/limit_size-1) loop
    foreach s in array a loop b := array_append(b,s+r*16); end loop;
  end loop;
  return b;
end $$;

create or replace function public.competition_create(p_bracket uuid,p_name text,p_description text,p_mode text,p_visibility text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare t public.tournaments%rowtype; cid uuid; n integer;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into t from public.tournaments where id=p_bracket and owner_id=auth.uid() for share;
  if not found then raise exception 'Choose a bracket you own'; end if;
  if t.bracket_size not in (4,8,16,32,64) then raise exception 'Unsupported bracket size'; end if;
  insert into public.competitions(owner_id,source_bracket_id,source_name,name,description,size,mode,visibility)
    values(auth.uid(),t.id,t.name,trim(p_name),coalesce(p_description,''),t.bracket_size,p_mode,p_visibility) returning id into cid;
  insert into public.competition_entries(competition_id,seed,name,details,image_url,image_asset_id)
    select cid,c.seed,c.name,c.details,c.image_url,c.image_asset_id from public.contestants c
    where c.tournament_id=t.id and c.seed between 1 and t.bracket_size and trim(c.name)<>'';
  get diagnostics n = row_count;
  if n<>t.bracket_size then raise exception 'Save a complete bracket with every entry named before creating a competition'; end if;
  return cid;
end $$;

-- Reuse the image deletion guard on snapshot entries; removing an image never changes a result.
drop trigger if exists competition_image_guard on public.competition_entries;
create trigger competition_image_guard before insert or update of image_asset_id,image_url on public.competition_entries
for each row execute function public.guard_contestant_image_reference();
create or replace function public.competition_clean_deleted_image()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.deletion_pending and not old.deletion_pending then
    update public.competition_entries set image_asset_id=null,image_url=null where image_asset_id=new.id or image_url=new.public_url;
  end if;
  return new;
end $$;
drop trigger if exists competition_clean_deleted_image on public.image_assets;
create trigger competition_clean_deleted_image after update of deletion_pending on public.image_assets
for each row execute function public.competition_clean_deleted_image();

create or replace function public.competition_list()
returns jsonb language sql stable security definer set search_path = '' as $$
 select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]'::jsonb)
 from (select c.id,c.owner_id,c.name,c.source_name,c.description,c.size,c.mode,c.visibility,c.status,c.current_round,c.created_at,
   (select count(*) from public.competition_predictions p where p.competition_id=c.id) as prediction_count
 from public.competitions c where c.owner_id=auth.uid()
 or (c.visibility='public' and c.status<>'draft' and c.status<>'cancelled')
 or (c.status<>'draft' and (exists(select 1 from public.competition_predictions p where p.competition_id=c.id and p.user_id=auth.uid())
 or exists(select 1 from public.competition_votes v where v.competition_id=c.id and v.user_id=auth.uid())))
 order by c.created_at desc limit 200) x;
$$;

create or replace function public.competition_get(p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare c public.competitions%rowtype; board jsonb; my_picks jsonb; my_votes jsonb;
begin
  select * into c from public.competitions where id=p_id;
  if not found or (c.status='draft' and c.owner_id is distinct from auth.uid()) then raise exception 'Competition not available'; end if;
  select picks into my_picks from public.competition_predictions where competition_id=p_id and user_id=auth.uid();
  select coalesce(jsonb_object_agg(round_number::text||'-'||match_number::text,seed),'{}'::jsonb) into my_votes
    from public.competition_votes where competition_id=p_id and user_id=auth.uid();
  if c.status in ('live','completed','cancelled') then
    select coalesce(jsonb_agg(to_jsonb(q) order by q.score desc,q.name,q.user_id),'[]'::jsonb) into board
    from (select p.user_id,coalesce(nullif(trim(pr.display_name),''),'Player '||left(p.user_id::text,6)) as name,
      coalesce(sum(case when p.picks->>(r.round_number::text||'-'||r.match_number::text)=r.seed::text then (1 << (r.round_number-1)) else 0 end),0) as score,
      count(r.seed) filter(where p.picks->>(r.round_number::text||'-'||r.match_number::text)=r.seed::text) as correct
      from public.competition_predictions p left join public.profiles pr on pr.id=p.user_id
      left join public.competition_results r on r.competition_id=p.competition_id
      where p.competition_id=p_id group by p.user_id,pr.display_name) q;
  else board := '[]'; end if;
  return jsonb_build_object('competition',case when c.owner_id=auth.uid() then to_jsonb(c) else to_jsonb(c)-'source_bracket_id' end,
    'entries',(select coalesce(jsonb_agg(jsonb_build_object('seed',seed,'name',name,'details',details,'image_url',image_url) order by seed),'[]'::jsonb) from public.competition_entries where competition_id=p_id),
    'order',public.competition_slot_order(c.size),
    'results',(select coalesce(jsonb_agg(to_jsonb(r) order by round_number,match_number),'[]'::jsonb) from public.competition_results r where competition_id=p_id),
    'my_picks',my_picks,'my_votes',my_votes,'leaderboard',board,
    'prediction_count',(select count(*) from public.competition_predictions where competition_id=p_id),
    'voter_count',(select count(distinct user_id) from public.competition_votes where competition_id=p_id and round_number=c.current_round));
end $$;

create or replace function public.competition_submit(p_id uuid,p_picks jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.competitions%rowtype; ord integer[]; r integer; m integer; a integer; b integer; v text; k text;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into c from public.competitions where id=p_id for update;
  if not found or c.status<>'registration' then raise exception 'Predictions are closed'; end if;
  if c.mode='prediction' and c.owner_id=auth.uid() then raise exception 'Hosts who decide results cannot enter the prediction leaderboard'; end if;
  if p_picks is null or jsonb_typeof(p_picks)<>'object' then raise exception 'Invalid predictions'; end if;
  if (select count(*) from jsonb_object_keys(p_picks))<>c.size-1 then raise exception 'Complete every matchup'; end if;
  ord:=public.competition_slot_order(c.size); r:=1;
  while (c.size >> r)>=1 loop
    for m in 0..((c.size >> r)-1) loop
      if r=1 then a:=ord[m*2+1]; b:=ord[m*2+2];
      else a:=(p_picks->>((r-1)::text||'-'||(m*2)::text))::integer; b:=(p_picks->>((r-1)::text||'-'||(m*2+1)::text))::integer; end if;
      k:=r::text||'-'||m::text; v:=p_picks->>k;
      if jsonb_typeof(p_picks->k) is distinct from 'number' or v is null or v not in (a::text,b::text) then raise exception 'Invalid prediction for matchup %',k; end if;
    end loop;
    r:=r+1;
  end loop;
  insert into public.competition_predictions(competition_id,user_id,picks) values(p_id,auth.uid(),p_picks)
  on conflict(competition_id,user_id) do update set picks=excluded.picks,submitted_at=now();
end $$;

create or replace function public.competition_vote(p_id uuid,p_round integer,p_match integer,p_seed integer)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.competitions%rowtype; ord integer[]; a integer; b integer;
begin
  if auth.uid() is null then raise exception 'Sign in first'; end if;
  select * into c from public.competitions where id=p_id for update;
  if not found or c.status<>'live' or c.mode='prediction' or p_round is distinct from c.current_round then raise exception 'Voting is closed for this round'; end if;
  if p_match is null or p_match<0 or p_match>= (c.size >> p_round) then raise exception 'Invalid matchup'; end if;
  if p_round=1 then ord:=public.competition_slot_order(c.size); a:=ord[p_match*2+1]; b:=ord[p_match*2+2];
  else
    select seed into a from public.competition_results where competition_id=p_id and round_number=p_round-1 and match_number=p_match*2;
    select seed into b from public.competition_results where competition_id=p_id and round_number=p_round-1 and match_number=p_match*2+1;
  end if;
  if p_seed is null or a is null or b is null or p_seed not in (a,b) then raise exception 'Invalid vote'; end if;
  insert into public.competition_votes(competition_id,user_id,round_number,match_number,seed) values(p_id,auth.uid(),p_round,p_match,p_seed)
  on conflict(competition_id,user_id,round_number,match_number) do update set seed=excluded.seed;
end $$;

create or replace function public.competition_control(p_id uuid,p_action text,p_round integer default 0,p_winners jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare c public.competitions%rowtype; ord integer[]; m integer; a integer; b integer; av integer; bv integer; winner integer; how text; v text;
begin
  select * into c from public.competitions where id=p_id for update;
  if not found or auth.uid() is null or c.owner_id<>auth.uid() then raise exception 'Only the competition host can manage it'; end if;
  if p_action='open' and c.status='draft' then
    update public.competitions set status='registration' where id=p_id;
  elsif p_action='start' and c.status='registration' then
    update public.competitions set status='live',current_round=1,started_at=now() where id=p_id;
  elsif p_action='cancel' and c.status in ('draft','registration','live') then
    update public.competitions set status='cancelled',completed_at=now() where id=p_id;
  elsif p_action='delete' and c.status='draft' then
    delete from public.competitions where id=p_id;
  elsif p_action='resolve' and c.status='live' and p_round=c.current_round then
    if c.mode='prediction' and (p_winners is null or jsonb_typeof(p_winners)<>'object') then raise exception 'Select every winner'; end if;
    if c.mode='prediction' and (select count(*) from jsonb_object_keys(p_winners))<>(c.size >> p_round) then raise exception 'Select every winner'; end if;
    ord:=public.competition_slot_order(c.size);
    for m in 0..((c.size >> p_round)-1) loop
      if p_round=1 then a:=ord[m*2+1]; b:=ord[m*2+2];
      else
        select seed into a from public.competition_results where competition_id=p_id and round_number=p_round-1 and match_number=m*2;
        select seed into b from public.competition_results where competition_id=p_id and round_number=p_round-1 and match_number=m*2+1;
      end if;
      if a is null or b is null then raise exception 'Previous round is incomplete'; end if;
      select count(*) filter(where seed=a),count(*) filter(where seed=b) into av,bv from public.competition_votes where competition_id=p_id and round_number=p_round and match_number=m;
      if c.mode='prediction' then
        v:=p_winners->>(p_round::text||'-'||m::text);
        if v is null or v not in (a::text,b::text) then raise exception 'Choose a valid winner for each matchup'; end if;
        winner:=v::integer; how:='host';
      elsif av=bv then
        winner:=case when random()<0.5 then a else b end; how:='coin_flip';
      elsif c.mode='community' then
        winner:=case when av>bv then a else b end; how:='majority';
      else
        winner:=case when random() < av::double precision/(av+bv) then a else b end; how:='weighted_random';
      end if;
      insert into public.competition_results(competition_id,round_number,match_number,seed,first_votes,second_votes,method)
      values(p_id,p_round,m,winner,av,bv,how);
    end loop;
    if (c.size >> p_round)=1 then update public.competitions set status='completed',completed_at=now() where id=p_id;
    else update public.competitions set current_round=current_round+1 where id=p_id; end if;
  else raise exception 'That action is no longer available. Refresh the competition.'; end if;
end $$;

-- Admin inventory accounts for snapshot usage, including after original bracket deletion.
create or replace function public.admin_list_image_assets()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare result jsonb;
begin
  if not public.is_image_library_admin() then raise exception 'Image Library administrator required' using errcode='42501'; end if;
  select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc,x.id),'[]'::jsonb) into result from (
    select a.id,a.label,a.public_url,a.created_at,a.hide_from_previews,a.deletion_pending,
      (select count(*) from public.contestants c where c.image_asset_id=a.id or c.image_url=a.public_url)
      + (select count(*) from public.competition_entries e where e.image_asset_id=a.id or e.image_url=a.public_url) as usage_count,
      coalesce((select jsonb_agg(to_jsonb(b) order by b.name,b.id) from (
        select distinct t.id,t.name,t.visibility,(t.owner_id=auth.uid() or (t.visibility='public' and t.status in ('published','completed'))) as can_open
        from public.contestants c join public.tournaments t on t.id=c.tournament_id where c.image_asset_id=a.id or c.image_url=a.public_url
        union all
        select distinct c.id,c.name||' (Competition)' as name,c.visibility,false as can_open
        from public.competition_entries e join public.competitions c on c.id=e.competition_id where e.image_asset_id=a.id or e.image_url=a.public_url
      ) b),'[]'::jsonb) as brackets from public.image_assets a
  ) x;
  return result;
end $$;

revoke all on function public.competition_slot_order(integer),public.competition_clean_deleted_image(),
public.competition_create(uuid,text,text,text,text),public.competition_list(),public.competition_get(uuid),
public.competition_submit(uuid,jsonb),public.competition_vote(uuid,integer,integer,integer),
public.competition_control(uuid,text,integer,jsonb) from public,anon,authenticated;
grant execute on function public.competition_list(),public.competition_get(uuid) to anon,authenticated;
grant execute on function public.competition_create(uuid,text,text,text,text),public.competition_submit(uuid,jsonb),
public.competition_vote(uuid,integer,integer,integer),public.competition_control(uuid,text,integer,jsonb) to authenticated;
commit;
