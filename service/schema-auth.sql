-- 2단계 (2026-12-10): 가입·로그인을 넣은 뒤 권한을 좁힌다. schema.sql 다음에 SQL Editor에서 Run.
-- 로그인하지 않은 사람(anon)은 아무것도 못 한다.
-- 로그인한 사람은 열린 글을 볼 수 있고, 자기가 A나 B인 글만 고칠 수 있다.

drop policy if exists "anyone posts"   on public.posts;
drop policy if exists "anyone replies" on public.replies;
revoke all on public.posts, public.replies from anon;

grant select, insert, update, delete on public.posts, public.replies to authenticated;

drop policy if exists "posts read"   on public.posts;
drop policy if exists "posts insert" on public.posts;
drop policy if exists "posts update" on public.posts;
drop policy if exists "posts delete" on public.posts;
create policy "posts read"   on public.posts for select to authenticated using (true);
create policy "posts insert" on public.posts for insert to authenticated with check (a_id = auth.uid()::text);
create policy "posts update" on public.posts for update to authenticated
  using      (a_id = auth.uid()::text or b_id = auth.uid()::text)
  with check (a_id = auth.uid()::text or b_id = auth.uid()::text);
create policy "posts delete" on public.posts for delete to authenticated using (a_id = auth.uid()::text);

drop policy if exists "replies read"   on public.replies;
drop policy if exists "replies insert" on public.replies;
drop policy if exists "replies delete" on public.replies;
create policy "replies read"   on public.replies for select to authenticated using (true);
create policy "replies insert" on public.replies for insert to authenticated with check (b_id = auth.uid()::text);
create policy "replies delete" on public.replies for delete to authenticated using (
  b_id = auth.uid()::text
  or exists (select 1 from public.posts p where p.id = post_id and p.a_id = auth.uid()::text)
);
