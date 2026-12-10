-- 같이 시켜 먹기 — Supabase SQL Editor에 통째로 붙여 넣고 Run 한다.
-- 가입·로그인이 없다(PRD 3절 뺄 것: 신원확인). 그래서 누구나 읽고 쓸 수 있게 열어 둔다.
-- 이번 학기 시험용이다. 실제 개인정보(이름·연락처·실제 위치)를 넣지 않는다.

create table if not exists public.posts (
  id           uuid primary key default gen_random_uuid(),
  created_at   timestamptz not null default now(),
  a_id         text not null,          -- 글 올린 사람(A) 브라우저 임시 ID
  a_name       text not null,          -- 자동으로 붙인 별명 (예: 자취생 4821)
  store        text not null,          -- 가게
  min_order    int  not null,          -- 가게 최소주문금액
  a_menu       text not null,
  a_price      int  not null,
  tip          int  not null default 0, -- 배달팁 (둘이 나눈다)
  eat_time     text not null,          -- 먹을 시간 HH:MM
  place        text not null,          -- 만날 곳 (가상 장소 목록)
  status       text not null default 'open', -- open | matched | ordered | done | missed | cancelled
  b_id         text,
  b_name       text,
  b_menu       text,
  b_price      int,
  b_sent       boolean not null default false, -- B가 "보냈어요"를 눌렀는가
  a_got        boolean not null default false, -- A가 "받았어요"를 눌렀는가
  b_got        boolean not null default false,
  a_cloth      text,
  b_cloth      text,
  cancelled_by text
);

create table if not exists public.replies (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  post_id    uuid not null references public.posts(id) on delete cascade,
  b_id       text not null,
  b_name     text not null,
  b_menu     text not null,
  b_price    int  not null
);

alter table public.posts   enable row level security;
alter table public.replies enable row level security;

drop policy if exists "anyone posts"   on public.posts;
drop policy if exists "anyone replies" on public.replies;
create policy "anyone posts"   on public.posts   for all to anon using (true) with check (true);
create policy "anyone replies" on public.replies for all to anon using (true) with check (true);

grant usage on schema public to anon;
grant select, insert, update, delete on public.posts, public.replies to anon;

-- 운영 업무(PRD 5절): 만나지 못한 일 확인
-- select created_at, store, a_name, b_name, place, eat_time from posts where status = 'missed' order by created_at desc;
