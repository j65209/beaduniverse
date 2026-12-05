-- 12-05 사장님 "피드는 인스타 업로드에서만 · 자동 업로드는 절대 없어야" — 스토리가 아니면 source='screen' 줄만 받음
create or replace function public.ig_post_queue_feed_screen_only() returns trigger language plpgsql as $$
begin
  if new.kind <> 'story' and coalesce(new.source,'') <> 'screen' then
    raise exception '피드 · 릴스는 인스타 업로드 화면에서만 올릴 수 있어요 (자동은 스토리만)';
  end if;
  return new;
end $$;
drop trigger if exists ig_post_queue_feed_screen_only on public.ig_post_queue;
create trigger ig_post_queue_feed_screen_only before insert or update of kind, source on public.ig_post_queue
  for each row execute function public.ig_post_queue_feed_screen_only();
