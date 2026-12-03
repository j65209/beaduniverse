-- 인스타 스토리 @언급 웹훅으로 받기 (12-03) — 식스에이 · 프로덕트피알은 DM 이 많아 대화 목록 조회가 막혀서
create table if not exists ig_regram_hook (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  mid text not null unique,          -- 메시지 id (같은 알림이 두 번 와도 한 줄)
  account_id text,                   -- 알림의 entry.id (인스타 계정 id 또는 페이지 id)
  brand text,
  sender_id text,
  username text,
  taken_at timestamptz,
  media_url text,
  verified boolean not null default false,   -- 메타 서명 확인됨(앱 비밀 코드) — 확인된 것만 리그램에 씀
  raw jsonb
);
create index if not exists ig_regram_hook_brand on ig_regram_hook (brand, created_at desc);
alter table ig_regram_hook enable row level security;
