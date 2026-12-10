-- 4단계 (2026-12-10): 7일 지난 대화를 한 시간마다 지운다. schema-chat.sql 다음에 따로 Run.
-- 기준: 끝난 방은 끝난 때(ended_at)부터, 안 끝난 방은 만든 때(created_at)부터 7일.
-- 방(글) 자체는 지우지 않는다 — 운영 업무(PRD 5절: 만나지 못한 일 확인)에 쓴다.

create extension if not exists pg_cron;

select cron.schedule(
  'delete-old-chat',
  '7 * * * *',
  $$ delete from public.messages m
     using public.posts p
     where m.post_id = p.id
       and coalesce(p.ended_at, p.created_at) < now() - interval '7 days' $$
);

-- 확인: select jobname, schedule from cron.job;
