-- 2026-12-04 시딩 자동화 모니터: 자동 작업(DM · 정보 수집 · 출고)이 한 일 · 실패를 한 줄씩 남기는 기록
create table if not exists seeding_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  kind text not null,            -- run(작업 한 바퀴) · dm · reply · info · ship · track · upload · error
  ok boolean not null default true,
  target_id uuid references seeding_targets(id) on delete set null,
  request_id uuid references seeding_requests(id) on delete set null,
  ig text,
  msg text,
  meta jsonb,
  resolved_at timestamptz,       -- 실패를 사람이 확인하면 채움
  resolved_by text
);
create index if not exists seeding_log_at on seeding_log(at desc);
create index if not exists seeding_log_open on seeding_log(at desc) where ok = false and resolved_at is null;
alter table seeding_log enable row level security;
drop policy if exists seeding_log_read on seeding_log; create policy seeding_log_read on seeding_log for select using (true);
drop policy if exists seeding_log_insert on seeding_log; create policy seeding_log_insert on seeding_log for insert with check (true);
drop policy if exists seeding_log_update on seeding_log; create policy seeding_log_update on seeding_log for update using (true) with check (true);
grant select, insert, update on seeding_log to anon, authenticated;
grant usage, select on sequence seeding_log_id_seq to anon, authenticated;
drop trigger if exists zz_office_live on seeding_log;
create trigger zz_office_live after insert or update on seeding_log for each row execute function office_live_tick();
comment on table seeding_log is '시딩 자동화 기록 — 자동 작업이 kind=run 으로 한 바퀴마다 남기면 모니터가 "마지막 실행"을 보여 줌, 실패는 ok=false';
select 'ok';
alter table seeding_log add column if not exists decision text;   -- 사장님 결정 (수락 · 거절) — ask 줄에
comment on table seeding_log is '시딩 자동화 기록 — run(한 바퀴) · dm(우리 DM, meta.text) · reply(상대 답장, meta.text, 매뉴얼 밖이면 meta.ask) · info · ship · track · upload · error(ok=false) · outbox(보낼 DM, resolved_at 비면 아직 안 보냄). 사장님 확인은 ask 줄의 decision';
select 'ok';
