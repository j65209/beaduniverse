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
//
// 종류: feed = 사진 1장(또는 영상 1개 → 릴스로 피드 공유) · 2~10장이면 여러 장(캐러셀, 사진 · 영상 섞기 가능)
//       story = 사진 · 영상마다 스토리 한 개씩 (스티커 · 링크는 공식 연결로 못 붙임)
//       reel = 영상 1개 (피드에도 보이게)
// 인스타가 영상을 처리하는 데 시간이 걸려서, 처리 중이면 'processing' 으로 두고 1분 cron 이 이어서 마무리한다.

import { createClient } from 'npm:@supabase/supabase-js@2';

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
  constructor(m: string, code?: number) { super(m); this.code = code; }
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
async function fb(method: 'GET' | 'POST', path: string, token: string, params: Record<string, string> = {}) {
  const u = new URL(`${FB}/${path}`);
  let init: RequestInit = { method };
  if (method === 'GET') {
    for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
    u.searchParams.set('access_token', token);
  } else {
    const f = new URLSearchParams({ ...params, access_token: token });
    init = { method, body: f, headers: { 'Content-Type': 'application/x-www-form-urlencoded' } };
  }
  const r = await fetch(u, init);
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j?.error) {
    const e = j?.error ?? {};
    throw new ApiError(koError(e) || `HTTP ${r.status}`, e.code);
  }
  return j;
}
function koError(e: any): string {
  const m = String(e?.error_user_msg || e?.message || '');
  if (e?.code === 10 || e?.code === 200 || /permission/i.test(m)) return `게시 권한이 없어요 — 피드 시뮬레이터 [인스타 연결]에서 instagram_content_publish 권한을 넣어 다시 연결해 주세요 (${m})`;
  if (e?.code === 190) return `페이스북 연결이 끊겼어요 — 피드 시뮬레이터 [인스타 연결]에서 다시 연결해 주세요 (${m})`;
  if (e?.code === 9 || e?.code === 4 || /limit/i.test(m)) return `인스타 게시 한도에 걸렸어요 (하루 계정당 약 50~100개) — ${m}`;
  if (e?.code === 36003 || /aspect ratio/i.test(m)) return `사진 비율이 인스타 허용 범위(4:5 ~ 1.91:1, 스토리 9:16) 밖이에요 — ${m}`;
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

// 게시 권한 확인 (10분 기억)
const scopeCache = new Map<string, { at: number; ok: boolean }>();
async function canPublish(acc: Acc) {
  const c = scopeCache.get(acc.token);
  if (c && Date.now() - c.at < 600_000) return c.ok;
  let ok = false;
  try {
    const d = (await fb('GET', 'debug_token', acc.token, { input_token: acc.token })).data ?? {};
    ok = !!d.is_valid && Array.isArray(d.scopes) && d.scopes.includes('instagram_content_publish');
  } catch { ok = false; }
  scopeCache.set(acc.token, { at: Date.now(), ok });
  return ok;
}

const publicUrl = (path: string) => `${PUBLIC_URL}/storage/v1/object/public/${BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}`;

type Media = { path: string; type: 'image' | 'video' };
type Row = {
  id: number; brand: string; kind: 'feed' | 'story' | 'reel'; media: Media[]; caption: string | null;
  scheduled_at: string; status: string; steps: any; permalinks: string[]; error: string | null; attempts: number; created_at: string;
};
const ROW_FIELDS = 'id, created_at, updated_at, brand, kind, media, caption, scheduled_at, status, steps, permalinks, error, attempts, by_name, source';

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

// ── 화면 경로 ──
async function status(req: Request) {
  const out: any[] = [];
  for (const [k, name] of Object.entries(BRANDS)) {
    try {
      const acc = await account(k);
      out.push({ brand: k, name, ig_username: acc.ig_username, connected: true, can_publish: await canPublish(acc) });
    } catch (e) {
      out.push({ brand: k, name, connected: false, can_publish: false, error: errMsg(e) });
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
    by_name: String(body?.by ?? '').slice(0, 40) || null, source: String(body?.source ?? 'screen').slice(0, 20),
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
    if (req.method !== 'POST') return reply(req, 405, { ok: false, error: 'POST 만 받아요.' });
    if (route === 'due') {
      if (!(await isCron(req))) return reply(req, 403, { ok: false, error: 'cron 전용이에요.' });
      return await due(req);
    }
    const body = await req.json().catch(() => ({}));
    if (!(await pinOk(body))) return reply(req, 401, { ok: false, error: '오피스 접속 코드가 맞지 않아요.' });
    if (route === 'status') return await status(req);
    if (route === 'upload-url') return await uploadUrl(req, body);
    if (route === 'queue') return await queue(req, body, bg);
    if (route === 'cancel') return await cancel(req, body);
    if (route === 'retry') return await retry(req, body, bg);
    if (route === 'check') return await check(req, body);
    return reply(req, 404, { ok: false, error: '없는 경로예요.' });
  } catch (e) {
    console.error('ig-post', route, errMsg(e));
    return reply(req, 500, { ok: false, error: errMsg(e) });
  }
});
