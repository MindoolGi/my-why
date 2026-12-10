-- 3단계 (2026-12-10): 채팅방. schema-auth.sql 다음에 SQL Editor에서 Run.
-- 방 = 글(posts) 하나. 따로 방 표를 두지 않는다.
-- 방에 있는 사람: 글이 열려 있으면 A + 응한 사람 전부 / 짝이 정해진 뒤엔 A와 고른 B만 (안 뽑힌 사람은 자동으로 나감)
-- 끝난 방(done · missed · cancelled)은 읽기만. 끝난 때부터 7일 뒤 대화를 지운다(schema-chat-cron.sql).

-- 끝난 때를 남긴다
alter table public.posts add column if not exists ended_at timestamptz;

create or replace function public.set_ended_at() returns trigger language plpgsql as $$
begin
  if new.status in ('done', 'missed', 'cancelled') then
    if old.status is distinct from new.status then new.ended_at := now(); end if;
  else
    new.ended_at := null;
  end if;
  return new;
end $$;

drop trigger if exists posts_ended_at on public.posts;
create trigger posts_ended_at before update on public.posts for each row execute function public.set_ended_at();

-- 대화
create table if not exists public.messages (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  post_id     uuid not null references public.posts(id) on delete cascade,
  sender_id   text not null,
  sender_name text not null,
  body        text not null check (char_length(body) between 1 and 500)
);
create index if not exists messages_post_created on public.messages (post_id, created_at);

-- 이 방에 지금 있는 사람인가
create or replace function public.is_chat_member(pid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from posts p
    where p.id = pid
      and (
        p.a_id = auth.uid()::text
        or p.b_id = auth.uid()::text
        or (p.status = 'open' and exists (select 1 from replies r where r.post_id = p.id and r.b_id = auth.uid()::text))
      )
  );
$$;

alter table public.messages enable row level security;
grant select, insert on public.messages to authenticated;
revoke all on public.messages from anon;

drop policy if exists "messages read"  on public.messages;
drop policy if exists "messages write" on public.messages;
create policy "messages read" on public.messages for select to authenticated using (public.is_chat_member(post_id));
create policy "messages write" on public.messages for insert to authenticated with check (
  sender_id = auth.uid()::text
  and public.is_chat_member(post_id)
  and exists (select 1 from public.posts p where p.id = post_id and p.status in ('open', 'matched', 'ordered'))
);
