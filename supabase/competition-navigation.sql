-- Run after competition-manager.sql. Adds the signed-in user’s participation flag without exposing other users’ picks or votes.
begin;
create or replace function public.competition_list()
returns jsonb language sql stable security definer set search_path = '' as $$
 select coalesce(jsonb_agg(to_jsonb(x) order by x.created_at desc),'[]'::jsonb)
 from (select c.id,c.owner_id,c.name,c.source_name,c.description,c.size,c.mode,c.visibility,c.status,c.current_round,c.created_at,
   (select count(*) from public.competition_predictions p where p.competition_id=c.id) as prediction_count,
   (exists(select 1 from public.competition_predictions p where p.competition_id=c.id and p.user_id=auth.uid()) or exists(select 1 from public.competition_votes v where v.competition_id=c.id and v.user_id=auth.uid())) as joined_by_me
 from public.competitions c where c.owner_id=auth.uid()
 or (c.visibility='public' and c.status<>'draft' and c.status<>'cancelled')
 or (c.status<>'draft' and (exists(select 1 from public.competition_predictions p where p.competition_id=c.id and p.user_id=auth.uid())
 or exists(select 1 from public.competition_votes v where v.competition_id=c.id and v.user_id=auth.uid())))
 order by c.created_at desc limit 200) x;
$$;

revoke all on function public.competition_list() from public,anon,authenticated;
grant execute on function public.competition_list() to anon,authenticated;
commit;
NOTIFY pgrst, 'reload schema';
