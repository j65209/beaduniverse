// 브랜드 인스타 업로드 에이전트 (Supabase 엣지 함수 "ig-post", 2026-12-02)
// 사장님 "인스타그램 피드/스토리 업로드 에이전트 … 전 브랜드 다 연결하고 자동으로 업로드 가능하게"
//
// 배포: 맥미니 자체 슈파베이스 — ~/server/office-db/functions/ig-post/index.ts · docker restart supabase-edge-functions · verify_jwt=false.
//   원본 사본은 오피스 레포 supabase/functions/ig-post/index.ts (같은 파일). 옛 클라우드는 배포 금지.
// 열쇠: 피드 시뮬레이터(ig-feed)가 저장한 페이지 토큰 ig_feed_pages (브랜드 → ig_feed_brands.ig_username → 페이지).
//   게시하려면 그 토큰에 instagram_content_publish 권한이 있어야 한다 → 피드 시뮬레이터 [인스타 연결]에서 권한을 넣어 다시 연결.
// 화면: 오피스 igpost/ (업무용 툴 '인스타 업로드'). 오피스 접속 코드(PIN)를 서버에서 다시 확인한다(공개 키만으로는 못 올림).
//
//   POST /status   {pin}                                   브랜드별 연결 · 게시 권한 + 최근 예약 · 게시 목록
//   POST /upload-url {pin, ext:'jpg'|'mp4'|'mov'}          보관함 ig-post 에 바로 올릴 1회용 주소
//   POST /queue    {pin, brand, kind, media[], caption, when:'now'|ISO, by}   예약(또는 바로) — kind = feed | story | reel
//   POST /cancel   {pin, id}                               예약 취소 (아직 안 올린 것만)
//   POST /retry    {pin, id}                               실패한 것 지금 다시
//   POST /check    {pin, brand}                            시험 — 사진 한 장으로 '올리기 직전'(컨테이너)까지만, 게시 안 함
//   POST /due      (pg_cron 'ig-post-due-1m', x-ggul-cron) 예약 시각이 된 것 올리기 · 영상 처리 끝난 것 마무리
//   POST /regram-scan (pg_cron 'ig-regram-5m')             자동 리그램 — 켠 뒤 생긴 것만 (15분 간격, 하루 25개)
//        12-05 사장님 "원본 그대로 · 잘리거나 공백 없이 · 중복 꼭 체크": 피드 태그 → 우리 피드(묶음은 모든 장, 영상은 릴스), 스토리 @언급 → 우리 스토리. 파일은 손대지 않음.
//        중복: 같은 글(src_id) + 같은 사진(닮음 점수 dHash, 다시 올린 글 · 다른 경로로 들어온 같은 사진)은 한 번만
//   POST /regram   {pin}                                    리그램 켜기 상태 · 모은 목록     POST /regram-set {pin, brand, on}  브랜드별 켜고 끄기
//   GET  /hook · POST /hook (메타 웹훅, 12-03)            스토리 @언급을 실시간으로 받아 ig_regram_hook 에 — 식스에이 · 프로덕트피알은 DM 이 많아 대화 목록 조회가 막혀서
//        확인 토큰 IG_HOOK_VERIFY · 서명 확인 IG_APP_SECRET (secrets/functions.env). 서명 확인된 것만 리그램에 씀
//        + 광고 댓글 숨김 (12-05): 인스타 comments · 페이지 feed 댓글 알림 중 게재 중 광고 글(ad_comment_targets)이면 바로 숨김 → ad_comment_hidden
//   POST /hook-subscribe (x-ggul-cron)                     페이지마다 웹훅 구독 (페이지 열쇠에 pages_manage_metadata 필요)
//   표: ig_regram(모은 것 · 상태 seen|queued|skipped|failed) · ig_regram_brand(on_, started_at — 켠 시각 전 것은 안 올림)
//
// 종류: feed = 사진 1장(또는 영상 1개 → 릴스로 피드 공유) · 2~10장이면 여러 장(캐러셀, 사진 · 영상 섞기 가능)
//       story = 사진 · 영상마다 스토리 한 개씩 (스티커 · 링크는 공식 연결로 못 붙임)
//       reel = 영상 1개 (피드에도 보이게)
// 인스타가 영상을 처리하는 데 시간이 걸려서, 처리 중이면 'processing' 으로 두고 1분 cron 이 이어서 마무리한다.

import { createClient } from 'npm:@supabase/supabase-js@2';
import jpeg from 'npm:jpeg-js@0.4.4';

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const PUBLIC_URL = Deno.env.get('SUPABASE_PUBLIC_URL') || 'https://db.beaduniverse.kr';
const sb = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const ORIGINS = new Set(['https://j65209.github.io', 'https://beaduniverse.kr', 'https://www.beaduniverse.kr']);
const FB = 'https://graph.facebook.com/v23.0';
const BUCKET = 'ig-post';
const CRON_HEADER = 'x-ggul-cron';
// 오피스 index.html 의 PIN_VIEWER · PIN_MASTER 해시 (feed/index.html 과 같음 — 바꾸면 같이)
const PIN_HASH: Record<string, string> = {
  '1ca028f07214879e7a13ac5fddab2db2f66149572a62e814e97e7ad4ba286f4c': 'viewer',
  '61bac9d4e564d8096a969a0af7ec131066991620a2807be2b6b889cf8b24193e': 'master',
};
const BRANDS: Record<string, string> = { '6a': '식스에이', yar: '야르', pp: '프로덕트피알', akoi: '아코이하우스', kop: '코페리', apt: '아페티', koz: '코즈미' };
const CAPTION_MAX = 2200;
const HASHTAG_MAX = 30;
const MAX_MEDIA = 10;
const MAX_SCHEDULE_DAYS = 60;
const LOCK_MS = 3 * 60_000;
const VIDEO_TIMEOUT_MS = 30 * 60_000;
const INLINE_BUDGET_MS = 100_000; // 한 요청 안에서 기다리는 한도 (엣지 150초 안)
const SAMPLE_IMAGE = 'https://j65209.github.io/beaduniverse/sns/sample/test-1.jpg';

class ApiError extends Error {
  code?: number;
  raw?: string;
  constructor(m: string, code?: number, raw?: string) { super(m); this.code = code; this.raw = raw; }
}
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function cors(req: Request): Record<string, string> {
  const o = req.headers.get('origin') ?? '';
  const ok = ORIGINS.has(o) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o);
  return {
    'Access-Control-Allow-Origin': ok ? o : 'https://j65209.github.io',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    Vary: 'Origin',
  };
}
function reply(req: Request, status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors(req), 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
  });
}

async function sha256hex(s: string) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
async function pinOk(body: any) {
  const pin = String(body?.pin ?? '').trim();
  if (!pin || pin.length > 64) return false;
  const ok = !!PIN_HASH[await sha256hex(pin)];
  if (!ok) await sleep(1200); // 마구 넣어 보기 늦추기
  return ok;
}
let cronKey: string | null = null;
async function isCron(req: Request) {
  const got = req.headers.get(CRON_HEADER) ?? '';
  if (got.length < 32) return false;
  if (!cronKey) {
    const { data } = await sb.from('sns_settings').select('value').eq('key', 'cron_key').maybeSingle();
    cronKey = data?.value ?? null;
  }
  if (!cronKey || got.length !== cronKey.length) return false;
  let diff = 0;
  for (let i = 0; i < got.length; i++) diff |= got.charCodeAt(i) ^ cronKey.charCodeAt(i);
  return diff === 0;
}

// ── 페이스북 그래프 ──
async function fb(method: 'GET' | 'POST' | 'DELETE', path: string, token: string, params: Record<string, string> = {}, timeoutMs = 60_000) {
  const u = new URL(`${FB}/${path}`);
  let init: RequestInit = { method };
  if (method !== 'POST') {
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
    u.searchParams.set('access_token', token);
  } else {
    const f = new URLSearchParams({ ...params, access_token: token });
    init = { method, body: f, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } };
  }
  const r = await fetch(u, { ...init, signal: AbortSignal.timeout(timeoutMs) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j?.error) {
    const e = j?.error ?? {};
    throw new ApiError(koError(e) || `HTTP ${r.status}`, e.code, String(e.message ?? ''));
  }
  return j;
}
function koError(e: any): string {
  const m = String(e?.error_user_msg || e?.message || '');
  if (e?.code === 10 || e?.code === 200 || /permission/i.test(m)) return `게시 권한이 없어요 — 피드 시뮬레이터 [인스타 연결]에서 instagram_content_publish 권한을 넣어 다시 연결해 주세요 (${m})`;
  if (e?.code === 190) return `페이스북 연결이 끊겼어요 — 피드 시뮬레이터 [인스타 연결]에서 다시 연결해 주세요 (${m})`;
  if (e?.code === 9 || e?.code === 4 || /limit/i.test(m)) return `인스타 게시 한도에 걸렸어요 (하루 계정당 약 50~100개) — ${m}`;
  if (e?.code === 36003 || /aspect ratio/i.test(m)) return `사진 비율이 인스타 허용 범위(세로 9:16 ~ 가로 1.91:1) 밖이에요 — ${m}`;
  return m;
}

type Acc = { brand: string; ig_id: string; ig_username: string; token: string };
async function account(brand: string): Promise<Acc> {
  const { data: b } = await sb.from('ig_feed_brands').select('ig_username').eq('brand', brand).maybeSingle();
  const u = String(b?.ig_username ?? '').toLowerCase();
  if (!u) throw new ApiError(`${BRANDS[brand] ?? brand} 인스타 아이디가 피드 시뮬레이터에 아직 없어요.`);
  const { data: p } = await sb.from('ig_feed_pages').select('ig_id, ig_username, page_token').eq('ig_username', u).not('page_token', 'is', null).limit(1).maybeSingle();
  if (!p?.ig_id || !p?.page_token) throw new ApiError(`@${u} 가 연결된 페이스북 페이지 열쇠가 없어요 — 피드 시뮬레이터 [인스타 연결]에서 이 계정도 골라 다시 연결해 주세요.`);
  return { brand, ig_id: String(p.ig_id), ig_username: u, token: String(p.page_token) };
}

// 토큰 권한 목록 (10분 기억) — 확인 요청 자체가 실패(시간 초과 · 호출 한도 등)하면 null(모름), '없음'으로 기억하지 않는다 — 12-04 아페티 오표시
const scopeCache = new Map<string, { at: number; s: string[] | null }>();
async function scopesOf(acc: Acc): Promise<string[] | null> {
  const c = scopeCache.get(acc.token);
  if (c && Date.now() - c.at < (c.s ? 600_000 : 60_000)) return c.s;
  for (let i = 0; i < 2; i++) {
    try {
      const d = (await fb('GET', 'debug_token', acc.token, { input_token: acc.token }, 15_000)).data ?? {};
      const sc = d.is_valid && Array.isArray(d.scopes) ? d.scopes.map(String) : [];
      scopeCache.set(acc.token, { at: Date.now(), s: sc });
      return sc;
    } catch (e) {
      console.log(`ig-post scopes ${acc.brand} 확인 실패 ${i + 1}: ${errMsg(e)}`);
    }
  }
  scopeCache.set(acc.token, { at: Date.now(), s: null }); // 1분만 기억
  return null;
}
// 두 번 다 확인 실패 → 막지 않고 통과(진짜 권한 문제면 게시 · 삭제 때 오류로 알려 줌)
async function canPublish(acc: Acc) { const s = await scopesOf(acc); return s === null || s.includes('instagram_content_publish'); }
async function canDelete(acc: Acc) { const s = await scopesOf(acc); return s === null || s.includes('instagram_manage_contents'); }
const DELETE_SCOPE_MSG = '삭제 권한이 아직 없어요 — 피드 시뮬레이터 [인스타 연결]에서 instagram_manage_contents 권한을 넣어 다시 연결하면 바로 돼요.';

const publicUrl = (path: string) => `${PUBLIC_URL}/storage/v1/object/public/${BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}`;

type Media = { path: string; type: 'image' | 'video' };
type Row = {
  updated_at?: string;
  id: number; brand: string; kind: 'feed' | 'story' | 'reel'; media: Media[]; caption: string | null;
  scheduled_at: string; status: string; steps: any; also_story?: boolean; by_name?: string | null; permalinks: string[]; error: string | null; attempts: number; created_at: string;
};
const ROW_FIELDS = 'id, created_at, updated_at, brand, kind, media, caption, scheduled_at, status, steps, permalinks, error, attempts, by_name, source, deleted_ig_at, deleted_by, also_story, story_of';

// ── 컨테이너 ──
async function createContainer(acc: Acc, params: Record<string, string>) {
  const j = await fb('POST', `${acc.ig_id}/media`, acc.token, params);
  return String(j.id);
}
async function containerStatus(acc: Acc, id: string) {
  const j = await fb('GET', id, acc.token, { fields: 'status_code,status' });
  return { code: String(j.status_code ?? 'IN_PROGRESS'), detail: String(j.status ?? j.status_code ?? '') };
}
async function publishContainer(acc: Acc, id: string) {
  const j = await fb('POST', `${acc.ig_id}/media_publish`, acc.token, { creation_id: id });
  const mediaId = String(j.id);
  let link = '';
  try { link = String((await fb('GET', mediaId, acc.token, { fields: 'permalink' })).permalink ?? ''); } catch { /* 스토리는 없을 수 있음 */ }
  return { mediaId, link };
}

// 줄 하나를 할 수 있는 만큼 진행 (컨테이너 만들기 → 처리 기다리기 → 게시)
async function advance(row: Row, deadline: number) {
  const acc = await account(row.brand);
  const s = row.steps && typeof row.steps === 'object' ? { ...row.steps } : {};
  const save = async (patch: Record<string, unknown>) => {
    await sb.from('ig_post_queue').update({ ...patch, steps: s, updated_at: new Date().toISOString() }).eq('id', row.id);
  };
  const cap = row.caption ?? '';
  const media = row.media ?? [];
  // 12-05 사장님 "피드는 인스타 업로드에서만, 자동 업로드는 절대 없어야" — 스토리가 아니면 화면(screen)에서 넣은 줄만 올린다
  if (row.kind !== 'story' && (row as any).source !== 'screen') {
    await sb.from('ig_post_queue').update({ status: 'failed', error: '피드 · 릴스는 인스타 업로드 화면에서 사람이 넣은 것만 올려요 — 자동은 스토리만', updated_at: new Date().toISOString() }).eq('id', row.id);
    return;
  }

  // 1) 컨테이너 만들기
  if (!s.items) {
    const items: any[] = [];
    if (row.kind === 'story') {
      for (const m of media) {
        const c = await createContainer(acc, m.type === 'video' ? { media_type: 'STORIES', video_url: publicUrl(m.path) } : { media_type: 'STORIES', image_url: publicUrl(m.path) });
        items.push({ c, video: m.type === 'video' });
      }
    } else if (row.kind === 'reel' || (row.kind === 'feed' && media.length === 1 && media[0].type === 'video')) {
      const c = await createContainer(acc, { media_type: 'REELS', video_url: publicUrl(media[0].path), caption: cap, share_to_feed: 'true' });
      items.push({ c, video: true });
    } else if (media.length === 1) {
      items.push({ c: await createContainer(acc, { image_url: publicUrl(media[0].path), caption: cap }), video: false });
    } else {
      for (const m of media) {
        const c = await createContainer(acc, m.type === 'video'
          ? { media_type: 'VIDEO', video_url: publicUrl(m.path), is_carousel_item: 'true' }
          : { image_url: publicUrl(m.path), is_carousel_item: 'true' });
        items.push({ c, video: m.type === 'video', child: true });
      }
    }
    s.items = items;
    s.started_at = new Date().toISOString();
    await save({ status: 'processing' });
  }

  // 2) 처리 기다리기 · 게시 — 스토리는 한 개씩, 캐러셀은 아이들 다 끝나면 부모 만들고 게시
  const startedAt = Date.parse(s.started_at ?? row.created_at);
  for (;;) {
    let waiting = false;
    for (const it of s.items as any[]) {
      if (it.done || it.failed) continue;
      if (!it.ready) {
        const st = await containerStatus(acc, it.c);
        if (st.code === 'FINISHED') it.ready = true;
        else if (st.code === 'ERROR' || st.code === 'EXPIRED') { it.failed = `인스타가 파일을 처리하지 못했어요 (${st.detail})`; continue; }
        else { waiting = true; continue; }
      }
      if (!it.child) {
        const r = await publishContainer(acc, it.c);
        it.done = true; it.media_id = r.mediaId; it.link = r.link;
        await save({});
      }
    }
    const kids = (s.items as any[]).filter((x) => x.child);
    if (kids.length && !s.parent && kids.every((x) => x.ready)) {
      s.parent = { c: await createContainer(acc, { media_type: 'CAROUSEL', children: kids.map((x) => x.c).join(','), caption: cap }) };
      await save({});
    }
    if (s.parent && !s.parent.done) {
      const st = await containerStatus(acc, s.parent.c);
      if (st.code === 'FINISHED') {
        const r = await publishContainer(acc, s.parent.c);
        s.parent.done = true; s.parent.media_id = r.mediaId; s.parent.link = r.link;
        await save({});
      } else if (st.code === 'ERROR' || st.code === 'EXPIRED') s.parent.failed = `여러 장 묶기 실패 (${st.detail})`;
      else waiting = true;
    }
    if (kids.some((x) => x.failed) && !s.parent) {
      const why = kids.find((x) => x.failed).failed;
      await save({ status: 'failed', error: why, lock_at: null });
      return;
    }
    if (!waiting) break;
    if (Date.now() - startedAt > VIDEO_TIMEOUT_MS) {
      await save({ status: 'failed', error: '인스타가 30분 넘게 영상을 처리 중이라 멈췄어요 — [다시]를 눌러 주세요', lock_at: null });
      return;
    }
    if (Date.now() + 8000 > deadline) { await save({ lock_at: null }); return; } // 1분 cron 이 이어서
    await sleep(5000);
  }

  // 3) 결과
  const units = s.parent ? [s.parent] : (s.items as any[]).filter((x) => !x.child);
  const ok = units.filter((x) => x.done);
  const bad = units.filter((x) => x.failed);
  const links = ok.map((x) => x.link).filter(Boolean);
  const status = bad.length === 0 ? 'published' : ok.length ? 'partial' : 'failed';
  await save({ status, permalinks: links, error: bad.length ? bad.map((x) => x.failed).join(' / ') : null, lock_at: null });
  if (ok.length && row.kind !== 'story' && row.also_story) await queueAutoStory(row);
}

// 12-04 사장님 "피드 업로드하면 자동으로 스토리 업로드" — 피드 · 릴스가 올라가면 첫 장을 같은 브랜드 스토리로 (한 번만, story_of 유일)
async function queueAutoStory(row: Row) {
  const first = (row.media ?? [])[0];
  if (!first) return;
  const { error } = await sb.from('ig_post_queue').insert({
    brand: row.brand, kind: 'story', media: [first], caption: null,
    scheduled_at: new Date().toISOString(), status: 'scheduled',
    by_name: (row.by_name ? `${row.by_name} · 피드 자동` : '피드 자동').slice(0, 40), source: 'auto-story', story_of: row.id,
  });
  if (error && !/duplicate|unique/i.test(error.message)) console.error('ig-post auto-story', row.id, error.message);
}

async function runRow(id: number, deadline: number) {
  const now = new Date();
  const { data: got } = await sb.from('ig_post_queue')
    .update({ lock_at: now.toISOString() })
    .eq('id', id)
    .in('status', ['scheduled', 'processing'])
    .or(`lock_at.is.null,lock_at.lt."${new Date(now.getTime() - LOCK_MS).toISOString()}"`)
    .select(ROW_FIELDS).maybeSingle();
  if (!got) return; // 다른 요청이 잡고 있음
  const row = got as unknown as Row;
  await sb.from('ig_post_queue').update({ attempts: (row.attempts ?? 0) + 1 }).eq('id', id);
  try {
    await advance(row, deadline);
  } catch (e) {
    const msg = errMsg(e);
    console.error('ig-post', id, msg);
    // 컨테이너를 만들기 전 실패만 '실패' — 이미 올라간 게 있으면 partial
    const { data: cur } = await sb.from('ig_post_queue').select('steps').eq('id', id).maybeSingle();
    const anyDone = ((cur?.steps?.items ?? []) as any[]).some((x) => x.done) || cur?.steps?.parent?.done;
    await sb.from('ig_post_queue').update({ status: anyDone ? 'partial' : 'failed', error: msg, lock_at: null, updated_at: new Date().toISOString() }).eq('id', id);
  }
}

async function due(req: Request) {
  const deadline = Date.now() + INLINE_BUDGET_MS;
  const { data } = await sb.from('ig_post_queue').select('id')
    .in('status', ['scheduled', 'processing']).is('deleted_at', null)
    .lte('scheduled_at', new Date().toISOString()).order('scheduled_at').limit(20);
  const ids = (data ?? []).map((r: any) => Number(r.id));
  for (const id of ids) {
    if (Date.now() + 15_000 > deadline) break;
    await runRow(id, deadline);
  }
  return reply(req, 200, { ok: true, ran: ids.length });
}

// ── 자동 리그램 (12-03 사장님 "태그된 걸 모아서 스토리 업로드") ──
// 피드 사진 태그(/tags)와 스토리 @언급(DM 속 story.mention)을 5분마다 모아, 켠 뒤에 생긴 것만 우리 스토리로 다시 올린다.
// 원본 파일은 받아서 우리 보관함에 두고(링크가 금방 만료됨) 기존 예약 줄(ig_post_queue, source='regram')로 넘긴다.
const REGRAM_GAP_MS = 15 * 60_000;   // 같은 브랜드 리그램 스토리 사이 간격
const REGRAM_DAY_MAX = 25;           // 브랜드당 하루 최대 (인스타 하루 게시 한도 안쪽)
const REGRAM_MAX_BYTES = 50 * 1024 * 1024;
const DM_BLOCKED = '스토리 언급: DM 이 너무 많아 메타가 읽기를 막아요 (instagram_manage_messages 고급 액세스 필요) — 피드 태그만 모아요';

// kind: 태그 · 언급 모두 → 우리 스토리만 (12-05 사장님 "태그한건 스토리로만 리그램", 피드에 절대 안 올림). 묶음은 장마다 스토리 한 장씩 순서대로. media = 원본 파일들 (묶음은 모든 장, 순서 그대로)
type FoundMedia = { url: string | null; video: boolean; thumb: string | null };
type Found = { src: 'tag' | 'mention'; kind: 'feed' | 'story'; src_id: string; username: string | null; link: string | null; taken_at: string | null; media: FoundMedia[] };

async function regramCollect(acc: Acc, pageId: string, skipDm = false): Promise<{ items: Found[]; errors: string[] }> {
  const items: Found[] = [];
  const errors: string[] = [];
  try {
    const j = await fb('GET', `${acc.ig_id}/tags`, acc.token, { fields: 'id,media_type,media_url,thumbnail_url,permalink,username,timestamp,children{media_type,media_url,thumbnail_url}', limit: '25' });
    for (const m of j.data ?? []) {
      const one = (x: any): FoundMedia => ({ url: x?.media_url ?? null, video: x?.media_type === 'VIDEO', thumb: x?.thumbnail_url ?? null });
      const media = m.media_type === 'CAROUSEL_ALBUM' ? ((m.children?.data ?? []) as any[]).slice(0, MAX_MEDIA).map(one) : [one(m)];
      items.push({ src: 'tag', kind: 'story', src_id: String(m.id), username: m.username ?? null, link: m.permalink ?? null, taken_at: m.timestamp ?? null, media });
    }
  } catch (e) { errors.push(`태그: ${errMsg(e)}`); }
  if (skipDm) errors.push(DM_BLOCKED);
  for (const lim of skipDm ? [] : ['10', '4']) {
    try {
      const j = await fb('GET', `${pageId}/conversations`, acc.token, { platform: 'instagram', fields: 'messages.limit(5){id,created_time,story,from}', limit: lim }, 30_000);
      for (const c of j.data ?? []) {
        for (const m of c.messages?.data ?? []) {
          const s = m.story?.mention;
          if (!s) continue;
          items.push({ src: 'mention', kind: 'story', src_id: String(m.id), username: m.from?.username ?? null, link: null, taken_at: m.created_time ?? null, media: [{ url: s.link || null, video: false, thumb: null }] });
        }
      }
      break;
    } catch (e) {
      if (lim === '4') errors.push(/reduce the amount|timeout|timed out|aborted|초과/i.test(errMsg(e))
        ? DM_BLOCKED
        : `스토리 언급: ${errMsg(e)}`);
    }
  }
  // 웹훅으로 받은 스토리 언급 (서명 확인된 것, 24시간 안 — 그 뒤엔 원본이 지워짐)
  try {
    const since = new Date(Date.now() - 23 * 3600_000).toISOString();
    const { data: hooks } = await sb.from('ig_regram_hook').select('mid, username, taken_at, media_url')
      .eq('brand', acc.brand).eq('verified', true).gte('created_at', since).order('created_at', { ascending: false }).limit(50);
    const have = new Set(items.map((i) => `${i.src}:${i.src_id}`));
    for (const h of hooks ?? []) {
      if (have.has(`mention:${h.mid}`)) continue;
      items.push({ src: 'mention', kind: 'story', src_id: String(h.mid), username: h.username ?? null, link: null, taken_at: h.taken_at ?? null, media: [{ url: h.media_url ?? null, video: false, thumb: null }] });
    }
  } catch (e) { errors.push(`웹훅 언급: ${errMsg(e)}`); }
  return { items, errors };
}

// ── 메타 웹훅 (12-03) ──
const HOOK_VERIFY = Deno.env.get('IG_HOOK_VERIFY') ?? '';
const APP_SECRET = Deno.env.get('IG_APP_SECRET') ?? '';

async function hookSigOk(raw: string, sig: string | null) {
  if (!APP_SECRET || !sig?.startsWith('sha256=')) return false;
  const k = await crypto.subtle.importKey('raw', new TextEncoder().encode(APP_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', k, new TextEncoder().encode(raw)));
  const want = [...mac].map((x) => x.toString(16).padStart(2, '0')).join('');
  const got = sig.slice(7);
  if (got.length !== want.length) return false;
  let d = 0;
  for (let i = 0; i < got.length; i++) d |= got.charCodeAt(i) ^ want.charCodeAt(i);
  return d === 0;
}

async function hookBrand(accountId: string) {
  const { data: p } = await sb.from('ig_feed_pages').select('ig_username, page_token, ig_id, page_id')
    .or(`ig_id.eq.${accountId},page_id.eq.${accountId}`).not('ig_username', 'is', null).limit(1).maybeSingle();
  if (!p?.ig_username) return { brand: null, token: null, own: null };
  const { data: b } = await sb.from('ig_feed_brands').select('brand').ilike('ig_username', p.ig_username).limit(1).maybeSingle();
  return { brand: b?.brand ?? null, token: p.page_token ?? null, own: String(p.ig_id ?? '') };
}

async function hookReceive(req: Request) {
  const raw = await req.text();
  const verified = await hookSigOk(raw, req.headers.get('x-hub-signature-256'));
  let body: any = {};
  try { body = JSON.parse(raw); } catch { return new Response('ok'); }
  const rows: any[] = [];
  for (const en of body?.entry ?? []) {
    const accountId = String(en?.id ?? '');
    for (const ev of en?.messaging ?? []) {
      const m = ev?.message;
      for (const a of m?.attachments ?? []) {
        if (a?.type !== 'story_mention') continue;
        rows.push({ accountId, mid: String(m?.mid ?? ''), sender: String(ev?.sender?.id ?? ''), ts: ev?.timestamp, url: a?.payload?.url ?? null, ev });
      }
    }
  }
  // 진단: 알림이 오는지 · 어느 계정인지만 남김 (DM 내용은 남기지 않음)
  try {
    const n = (body?.entry ?? []).reduce((a: number, en: any) => a + (en?.messaging?.length ?? 0) + (en?.changes?.length ?? 0), 0);
    console.log(`ig-hook object=${body?.object} entries=${body?.entry?.length ?? 0} events=${n} mentions=${rows.length} verified=${verified} acct=${(body?.entry ?? []).map((e: any) => e?.id).join(',')}`);
  } catch { /* */ }
  for (const r of rows) {
    if (!r.mid) continue;
    const { brand, token, own } = await hookBrand(r.accountId).catch(() => ({ brand: null, token: null, own: null }));
    if (r.sender && own && r.sender === own) continue;   // 우리가 보낸 것
    let username: string | null = null;
    if (token && r.sender) {
      try { username = (await fb('GET', r.sender, token, { fields: 'username' }, 8_000)).username ?? null; } catch { /* 이름 없이 */ }
    }
    await sb.from('ig_regram_hook').upsert({
      mid: r.mid, account_id: r.accountId, brand, sender_id: r.sender, username,
      taken_at: r.ts ? new Date(Number(r.ts)).toISOString() : new Date().toISOString(),
      media_url: r.url, verified, raw: r.ev,
    }, { onConflict: 'mid', ignoreDuplicates: true });
  }
  if (!rows.length && body?.entry) {
    // 언급이 아닌 알림은 남기지 않음 (DM 내용 저장 안 함)
  }
  if (verified) await adCommentHide(body).catch((e) => console.error('ad-comment hook', errMsg(e)));
  return new Response('ok');
}

// ── 광고 댓글 숨김 (12-05 사장님 "숨김처리 · 전 브랜드 · 광고 집행하는 것만") ──
// 게재 중 광고 글 목록 = ad_comment_targets (맥미니 ~/server/ad-comment-guard/guard.py 가 5분마다 채움 · 놓친 것도 그쪽이 숨김)
// 인스타: object=instagram field=comments · 페이스북: object=page field=feed item=comment verb=add
async function adCommentHide(body: any) {
  const evs: any[] = [];
  for (const en of body?.entry ?? []) {
    const acct = String(en?.id ?? '');
    for (const ch of en?.changes ?? []) {
      const v = ch?.value ?? {};
      if (body?.object === 'instagram' && ch?.field === 'comments' && v?.id) {
        evs.push({ kind: 'ig', acct, cid: String(v.id), from: String(v?.from?.id ?? ''), author: v?.from?.username ?? null,
          msg: v?.text ?? '', objs: [v?.media?.id, v?.media?.original_media_id].filter(Boolean).map(String), ad: v?.media?.ad_id ? String(v.media.ad_id) : null });
      } else if (body?.object === 'page' && ch?.field === 'feed' && v?.item === 'comment' && v?.verb === 'add' && v?.comment_id) {
        evs.push({ kind: 'fb', acct, cid: String(v.comment_id), from: String(v?.from?.id ?? ''), author: v?.from?.name ?? null,
          msg: v?.message ?? '', objs: [v?.post_id].filter(Boolean).map(String), ad: null, at: v?.created_time });
      }
    }
  }
  for (const e of evs) {
    if (e.from && e.from === e.acct) continue;   // 브랜드가 쓴 것
    let t: any = null;
    if (e.objs.length) {
      const { data } = await sb.from('ad_comment_targets').select('object_id, brand, page_id').eq('active', true).in('object_id', e.objs).limit(1);
      t = data?.[0] ?? null;
    }
    if (!t && e.ad) {
      const { data } = await sb.from('ad_comment_targets').select('object_id, brand, page_id').eq('active', true).eq('kind', 'ig').contains('ad_ids', [e.ad]).limit(1);
      t = data?.[0] ?? null;
    }
    if (!t) continue;   // 광고 글이 아님
    const { data: p } = await sb.from('ig_feed_pages').select('page_token, ig_id').eq('page_id', t.page_id).maybeSingle();
    if (!p?.page_token) continue;
    if (e.kind === 'ig' && p.ig_id && e.from === String(p.ig_id)) continue;
    let ok = false, err: string | null = null;
    try {
      const j = await fb('POST', e.cid, p.page_token, e.kind === 'ig' ? { hide: 'true' } : { is_hidden: 'true' }, 15_000);
      ok = !!j?.success;
      if (!ok) err = JSON.stringify(j).slice(0, 300);
    } catch (x) { err = (x as any)?.raw || errMsg(x); }
    console.log(`ad-comment ${e.kind} ${t.brand} ${ok ? 'hidden' : 'failed'} ${err ?? ''}`);
    await sb.from('ad_comment_hidden').upsert({
      comment_id: e.cid, kind: e.kind, brand: t.brand, object_id: t.object_id, author: e.author,
      message: String(e.msg ?? '').slice(0, 500), commented_at: e.at ? new Date(Number(e.at) * 1000).toISOString() : new Date().toISOString(),
      hidden_at: ok ? new Date().toISOString() : null, via: 'hook', status: ok ? 'hidden' : 'failed', error: err,
    }, { onConflict: 'comment_id' });
  }
}

async function hookSubscribe(req: Request) {
  const { data: pages } = await sb.from('ig_feed_pages').select('page_id, ig_username, page_token').not('page_token', 'is', null).not('ig_username', 'is', null);
  const out: any[] = [];
  for (const p of pages ?? []) {
    try {
      const j = await fb('POST', `${p.page_id}/subscribed_apps`, p.page_token, { subscribed_fields: 'feed' }  /* 인스타 DM 알림은 앱의 instagram 웹훅으로 옴 — 페이지는 아무 필드로 구독만 되어 있으면 됨 (messages 는 pages_messaging 필요) */, 20_000);
      out.push({ ig: p.ig_username, ok: !!j.success });
    } catch (e) { out.push({ ig: p.ig_username, ok: false, error: errMsg(e) }); }
  }
  return reply(req, 200, { ok: true, pages: out });
}

async function regramSave(url: string): Promise<Media & { sha: string }> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`원본을 못 받았어요 (HTTP ${r.status}) — 24시간 지나 지워졌을 수 있어요`);
  const ct = (r.headers.get('content-type') ?? '').toLowerCase();
  const ext = ct.includes('jpeg') || ct.includes('jpg') ? 'jpg' : ct.includes('mp4') ? 'mp4' : ct.includes('quicktime') ? 'mov' : '';
  if (!ext) throw new Error(`스토리에 못 올리는 파일 형식이에요 (${ct || '모름'})`);
  const buf = new Uint8Array(await r.arrayBuffer());
  if (buf.byteLength > REGRAM_MAX_BYTES) throw new Error('파일이 50MB 보다 커요');
  const d = new Date();
  const path = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}/${crypto.randomUUID()}.${ext}`;
  const { error } = await sb.storage.from(BUCKET).upload(path, buf, { contentType: ext === 'jpg' ? 'image/jpeg' : ext === 'mp4' ? 'video/mp4' : 'video/quicktime' });
  if (error) throw new Error(`보관함에 못 넣었어요: ${error.message}`);
  const sha = [...new Uint8Array(await crypto.subtle.digest('SHA-256', buf))].map((x) => x.toString(16).padStart(2, '0')).join('');
  return { path, type: ext === 'jpg' ? 'image' : 'video', sha };
}

// ── 같은 사진 찾기 (12-05 사장님 "중복 꼭 체크") ──
// 다시 올린 글(글자만 고쳐 새로 올림) · 피드와 언급으로 따로 들어온 같은 사진은 글 번호가 달라 번호로는 못 막는다.
// 첫 장의 닮음 점수(dHash 64칸): 같은 사진 0, 다른 사진 25 넘게 (12-05 실제 리그램 5장으로 확인) → 8 이하면 같은 사진.
const DUP_BITS = 8;
const DUP_DAYS = 30;
function dhashRGBA(data: Uint8Array, w: number, h: number): string {
  const g: number[] = [];
  for (let by = 0; by < 8; by++) {
    for (let bx = 0; bx < 9; bx++) {
      const x0 = Math.floor((bx * w) / 9), x1 = Math.max(x0 + 1, Math.floor(((bx + 1) * w) / 9));
      const y0 = Math.floor((by * h) / 8), y1 = Math.max(y0 + 1, Math.floor(((by + 1) * h) / 8));
      const sx = Math.max(1, Math.floor((x1 - x0) / 16)), sy = Math.max(1, Math.floor((y1 - y0) / 16));
      let sum = 0, n = 0;
      for (let y = y0; y < y1; y += sy) for (let x = x0; x < x1; x += sx) {
        const i = (y * w + x) * 4;
        sum += data[i] * 0.299 + data[i + 1] * 0.587 + data[i + 2] * 0.114; n++;
      }
      g.push(sum / n);
    }
  }
  let bits = '';
  for (let by = 0; by < 8; by++) for (let bx = 0; bx < 8; bx++) bits += g[by * 9 + bx] < g[by * 9 + bx + 1] ? '1' : '0';
  let hex = '';
  for (let i = 0; i < 64; i += 4) hex += parseInt(bits.slice(i, i + 4), 2).toString(16);
  return hex;
}
async function dhashUrl(url: string): Promise<string | null> {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    if (!r.ok) return null;
    const img = jpeg.decode(new Uint8Array(await r.arrayBuffer()), { useTArray: true, formatAsRGBA: true, maxResolutionInMP: 40, maxMemoryUsageInMB: 160 });
    return dhashRGBA(img.data as Uint8Array, img.width, img.height);
  } catch (e) { console.log('ig-regram dhash', errMsg(e)); return null; }
}
// 우리 보관함 사진은 작게 줄여(64×64) 받아서 계산 — 큰 원본을 풀지 않게
const dhashStored = (path: string) =>
  dhashUrl(`${SUPABASE_URL}/storage/v1/render/image/public/${BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}?width=64&height=64&resize=fill&quality=90`);
function hamming(a: string, b: string) {
  let d = 0;
  for (let i = 0; i < 16; i++) { let x = parseInt(a[i], 16) ^ parseInt(b[i], 16); while (x) { d += x & 1; x >>= 1; } }
  return d;
}
// 지문: 사진 = 'd:'+닮음 점수 · 영상 = 미리보기 사진이 있으면 'd:'… 없으면 'sha:'+파일 지문(완전히 같은 파일만)
type Fp = { id: number; username: string | null; at: string | null; fp: string };
function sameAs(fp: string, list: Fp[]): Fp | null {
  for (const k of list) {
    if (fp.startsWith('d:') && k.fp.startsWith('d:') && hamming(fp.slice(2), k.fp.slice(2)) <= DUP_BITS) return k;
    if (fp.startsWith('sha:') && k.fp === fp) return k;
  }
  return null;
}
async function knownPrints(brand: string): Promise<Fp[]> {
  const since = new Date(Date.now() - DUP_DAYS * 86_400_000).toISOString();
  const { data } = await sb.from('ig_regram').select('id, username, taken_at, media_path, media_type, phash')
    .eq('brand', brand).eq('status', 'queued').gte('created_at', since).order('id', { ascending: false }).limit(300);
  const out: Fp[] = [];
  for (const r of data ?? []) {
    let fp: string | null = r.phash ?? null;
    if (!fp && r.media_path && r.media_type === 'image') {   // 12-05 전 것은 처음 볼 때 계산해 둠
      const h = await dhashStored(r.media_path);
      if (h) { fp = `d:${h}`; await sb.from('ig_regram').update({ phash: fp }).eq('id', r.id); }
    }
    if (fp) out.push({ id: Number(r.id), username: r.username ?? null, at: r.taken_at ?? null, fp });
  }
  return out;
}

async function regramBrand(conf: any, deadline: number) {
  const brand = String(conf.brand);
  const rep = { found: 0, queued: 0, seen: 0, skipped: 0, errors: [] as string[] };
  let acc: Acc;
  let pageId = '';
  try {
    acc = await account(brand);
    const { data: p } = await sb.from('ig_feed_pages').select('page_id').eq('ig_username', acc.ig_username).limit(1).maybeSingle();
    pageId = String(p?.page_id ?? '');
  } catch (e) { rep.errors.push(errMsg(e)); return rep; }
  // DM 이 막힌 브랜드는 한 시간에 한 번만 다시 시도 (매번 60초씩 기다리지 않게)
  const skipDm = String(conf.last_error ?? '').includes('고급 액세스') && new Date().getMinutes() >= 5;
  const { items, errors } = await regramCollect(acc, pageId, skipDm);
  rep.errors.push(...errors);
  rep.found = items.length;
  if (items.length) {
    const { data: known } = await sb.from('ig_regram').select('src, src_id').eq('brand', brand).in('src_id', items.map((i) => i.src_id));
    const seen = new Set((known ?? []).map((k: any) => `${k.src}:${k.src_id}`));
    const fresh = items.filter((i, n) => !seen.has(`${i.src}:${i.src_id}`) && items.findIndex((x) => x.src === i.src && x.src_id === i.src_id) === n);
    const startedAt = Date.parse(conf.started_at);
    const base = (it: Found) => ({ brand, src: it.src, src_id: it.src_id, username: it.username, src_link: it.link, taken_at: it.taken_at });
    // 우리 계정 · 켜기 전 것은 '본 것'으로만 (한꺼번에)
    const skipRows: any[] = [];
    const todo: Found[] = [];
    for (const it of fresh) {
      const own = (it.username ?? '').toLowerCase() === acc.ig_username;
      const old = !it.taken_at || Date.parse(it.taken_at) < startedAt;
      if (own || old) skipRows.push({ ...base(it), status: 'seen', note: own ? '우리 계정' : '켜기 전 것' });
      else todo.push(it);
    }
    if (skipRows.length) { await sb.from('ig_regram').upsert(skipRows, { onConflict: 'brand,src,src_id', ignoreDuplicates: true }); rep.seen = skipRows.length; }
    const dayAgo = new Date(Date.now() - 86_400_000).toISOString();
    const { count: today } = await sb.from('ig_regram').select('id', { count: 'exact', head: true }).eq('brand', brand).eq('status', 'queued').gte('created_at', dayAgo);
    let used = today ?? 0;
    const { data: last } = await sb.from('ig_post_queue').select('scheduled_at').eq('brand', brand).eq('source', 'regram').order('scheduled_at', { ascending: false }).limit(1).maybeSingle();
    let slot = Math.max(Date.now(), last ? Date.parse(last.scheduled_at) + REGRAM_GAP_MS : 0);
    todo.sort((x, y) => Date.parse(x.taken_at ?? '') - Date.parse(y.taken_at ?? ''));   // 오래된 것부터
    let prints: Fp[] | null = null;
    for (const it of todo) {
      if (used >= REGRAM_DAY_MAX) { rep.errors.push(`하루 ${REGRAM_DAY_MAX}개 다 채움 — 나머지는 다음에`); break; }
      if (Date.now() + 20_000 > deadline) break;
      if (!it.media.length || it.media.some((m) => !m.url)) {
        await sb.from('ig_regram').insert({ ...base(it), status: 'skipped', note: '원본 파일 주소가 없어요 (저작권 음악 등) — 일부만 올리면 원본과 달라져서 건너뜀' });
        rep.skipped++;
        continue;
      }
      // 원본 파일을 받아 보관함에 (손대지 않고 그대로)
      const saved: (Media & { sha: string })[] = [];
      let why = '';
      for (const m of it.media) {
        try { saved.push(await regramSave(m.url!)); } catch (e) { why = errMsg(e); break; }
      }
      const drop = async () => { if (saved.length) await sb.storage.from(BUCKET).remove(saved.map((x) => x.path)); };
      if (why) {
        await drop();
        await sb.from('ig_regram').insert({ ...base(it), status: 'skipped', note: why });
        rep.skipped++;
        continue;
      }
      // 같은 사진을 이미 올렸는지 (첫 장)
      prints ??= await knownPrints(brand);
      const first = saved[0];
      const h = first.type === 'image' ? await dhashStored(first.path) : (it.media[0].thumb ? await dhashUrl(it.media[0].thumb) : null);
      const fp = h ? `d:${h}` : `sha:${first.sha}`;
      const dup = sameAs(fp, prints);
      if (dup) {
        await drop();
        await sb.from('ig_regram').insert({ ...base(it), status: 'skipped', phash: fp,
          note: `같은 사진을 이미 올렸어요 (@${dup.username ?? '?'}${dup.at ? ' · ' + dup.at.slice(5, 10).replace('-', '/') : ''}) — 중복이라 건너뜀` });
        rep.skipped++;
        continue;
      }
      // 먼저 '올림'으로 자리를 잡는다 (같은 글을 두 번 넣지 않게 — 겹친 실행이 와도 유일 키가 막음)
      const media: Media[] = saved.map((x) => ({ path: x.path, type: x.type }));
      const { data: claim, error: cErr } = await sb.from('ig_regram').insert({
        ...base(it), status: 'queued', media_path: first.path, media_type: first.type, phash: fp,
      }).select('id').single();
      if (cErr || !claim) { await drop(); continue; }   // 이미 다른 실행이 넣음
      const { data: q, error } = await sb.from('ig_post_queue').insert({
        brand, kind: 'story', media, caption: null,   // 태그 · 언급 모두 스토리로만 (12-05 사장님) scheduled_at: new Date(slot).toISOString(), status: 'scheduled',
        by_name: `리그램 @${it.username ?? '?'}`.slice(0, 40), source: 'regram', also_story: false,
      }).select('id').single();
      if (error) {
        await sb.from('ig_regram').update({ status: 'failed', note: error.message }).eq('id', claim.id);
        continue;
      }
      await sb.from('ig_regram').update({ queue_id: q.id }).eq('id', claim.id);
      prints.unshift({ id: Number(claim.id), username: it.username, at: it.taken_at, fp });
      rep.queued++;
      used++;
      slot += REGRAM_GAP_MS;
    }
  }
  await sb.from('ig_regram_brand').update({ last_scan: new Date().toISOString(), last_error: rep.errors.join(' / ') || null }).eq('brand', brand);
  return rep;
}

async function regramScan(req: Request) {
  const deadline = Date.now() + INLINE_BUDGET_MS;
  const { data: confs } = await sb.from('ig_regram_brand').select('brand, on_, started_at, last_error');
  const on = (confs ?? []).filter((c: any) => BRANDS[c.brand] && c.on_);
  const reps = await Promise.all(on.map((c: any) => regramBrand(c, deadline).catch((e) => ({ errors: [errMsg(e)] }))));
  const report: Record<string, any> = {};
  on.forEach((c: any, i: number) => { report[c.brand] = reps[i]; });
  return reply(req, 200, { ok: true, report });
}

async function regramList(req: Request) {
  const { data: confs } = await sb.from('ig_regram_brand').select('brand, on_, started_at, last_scan, last_error');
  const { data: rows } = await sb.from('ig_regram').select('id, created_at, brand, src, username, src_link, taken_at, media_path, media_type, status, queue_id, note')
    .or(`status.neq.seen,and(note.eq.켜기 전 것,taken_at.gte.${new Date(Date.now() - 14 * 86_400_000).toISOString()})`)
    .order('taken_at', { ascending: false, nullsFirst: false }).limit(200);   // 켜기 전 2주 것도 '건너뜀'에 보여 줌
  // 예약 줄 상태(올라감 · 대기 · 실패)와 올라간 스토리 주소를 같이
  const qids = (rows ?? []).map((r: any) => r.queue_id).filter(Boolean);
  const qmap = new Map<number, any>();
  if (qids.length) {
    const { data: qs } = await sb.from('ig_post_queue').select('id, status, scheduled_at, permalinks, error').in('id', qids);
    for (const q of qs ?? []) qmap.set(Number(q.id), q);
  }
  return reply(req, 200, {
    ok: true,
    brands: (confs ?? []).map((c: any) => ({ brand: c.brand, name: BRANDS[c.brand] ?? c.brand, on: !!c.on_, started_at: c.started_at, last_scan: c.last_scan, last_error: c.last_error })),
    rows: (rows ?? []).map((r: any) => {
      const q = r.queue_id ? qmap.get(Number(r.queue_id)) : null;
      return { ...r, url: r.media_path ? publicUrl(r.media_path) : null, q_status: q?.status ?? null, q_at: q?.scheduled_at ?? null, q_links: q?.permalinks ?? [], q_error: q?.error ?? null };
    }),
  });
}

async function regramSet(req: Request, body: any) {
  const brand = String(body?.brand ?? '');
  if (!BRANDS[brand]) return reply(req, 400, { ok: false, error: '브랜드를 골라 주세요.' });
  const on = !!body?.on;
  // 다시 켤 때는 그 시각부터 생긴 것만 (꺼 둔 사이 쌓인 것을 한꺼번에 올리지 않게)
  const patch: any = { on_: on, updated_at: new Date().toISOString() };
  if (on) patch.started_at = new Date().toISOString();
  const { error } = await sb.from('ig_regram_brand').update(patch).eq('brand', brand);
  if (error) return reply(req, 500, { ok: false, error: error.message });
  return reply(req, 200, { ok: true });
}

// ── 화면 경로 ──
async function status(req: Request) {
  const out: any[] = [];
  for (const [k, name] of Object.entries(BRANDS)) {
    try {
      const acc = await account(k);
      out.push({ brand: k, name, ig_username: acc.ig_username, connected: true, can_publish: await canPublish(acc), can_delete: await canDelete(acc) });
    } catch (e) {
      out.push({ brand: k, name, connected: false, can_publish: false, can_delete: false, error: errMsg(e) });
    }
  }
  const { data } = await sb.from('ig_post_queue').select(ROW_FIELDS).is('deleted_at', null)
    .order('scheduled_at', { ascending: false }).limit(80);
  const rows = (data ?? []).map((r: any) => ({
    ...r,
    media: (r.media ?? []).map((m: Media) => ({ ...m, url: publicUrl(m.path) })),
    steps: undefined,
  }));
  return reply(req, 200, { ok: true, brands: out, rows });
}

async function uploadUrl(req: Request, body: any) {
  const ext = String(body?.ext ?? '').toLowerCase();
  if (!['jpg', 'mp4', 'mov'].includes(ext)) return reply(req, 400, { ok: false, error: '사진(JPEG) · 영상(mp4 · mov)만 올릴 수 있어요.' });
  const d = new Date();
  const path = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}/${crypto.randomUUID()}.${ext}`;
  const { data, error } = await sb.storage.from(BUCKET).createSignedUploadUrl(path);
  if (error || !data) return reply(req, 500, { ok: false, error: `올릴 주소를 못 만들었어요: ${error?.message ?? ''}` });
  const url = `${PUBLIC_URL}/storage/v1/object/upload/sign/${BUCKET}/${path}?token=${encodeURIComponent(data.token)}`;
  return reply(req, 200, { ok: true, path, url, public_url: publicUrl(path) });
}

function hashtagCount(s: string) { return (s.match(/#[^\s#]+/g) ?? []).length; }

async function queue(req: Request, body: any, bg: (p: Promise<unknown>) => void) {
  const brand = String(body?.brand ?? '');
  if (!BRANDS[brand]) return reply(req, 400, { ok: false, error: '브랜드를 골라 주세요.' });
  const kind = String(body?.kind ?? '');
  if (!['feed', 'story', 'reel'].includes(kind)) return reply(req, 400, { ok: false, error: '피드 · 스토리 · 릴스 중에 골라 주세요.' });
  const media: Media[] = (Array.isArray(body?.media) ? body.media : []).map((m: any) => ({
    path: String(m?.path ?? ''), type: m?.type === 'video' ? 'video' : 'image',
  })).filter((m: Media) => /^\d{4}-\d{2}\/[0-9a-f-]{36}\.(jpg|mp4|mov)$/.test(m.path));
  if (!media.length) return reply(req, 400, { ok: false, error: '사진이나 영상을 넣어 주세요.' });
  if (media.length > MAX_MEDIA) return reply(req, 400, { ok: false, error: `한 번에 ${MAX_MEDIA}개까지예요.` });
  if (kind === 'reel' && (media.length !== 1 || media[0].type !== 'video')) return reply(req, 400, { ok: false, error: '릴스는 영상 1개만 올릴 수 있어요.' });
  const caption = String(body?.caption ?? '').replace(/\r/g, '').trim();
  if (caption.length > CAPTION_MAX) return reply(req, 400, { ok: false, error: `글이 너무 길어요 (${caption.length}/${CAPTION_MAX}자).` });
  if (hashtagCount(caption) > HASHTAG_MAX) return reply(req, 400, { ok: false, error: `해시태그는 ${HASHTAG_MAX}개까지예요.` });
  const now = Date.now();
  let when = now;
  if (body?.when !== 'now') {
    when = Date.parse(String(body?.when ?? ''));
    if (!Number.isFinite(when)) return reply(req, 400, { ok: false, error: '올릴 시각을 골라 주세요.' });
    if (when < now - 5 * 60_000) return reply(req, 400, { ok: false, error: '지난 시각이에요.' });
    if (when > now + MAX_SCHEDULE_DAYS * 86_400_000) return reply(req, 400, { ok: false, error: `${MAX_SCHEDULE_DAYS}일 안으로만 예약할 수 있어요.` });
  }
  // 연결 · 권한은 넣을 때 바로 알려 준다
  let acc: Acc;
  try { acc = await account(brand); } catch (e) { return reply(req, 400, { ok: false, error: errMsg(e) }); }
  if (!(await canPublish(acc))) {
    return reply(req, 400, { ok: false, error: `@${acc.ig_username} 게시 권한이 아직 없어요 — 피드 시뮬레이터 [인스타 연결]에서 instagram_content_publish 를 넣어 다시 연결하면 바로 돼요.` });
  }
  const { data, error } = await sb.from('ig_post_queue').insert({
    brand, kind, media, caption: kind === 'story' ? null : caption || null,
    scheduled_at: new Date(Math.max(when, now)).toISOString(), status: 'scheduled',
    by_name: String(body?.by ?? '').slice(0, 40) || null, source: kind === 'story' ? String(body?.source ?? 'screen').slice(0, 20) : 'screen',   // 피드 · 릴스는 화면에서 사람이 넣은 것만 (12-05 사장님)
    also_story: kind !== 'story' && body?.also_story === true,
  }).select('id').single();
  if (error) return reply(req, 500, { ok: false, error: error.message });
  if (body?.when === 'now') bg(runRow(Number(data.id), Date.now() + INLINE_BUDGET_MS));
  return reply(req, 200, { ok: true, id: data.id });
}

async function cancel(req: Request, body: any) {
  const id = Number(body?.id);
  const { data } = await sb.from('ig_post_queue').update({ status: 'canceled', updated_at: new Date().toISOString() })
    .eq('id', id).eq('status', 'scheduled').is('lock_at', null).select('id').maybeSingle();
  if (!data) return reply(req, 400, { ok: false, error: '이미 올리는 중이거나 올라간 거라 취소할 수 없어요.' });
  return reply(req, 200, { ok: true });
}

// 올라간 게시물 지우기 (12-04 사장님 "올린거 삭제") — 인스타 공식 DELETE /{media-id}, instagram_manage_contents 필요.
// 캐러셀은 묶음 통째로만 지울 수 있음. 광고로 쓴 게시물은 못 지움.
async function remove(req: Request, body: any) {
  const id = Number(body?.id);
  const { data: got } = await sb.from('ig_post_queue').select(ROW_FIELDS).eq('id', id).is('deleted_at', null).maybeSingle();
  if (!got) return reply(req, 404, { ok: false, error: '없는 게시물이에요.' });
  const row = got as unknown as Row & { source?: string };
  if (!['published', 'partial'].includes(row.status)) return reply(req, 400, { ok: false, error: '올라간 것만 지울 수 있어요.' });
  let acc: Acc;
  try { acc = await account(row.brand); } catch (e) { return reply(req, 400, { ok: false, error: errMsg(e) }); }
  if (!(await canDelete(acc))) return reply(req, 400, { ok: false, error: DELETE_SCOPE_MSG });
  const s = row.steps && typeof row.steps === 'object' ? { ...row.steps } : {};
  const units: any[] = s.parent ? [s.parent] : ((s.items ?? []) as any[]).filter((x) => !x.child);
  const storyOld = row.kind === 'story' && Date.now() - Date.parse(row.updated_at ?? row.scheduled_at) > 86_400_000;
  const hasScope = !!(await scopesOf(acc))?.includes('instagram_manage_contents');
  const errs: string[] = [];
  for (const u of units) {
    if (!u.done || !u.media_id || u.deleted) continue;
    try {
      const j = await fb('DELETE', String(u.media_id), acc.token, {}, 30_000);
      if (j?.success === false) throw new ApiError('인스타가 지우기를 거절했어요.');
      u.deleted = true;
    } catch (e) {
      const raw = e instanceof ApiError ? `${e.raw ?? ''} ${e.message}` : errMsg(e);
      // 24시간 지나 사라진 스토리 · 인스타 앱에서 이미 지운 것은 지운 걸로 친다
      // 인스타 답 'does not exist, cannot be loaded due to missing permissions' 는 권한 · 이미 지움 둘 다 뜸 → 권한이 확인된 토큰이면 이미 지운 것
      const amb = /does not exist|cannot be loaded/i.test(raw);
      if (amb && (storyOld || hasScope)) { u.deleted = true; u.gone = true; continue; }
      if (amb || (e instanceof ApiError && (e.code === 10 || e.code === 200)) || /manage_contents/i.test(raw)) { errs.push(DELETE_SCOPE_MSG); break; }
      if (/2207073|not supported/i.test(raw)) { errs.push(`이 게시물은 지울 수 없어요 — 광고로 쓴 게시물은 인스타 앱에서 지워 주세요 (${e instanceof ApiError ? e.raw : ''})`); continue; }
      errs.push(errMsg(e));
    }
  }
  const now = new Date().toISOString();
  if (errs.length) {
    await sb.from('ig_post_queue').update({ steps: s, updated_at: now }).eq('id', id);
    return reply(req, 400, { ok: false, error: errs.join(' / ') });
  }
  await sb.from('ig_post_queue').update({ status: 'deleted', steps: s, deleted_ig_at: now, deleted_by: String(body?.by ?? '').slice(0, 40) || null, updated_at: now }).eq('id', id);
  // 화면에서 올린 원본 파일도 보관함에서 지움 (리그램 원본은 리그램 목록이 같이 쓰니 둠)
  if (row.source !== 'regram') {
    const paths = (row.media ?? []).map((m) => m.path).filter(Boolean);
    if (paths.length) { const { error } = await sb.storage.from(BUCKET).remove(paths); if (error) console.log('ig-post remove files', id, error.message); }
  }
  return reply(req, 200, { ok: true });
}

async function retry(req: Request, body: any, bg: (p: Promise<unknown>) => void) {
  const id = Number(body?.id);
  const { data } = await sb.from('ig_post_queue').update({ status: 'scheduled', steps: {}, error: null, lock_at: null, scheduled_at: new Date().toISOString(), updated_at: new Date().toISOString() })
    .eq('id', id).eq('status', 'failed').select('id').maybeSingle();
  if (!data) return reply(req, 400, { ok: false, error: '실패한 것만 다시 올릴 수 있어요.' });
  bg(runRow(id, Date.now() + INLINE_BUDGET_MS));
  return reply(req, 200, { ok: true });
}

async function check(req: Request, body: any) {
  const brand = String(body?.brand ?? '');
  if (!BRANDS[brand]) return reply(req, 400, { ok: false, error: '브랜드를 골라 주세요.' });
  try {
    const acc = await account(brand);
    const c = await createContainer(acc, { image_url: SAMPLE_IMAGE, caption: '연결 시험 (게시 안 함)' });
    let st = await containerStatus(acc, c);
    for (let i = 0; i < 6 && st.code === 'IN_PROGRESS'; i++) { await sleep(2000); st = await containerStatus(acc, c); }
    return reply(req, 200, { ok: st.code === 'FINISHED', ig_username: acc.ig_username, status: st.code, detail: st.detail });
  } catch (e) {
    return reply(req, 200, { ok: false, error: errMsg(e) });
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  const url = new URL(req.url);
  const parts = url.pathname.split('/').filter(Boolean);
  const at = parts.indexOf('ig-post');
  const route = (at >= 0 ? parts.slice(at + 1) : parts).join('/');
  const bg = (p: Promise<unknown>) => {
    const w = p.catch((e) => console.error('ig-post bg', errMsg(e)));
    try {
      // @ts-ignore EdgeRuntime 은 Supabase 엣지 런타임 전역
      EdgeRuntime.waitUntil(w);
    } catch { /* 로컬 */ }
  };
  try {
    if (route === 'hook') {
      if (req.method === 'GET') {
        const ok = url.searchParams.get('hub.mode') === 'subscribe' && HOOK_VERIFY.length >= 16 && url.searchParams.get('hub.verify_token') === HOOK_VERIFY;
        return new Response(ok ? (url.searchParams.get('hub.challenge') ?? '') : 'forbidden', { status: ok ? 200 : 403 });
      }
      if (req.method === 'POST') return await hookReceive(req);
    }
    if (route === 'hook-subscribe') {
      if (!(await isCron(req))) return reply(req, 403, { ok: false, error: 'cron 전용이에요.' });
      return await hookSubscribe(req);
    }
    if (req.method !== 'POST') return reply(req, 405, { ok: false, error: 'POST 만 받아요.' });
    if (route === 'due') {
      if (!(await isCron(req))) return reply(req, 403, { ok: false, error: 'cron 전용이에요.' });
      return await due(req);
    }
    if (route === 'regram-scan') {
      if (!(await isCron(req))) return reply(req, 403, { ok: false, error: 'cron 전용이에요.' });
      return await regramScan(req);
    }
    const body = await req.json().catch(() => ({}));
    if (route === 'delete' && (await isCron(req))) return await remove(req, body);   // 관리용 (12-05 잘못 올린 리그램 정리)
    if (!(await pinOk(body))) return reply(req, 401, { ok: false, error: '오피스 접속 코드가 맞지 않아요.' });
    if (route === 'status') return await status(req);
    if (route === 'upload-url') return await uploadUrl(req, body);
    if (route === 'queue') return await queue(req, body, bg);
    if (route === 'cancel') return await cancel(req, body);
    if (route === 'retry') return await retry(req, body, bg);
    if (route === 'delete') return await remove(req, body);
    if (route === 'check') return await check(req, body);
    if (route === 'regram') return await regramList(req);
    if (route === 'regram-set') return await regramSet(req, body);
    return reply(req, 404, { ok: false, error: '없는 경로예요.' });
  } catch (e) {
    console.error('ig-post', route, errMsg(e));
    return reply(req, 500, { ok: false, error: errMsg(e) });
  }
});
