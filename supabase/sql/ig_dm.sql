-- 인스타 DM 보내기 · 리그램 (업무용 툴 igdm/, 함수 ig-dm, 2026-12-02)
-- 서버 전용 표: RLS 켜고 정책 없음 → 화면(anon)은 못 읽고 함수(service role)만.
create table if not exists public.ig_dm_config (
  id int primary key default 1 check (id = 1),
  pin_sha256 text,          -- 대표(관리자) PIN 의 sha256 — PIN 을 바꾸면 같이 바꿀 것
  gemini_key text,          -- 초안(에이전트)용, 없으면 초안 버튼 꺼짐
  enabled boolean not null default true,
  updated_at timestamptz not null default now()
);
alter table public.ig_dm_config enable row level security;

create table if not exists public.ig_dm_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  brand text not null,
  ig_username text,
  recipient_id text not null,
  recipient_name text,
  text text not null,
  hash text not null,
  status text not null,     -- sending · sent · fail
  error text,
  message_id text,
  by_name text
);
create index if not exists ig_dm_log_at on public.ig_dm_log (at desc);
create index if not exists ig_dm_log_hash on public.ig_dm_log (hash, at desc);
alter table public.ig_dm_log enable row level security;

create table if not exists public.ig_regram_log (
  id bigserial primary key,
  at timestamptz not null default now(),
  brand text not null,
  media_id text not null,
  owner text,
  source_permalink text,
  caption text,
  status text not null,     -- posting · posted · fail
  error text,
  posted_id text,
  permalink text,
  by_name text,
  unique (brand, media_id)
);
alter table public.ig_regram_log enable row level security;
