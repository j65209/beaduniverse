// 꿀꿀집 마케팅 회사 / SNS 자동 게시 — 계정 토큰 보관 · 연결 시험 · 토큰 자동 연장 · 게시물·통계 모으기 · 카드뉴스 예약·게시
// (Supabase 엣지 함수 "sns")
//
// 배포: 맥미니 자체 슈파베이스 — ~/server/office-db/functions/<이름>/index.ts 에 같은 파일을 두고 docker restart supabase-edge-functions · verify_jwt=false (안내 ~/server/office-db/README.md). 옛 클라우드 ckyjkxbqsyjoqpuqwoce 는 백업 보관소라 배포 금지(12-01).
//   anon 키는 오피스 소스에 공개돼 있어 막아 주는 게 없으므로 쓰지 않고, 경로마다 스스로 막는다.
//   글을 올리거나 예약을 보는 경로는 '등록된 브라우저'만 된다 (헤더 x-ggul-device = 브라우저가 만든 무작위 키,
//   서버에는 sha256 만 sns_devices 에 저장 · status=approved 만 통과). 비밀번호 입력 없음.
//
// 누구나 (읽기 전용 · 해가 없는 것):
//   GET  /sns/accounts            계정 목록과 상태 — 토큰 값은 절대 내보내지 않는다
//   GET  /sns/overview            계정(프로필·팔로워 기록) + 게시물(최신 통계)
//   GET  /sns/history?account_id=&media_id=   게시물 하나의 통계 기록
//   POST /sns/token     {account_id, token} — 인스타/스레드에 물어서 그 계정 토큰이 맞을 때만 저장
//   POST /sns/test      {account_id, image_paths?} — 고정 시험 사진(또는 올린 카드뉴스 사진)으로 '올리기 직전'(컨테이너)까지만. 계정마다 1분 1회
//   POST /sns/collect   {account_id?, source?} — 게시물·통계·팔로워 모으기 (cron 6시간 · 화면 새로고침은 계정마다 2분 1회)
//                       source:'cron' 은 헤더 x-ggul-cron 이 sns_settings.cron_key 와 맞을 때만 cron 으로 친다(pg_cron 이 표에서 읽어 보냄).
//                       X 는 cron(하루 한 번) 또는 등록된 브라우저의 X 계정 버튼(1시간 1번)으로만 — 읽기가 유료라서.
//   (POST /sns/test 도 X 계정은 등록된 브라우저만 — 사용자 조회 $0.010)
//   POST /sns/refresh   매일 cron — 7일 지난 토큰을 60일로 연장
//   POST /sns/publish-due         5분마다 cron — 예약 시각이 된(이미 등록된 브라우저가 만든) 게시물만 올린다
//   GET  /sns/device/status       이 브라우저 등록 상태 (헤더 키)
//   POST /sns/device/register     {label} — 등록 요청(pending). 승인은 아래 approve 또는 Claude 가 SQL 로
// 등록된 브라우저만:
//   GET  /sns/device/pending      승인 기다리는 브라우저 목록
//   POST /sns/device/approve      {id}
//   POST /sns/upload              본문 = JPEG 한 장 → storage sns-media/posts/YYYY-MM/<uuid>.jpg, {path, url}
//   GET  /sns/queue               예약·게시 목록
//   POST /sns/queue               {platforms, image_paths, caption, threads_text, scheduled_at?, now?, draft?} — now 면 바로 올림, draft 면 임시저장
//   POST /sns/queue/update        {id, platforms, image_paths, caption, threads_text} — 임시저장 고치기
//   POST /sns/queue/publish       {id, now? | scheduled_at?} — 임시저장 → 발행(바로 또는 예약)
//   POST /sns/queue/cancel        {id} — 예약 취소 · 임시저장 삭제
//   POST /sns/queue/retry         {id} — 실패한 플랫폼만 다시 올림
//   POST /sns/x/start             {client_id?, return_to} — X 연결 시작(OAuth 2.0 PKCE · 공개 클라이언트라 시크릿 없음) → {url}
// X 가 돌려보내는 곳 (state 로 확인 · 10분 · 한 번만):
//   GET  /sns/x/callback?code&state — 토큰을 받고 @계정이 맞는지 확인한 뒤 화면으로 돌려보냄 (?x=ok | ?x=err&m=…)
//     크레딧이 없어 계정 확인(users/me)이 막히면 토큰만 '확인 대기'로 두고 ?x=pending — 충전 뒤 '연결 확인'(/test)이 마무리
// 텔레그램 컨펌(함수 sns-tg)은 cron 열쇠(x-ggul-cron)로 /queue(임시저장만) · /queue/publish · /queue/retry 를 부른다.
//   텔레그램으로 보낸 것(sns_queue.tg)은 올린 뒤 sns-tg /notify 로 결과를 그 메시지에 적는다.
//
// 릴스(2026-11-11 승훈 님 "카드뉴스 여러 장을 릴스 영상으로 … 릴스도 업로드되게"):
//   올릴 곳 'reels' = 인스타 계정으로 올리는 9:16 영상(sns_queue.video_path = sns-media/posts/YYYY-MM/<uuid>.mp4, 제작 에이전트 reel.mjs 가 만듦).
//   인스타가 영상을 처리하는 데 시간이 걸려서 게시할 때 릴스 컨테이너를 맨 먼저 만들고, 다른 곳을 올린 뒤 잠깐 기다려 끝나 있으면 바로 게시한다.
//   아직이면 그 행은 'publishing' + reel_container 로 남고 publish-due(5분 cron)가 마무리 → sns-tg /notify {id, event:'reel'}.
//   POST /sns/test 에 video_path 를 주면(인스타 계정) 릴스도 '올리기 직전'(컨테이너 처리 완료)까지만 시험한다.
//
// X(트위터)는 종량제 — 글 1개 $0.015(링크가 있으면 $0.20) · 글 읽기 1개 $0.005 · 사용자 조회 $0.010.
//   그래서 X 통계는 하루 한 번(cron KST 09:35 차례) 최근 7일 글만, 화면에서는 X 계정 버튼으로 1시간에 한 번만 모은다.
//   올린 글은 읽지 않고 직접 sns_posts 에 기록. 액세스 토큰은 2시간 → 쓸 때 refresh_token 으로 새로 받는다
//   (받을 때마다 refresh_token 도 바뀌어서 동시에 두 번 받지 않게 refreshing_at 으로 잠금).
//
// 표 (전부 RLS 켜짐 · 정책 없음 · anon/authenticated 권한 회수 — service role 만 접근):
//   sns_accounts · sns_posts · sns_post_stats · sns_account_stats · sns_devices · sns_queue
// 화면: 오피스 sns/index.html "꿀꿀집 마케팅 회사" (전승훈만)

import { createClient } from 'npm:@supabase/supabase-js@2';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const PUBLIC_URL = Deno.env.get('SUPABASE_PUBLIC_URL') || 'https://db.beaduniverse.kr'; // 맥미니 자체 서버: 브라우저 · 외부 서비스(텔레그램 · 인스타 · X)에 주는 주소. SUPABASE_URL 은 안쪽 주소(http://api-gw:8000)
const ORIGINS = new Set(['https://j65209.github.io', 'https://beaduniverse.kr', 'https://www.beaduniverse.kr']);
const IG = 'https://graph.instagram.com';
const IG_VER = 'v23.0';
const TH = 'https://graph.threads.net';
const TH_VER = 'v1.0';
// 시험 사진 — 오피스 레포 sns/sample/ (GitHub Pages 로 공개, 인스타 API 는 JPEG 만 받는다)
const SAMPLE_IMAGES = [
  'https://j65209.github.io/beaduniverse/sns/sample/test-1.jpg',
  'https://j65209.github.io/beaduniverse/sns/sample/test-2.jpg',
];
const TEST_COOLDOWN_MS = 60_000;
const COLLECT_COOLDOWN_MS = 120_000;
const REFRESH_AFTER_DAYS = 7;
const DAY_MS = 86_400_000;
const MAX_POSTS = 40; // 계정마다 최근 게시물 몇 개까지 볼지
const INSIGHT_DAYS = 90; // 이보다 오래된 게시물은 통계(insights)를 다시 묻지 않는다

const DEVICE_HEADER = 'x-ggul-device';
const CRON_HEADER = 'x-ggul-cron'; // pg_cron 만 아는 열쇠 (public.sns_settings 'cron_key', 서버 전용)
const BUCKET = 'sns-media';
const MAX_IMAGES = 10; // 카드뉴스 한 번에 최대 장수
const MAX_IMAGE_BYTES = 8 * 1024 * 1024; // 인스타 사진 한 장 한도
const IG_CAPTION_MAX = 2200;
const IG_HASHTAG_MAX = 30;
const TH_TEXT_MAX = 500;
const MAX_SCHEDULE_DAYS = 75; // 토큰 만료(60일, 자동 연장) 너머로 너무 멀리 예약하지 않게
const STALE_PUBLISHING_MS = 15 * 60_000; // '올리는 중'이 이보다 오래 멈춰 있으면 실패로 돌린다(중복 게시 막으려고 자동 재시도는 안 함)
const REEL_INLINE_BUDGET_MS = 95_000; // 게시 요청 하나가 릴스 처리를 기다리는 한도(요청 시작부터) — 엣지 함수 150초 안에 답하려고
const REEL_TIMEOUT_MS = 20 * 60_000; // 인스타가 이보다 오래 영상을 처리 중이면 릴스만 실패로
const REEL_LOCK_MS = 3 * 60_000;
// 릴스가 올라가면 같은 영상을 스토리로도 자동 게시 (2026-12-04 사장님 "릴스 업로드하고 자동으로 스토리 공유까지").
// 공식 API 로는 '릴스 공유 스티커'(눌러서 릴스로 가기)는 못 붙여서, 같은 영상을 스토리로 따로 올린다. 끄기 = 함수 env SNS_STORY=off
const STORY_ON = (Deno.env.get('SNS_STORY') ?? 'on') !== 'off';
const STORY_TIMEOUT_MS = 30 * 60_000; // 이보다 오래 처리 중이면 스토리만 실패로 // 한 요청이 릴스를 마무리하는 동안 다른 요청(cron)은 손대지 않는다

// X(트위터) — 개발자 콘솔 앱 33626420(네이티브 앱 = 공개 클라이언트 · PKCE). 클라이언트 ID 는 sns_accounts.client_id (화면에서 붙여넣음)
const XAPI = 'https://api.x.com';
const X_AUTHORIZE = 'https://x.com/i/oauth2/authorize';
const X_SCOPES = 'tweet.read tweet.write users.read media.write offline.access';
const X_CALLBACK = `${PUBLIC_URL}/functions/v1/sns/x/callback`; // X 콘솔에 똑같이 등록돼 있어야 함
const X_RETURN_DEFAULT = 'https://j65209.github.io/beaduniverse/sns/';
const X_TEXT_MAX = 280; // 가중치 글자 수 — 한글·이모지는 2, 링크는 길이와 상관없이 23
const X_MAX_IMAGES = 4;
const X_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
const X_OAUTH_TTL_MS = 10 * 60_000;
const X_STATS_DAYS = 7;
const X_COLLECT_COOLDOWN_MS = 60 * 60_000;

const IG_MEDIA_FIELDS = 'id,caption,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count';
const TH_POST_FIELDS = 'id,media_product_type,media_type,media_url,permalink,text,timestamp,thumbnail_url,is_quote_post';
// 게시물 종류마다 받을 수 있는 통계가 달라서, 안 되면 더 작은 묶음으로 다시 묻는다
const IG_FEED_METRICS = [['views', 'reach', 'likes', 'comments', 'saved', 'shares', 'total_interactions'], ['reach', 'likes', 'comments', 'saved', 'shares'], ['reach']];
const IG_REELS_METRICS = [['views', 'reach', 'likes', 'comments', 'saved', 'shares', 'total_interactions', 'ig_reels_avg_watch_time'], ['views', 'reach', 'likes', 'comments', 'saved', 'shares'], ['reach']];
const IG_STORY_METRICS = [['views', 'reach', 'replies', 'shares', 'total_interactions'], ['reach']];
const TH_POST_METRICS = [['views', 'likes', 'replies', 'reposts', 'quotes', 'shares'], ['views', 'likes', 'replies', 'reposts', 'quotes'], ['views']];

const sb = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

type Platform = 'instagram' | 'threads' | 'x';
type Target = Platform | 'reels'; // 올릴 곳 — 'reels' 는 인스타 계정으로 올리는 영상
type Account = {
  id: number;
  platform: Platform;
  username: string;
  platform_user_id: string;
  access_token: string | null;
  last_check_at: string | null;
  last_collect_at: string | null;
  token_updated_at: string | null;
  token_expires_at: string | null;
};
type Step = { name: string; ok: boolean; detail: string };
type Metrics = Record<string, number>;
type Device = { id: number; status: string; code: string; label: string | null };
type QueueRow = {
  id: number;
  platforms: Target[];
  image_paths: string[];
  video_path: string | null;
  caption: string | null;
  threads_text: string | null;
  x_text: string | null;
  scheduled_at: string;
  status: string;
  results: Record<string, any>;
  attempts: number;
};

class ApiError extends Error {}

const label = (p: Target) => (p === 'threads' ? '스레드' : p === 'x' ? 'X' : p === 'reels' ? '릴스' : '인스타');
const accountOf = (t: Target): Platform => (t === 'reels' ? 'instagram' : t); // 릴스는 인스타 계정으로
const isVideoPath = (p: string) => /^posts\/\d{4}-\d{2}\/[0-9a-f-]{36}\.mp4$/.test(p);
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const isPending = (id: string) => !id || id.startsWith('pending:');
const publicUrl = (path: string) => `${PUBLIC_URL}/storage/v1/object/public/${BUCKET}/${path}`;
const isQueuePath = (p: string) => /^posts\/\d{4}-\d{2}\/[0-9a-f-]{36}\.jpg$/.test(p);

function cors(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') ?? '';
  return {
    'Access-Control-Allow-Origin': ORIGINS.has(origin) ? origin : 'https://j65209.github.io',
    'Access-Control-Allow-Headers': `authorization, x-client-info, apikey, content-type, ${DEVICE_HEADER}`,
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Vary': 'Origin',
  };
}

function reply(req: Request, status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors(req), 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

// Graph API 호출 — 토큰은 GET 은 쿼리, POST 는 본문으로만 보낸다 (로그에 남기지 않는다)
// 페이지 토큰(EAA…)이면 인스타 로그인 주소 대신 페이스북 그래프 주소로 (12-05 꿀꿀집 — 인스타 로그인이 막혀 페이지 연결로)
const isPageToken = (t: string) => /^EAA/.test(t || '');
async function graph(method: 'GET' | 'POST', url: string, token: string, params: Record<string, string> = {}) {
  if (isPageToken(token) && url.startsWith(IG + '/')) url = 'https://graph.facebook.com/' + url.slice(IG.length + 1);
  let res: Response;
  if (method === 'GET') {
    const u = new URL(url);
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
    u.searchParams.set('access_token', token);
    res = await fetch(u);
  } else {
    res = await fetch(url, { method: 'POST', body: new URLSearchParams({ ...params, access_token: token }) });
  }
  const j = await res.json().catch(() => ({}));
  if (!res.ok || j?.error) {
    const e = j?.error ?? {};
    throw new ApiError(e.error_user_msg || e.message || `HTTP ${res.status}`);
  }
  return j;
}

async function whoAmI(platform: Platform, token: string) {
  if (platform === 'threads') {
    const j = await graph('GET', `${TH}/${TH_VER}/me`, token, { fields: 'id,username' });
    return { id: String(j.id ?? ''), username: String(j.username ?? ''), type: null as string | null };
  }
  if (isPageToken(token)) { // 페이지 토큰: 페이지에 이어진 인스타 계정
    const p = await graph('GET', `${IG}/${IG_VER}/me`, token, { fields: 'instagram_business_account{id,username}' });
    const ig = p.instagram_business_account ?? {};
    if (!ig.id) throw new ApiError('이 페이지에 이어진 인스타 계정이 없어요');
    return { id: String(ig.id), username: String(ig.username ?? ''), type: 'BUSINESS' as string | null };
  }
  const j = await graph('GET', `${IG}/${IG_VER}/me`, token, { fields: 'user_id,username,account_type' });
  return { id: String(j.user_id ?? j.id ?? ''), username: String(j.username ?? ''), type: (j.account_type ?? null) as string | null };
}

const ACCOUNT_FIELDS = 'id, platform, username, platform_user_id, access_token, last_check_at, last_collect_at, token_updated_at, token_expires_at';

async function getAccount(id: number): Promise<Account | null> {
  if (!Number.isFinite(id) || id <= 0) return null;
  const { data, error } = await sb.from('sns_accounts').select(ACCOUNT_FIELDS).eq('id', id).maybeSingle();
  if (error) throw error;
  return data as Account | null;
}

// 플랫폼마다 토큰이 있는 첫 계정 (지금은 꿀꿀집 한 계정씩)
async function accountFor(platform: Platform): Promise<Account | null> {
  const { data, error } = await sb
    .from('sns_accounts')
    .select(ACCOUNT_FIELDS)
    .eq('platform', platform)
    .not('access_token', 'is', null)
    .order('id')
    .limit(1);
  if (error) throw error;
  const acc = (data?.[0] ?? null) as Account | null;
  return acc && !isPending(acc.platform_user_id) ? acc : null;
}

const PUBLIC_ACCOUNT_FIELDS =
  'id, platform, username, platform_user_id, access_token, client_id, token_expires_at, token_updated_at, last_check_at, last_collect_at, last_error, note, profile, profile_at';

async function publicAccounts() {
  const { data, error } = await sb.from('sns_accounts').select(PUBLIC_ACCOUNT_FIELDS).order('id');
  if (error) throw error;
  // 토큰 값은 내보내지 않고 있는지만 (X 클라이언트 ID 도 있는지만)
  // verified = 계정 확인까지 끝남 (X 를 크레딧 없이 허용만 해 둔 동안은 false)
  return (data ?? []).map(({ access_token, client_id, platform_user_id, ...a }) => ({
    ...a, has_token: !!access_token, has_client: !!client_id, verified: !isPending(String(platform_user_id ?? '')),
  }));
}

async function listAccounts(req: Request) {
  return reply(req, 200, { ok: true, accounts: await publicAccounts() });
}

async function saveToken(req: Request) {
  const body = await req.json().catch(() => ({}));
  const token = String(body?.token ?? '').trim();
  const acc = await getAccount(Number(body?.account_id));
  if (!acc) return reply(req, 404, { ok: false, error: '등록되지 않은 계정이에요.' });
  if (acc.platform === 'x') return reply(req, 400, { ok: false, error: "X 는 계정 연결 칸의 'X 연결' 버튼으로 연결해요." });
  if (!token) return reply(req, 400, { ok: false, error: '토큰을 붙여넣어 주세요.' });
  if (token.length < 30 || token.length > 2048 || /\s/.test(token)) {
    return reply(req, 400, { ok: false, error: '토큰 모양이 아니에요. 복사한 값 전체를 그대로 붙여넣어 주세요.' });
  }

  let who: Awaited<ReturnType<typeof whoAmI>>;
  try {
    who = await whoAmI(acc.platform, token);
  } catch (e) {
    return reply(req, 400, { ok: false, error: `${label(acc.platform)}가 이 토큰을 받지 않았어요 — ${errMsg(e)}` });
  }
  const sameId = !!who.id && who.id === acc.platform_user_id;
  const sameName = !!who.username && who.username.toLowerCase() === acc.username.toLowerCase();
  if (!sameId && !sameName) {
    return reply(req, 403, {
      ok: false,
      error: `이 토큰은 @${who.username || '다른 계정'} 거예요. @${acc.username} 계정 토큰을 넣어 주세요.`,
    });
  }

  const now = new Date();
  const expires = new Date(now.getTime() + (isPageToken(token) ? 3650 : 60) * DAY_MS); // 페이지 토큰은 만료 없음 · 대시보드에서 받은 장기 토큰 = 60일 (연장할 때 정확한 값으로 바뀜)
  const { error } = await sb
    .from('sns_accounts')
    .update({
      access_token: token,
      token_updated_at: now.toISOString(),
      token_expires_at: expires.toISOString(),
      last_error: null,
      username: who.username || acc.username,
      platform_user_id: who.id || acc.platform_user_id,
    })
    .eq('id', acc.id);
  if (error) throw error;
  return reply(req, 200, {
    ok: true,
    username: who.username || acc.username,
    account_type: who.type,
    token_expires_at: expires.toISOString(),
  });
}

async function waitReady(platform: Platform, containerId: string, token: string, tries = 12) {
  const url = platform === 'threads' ? `${TH}/${TH_VER}/${containerId}` : `${IG}/${IG_VER}/${containerId}`;
  const fields = platform === 'threads' ? 'status,error_message' : 'status_code,status';
  let last = { code: 'IN_PROGRESS', detail: '처리 중' };
  for (let i = 0; i < tries; i++) {
    const j = await graph('GET', url, token, { fields });
    const code = String((platform === 'threads' ? j.status : j.status_code) ?? 'IN_PROGRESS');
    last = { code, detail: String((platform === 'threads' ? j.error_message : j.status) ?? code) };
    if (code === 'FINISHED' || code === 'ERROR' || code === 'EXPIRED') return last;
    await new Promise((r) => setTimeout(r, 2000));
  }
  return { code: last.code, detail: `아직 처리 중이에요 (${last.detail})` };
}

// 연결 시험 — 컨테이너(올릴 준비)까지만 만든다. 만든 컨테이너는 게시하지 않으면 24시간 뒤 저절로 사라진다.
async function dryRun(req: Request) {
  const body = await req.json().catch(() => ({}));
  const acc = await getAccount(Number(body?.account_id));
  if (!acc) return reply(req, 404, { ok: false, error: '등록되지 않은 계정이에요.' });
  if (!acc.access_token) return reply(req, 400, { ok: false, error: '먼저 토큰을 저장해 주세요.' });
  if (acc.platform === 'x' && !(await approvedDevice(req))) return reply(req, 403, NOT_APPROVED); // X 확인은 요금이 들어서
  const videoPath = String(body?.video_path ?? '');
  if (videoPath && (acc.platform !== 'instagram' || !isVideoPath(videoPath))) {
    return reply(req, 400, { ok: false, error: '릴스 시험은 인스타 계정 + 올려 둔 영상(mp4)으로만 돼요.' });
  }
  if (acc.last_check_at && Date.now() - Date.parse(acc.last_check_at) < TEST_COOLDOWN_MS) {
    return reply(req, 429, { ok: false, error: '시험은 1분에 한 번만 할 수 있어요. 잠시 뒤 다시 눌러 주세요.' });
  }
  await sb.from('sns_accounts').update({ last_check_at: new Date().toISOString() }).eq('id', acc.id);
  if (acc.platform === 'x') return reply(req, 200, await xCheck(acc)); // X 는 '올리기 직전' 단계가 없어 연결 확인만

  const token = acc.access_token;
  const steps: Step[] = [];
  const step = (name: string, ok: boolean, detail = '') => steps.push({ name, ok, detail });
  try {
    const who = await whoAmI(acc.platform, token);
    step('토큰 확인', true, `@${who.username}${who.type ? ` · ${who.type}` : ''}`);

    // 릴스 시험 — 올려 둔 영상으로 릴스 컨테이너를 만들고 인스타 처리가 끝날 때까지만 (게시 안 함)
    if (videoPath) {
      const t0 = Date.now();
      const container = await startReel(acc, publicUrl(videoPath), '[연결 시험] 릴스 — 실제로 올리지 않음');
      step('릴스 영상 보내기', true);
      let code = 'IN_PROGRESS', detail = '';
      while (Date.now() - t0 < 100_000) {
        const j = await graph('GET', `${IG}/${IG_VER}/${container}`, token, { fields: 'status_code,status' });
        code = String(j.status_code ?? 'IN_PROGRESS');
        detail = String(j.status ?? code);
        if (code === 'FINISHED' || code === 'ERROR' || code === 'EXPIRED') break;
        await new Promise((r) => setTimeout(r, 4000));
      }
      const ok = code === 'FINISHED', sec = Math.round((Date.now() - t0) / 1000);
      step('인스타 영상 처리', ok, ok ? `올리기 직전까지 성공 (${sec}초) — 실제 게시는 하지 않았어요` : `${code === 'IN_PROGRESS' ? '100초 안에 안 끝남' : code} · ${detail}`);
      await sb.from('sns_accounts').update({ last_error: ok ? null : `릴스 시험 실패: ${detail}` }).eq('id', acc.id);
      return reply(req, 200, { ok, steps, seconds: sec });
    }

    const uid = who.id || acc.platform_user_id;
    const endpoint = acc.platform === 'threads' ? `${TH}/${TH_VER}/${uid}/threads` : `${IG}/${IG_VER}/${uid}/media`;
    // image_paths 를 주면(화면에서 올린 카드뉴스 사진) 그 사진으로, 없으면 고정 시험 사진으로 — 여러 장 묶기는 2장 이상이라 1장이면 두 번 쓴다
    const given = (Array.isArray(body?.image_paths) ? body.image_paths : []).map(String).filter(isQueuePath).slice(0, MAX_IMAGES);
    const images = given.length ? (given.length === 1 ? [given[0], given[0]] : given).map(publicUrl) : SAMPLE_IMAGES;
    const children: string[] = [];
    for (const [i, url] of images.entries()) {
      const params: Record<string, string> = acc.platform === 'threads'
        ? { media_type: 'IMAGE', image_url: url, is_carousel_item: 'true' }
        : { image_url: url, is_carousel_item: 'true' };
      const j = await graph('POST', endpoint, token, params);
      children.push(String(j.id));
      step(`${given.length ? '' : '시험 '}사진 ${i + 1} 준비`, true);
    }

    const caption = '[연결 시험] 오피스 SNS 자동 게시 — 실제로 올리지 않음';
    const carousel = await graph('POST', endpoint, token, acc.platform === 'threads'
      ? { media_type: 'CAROUSEL', children: children.join(','), text: caption }
      : { media_type: 'CAROUSEL', children: children.join(','), caption });
    step('여러 장 묶기 (카드뉴스 형식)', true);

    const status = await waitReady(acc.platform, String(carousel.id), token);
    const ok = status.code === 'FINISHED';
    step(`${label(acc.platform)} 처리 상태`, ok, ok ? '올리기 직전까지 성공 — 실제 게시는 하지 않았어요' : status.detail);
    await sb.from('sns_accounts').update({ last_error: ok ? null : `시험 실패: ${status.detail}` }).eq('id', acc.id);
    return reply(req, 200, { ok, steps });
  } catch (e) {
    const msg = errMsg(e);
    step('오류', false, msg);
    await sb.from('sns_accounts').update({ last_error: `시험 실패: ${msg}` }).eq('id', acc.id);
    return reply(req, 200, { ok: false, steps });
  }
}

// ── 게시물 · 통계 모으기 ────────────────────────────────────────────────

function readInsights(j: any): Metrics {
  const out: Metrics = {};
  for (const m of j?.data ?? []) {
    const v = m?.total_value?.value ?? m?.values?.[0]?.value;
    if (typeof v === 'number' && m?.name) out[String(m.name)] = v;
  }
  return out;
}

async function insightsWithFallback(url: string, token: string, sets: string[][]) {
  let note = '';
  for (const set of sets) {
    try {
      return { metrics: readInsights(await graph('GET', url, token, { metric: set.join(',') })), note: null as string | null };
    } catch (e) {
      note = errMsg(e);
    }
  }
  return { metrics: {} as Metrics, note };
}

const recentEnough = (iso?: string | null) => !!iso && Date.now() - Date.parse(iso) < INSIGHT_DAYS * DAY_MS;

type PostRow = {
  account_id: number;
  media_id: string;
  platform: Platform;
  media_type: string | null;
  product_type: string | null;
  caption: string | null;
  permalink: string | null;
  thumbnail_url: string | null;
  posted_at: string | null;
  metrics: Metrics;
  metrics_at: string;
  metrics_note: string | null;
};

async function collectInstagram(acc: Account) {
  const token = acc.access_token!;
  const uid = acc.platform_user_id;
  const prof = await graph('GET', `${IG}/${IG_VER}/${uid}`, token, {
    fields: 'username,name,followers_count,follows_count,media_count,profile_picture_url',
  });
  const list = await graph('GET', `${IG}/${IG_VER}/${uid}/media`, token, { fields: IG_MEDIA_FIELDS, limit: String(MAX_POSTS) });
  const now = new Date().toISOString();
  const rows: PostRow[] = [];
  for (const p of (list?.data ?? []) as any[]) {
    let metrics: Metrics = {};
    if (typeof p.like_count === 'number') metrics.likes = p.like_count;
    if (typeof p.comments_count === 'number') metrics.comments = p.comments_count;
    let note: string | null = null;
    if (recentEnough(p.timestamp)) {
      const sets = p.media_product_type === 'REELS' ? IG_REELS_METRICS : p.media_product_type === 'STORY' ? IG_STORY_METRICS : IG_FEED_METRICS;
      const r = await insightsWithFallback(`${IG}/${IG_VER}/${p.id}/insights`, token, sets);
      metrics = { ...metrics, ...r.metrics };
      note = r.note;
    }
    rows.push({
      account_id: acc.id,
      media_id: String(p.id),
      platform: 'instagram',
      media_type: p.media_type ?? null,
      product_type: p.media_product_type ?? null,
      caption: p.caption ?? null,
      permalink: p.permalink ?? null,
      thumbnail_url: p.thumbnail_url ?? p.media_url ?? null,
      posted_at: p.timestamp ?? null,
      metrics,
      metrics_at: now,
      metrics_note: note,
    });
  }
  const profile = {
    name: prof.name ?? null,
    followers_count: prof.followers_count ?? null,
    follows_count: prof.follows_count ?? null,
    media_count: prof.media_count ?? null,
    picture: prof.profile_picture_url ?? null,
  };
  return { rows, profile, followers: prof.followers_count ?? null, mediaCount: prof.media_count ?? null };
}

async function collectThreads(acc: Account) {
  const token = acc.access_token!;
  const uid = acc.platform_user_id;
  const prof = await graph('GET', `${TH}/${TH_VER}/${uid}`, token, { fields: 'id,username,name,threads_profile_picture_url' });
  let followers: number | null = null;
  try {
    const fi = await graph('GET', `${TH}/${TH_VER}/${uid}/threads_insights`, token, { metric: 'followers_count' });
    followers = readInsights(fi).followers_count ?? null;
  } catch { /* 통계 권한이 없는 토큰이면 비워 둔다 */ }
  const list = await graph('GET', `${TH}/${TH_VER}/${uid}/threads`, token, { fields: TH_POST_FIELDS, limit: String(MAX_POSTS) });
  const now = new Date().toISOString();
  const rows: PostRow[] = [];
  for (const p of (list?.data ?? []) as any[]) {
    if (p.media_type === 'REPOST_FACADE') continue; // 남의 글을 다시 올린 것은 우리 게시물이 아님
    let metrics: Metrics = {};
    let note: string | null = null;
    if (recentEnough(p.timestamp)) {
      const r = await insightsWithFallback(`${TH}/${TH_VER}/${p.id}/insights`, token, TH_POST_METRICS);
      metrics = r.metrics;
      note = r.note;
    }
    rows.push({
      account_id: acc.id,
      media_id: String(p.id),
      platform: 'threads',
      media_type: p.media_type ?? null,
      product_type: p.media_product_type ?? null,
      caption: p.text ?? null,
      permalink: p.permalink ?? null,
      thumbnail_url: p.thumbnail_url ?? p.media_url ?? null,
      posted_at: p.timestamp ?? null,
      metrics,
      metrics_at: now,
      metrics_note: note,
    });
  }
  const profile = { name: prof.name ?? null, followers_count: followers, picture: prof.threads_profile_picture_url ?? null };
  return { rows, profile, followers, mediaCount: null as number | null };
}

async function collectOne(acc: Account) {
  const got = acc.platform === 'x' ? await collectX(acc) : acc.platform === 'threads' ? await collectThreads(acc) : await collectInstagram(acc);
  if (got.rows.length) {
    const { error: e1 } = await sb.from('sns_posts').upsert(got.rows, { onConflict: 'account_id,media_id' });
    if (e1) throw e1;
    const stats = got.rows
      .filter((r) => Object.keys(r.metrics).length)
      .map((r) => ({ account_id: r.account_id, media_id: r.media_id, metrics: r.metrics }));
    if (stats.length) {
      const { error: e2 } = await sb.from('sns_post_stats').insert(stats);
      if (e2) throw e2;
    }
  }
  await sb.from('sns_account_stats').insert({ account_id: acc.id, followers: got.followers, media_count: got.mediaCount });
  const notes = got.rows.map((r) => r.metrics_note).filter(Boolean);
  await sb
    .from('sns_accounts')
    .update({
      profile: got.profile,
      profile_at: new Date().toISOString(),
      last_collect_at: new Date().toISOString(),
      last_error: notes.length === got.rows.length && notes.length ? `통계 일부를 못 받았어요: ${notes[0]}` : null,
    })
    .eq('id', acc.id);
  return got.rows.length;
}

async function collect(req: Request) {
  const body = await req.json().catch(() => ({}));
  const fromCron = body?.source === 'cron' && (await isCron(req)); // 열쇠 없는 'cron' 은 화면 요청으로 친다
  const onlyId = Number(body?.account_id) || null;
  const devOk = !fromCron && onlyId ? !!(await approvedDevice(req)) : false;
  let q = sb.from('sns_accounts').select(ACCOUNT_FIELDS).not('access_token', 'is', null).order('id');
  if (onlyId) q = q.eq('id', onlyId);
  const { data, error } = await q;
  if (error) throw error;

  const results: { username: string; platform: Platform; ok: boolean; posts?: number; error?: string }[] = [];
  for (const acc of (data ?? []) as Account[]) {
    if (isPending(acc.platform_user_id)) continue;
    if (acc.platform === 'x') {
      // X 는 읽기도 돈이 든다 — cron 은 하루 한 번(UTC 0시 = KST 09:35 차례)만, 화면은 X 계정의 버튼으로만 1시간에 한 번
      if (fromCron && new Date().getUTCHours() !== 0) continue;
      if (!fromCron) {
        if (onlyId !== acc.id) continue; // 화면 '지금 새로고침'(전체)에서는 X 를 뺀다
        if (!devOk) {
          results.push({ username: acc.username, platform: acc.platform, ok: false, error: 'X 통계 모으기는 등록된 브라우저에서만 돼요 (읽기 요금이 들어서).' });
          continue;
        }
        if (acc.last_collect_at && Date.now() - Date.parse(acc.last_collect_at) < X_COLLECT_COOLDOWN_MS) {
          results.push({ username: acc.username, platform: acc.platform, ok: false, error: 'X 통계는 읽을 때마다 요금이 들어서 1시간에 한 번만 모아요.' });
          continue;
        }
      }
    }
    if (!fromCron && acc.last_collect_at && Date.now() - Date.parse(acc.last_collect_at) < COLLECT_COOLDOWN_MS) {
      results.push({ username: acc.username, platform: acc.platform, ok: false, error: '방금 모았어요. 2분 뒤에 다시 눌러 주세요.' });
      continue;
    }
    await sb.from('sns_accounts').update({ last_collect_at: new Date().toISOString() }).eq('id', acc.id);
    try {
      const n = await collectOne(acc);
      results.push({ username: acc.username, platform: acc.platform, ok: true, posts: n });
    } catch (e) {
      const msg = errMsg(e);
      await sb.from('sns_accounts').update({ last_error: `게시물 모으기 실패: ${msg}` }).eq('id', acc.id);
      results.push({ username: acc.username, platform: acc.platform, ok: false, error: msg });
    }
  }
  return reply(req, 200, { ok: true, results });
}

async function overview(req: Request) {
  const accounts = await publicAccounts();
  const { data: posts, error: e1 } = await sb
    .from('sns_posts')
    .select('account_id, media_id, platform, media_type, product_type, caption, permalink, thumbnail_url, posted_at, metrics, metrics_at, metrics_note')
    .order('posted_at', { ascending: false, nullsFirst: false })
    .limit(200);
  if (e1) throw e1;
  const since = new Date(Date.now() - 90 * DAY_MS).toISOString();
  const { data: follow, error: e2 } = await sb
    .from('sns_account_stats')
    .select('account_id, captured_at, followers, media_count')
    .gte('captured_at', since)
    .order('captured_at');
  if (e2) throw e2;
  return reply(req, 200, { ok: true, accounts, posts: posts ?? [], followers: follow ?? [] });
}

async function history(req: Request) {
  const u = new URL(req.url);
  const accountId = Number(u.searchParams.get('account_id'));
  const mediaId = String(u.searchParams.get('media_id') ?? '').slice(0, 80);
  if (!accountId || !mediaId) return reply(req, 400, { ok: false, error: '게시물을 골라 주세요.' });
  const { data, error } = await sb
    .from('sns_post_stats')
    .select('captured_at, metrics')
    .eq('account_id', accountId)
    .eq('media_id', mediaId)
    .order('captured_at')
    .limit(500);
  if (error) throw error;
  return reply(req, 200, { ok: true, history: data ?? [] });
}

// 토큰 자동 연장 — 받은 지 24시간이 지나야 연장되고, 연장하면 다시 60일. 7일마다 한 번씩 연장해 둔다.
async function refreshDue(req: Request) {
  const cutoff = new Date(Date.now() - REFRESH_AFTER_DAYS * DAY_MS).toISOString();
  const { data, error } = await sb
    .from('sns_accounts')
    .select('id, platform, username, access_token, token_updated_at')
    .not('access_token', 'is', null)
    .lt('token_updated_at', cutoff);
  if (error) throw error;

  const results: { username: string; ok: boolean }[] = [];
  for (const acc of (data ?? []) as Account[]) {
    if (acc.platform === 'x') { // X 는 refresh_token 으로 — 오래 안 쓰면 끊길 수 있어 7일마다 한 번은 새로 받아 둔다
      try { await xAccessToken(acc, true); results.push({ username: acc.username, ok: true }); }
      catch { results.push({ username: acc.username, ok: false }); }
      continue;
    }
    if (isPageToken(acc.access_token!)) continue; // 페이지 토큰은 만료 없음
    const url = acc.platform === 'threads' ? `${TH}/refresh_access_token` : `${IG}/refresh_access_token`;
    const grant = acc.platform === 'threads' ? 'th_refresh_token' : 'ig_refresh_token';
    try {
      const j = await graph('GET', url, acc.access_token!, { grant_type: grant });
      const now = new Date();
      const seconds = Number(j.expires_in) > 0 ? Number(j.expires_in) : 60 * 86_400;
      const { error: e2 } = await sb
        .from('sns_accounts')
        .update({
          access_token: String(j.access_token || acc.access_token),
          token_updated_at: now.toISOString(),
          token_expires_at: new Date(now.getTime() + seconds * 1000).toISOString(),
          last_error: null,
        })
        .eq('id', acc.id);
      if (e2) throw e2;
      results.push({ username: acc.username, ok: true });
    } catch (e) {
      await sb.from('sns_accounts').update({ last_error: `자동 연장 실패: ${errMsg(e)}` }).eq('id', acc.id);
      results.push({ username: acc.username, ok: false });
    }
  }
  return reply(req, 200, { ok: true, checked: results.length, results });
}

// ── 등록된 브라우저 (올리기 권한) ─────────────────────────────────────────

async function sha256hex(s: string) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

async function readDevice(req: Request): Promise<{ hash: string; row: Device | null } | null> {
  const key = req.headers.get(DEVICE_HEADER) ?? '';
  if (key.length < 32 || key.length > 128 || !/^[A-Za-z0-9_-]+$/.test(key)) return null;
  const hash = await sha256hex(key);
  const { data, error } = await sb.from('sns_devices').select('id, status, code, label').eq('key_hash', hash).maybeSingle();
  if (error) throw error;
  return { hash, row: (data as Device | null) ?? null };
}

async function approvedDevice(req: Request): Promise<Device | null> {
  const d = await readDevice(req);
  if (!d?.row || d.row.status !== 'approved') return null;
  await sb.from('sns_devices').update({ last_seen_at: new Date().toISOString() }).eq('id', d.row.id);
  return d.row;
}

// pg_cron 이 보낸 요청인지 — 헤더 열쇠를 sns_settings.cron_key 와 비교 (함수가 살아 있는 동안 한 번만 읽음)
// 텔레그램 함수(sns-tg)도 이 열쇠로 '내부 요청'을 보낸다 (임시저장 만들기 · 발행 · 다시 시도)
let cronKey: string | null = null;
async function loadCronKey() {
  if (!cronKey) {
    const { data } = await sb.from('sns_settings').select('value').eq('key', 'cron_key').maybeSingle();
    cronKey = data?.value ?? null;
  }
  return cronKey;
}
async function isCron(req: Request) {
  const got = req.headers.get(CRON_HEADER) ?? '';
  if (got.length < 32) return false;
  await loadCronKey();
  if (!cronKey || got.length !== cronKey.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got.charCodeAt(i) ^ cronKey.charCodeAt(i);
  return diff === 0;
}

const NOT_APPROVED = { ok: false, error: '이 브라우저는 아직 올리기 권한이 없어요. 화면 위쪽에서 등록을 요청해 주세요.' };

async function deviceStatus(req: Request) {
  const d = await readDevice(req);
  if (!d) return reply(req, 400, { ok: false, error: '브라우저 키가 없어요. 화면을 새로고침해 주세요.' });
  return reply(req, 200, { ok: true, status: d.row?.status ?? 'none', code: d.row?.code ?? d.hash.slice(0, 6).toUpperCase() });
}

async function deviceRegister(req: Request) {
  const d = await readDevice(req);
  if (!d) return reply(req, 400, { ok: false, error: '브라우저 키가 없어요. 화면을 새로고침해 주세요.' });
  if (d.row) return reply(req, 200, { ok: true, status: d.row.status, code: d.row.code });
  const since = new Date(Date.now() - DAY_MS).toISOString();
  const { count } = await sb.from('sns_devices').select('id', { count: 'exact', head: true }).eq('status', 'pending').gte('created_at', since);
  if ((count ?? 0) >= 20) return reply(req, 429, { ok: false, error: '등록 요청이 너무 많아요. 내일 다시 해 주세요.' });
  const body = await req.json().catch(() => ({}));
  const code = d.hash.slice(0, 6).toUpperCase();
  const { error } = await sb.from('sns_devices').insert({ key_hash: d.hash, code, label: String(body?.label ?? '').slice(0, 120) || null });
  if (error) throw error;
  return reply(req, 200, { ok: true, status: 'pending', code });
}

async function devicePending(req: Request) {
  if (!(await approvedDevice(req))) return reply(req, 403, NOT_APPROVED);
  const since = new Date(Date.now() - 7 * DAY_MS).toISOString();
  const { data, error } = await sb
    .from('sns_devices')
    .select('id, code, label, created_at')
    .eq('status', 'pending')
    .gte('created_at', since)
    .order('created_at', { ascending: false })
    .limit(20);
  if (error) throw error;
  return reply(req, 200, { ok: true, pending: data ?? [] });
}

async function deviceApprove(req: Request) {
  const me = await approvedDevice(req);
  if (!me) return reply(req, 403, NOT_APPROVED);
  const body = await req.json().catch(() => ({}));
  const id = Number(body?.id);
  const { data, error } = await sb
    .from('sns_devices')
    .update({ status: 'approved', approved_at: new Date().toISOString(), approved_by: `device:${me.code}` })
    .eq('id', id)
    .eq('status', 'pending')
    .select('id, code')
    .maybeSingle();
  if (error) throw error;
  if (!data) return reply(req, 404, { ok: false, error: '승인할 요청을 찾지 못했어요.' });
  return reply(req, 200, { ok: true, code: data.code });
}

// ── 카드뉴스 사진 올리기 · 예약 · 게시 ───────────────────────────────────

async function upload(req: Request) {
  if (!(await approvedDevice(req))) return reply(req, 403, NOT_APPROVED);
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length < 1024) return reply(req, 400, { ok: false, error: '사진이 비어 있어요.' });
  if (bytes.length > MAX_IMAGE_BYTES) return reply(req, 413, { ok: false, error: '사진 한 장이 8MB 를 넘어요.' });
  if (!(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)) {
    return reply(req, 415, { ok: false, error: 'JPG 사진만 올릴 수 있어요. (화면이 자동으로 바꿔 주는데, 안 되면 JPG 로 저장해서 골라 주세요)' });
  }
  const month = new Date().toISOString().slice(0, 7);
  const path = `posts/${month}/${crypto.randomUUID()}.jpg`;
  const { error } = await sb.storage.from(BUCKET).upload(path, bytes, { contentType: 'image/jpeg', upsert: false });
  if (error) throw error;
  return reply(req, 200, { ok: true, path, url: publicUrl(path) });
}

function cleanText(s: unknown, max: number) {
  return String(s ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);
}

async function queueList(req: Request) {
  if (!(await approvedDevice(req))) return reply(req, 403, NOT_APPROVED);
  const { data, error } = await sb
    .from('sns_queue')
    .select('id, created_at, platforms, image_paths, video_path, caption, threads_text, x_text, scheduled_at, status, results, attempts, last_attempt_at, note, tg, source')
    .order('scheduled_at', { ascending: false })
    .limit(50);
  if (error) throw error;
  const items = (data ?? []).map((q: any) => ({ ...q, image_urls: (q.image_paths ?? []).map(publicUrl), video_url: q.video_path ? publicUrl(q.video_path) : null }));
  return reply(req, 200, { ok: true, items });
}

type PostInput = { platforms: Target[]; paths: string[]; caption: string; threadsText: string; xText: string; videoPath: string };

// 올릴 내용 검사 — 새로 만들 때 · 임시저장 고칠 때 같이 쓴다
async function readPostInput(body: any): Promise<{ error: string } | PostInput> {
  const TARGETS = ['instagram', 'threads', 'x', 'reels'];
  const platforms = [...new Set(((body?.platforms ?? []) as string[]).filter((p) => TARGETS.includes(p)))] as Target[];
  if (!platforms.length) return { error: '올릴 곳(인스타·스레드·X·릴스)을 골라 주세요.' };
  const paths = ((body?.image_paths ?? []) as string[]).map(String);
  if (paths.length > MAX_IMAGES) return { error: `사진은 ${MAX_IMAGES}장까지예요.` };
  if (paths.some((p) => !isQueuePath(p))) return { error: '사진 경로가 이상해요. 사진을 다시 올려 주세요.' };
  const videoPath = String(body?.video_path ?? '');
  if (videoPath && !isVideoPath(videoPath)) return { error: '영상 경로가 이상해요. 영상을 다시 올려 주세요.' };
  if (platforms.includes('reels') && !videoPath) return { error: '릴스는 영상이 있어야 올릴 수 있어요.' };
  const caption = cleanText(body?.caption, IG_CAPTION_MAX);
  const threadsText = cleanText(body?.threads_text ?? caption, TH_TEXT_MAX);
  if (platforms.includes('instagram') && !paths.length) return { error: '인스타는 사진이 1장 이상 있어야 올릴 수 있어요.' };
  if ((caption.match(/#[^\s#]+/g) ?? []).length > IG_HASHTAG_MAX) return { error: `인스타 해시태그는 ${IG_HASHTAG_MAX}개까지예요.` };
  if (platforms.includes('threads') && !paths.length && !threadsText) return { error: '스레드에 올릴 글이나 사진이 없어요.' };
  // X 문구 — 비우면 인스타(없으면 스레드) 문구 앞부분을 X 길이에 맞춰 자른다. 사진은 앞 4장만 올라간다.
  const givenX = cleanText(body?.x_text, 2000);
  if (givenX && xWeightedLength(givenX) > X_TEXT_MAX) {
    return { error: `X 문구가 너무 길어요 (${xWeightedLength(givenX)}/${X_TEXT_MAX} — 한글·이모지는 2, 링크는 23으로 세요).` };
  }
  const xText = givenX || xFit(caption || threadsText);
  if (platforms.includes('x') && !paths.length && !xText) return { error: 'X 에 올릴 글이나 사진이 없어요.' };
  for (const p of platforms) {
    if (!(await accountFor(accountOf(p)))) return { error: `${label(p)} 계정이 아직 연결되지 않았어요.` };
  }
  return { platforms, paths, caption, threadsText, xText, videoPath };
}

function readWhen(body: any): { error: string } | { when: number } {
  const now = Date.now();
  const when = body?.now ? now : Date.parse(String(body?.scheduled_at ?? ''));
  if (!Number.isFinite(when)) return { error: '예약 시각을 골라 주세요.' };
  if (when < now - 60_000) return { error: '이미 지난 시각이에요. 지금 올리기를 쓰거나 시각을 다시 골라 주세요.' };
  if (when > now + MAX_SCHEDULE_DAYS * DAY_MS) return { error: `예약은 ${MAX_SCHEDULE_DAYS}일 안으로만 할 수 있어요.` };
  return { when };
}

const postFields = (v: PostInput) => ({
  platforms: v.platforms,
  image_paths: v.paths,
  caption: v.platforms.includes('instagram') || v.platforms.includes('reels') ? v.caption : null, // 릴스도 인스타 문구
  threads_text: v.platforms.includes('threads') ? v.threadsText : null,
  x_text: v.platforms.includes('x') ? v.xText : null,
  video_path: v.videoPath || null, // 릴스를 빼도 영상은 남겨 둔다 (다시 넣을 수 있게)
});

// 등록된 브라우저 또는 내부 요청(sns-tg — 제작 에이전트가 보낸 카드뉴스·텔레그램 버튼)
async function deviceOrInternal(req: Request) {
  const dev = await approvedDevice(req);
  if (dev) return { ok: true, dev, internal: false };
  return { ok: await isCron(req), dev: null, internal: true };
}

async function queueCreate(req: Request) {
  const who = await deviceOrInternal(req);
  if (!who.ok) return reply(req, 403, NOT_APPROVED);
  const dev = who.dev;
  const body = await req.json().catch(() => ({}));
  if (who.internal && !body?.draft) return reply(req, 400, { ok: false, error: '내부 요청은 임시저장만 만들 수 있어요.' });
  const v = await readPostInput(body);
  if ('error' in v) return reply(req, 400, { ok: false, error: v.error });
  const draft = !!body?.draft;
  let when = Date.now();
  if (!draft) {
    const w = readWhen(body);
    if ('error' in w) return reply(req, 400, { ok: false, error: w.error });
    when = w.when;
  }
  const { data, error } = await sb
    .from('sns_queue')
    .insert({
      device_id: dev?.id ?? null, ...postFields(v), scheduled_at: new Date(when).toISOString(), status: draft ? 'draft' : 'scheduled',
      source: who.internal ? String(body?.source || 'agent').slice(0, 20) : 'screen',
    })
    .select('id')
    .single();
  if (error) throw error;
  if (draft) return reply(req, 200, { ok: true, id: data.id, status: 'draft' });
  if (!body?.now) return reply(req, 200, { ok: true, id: data.id, status: 'scheduled' });
  const result = await publishOne(Number(data.id));
  return reply(req, 200, { ok: true, id: data.id, ...result });
}

// 임시저장 고치기 — draft 인 것만
async function queueUpdate(req: Request) {
  if (!(await approvedDevice(req))) return reply(req, 403, NOT_APPROVED);
  const body = await req.json().catch(() => ({}));
  const v = await readPostInput(body);
  if ('error' in v) return reply(req, 400, { ok: false, error: v.error });
  const fields: Record<string, unknown> = postFields(v);
  if (body?.video_path === undefined) delete fields.video_path; // 영상 칸을 모르는 화면이 고쳐도 영상은 그대로 둔다
  const { data, error } = await sb
    .from('sns_queue')
    .update({ ...fields, updated_at: new Date().toISOString() })
    .eq('id', Number(body?.id))
    .eq('status', 'draft')
    .select('id')
    .maybeSingle();
  if (error) throw error;
  if (!data) return reply(req, 409, { ok: false, error: '임시저장 상태인 것만 고칠 수 있어요.' });
  return reply(req, 200, { ok: true, id: data.id, status: 'draft' });
}

// 임시저장 → 발행 (now 면 바로, scheduled_at 이면 그 시각에) — 텔레그램 승인 버튼도 여기로(내부 요청)
async function queuePublish(req: Request) {
  if (!(await deviceOrInternal(req)).ok) return reply(req, 403, NOT_APPROVED);
  const body = await req.json().catch(() => ({}));
  const id = Number(body?.id);
  const w = readWhen(body);
  if ('error' in w) return reply(req, 400, { ok: false, error: w.error });
  const scheduledAt = new Date(w.when).toISOString();
  const { data, error } = await sb
    .from('sns_queue')
    .update({ status: 'scheduled', scheduled_at: scheduledAt, updated_at: new Date().toISOString() })
    .eq('id', id)
    .eq('status', 'draft')
    .select('id')
    .maybeSingle();
  if (error) throw error;
  if (!data) return reply(req, 409, { ok: false, error: '임시저장 상태인 것만 발행할 수 있어요.' });
  if (!body?.now) return reply(req, 200, { ok: true, id, status: 'scheduled', scheduled_at: scheduledAt });
  return reply(req, 200, { ok: true, id, ...(await publishOne(id)) });
}

async function queueCancel(req: Request) {
  if (!(await approvedDevice(req))) return reply(req, 403, NOT_APPROVED);
  const body = await req.json().catch(() => ({}));
  const { data, error } = await sb
    .from('sns_queue')
    .update({ status: 'canceled', note: '화면에서 취소·삭제', updated_at: new Date().toISOString() })
    .eq('id', Number(body?.id))
    .in('status', ['draft', 'scheduled'])
    .select('id')
    .maybeSingle();
  if (error) throw error;
  if (!data) return reply(req, 409, { ok: false, error: '임시저장·예약 상태인 것만 지울 수 있어요(이미 올라갔거나 올리는 중).' });
  return reply(req, 200, { ok: true });
}

async function queueRetry(req: Request) {
  if (!(await deviceOrInternal(req)).ok) return reply(req, 403, NOT_APPROVED);
  const body = await req.json().catch(() => ({}));
  const id = Number(body?.id);
  const { data, error } = await sb
    .from('sns_queue')
    .update({ status: 'scheduled', scheduled_at: new Date().toISOString(), note: '화면에서 다시 시도' })
    .eq('id', id)
    .in('status', ['failed', 'partial'])
    .select('id')
    .maybeSingle();
  if (error) throw error;
  if (!data) return reply(req, 409, { ok: false, error: '실패하거나 일부만 올라간 것만 다시 올릴 수 있어요.' });
  return reply(req, 200, { ok: true, id, ...(await publishOne(id)) });
}

async function publishInstagram(acc: Account, urls: string[], caption: string) {
  const token = acc.access_token!;
  const uid = acc.platform_user_id;
  const ep = `${IG}/${IG_VER}/${uid}/media`;
  let creationId: string;
  if (urls.length === 1) {
    creationId = String((await graph('POST', ep, token, { image_url: urls[0], caption })).id);
  } else {
    const kids: string[] = [];
    for (const u of urls) kids.push(String((await graph('POST', ep, token, { image_url: u, is_carousel_item: 'true' })).id));
    creationId = String((await graph('POST', ep, token, { media_type: 'CAROUSEL', children: kids.join(','), caption })).id);
  }
  const st = await waitReady('instagram', creationId, token, 15);
  if (st.code !== 'FINISHED') throw new ApiError(`인스타가 사진을 처리하지 못했어요 (${st.detail})`);
  const pub = await graph('POST', `${IG}/${IG_VER}/${uid}/media_publish`, token, { creation_id: creationId });
  let permalink: string | null = null;
  try { permalink = (await graph('GET', `${IG}/${IG_VER}/${pub.id}`, token, { fields: 'permalink' })).permalink ?? null; } catch { /* 링크는 다음 수집 때 */ }
  return { media_id: String(pub.id), permalink };
}

async function publishThreads(acc: Account, urls: string[], text: string) {
  const token = acc.access_token!;
  const uid = acc.platform_user_id;
  const ep = `${TH}/${TH_VER}/${uid}/threads`;
  let creationId: string;
  if (!urls.length) {
    creationId = String((await graph('POST', ep, token, { media_type: 'TEXT', text })).id);
  } else if (urls.length === 1) {
    creationId = String((await graph('POST', ep, token, { media_type: 'IMAGE', image_url: urls[0], text })).id);
  } else {
    const kids: string[] = [];
    for (const u of urls) kids.push(String((await graph('POST', ep, token, { media_type: 'IMAGE', image_url: u, is_carousel_item: 'true' })).id));
    creationId = String((await graph('POST', ep, token, { media_type: 'CAROUSEL', children: kids.join(','), text })).id);
  }
  const st = await waitReady('threads', creationId, token, 25); // 스레드는 처리에 30초쯤 걸릴 수 있다
  if (st.code !== 'FINISHED') throw new ApiError(`스레드가 처리하지 못했어요 (${st.detail})`);
  const pub = await graph('POST', `${TH}/${TH_VER}/${uid}/threads_publish`, token, { creation_id: creationId });
  let permalink: string | null = null;
  try { permalink = (await graph('GET', `${TH}/${TH_VER}/${pub.id}`, token, { fields: 'permalink' })).permalink ?? null; } catch { /* 링크는 다음 수집 때 */ }
  return { media_id: String(pub.id), permalink };
}

// ── 릴스 (영상) ──────────────────────────────────────────────────────────
// 컨테이너 만들기 — 인스타가 video_url 의 영상을 받아 처리하기 시작한다 (처리는 몇십 초 ~ 몇 분)
async function startReel(acc: Account, videoUrl: string, caption: string) {
  const j = await graph('POST', `${IG}/${IG_VER}/${acc.platform_user_id}/media`, acc.access_token!, {
    media_type: 'REELS', video_url: videoUrl, caption, share_to_feed: 'true', thumb_offset: '0', // 첫 장면(표지 카드)이 썸네일
  });
  return String(j.id);
}

// 스토리 컨테이너 — 릴스와 같은 영상. 릴스 컨테이너와 같이 만들어 두면 인스타가 둘을 같이 처리해서 기다림이 거의 없다
async function startStory(acc: Account, videoUrl: string) {
  const j = await graph('POST', `${IG}/${IG_VER}/${acc.platform_user_id}/media`, acc.access_token!, { media_type: 'STORIES', video_url: videoUrl });
  return String(j.id);
}

// 스토리 마무리 — 릴스가 올라갔을 때만 게시 (릴스 없이 스토리만 올라가지 않게). results.story 를 고쳐 돌려준다
async function settleStoryIn(acc: Account | null, results: Record<string, any>, budgetMs: number) {
  const st = results.story;
  if (!st?.pending || !st.container_id) return;
  if (!results.reels?.ok) {
    if (results.reels?.pending) return; // 릴스가 아직 처리 중이면 같이 기다린다
    results.story = { ok: false, error: '릴스가 안 올라가서 스토리도 올리지 않았어요', at: new Date().toISOString() };
    return;
  }
  try {
    acc = acc ?? await accountFor('instagram');
    if (!acc) throw new ApiError('인스타 계정이 연결되어 있지 않아요.');
    const fin = await finishReel(acc, String(st.container_id), budgetMs);
    if (fin) results.story = { ...fin, kind: 'story' };
    else if (Date.now() - Date.parse(st.at ?? new Date().toISOString()) > STORY_TIMEOUT_MS) {
      results.story = { ok: false, error: `인스타가 스토리 영상을 ${Math.round(STORY_TIMEOUT_MS / 60_000)}분 넘게 처리하지 못했어요`, at: new Date().toISOString() };
    }
  } catch (e) {
    results.story = { ok: false, error: errMsg(e), at: new Date().toISOString() };
  }
}

// 처리가 끝나기를 budget 동안 기다렸다가 게시 — 아직 처리 중이면 null (다음 차례에 다시)
async function finishReel(acc: Account, container: string, budgetMs: number) {
  const token = acc.access_token!;
  const until = Date.now() + budgetMs;
  for (;;) {
    const j = await graph('GET', `${IG}/${IG_VER}/${container}`, token, { fields: 'status_code,status' });
    const code = String(j.status_code ?? 'IN_PROGRESS');
    if (code === 'FINISHED') break;
    if (code === 'ERROR' || code === 'EXPIRED') return { ok: false, error: `인스타가 영상을 처리하지 못했어요 (${j.status ?? code})`, at: new Date().toISOString() };
    if (Date.now() + 4000 > until) return null;
    await new Promise((r) => setTimeout(r, 4000));
  }
  const pub = await graph('POST', `${IG}/${IG_VER}/${acc.platform_user_id}/media_publish`, token, { creation_id: container });
  let permalink: string | null = null;
  try { permalink = (await graph('GET', `${IG}/${IG_VER}/${pub.id}`, token, { fields: 'permalink' })).permalink ?? null; } catch { /* 링크는 다음 수집 때 */ }
  return { ok: true, media_id: String(pub.id), permalink, at: new Date().toISOString() };
}

const finalStatus = (row: { platforms: Target[] }, results: Record<string, any>) => {
  const oks = row.platforms.filter((p) => results[p]?.ok).length;
  return oks === row.platforms.length ? 'published' : oks ? 'partial' : 'failed';
};

// 처리 중이던 릴스 마무리 (publish-due · 5분 cron) — 다른 요청이 같은 행의 릴스를 보고 있으면(잠금 3분) 건너뛴다
async function settleReel(id: number) {
  const now = new Date().toISOString();
  const { data, error } = await sb
    .from('sns_queue')
    .update({ reel_lock_at: now })
    .eq('id', id)
    .eq('status', 'publishing')
    .not('reel_container', 'is', null)
    .or(`reel_lock_at.is.null,reel_lock_at.lt.${new Date(Date.now() - REEL_LOCK_MS).toISOString()}`)
    .select('id, platforms, results, tg, reel_container, reel_started_at')
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const row = data as any;
  const results: Record<string, any> = { ...(row.results ?? {}) };
  let fin: Record<string, any> | null = null;
  let acc: Account | null = null;
  try {
    acc = await accountFor('instagram');
    if (!acc) throw new ApiError('인스타 계정이 연결되어 있지 않아요.');
    fin = await finishReel(acc, String(row.reel_container), 20_000);
    if (!fin && Date.now() - Date.parse(row.reel_started_at ?? now) > REEL_TIMEOUT_MS) {
      fin = { ok: false, error: `인스타가 영상을 ${Math.round(REEL_TIMEOUT_MS / 60_000)}분 넘게 처리하지 못했어요 — 다시 시도해 주세요`, at: new Date().toISOString() };
    }
  } catch (e) {
    fin = { ok: false, error: errMsg(e), at: new Date().toISOString() };
  }
  if (!fin) { // 아직 처리 중 — 잠금만 풀고 다음 차례에
    await sb.from('sns_queue').update({ reel_lock_at: null }).eq('id', id);
    return 'publishing';
  }
  results.reels = fin;
  await settleStoryIn(acc, results, 12_000); // 아직이면 publish-due 가 마무리
  const status = finalStatus(row, results);
  await sb.from('sns_queue').update({ status, results, reel_container: null, reel_lock_at: null }).eq('id', id);
  if (fin.ok && acc) try { await collectOne(acc); } catch { /* 통계는 다음 수집 때 */ }
  if (row.tg?.card_id || row.tg?.auto) await notifyTelegram(id, 'reel');
  return status;
}

// 한 건 올리기 — 'scheduled' 인 것을 'publishing' 으로 바꾼 쪽만 진행(동시에 두 번 올라가지 않게).
// 이미 성공한 플랫폼은 건너뛴다(다시 시도 때).
async function publishOne(id: number) {
  const startedAt = Date.now();
  const { data: claimed, error } = await sb
    .from('sns_queue')
    .update({ status: 'publishing', last_attempt_at: new Date().toISOString() })
    .eq('id', id)
    .eq('status', 'scheduled')
    .select('id, platforms, image_paths, video_path, caption, threads_text, x_text, scheduled_at, status, results, attempts, tg')
    .maybeSingle();
  if (error) throw error;
  if (!claimed) return { status: 'skipped', results: {} };
  const tgCard = (claimed as any).tg; // 텔레그램 미리보기로 승인된 것이면 끝나고 그 메시지에 결과를 알린다
  const row = claimed as QueueRow;
  const results: Record<string, any> = { ...(row.results ?? {}) };
  const urls = (row.image_paths ?? []).map(publicUrl);

  // 릴스는 인스타가 영상을 처리하는 동안 다른 곳을 올리려고 맨 먼저 컨테이너만 만들어 둔다
  let reel: { acc: Account; container: string } | null = null;
  if (row.platforms.includes('reels') && !results.reels?.ok) {
    try {
      const acc = await accountFor('instagram');
      if (!acc) throw new ApiError('인스타 계정이 연결되어 있지 않아요.');
      if (!row.video_path) throw new ApiError('릴스 영상이 없어요.');
      const container = await startReel(acc, publicUrl(row.video_path), row.caption ?? '');
      reel = { acc, container };
      results.reels = { ok: false, pending: true, container_id: container, at: new Date().toISOString() };
      if (STORY_ON && !results.story?.ok) {
        try { results.story = { ok: false, pending: true, container_id: await startStory(acc, publicUrl(row.video_path)), at: new Date().toISOString() }; }
        catch (e) { results.story = { ok: false, error: errMsg(e), at: new Date().toISOString() }; } // 스토리가 안 돼도 릴스는 그대로
      }
      const at = new Date().toISOString(); // 이 요청이 기다리는 동안 cron 이 손대지 않게 잠가 둔다
      await sb.from('sns_queue').update({ reel_container: container, reel_started_at: at, reel_lock_at: at, results }).eq('id', id);
    } catch (e) {
      results.reels = { ok: false, error: errMsg(e), at: new Date().toISOString() };
    }
  }

  for (const p of row.platforms) {
    if (p === 'reels' || results[p]?.ok) continue;
    try {
      const acc = await accountFor(p);
      if (!acc) throw new ApiError(`${label(p)} 계정이 연결되어 있지 않아요.`);
      const r = p === 'x'
        ? await publishX(acc, row.image_paths ?? [], row.x_text ?? '')
        : p === 'threads'
        ? await publishThreads(acc, urls, row.threads_text ?? row.caption ?? '')
        : await publishInstagram(acc, urls, row.caption ?? '');
      results[p] = { ok: true, ...r, at: new Date().toISOString() };
      // X 는 읽기가 유료라 올린 글을 다시 읽지 않고 직접 기록한다 (통계는 하루 한 번)
      if (p === 'x') await recordXPost(acc, r.media_id, r.permalink, row.x_text ?? '', urls[0] ?? null, Math.min(urls.length, X_MAX_IMAGES));
      else try { await collectOne(acc); } catch { /* 통계는 다음 수집 때 */ }
    } catch (e) {
      results[p] = { ok: false, error: errMsg(e), at: new Date().toISOString() };
    }
  }

  // 릴스 마무리 — 이 요청 안에서 기다릴 수 있는 만큼만. 아직이면 'publishing' 으로 두고 publish-due 가 마무리한다
  let reelPending = false;
  if (reel) {
    try {
      const fin = await finishReel(reel.acc, reel.container, Math.max(5_000, startedAt + REEL_INLINE_BUDGET_MS - Date.now()));
      if (fin) results.reels = fin;
      else reelPending = true;
    } catch (e) {
      results.reels = { ok: false, error: errMsg(e), at: new Date().toISOString() };
    }
    if (!reelPending) await settleStoryIn(reel.acc, results, Math.max(3_000, startedAt + REEL_INLINE_BUDGET_MS + 20_000 - Date.now()));
  }
  const status = reelPending ? 'publishing' : finalStatus(row, results);
  await sb.from('sns_queue').update({
    status, results, attempts: (row.attempts ?? 0) + 1,
    ...(reel ? (reelPending ? { reel_lock_at: null } : { reel_container: null, reel_lock_at: null }) : {}),
  }).eq('id', id);
  if (tgCard?.card_id) await notifyTelegram(id);
  return { status, results, ...(reelPending ? { reel_pending: true } : {}) };
}

// 텔레그램 미리보기 메시지에 결과(링크·실패 이유)를 적어 달라고 sns-tg 에 알린다
// event 'reel' = 나중에 끝난 릴스 결과 (바로 올리기 행 tg.auto 도 — sns-tg 가 한 줄로 알린다)
async function notifyTelegram(id: number, event?: 'reel') {
  try {
    const key = await loadCronKey();
    if (!key) return;
    await fetch(`${SUPABASE_URL}/functions/v1/sns-tg/notify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', [CRON_HEADER]: key },
      body: JSON.stringify(event ? { id, event } : { id }),
    });
  } catch (e) {
    console.error('notify telegram', id, errMsg(e));
  }
}

async function publishDue(req: Request) {
  const done: { id: number; status: string }[] = [];
  // 인스타가 처리 중이던 릴스부터 마무리 (끝났으면 게시 · 너무 오래면 릴스만 실패)
  const { data: reels, error: rerr } = await sb
    .from('sns_queue')
    .select('id')
    .eq('status', 'publishing')
    .not('reel_container', 'is', null)
    .order('reel_started_at')
    .limit(5);
  if (rerr) throw rerr;
  for (const q of reels ?? []) {
    try {
      const st = await settleReel(Number(q.id));
      if (st) done.push({ id: Number(q.id), status: st });
    } catch (e) {
      console.error('settle-reel', q.id, errMsg(e));
    }
  }
  // 릴스는 올라갔는데 스토리가 아직 처리 중이던 것 마무리 (스토리는 상태에 안 셈 — 실패해도 릴스 게시는 그대로)
  if (STORY_ON) {
    const { data: sts, error: serr } = await sb
      .from('sns_queue')
      .select('id, results')
      .in('status', ['published', 'partial', 'failed'])
      .eq('results->story->>pending', 'true')
      .order('id')
      .limit(5);
    if (serr) console.error('story-due', errMsg(serr));
    for (const q of sts ?? []) {
      try {
        const results: Record<string, any> = { ...((q as any).results ?? {}) };
        const cid = results.story?.container_id;
        await settleStoryIn(null, results, 15_000);
        if (results.story?.pending) continue;
        await sb.from('sns_queue').update({ results }).eq('id', q.id).eq('results->story->>container_id', String(cid));
        done.push({ id: Number(q.id), status: results.story?.ok ? 'story' : 'story-failed' });
      } catch (e) {
        console.error('story-due', q.id, errMsg(e));
      }
    }
  }
  // '올리는 중'에서 멈춘 것(함수가 중간에 끊김)은 실패로 표시만 한다 — 실제로 올라갔을 수 있어 자동 재시도는 하지 않음
  // (릴스 처리를 기다리는 행은 위에서 따로 마무리하니 뺀다)
  const stale = new Date(Date.now() - STALE_PUBLISHING_MS).toISOString();
  await sb
    .from('sns_queue')
    .update({ status: 'failed', note: '올리는 중에 멈췄어요 — 인스타·스레드에 올라갔는지 확인하고 필요하면 다시 시도하세요' })
    .eq('status', 'publishing')
    .is('reel_container', null)
    .lt('last_attempt_at', stale);
  const { data, error } = await sb
    .from('sns_queue')
    .select('id')
    .eq('status', 'scheduled')
    .lte('scheduled_at', new Date().toISOString())
    .order('scheduled_at')
    .limit(5);
  if (error) throw error;
  for (const q of data ?? []) {
    try {
      const r = await publishOne(Number(q.id));
      done.push({ id: Number(q.id), status: r.status });
    } catch (e) {
      console.error('publish-due', q.id, errMsg(e));
      done.push({ id: Number(q.id), status: 'error' });
    }
  }
  return reply(req, 200, { ok: true, done });
}

// ── X(트위터) ─────────────────────────────────────────────────────────────

function b64url(bytes: Uint8Array) {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function randomB64url(n: number) {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return b64url(b);
}
async function pkceChallenge(verifier: string) {
  return b64url(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
}

// X 글자 수 (twitter-text v3) — 기본 2, 라틴·일부 기호는 1, 링크는 길이와 상관없이 23. 화면(sns/index.html)과 같은 계산.
function xWeightedLength(text: string) {
  const s = text.normalize('NFC').replace(/https?:\/\/\S+/gi, 'x'.repeat(23));
  let n = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    n += c <= 0x10ff || (c >= 0x2000 && c <= 0x200d) || (c >= 0x2010 && c <= 0x201f) || (c >= 0x2032 && c <= 0x2037) ? 1 : 2;
  }
  return n;
}
// 앞에서부터 X 길이에 맞게 — 넘치면 자르고 '…'
function xFit(text: string) {
  const t = text.trim();
  if (!t || xWeightedLength(t) <= X_TEXT_MAX) return t;
  const chars = [...t];
  let lo = 0, hi = chars.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (xWeightedLength(chars.slice(0, mid).join('').trimEnd() + '…') <= X_TEXT_MAX) lo = mid;
    else hi = mid - 1;
  }
  return chars.slice(0, lo).join('').trimEnd() + '…';
}

function xErrorText(status: number, j: any) {
  const raw = String(j?.detail || j?.title || j?.errors?.[0]?.message || j?.errors?.[0]?.detail || j?.error_description || j?.error || `HTTP ${status}`);
  const all = JSON.stringify(j ?? {});
  if (status === 402 || /credit|payment required/i.test(all)) return `X 크레딧이 없어요 — X 개발자 콘솔(console.x.com) › 크레딧에서 충전해 주세요 (${raw})`;
  if (status === 401) return `X 로그인이 풀렸어요 — 계정 연결 칸에서 X 를 다시 연결해 주세요 (${raw})`;
  if (status === 429) return `X 요청 한도에 걸렸어요 — 잠시 뒤 다시 해 주세요 (${raw})`;
  if (/duplicate/i.test(all)) return `X 는 같은 글을 두 번 올릴 수 없어요 (${raw})`;
  return raw;
}

// X API 호출 — 토큰은 Authorization 헤더로만 (로그에 남기지 않는다)
async function xApi(method: 'GET' | 'POST', path: string, token: string, opts: { query?: Record<string, string>; json?: unknown; form?: FormData } = {}) {
  const u = new URL(XAPI + path);
  for (const [k, v] of Object.entries(opts.query ?? {})) u.searchParams.set(k, v);
  const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
  let body: BodyInit | undefined;
  if (opts.json !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(opts.json);
  } else if (opts.form) body = opts.form;
  const res = await fetch(u, { method, headers, body });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || (!j?.data && j?.errors?.length)) throw new ApiError(xErrorText(res.status, j));
  return j;
}

async function xTokenRequest(params: Record<string, string>) {
  const res = await fetch(`${XAPI}/2/oauth2/token`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j?.access_token) throw new ApiError(xErrorText(res.status, j));
  return j as { access_token: string; refresh_token?: string; expires_in?: number; scope?: string };
}

// 액세스 토큰(2시간) — 2분 넘게 남았으면 그대로, 아니면(또는 force) refresh_token 으로 새로 받는다.
// refresh_token 은 받을 때마다 바뀌어서 두 곳이 동시에 받으면 한쪽이 끊긴다 → refreshing_at 으로 1분 잠금.
async function xAccessToken(acc: Account, force = false): Promise<string> {
  if (!force && acc.access_token && acc.token_expires_at && Date.parse(acc.token_expires_at) - Date.now() > 120_000) return acc.access_token;
  const lockCut = new Date(Date.now() - 60_000).toISOString();
  const { data: claimed, error } = await sb
    .from('sns_accounts')
    .update({ refreshing_at: new Date().toISOString() })
    .eq('id', acc.id)
    .or(`refreshing_at.is.null,refreshing_at.lt.${lockCut}`)
    .select('id, refresh_token, client_id')
    .maybeSingle();
  if (error) throw error;
  if (!claimed) { // 다른 곳이 지금 받는 중 — 끝나면 그 토큰을 쓴다
    for (let i = 0; i < 10; i++) {
      await new Promise((r) => setTimeout(r, 1500));
      const { data } = await sb.from('sns_accounts').select('access_token, token_expires_at, refreshing_at').eq('id', acc.id).maybeSingle();
      if (data && !data.refreshing_at && data.access_token && Date.parse(data.token_expires_at ?? '') - Date.now() > 60_000) {
        acc.access_token = data.access_token;
        acc.token_expires_at = data.token_expires_at;
        return data.access_token;
      }
    }
    throw new ApiError('X 토큰을 새로 받는 중이에요. 잠시 뒤 다시 해 주세요.');
  }
  try {
    if (!claimed.refresh_token || !claimed.client_id) throw new ApiError('X 연결 정보가 없어요 — 계정 연결 칸에서 X 를 다시 연결해 주세요.');
    const j = await xTokenRequest({ grant_type: 'refresh_token', refresh_token: claimed.refresh_token, client_id: claimed.client_id });
    const now = Date.now();
    const expires = new Date(now + (Number(j.expires_in) > 0 ? Number(j.expires_in) : 7200) * 1000).toISOString();
    const { error: e2 } = await sb
      .from('sns_accounts')
      .update({
        access_token: j.access_token,
        refresh_token: j.refresh_token || claimed.refresh_token,
        token_expires_at: expires,
        token_updated_at: new Date(now).toISOString(),
        refreshing_at: null,
        last_error: null,
      })
      .eq('id', acc.id);
    if (e2) throw new ApiError(e2.message);
    acc.access_token = j.access_token;
    acc.token_expires_at = expires;
    return j.access_token;
  } catch (e) {
    await sb.from('sns_accounts').update({ refreshing_at: null, last_error: `X 토큰 연장 실패: ${errMsg(e)}` }).eq('id', acc.id);
    throw e;
  }
}

// 화면의 'X 연결' — 클라이언트 ID 저장 + PKCE 값 만들어 두고 X 허용 화면 주소를 돌려준다
async function xStart(req: Request) {
  if (!(await approvedDevice(req))) return reply(req, 403, NOT_APPROVED);
  const body = await req.json().catch(() => ({}));
  const { data: acc, error } = await sb.from('sns_accounts').select('id, client_id').eq('platform', 'x').order('id').limit(1).maybeSingle();
  if (error) throw error;
  if (!acc) return reply(req, 404, { ok: false, error: 'X 계정 칸이 없어요.' });
  const given = String(body?.client_id ?? '').trim();
  // 클라이언트 ID 는 30자 남짓 — 50자짜리 '클라이언트 시크릿'을 잘못 붙이면 여기서 막는다
  if (given && !/^[A-Za-z0-9_\-+/=]{20,45}$/.test(given)) {
    return reply(req, 400, { ok: false, error: "클라이언트 ID 모양이 아니에요. X 개발자 콘솔 › 앱 › Keys & Tokens › OAuth 2.0 키의 '클라이언트 ID'를 복사해 주세요 (시크릿 말고요)." });
  }
  const clientId = given || acc.client_id;
  if (!clientId) return reply(req, 400, { ok: false, error: '먼저 X 개발자 콘솔의 클라이언트 ID 를 붙여넣어 주세요.' });
  let returnTo = X_RETURN_DEFAULT;
  try {
    const u = new URL(String(body?.return_to ?? ''));
    if (ORIGINS.has(u.origin)) returnTo = u.origin + u.pathname;
  } catch { /* 기본 주소로 */ }
  const state = randomB64url(24), verifier = randomB64url(48);
  const { error: e2 } = await sb
    .from('sns_accounts')
    .update({ client_id: clientId, oauth_state: state, oauth_verifier: verifier, oauth_return: returnTo, oauth_started_at: new Date().toISOString() })
    .eq('id', acc.id);
  if (e2) throw e2;
  const q: Record<string, string> = {
    response_type: 'code',
    client_id: clientId,
    redirect_uri: X_CALLBACK,
    scope: X_SCOPES,
    state,
    code_challenge: await pkceChallenge(verifier),
    code_challenge_method: 'S256',
  };
  const url = X_AUTHORIZE + '?' + Object.entries(q).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  return reply(req, 200, { ok: true, url });
}

// X 가 허용 뒤 돌려보내는 곳 — code 는 30초 안에 바꿔야 해서 바로 토큰으로 바꾼다
async function xCallback(req: Request) {
  const u = new URL(req.url);
  const state = u.searchParams.get('state') ?? '', code = u.searchParams.get('code') ?? '', denied = u.searchParams.get('error');
  const { data: acc } = state.length >= 20
    ? await sb
      .from('sns_accounts')
      .select('id, username, platform_user_id, client_id, oauth_verifier, oauth_return, oauth_started_at')
      .eq('platform', 'x')
      .eq('oauth_state', state)
      .maybeSingle()
    : { data: null };
  const back = (ok: boolean | 'pending', msg = '') => {
    let to: URL;
    try { to = new URL(acc?.oauth_return || X_RETURN_DEFAULT); } catch { to = new URL(X_RETURN_DEFAULT); }
    to.searchParams.set('x', ok === 'pending' ? 'pending' : ok ? 'ok' : 'err');
    if (msg) to.searchParams.set('m', msg.slice(0, 300));
    return new Response(null, { status: 302, headers: { Location: to.toString() + '#accounts', 'Cache-Control': 'no-store' } });
  };
  if (!acc) return back(false, '연결 요청을 찾지 못했어요. 화면에서 X 연결을 다시 눌러 주세요.');
  await sb.from('sns_accounts').update({ oauth_state: null, oauth_verifier: null }).eq('id', acc.id); // 한 번만 쓰게
  if (!acc.oauth_started_at || Date.now() - Date.parse(acc.oauth_started_at) > X_OAUTH_TTL_MS) return back(false, '연결 요청이 10분을 넘었어요. 다시 눌러 주세요.');
  if (denied || !code) return back(false, denied === 'access_denied' ? 'X 화면에서 허용을 누르지 않았어요.' : `X 가 연결을 거절했어요 (${denied || '코드 없음'})`);
  let tok: Awaited<ReturnType<typeof xTokenRequest>>;
  try {
    tok = await xTokenRequest({ code, grant_type: 'authorization_code', client_id: acc.client_id ?? '', redirect_uri: X_CALLBACK, code_verifier: acc.oauth_verifier ?? '' });
  } catch (e) {
    return back(false, `토큰을 받지 못했어요 — ${errMsg(e)}`);
  }
  let me: any;
  try {
    me = (await xApi('GET', '/2/users/me', tok.access_token, { query: { 'user.fields': 'public_metrics,profile_image_url' } }))?.data;
  } catch (e) {
    // 크레딧이 없으면 계정 확인(users/me, $0.010)부터 막힌다 → 토큰만 '확인 대기'로 보관.
    // platform_user_id 가 pending 인 동안 accountFor 가 이 계정을 안 써서 X 에 올라가지 않고,
    // 충전 뒤 계정 칸의 '연결 확인'(xCheck)이 @계정을 확인해 연결을 마무리한다(다른 계정이면 토큰을 지움).
    const reason = errMsg(e);
    const now = Date.now();
    const { error } = await sb
      .from('sns_accounts')
      .update({
        access_token: tok.access_token,
        refresh_token: tok.refresh_token ?? null,
        token_expires_at: new Date(now + (Number(tok.expires_in) > 0 ? Number(tok.expires_in) : 7200) * 1000).toISOString(),
        token_updated_at: new Date(now).toISOString(),
        platform_user_id: `pending:${acc.username}`,
        last_error: `계정 확인 대기 — X 크레딧을 충전한 뒤 '연결 확인'을 눌러 주세요 (${reason})`,
      })
      .eq('id', acc.id);
    if (error) return back(false, `저장하지 못했어요 — ${error.message}`);
    return back('pending', reason);
  }
  // 정한 계정(@ggulggulzip)일 때만 저장 — 다른 계정으로 허용하면 막는다
  const same = isPending(acc.platform_user_id)
    ? String(me?.username ?? '').toLowerCase() === String(acc.username).toLowerCase()
    : String(me?.id ?? '') === acc.platform_user_id;
  if (!same) return back(false, `@${me?.username ?? '?'} 계정으로 허용했어요. X 에서 @${acc.username} 으로 로그인한 뒤 다시 눌러 주세요.`);
  const now = Date.now();
  const pm = me?.public_metrics ?? {};
  const { error } = await sb
    .from('sns_accounts')
    .update({
      access_token: tok.access_token,
      refresh_token: tok.refresh_token ?? null,
      token_expires_at: new Date(now + (Number(tok.expires_in) > 0 ? Number(tok.expires_in) : 7200) * 1000).toISOString(),
      token_updated_at: new Date(now).toISOString(),
      platform_user_id: String(me.id),
      username: String(me.username),
      profile: { name: me.name ?? null, followers_count: pm.followers_count ?? null, media_count: pm.tweet_count ?? null, picture: me.profile_image_url ?? null },
      profile_at: new Date(now).toISOString(),
      last_error: tok.refresh_token ? null : 'X 가 refresh_token 을 주지 않았어요 — 2시간 뒤 끊겨요. 다시 연결해 주세요.',
    })
    .eq('id', acc.id);
  if (error) return back(false, `저장하지 못했어요 — ${error.message}`);
  await sb.from('sns_account_stats').insert({ account_id: acc.id, followers: pm.followers_count ?? null, media_count: pm.tweet_count ?? null });
  return back(true);
}

// 계정 칸의 '연결 확인' — 토큰(필요하면 새로 받기) + 내 계정 조회($0.010)
async function xCheck(acc: Account) {
  const steps: Step[] = [];
  try {
    const token = await xAccessToken(acc);
    steps.push({ name: '토큰 확인 (2시간짜리 — 필요하면 새로 받음)', ok: true, detail: '' });
    const me = (await xApi('GET', '/2/users/me', token, { query: { 'user.fields': 'public_metrics,profile_image_url' } }))?.data ?? {};
    // '확인 대기'(크레딧 없이 허용만 해 둔 것)면 여기서 @계정을 확인해 연결을 마무리한다
    const pending = isPending(acc.platform_user_id);
    const same = pending ? String(me.username ?? '').toLowerCase() === String(acc.username).toLowerCase() : String(me.id ?? '') === acc.platform_user_id;
    if (!same) {
      await sb.from('sns_accounts').update({
        access_token: null, refresh_token: null, token_expires_at: null, platform_user_id: `pending:${acc.username}`,
        last_error: `@${me.username ?? '?'} 계정으로 허용돼 있었어요 — X 에서 @${acc.username} 으로 로그인한 뒤 다시 연결해 주세요.`,
      }).eq('id', acc.id);
      steps.push({ name: 'X 계정 확인', ok: false, detail: `@${me.username ?? '?'} — @${acc.username} 이 아니라서 연결을 지웠어요` });
      return { ok: false, steps };
    }
    const pm = me.public_metrics ?? {};
    await sb.from('sns_accounts').update({
      last_error: null,
      ...(pending ? {
        platform_user_id: String(me.id), username: String(me.username), profile_at: new Date().toISOString(),
        profile: { name: me.name ?? null, followers_count: pm.followers_count ?? null, media_count: pm.tweet_count ?? null, picture: me.profile_image_url ?? null },
      } : {}),
    }).eq('id', acc.id);
    if (pending) await sb.from('sns_account_stats').insert({ account_id: acc.id, followers: pm.followers_count ?? null, media_count: pm.tweet_count ?? null });
    steps.push({ name: pending ? 'X 계정 확인 — 연결 마무리' : 'X 계정 확인', ok: true, detail: `@${me.username ?? acc.username} · 팔로워 ${pm.followers_count ?? '?'} (사용자 조회 1번 = $0.010)` });
    return { ok: true, steps };
  } catch (e) {
    steps.push({ name: '오류', ok: false, detail: errMsg(e) });
    await sb.from('sns_accounts').update({ last_error: `연결 확인 실패: ${errMsg(e)}` }).eq('id', acc.id);
    return { ok: false, steps };
  }
}

// 사진(앞 4장)을 X 에 올리고 글을 만든다 — 사진은 우리 저장소에서 바로 읽는다
async function publishX(acc: Account, paths: string[], text: string) {
  const token = await xAccessToken(acc);
  const mediaIds: string[] = [];
  for (const p of paths.slice(0, X_MAX_IMAGES)) {
    const { data: blob, error } = await sb.storage.from(BUCKET).download(p);
    if (error || !blob) throw new ApiError(`사진을 읽지 못했어요 (${p})`);
    if (blob.size > X_IMAGE_MAX_BYTES) throw new ApiError('X 는 사진 한 장이 5MB 까지예요.');
    const fd = new FormData();
    fd.append('media', new File([blob], 'card.jpg', { type: 'image/jpeg' }));
    fd.append('media_category', 'tweet_image');
    const j = await xApi('POST', '/2/media/upload', token, { form: fd });
    const id = String(j?.data?.id ?? '');
    if (!id) throw new ApiError('X 가 사진을 받지 못했어요.');
    mediaIds.push(id);
  }
  if (!text && !mediaIds.length) throw new ApiError('X 에 올릴 글이나 사진이 없어요.');
  const post: Record<string, unknown> = {};
  if (text) post.text = text;
  if (mediaIds.length) post.media = { media_ids: mediaIds };
  const j = await xApi('POST', '/2/tweets', token, { json: post });
  const id = String(j?.data?.id ?? '');
  if (!id) throw new ApiError('X 가 글을 만들지 못했어요.');
  return { media_id: id, permalink: `https://x.com/${acc.username}/status/${id}` };
}

async function recordXPost(acc: Account, id: string, permalink: string | null, text: string, thumb: string | null, images: number) {
  const now = new Date().toISOString();
  const { error } = await sb.from('sns_posts').upsert({
    account_id: acc.id,
    media_id: id,
    platform: 'x',
    media_type: images ? 'IMAGE' : 'TEXT_POST',
    product_type: 'X',
    caption: text || null,
    permalink,
    thumbnail_url: thumb,
    posted_at: now,
    metrics: {},
    metrics_at: now,
    metrics_note: null,
  }, { onConflict: 'account_id,media_id' });
  if (error) console.error('x record', error.message);
}

// X 통계 — 우리가 올린 최근 7일 글만(글 1개 읽기 $0.005) + 내 계정 팔로워($0.010)
async function collectX(acc: Account) {
  const token = await xAccessToken(acc);
  const me = (await xApi('GET', '/2/users/me', token, { query: { 'user.fields': 'public_metrics,profile_image_url' } }))?.data ?? {};
  const since = new Date(Date.now() - X_STATS_DAYS * DAY_MS).toISOString();
  const { data: mine, error } = await sb
    .from('sns_posts')
    .select('media_id, media_type, caption, permalink, thumbnail_url, posted_at')
    .eq('account_id', acc.id)
    .gte('posted_at', since)
    .order('posted_at', { ascending: false })
    .limit(20);
  if (error) throw error;
  const rows: PostRow[] = [];
  if (mine?.length) {
    const j = await xApi('GET', '/2/tweets', token, { query: { ids: mine.map((r) => r.media_id).join(','), 'tweet.fields': 'public_metrics,created_at' } });
    const byId = new Map<string, any>((j?.data ?? []).map((t: any) => [String(t.id), t]));
    const now = new Date().toISOString();
    for (const r of mine) {
      const t = byId.get(String(r.media_id));
      if (!t) continue; // 지운 글 등
      const pm = t.public_metrics ?? {};
      const metrics: Metrics = {};
      const put = (k: string, v: unknown) => { if (typeof v === 'number') metrics[k] = v; };
      put('views', pm.impression_count); put('likes', pm.like_count); put('replies', pm.reply_count);
      put('reposts', pm.retweet_count); put('quotes', pm.quote_count); put('bookmarks', pm.bookmark_count);
      rows.push({
        account_id: acc.id, media_id: String(r.media_id), platform: 'x', media_type: r.media_type, product_type: 'X',
        caption: r.caption, permalink: r.permalink, thumbnail_url: r.thumbnail_url, posted_at: r.posted_at ?? t.created_at ?? null,
        metrics, metrics_at: now, metrics_note: null,
      });
    }
  }
  const profile = { name: me.name ?? null, followers_count: me.public_metrics?.followers_count ?? null, media_count: me.public_metrics?.tweet_count ?? null, picture: me.profile_image_url ?? null };
  return { rows, profile, followers: profile.followers_count as number | null, mediaCount: profile.media_count as number | null };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  const parts = new URL(req.url).pathname.split('/').filter(Boolean);
  const at = parts.indexOf('sns');
  const route = (at >= 0 ? parts.slice(at + 1) : parts).join('/');
  const M = req.method;
  try {
    if (M === 'GET' && (route === '' || route === 'accounts')) return await listAccounts(req);
    if (M === 'GET' && route === 'overview') return await overview(req);
    if (M === 'GET' && route === 'history') return await history(req);
    if (M === 'POST' && route === 'token') return await saveToken(req);
    if (M === 'POST' && route === 'test') return await dryRun(req);
    if (M === 'POST' && route === 'collect') return await collect(req);
    if (M === 'POST' && route === 'refresh') return await refreshDue(req);
    if (M === 'POST' && route === 'publish-due') return await publishDue(req);
    if (M === 'GET' && route === 'device/status') return await deviceStatus(req);
    if (M === 'POST' && route === 'device/register') return await deviceRegister(req);
    if (M === 'GET' && route === 'device/pending') return await devicePending(req);
    if (M === 'POST' && route === 'device/approve') return await deviceApprove(req);
    if (M === 'POST' && route === 'upload') return await upload(req);
    if (M === 'GET' && route === 'queue') return await queueList(req);
    if (M === 'POST' && route === 'queue') return await queueCreate(req);
    if (M === 'POST' && route === 'queue/update') return await queueUpdate(req);
    if (M === 'POST' && route === 'queue/publish') return await queuePublish(req);
    if (M === 'POST' && route === 'queue/cancel') return await queueCancel(req);
    if (M === 'POST' && route === 'queue/retry') return await queueRetry(req);
    if (M === 'POST' && route === 'x/start') return await xStart(req);
    if (M === 'GET' && route === 'x/callback') return await xCallback(req);
    return reply(req, 404, { ok: false, error: '없는 경로예요.' });
  } catch (e) {
    console.error('sns', route, errMsg(e));
    return reply(req, 500, { ok: false, error: '서버 오류가 났어요. 잠시 뒤 다시 해 주세요.' });
  }
});
