-- Additive, service-only edit reservation. Keep restrictive browser UPDATE policies.
-- No original text or proposed text is persisted in this ledger.
begin;
create schema if not exists community_edit_private;
revoke all on schema community_edit_private from public,anon,authenticated;
grant usage on schema community_edit_private to service_role;
create table if not exists community_edit_private.attempts(
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 post_id uuid not null references public.community_posts(id) on delete cascade,
 original_digest text not null,
 proposed_digest text not null,
 state text not null default 'processing' check(state in ('processing','published','removed','review','conflict')),
 created_at timestamptz not null default now()
);
alter table community_edit_private.attempts enable row level security;
revoke all on community_edit_private.attempts from public,anon,authenticated;
grant select,insert,update,delete on community_edit_private.attempts to service_role;
create index if not exists community_edit_attempt_user_time on community_edit_private.attempts(user_id,created_at desc);
create or replace function public.community_edit_reserve(p_user uuid,p_post uuid,p_title text,p_body text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare row_post public.community_posts%rowtype; attempt_id uuid; n bigint; removed_count bigint; latest timestamptz;
begin
 if p_user is null or p_post is null or coalesce(char_length(btrim(p_title)),0) not between 1 and 70 or coalesce(char_length(btrim(p_body)),0) not between 1 and 1200 then raise exception 'invalid edit'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_user::text,0));
 select * into row_post from public.community_posts where id=p_post and author_id=p_user;
 if not found then return jsonb_build_object('state','forbidden'); end if;
 if row_post.title=p_title and row_post.body=p_body then return jsonb_build_object('state','unchanged'); end if;
 select count(*),max(t) into removed_count,latest from (
  select finished_at t from public.community_moderation_queue where user_id=p_user and state='removed' and finished_at>now()-interval '24 hours'
  union all select created_at from community_edit_private.attempts where user_id=p_user and state='removed' and created_at>now()-interval '24 hours'
 ) x;
 if removed_count>=3 and latest>now()-interval '30 minutes' then return jsonb_build_object('state','restricted'); end if;
 select (select count(*) from public.community_moderation_queue where user_id=p_user and created_at>now()-interval '1 minute') + (select count(*) from community_edit_private.attempts where user_id=p_user and created_at>now()-interval '1 minute') into n;
 if n>=8 then return jsonb_build_object('state','limited'); end if;
 if exists(select 1 from community_edit_private.attempts where post_id=p_post and state='processing' and created_at>now()-interval '45 seconds') then return jsonb_build_object('state','busy'); end if;
 delete from community_edit_private.attempts where user_id=p_user and created_at<now()-interval '2 days';
 insert into community_edit_private.attempts(user_id,post_id,original_digest,proposed_digest)
 values(p_user,p_post,md5(jsonb_build_array(row_post.title,row_post.body)::text),md5(jsonb_build_array(p_title,p_body)::text)) returning id into attempt_id;
 return jsonb_build_object('state','processing','id',attempt_id,'nickname',row_post.nickname,'category',row_post.category);
end;$$;
create or replace function public.community_edit_finish(p_id uuid,p_user uuid,p_title text,p_body text,p_decision text,p_reason text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare a community_edit_private.attempts%rowtype; target uuid; final_state text;
begin
 if p_decision is null or p_reason is null or p_decision not in ('published','removed','review') or p_reason not in ('clean','profanity','harassment','spam','sexual','graphic','privacy','illegal_ad','uncertain','unavailable') or ((p_decision='published') is distinct from (p_reason='clean')) or (p_decision='removed' and p_reason in ('uncertain','unavailable')) then raise exception 'invalid moderation result'; end if;
 select * into a from community_edit_private.attempts where id=p_id and user_id=p_user for update;
 if not found or a.state<>'processing' or a.created_at<now()-interval '45 seconds' or a.proposed_digest is distinct from md5(jsonb_build_array(p_title,p_body)::text) then return jsonb_build_object('state','conflict'); end if;
 final_state=p_decision;
 if p_decision='published' then
  update public.community_posts set title=p_title,body=p_body where id=a.post_id and author_id=p_user and md5(jsonb_build_array(title,body)::text)=a.original_digest returning id into target;
  if not found then final_state='conflict'; end if;
 end if;
 update community_edit_private.attempts set state=final_state where id=p_id;
 return jsonb_build_object('state',final_state,'target_id',target);
end;$$;
revoke all on function public.community_edit_reserve(uuid,uuid,text,text) from public,anon,authenticated;
revoke all on function public.community_edit_finish(uuid,uuid,text,text,text,text) from public,anon,authenticated;
grant execute on function public.community_edit_reserve(uuid,uuid,text,text) to service_role;
grant execute on function public.community_edit_finish(uuid,uuid,text,text,text,text) to service_role;
commit;
