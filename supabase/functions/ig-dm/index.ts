// 인스타 DM 보내기 (업무용 툴 igdm/, 2026-12-02 사장님 "업무용툴에 dm전송 에이전트를 만들고 전 브랜드 다 연결" → "인스타 dm만!")
//
// 계정: 인스타 피드(ig-feed)가 저장한 페이스북 페이지 토큰(ig_feed_pages)을 그대로 쓴다 — 브랜드 → ig_feed_brands.ig_username → 그 인스타가 붙은 페이지.
//   보내려면 그 토큰에 instagram_manage_messages 권한이 있어야 한다 (피드 연결 화면에서 토큰을 다시 만들 때 권한 추가 → ig-feed /connect).
// 인스타 규칙: 고객이 우리에게 보낸 마지막 메시지 뒤 24시간 안에만 보낼 수 있다(그 밖은 인스타가 거절). 모르는 사람에게 먼저 보내기는 안 된다.
// 잠금: 대표(관리자) PIN — 헤더 x-office-pin 을 ig_dm_config.pin_sha256 과 비교. 틀리면 1분에 5번까지.
// 안전장치: 한 번에 50명 · 브랜드마다 하루 300통 · 같은 사람에게 같은 글은 하루 한 번 · 보내기 전에 기록부터(ig_dm_log, 두 번 안 나가게) ·
//   실패하면 다시 보내지 않는다 · 24시간 지난 사람은 서버가 다시 보고 뺀다.
// 초안(에이전트): ig_dm_config.gemini_key 가 있으면 Gemini 가 브랜드 말투로 상냥하게 초안을 쓴다 — 보내기는 늘 사람이 누른다.
//
//   GET  /ig-dm/status              브랜드별 연결 · 권한 · 오늘 보낸 수
//   GET  /ig-dm/threads?brand=      최근 대화 100개 (고객 · 마지막 글 · 보낼 수 있는지)
//   GET  /ig-dm/thread?brand=&id=   대화 하나 최근 30줄
//   POST /ig-dm/send   {brand, to:[{id,name}], text}   {이름} = 고객 아이디
//   POST /ig-dm/draft  {brand, goal, context?}
//   GET  /ig-dm/log?brand=          최근 보낸 기록 100줄
//   GET  /ig-dm/tags?brand=         브랜드를 태그한 게시물 (리그램 여부 포함)
//   POST /ig-dm/regram {brand, id, caption}   태그 게시물을 브랜드 계정에 새 게시물로 (📷 @원작자)
//
// 배포: 맥미니 ~/server/office-db/functions/ig-dm/index.ts 에 같은 파일 → docker restart supabase-edge-functions (verify_jwt=false, 경로마다 PIN 확인).
// 표(서버 전용, RLS 켬 · 정책 없음): ig_dm_config(id=1) · ig_dm_log

import { createClient } from 'npm:@supabase/supabase-js@2';

const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});
const ORIGINS = new Set(['https://j65209.github.io', 'https://beaduniverse.kr', 'https://www.beaduniverse.kr']);
const FB = 'https://graph.facebook.com/v23.0';
const WINDOW_MS = 24 * 3600_000 - 5 * 60_000; // 24시간에서 5분 여유
const MAX_TO = 50;
const DAY_MAX = 300;
const TEXT_MAX = 1000;
// 이 화면이 쓰는 권한 (피드 연결 토큰에 더해야 하는 것) — DM · 태그 목록 · 리그램 게시
const NEED_SCOPES = ['instagram_manage_messages', 'instagram_manage_comments', 'instagram_content_publish', 'pages_manage_metadata'];
const BRANDS: Record<string, string> = {
  '6a': '식스에이', yar: '야르', pp: '프로덕트피알', akoi: '아코이하우스', kop: '코페리', apt: '아페티', koz: '코즈미',
};

const officeName = (req: Request) => { try { return decodeURIComponent(req.headers.get('x-office-name') ?? '').slice(0, 40) || null; } catch { return null; } };
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
function cors(req: Request): Record<string, string> {
  const o = req.headers.get('origin') ?? '';
  return {
    'Access-Control-Allow-Origin': ORIGINS.has(o) ? o : 'https://j65209.github.io',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-office-pin, x-office-name',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Vary': 'Origin',
  };
}
const reply = (req: Request, status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });

async function sha256(s: string) {
  const b = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}

type Config = { pin_sha256: string | null; gemini_key: string | null; claude_secret: string | null; enabled: boolean };
let cfgCache: { at: number; v: Config } | null = null;
async function config(): Promise<Config> {
  if (cfgCache && Date.now() - cfgCache.at < 60_000) return cfgCache.v;
  const { data, error } = await sb.from('ig_dm_config').select('pin_sha256, gemini_key, claude_secret, enabled').eq('id', 1).maybeSingle();
  if (error) throw error;
  const v = (data ?? { pin_sha256: null, gemini_key: null, claude_secret: null, enabled: false }) as Config;
  cfgCache = { at: Date.now(), v };
  return v;
}

// PIN 틀림 — 주소(아이피)마다 1분에 5번까지
const fails = new Map<string, number[]>();
async function checkPin(req: Request): Promise<string | null> {
  const ip = req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for') ?? '?';
  const now = Date.now();
  const f = (fails.get(ip) ?? []).filter((t) => now - t < 60_000);
  if (f.length >= 5) return '잠시 뒤 다시 해 주세요 (PIN 을 여러 번 틀렸어요).';
  const c = await config();
  const pin = req.headers.get('x-office-pin') ?? '';
  if (!c.pin_sha256 || !pin || (await sha256(pin)) !== c.pin_sha256) {
    f.push(now);
    fails.set(ip, f);
    return '대표(관리자) PIN 이 맞지 않아요.';
  }
  return null;
}

class FbError extends Error {
  code?: number;
  sub?: number;
  constructor(m: string, code?: number, sub?: number) { super(m); this.code = code; this.sub = sub; }
}
async function fb(path: string, token: string, params: Record<string, string> = {}, body?: unknown) {
  const u = new URL(path.startsWith('http') ? path : `${FB}/${path}`);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  if (!path.startsWith('http')) u.searchParams.set('access_token', token);
  const res = await fetch(u, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : undefined);
  const j = await res.json().catch(() => ({}));
  if (!res.ok || j?.error) {
    const e = j?.error ?? {};
    throw new FbError(e.error_user_msg || e.message || `HTTP ${res.status}`, e.code, e.error_subcode);
  }
  return j;
}
function fbKo(e: unknown, need = 'instagram_manage_messages') {
  if (e instanceof FbError) {
    if (e.code === 230 || e.code === 200 || e.code === 10) return `권한이 없어요 — 인스타 피드 연결에서 토큰을 다시 만들 때 ${need} 권한을 넣어 주세요.`;
    if (e.code === 190) return '페이스북 토큰이 만료됐어요 — 인스타 피드 연결에서 다시 연결해 주세요.';
    if (e.code === 4 || e.code === 17 || e.code === 32 || e.code === 613) return '인스타 호출 한도에 걸렸어요. 잠시 뒤 다시 해 주세요.';
    if (e.code === 10 && e.sub === 2534022) return '24시간이 지나 보낼 수 없어요.';
    if (e.code === 551 || e.sub === 2018108) return '이 고객에게는 지금 보낼 수 없어요 (인스타가 막음).';
  }
  return errMsg(e);
}

type Acct = { page_id: string; page_token: string; ig_id: string; ig_username: string };
async function account(brand: string): Promise<Acct | null> {
  const { data: b } = await sb.from('ig_feed_brands').select('ig_username').eq('brand', brand).maybeSingle();
  const user = (b?.ig_username ?? '').toLowerCase();
  if (!user) return null;
  const { data: p } = await sb.from('ig_feed_pages').select('page_id, page_token, ig_id, ig_username').eq('ig_username', user).maybeSingle();
  if (!p?.page_token || !p?.ig_id) return null;
  return p as Acct;
}
async function scopes(): Promise<string[]> {
  const { data } = await sb.from('ig_feed_conn').select('scopes').eq('id', 1).maybeSingle();
  return (data?.scopes ?? []) as string[];
}
const kstDayStart = () => {
  const k = new Date(Date.now() + 9 * 3600_000);
  return new Date(Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate()) - 9 * 3600_000).toISOString();
};
async function sentToday(brand?: string) {
  let q = sb.from('ig_dm_log').select('brand', { count: 'exact', head: false }).gte('at', kstDayStart()).neq('status', 'fail');
  if (brand) q = q.eq('brand', brand);
  const { data } = await q.limit(5000);
  const out: Record<string, number> = {};
  for (const r of (data ?? []) as { brand: string }[]) out[r.brand] = (out[r.brand] ?? 0) + 1;
  return out;
}

// ── 경로 ─────────────────────────────────────────────

async function status(req: Request) {
  const sc = await scopes();
  const perm = sc.includes('instagram_manage_messages');
  const today = await sentToday();
  const c = await config();
  const brands = [];
  for (const [k, name] of Object.entries(BRANDS)) {
    const a = await account(k);
    brands.push({ brand: k, name, ig: a?.ig_username ?? null, linked: !!a, today: today[k] ?? 0 });
  }
  const need = NEED_SCOPES.filter((s) => !sc.includes(s));
  return reply(req, 200, { ok: true, perm, need, scopes: sc, enabled: c.enabled, draft: !!(c.gemini_key || c.claude_secret), day_max: DAY_MAX, max_to: MAX_TO, brands });
}

function shapeThread(t: any, igId: string) {
  const who = (t.participants?.data ?? []).find((p: any) => String(p.id) !== igId) ?? {};
  const msgs = (t.messages?.data ?? []) as any[];
  const lastIn = msgs.find((m) => String(m.from?.id) !== igId);
  const last = msgs[0];
  const lastInAt = lastIn?.created_time ? Date.parse(lastIn.created_time) : 0;
  return {
    id: t.id,
    user_id: who.id ? String(who.id) : null,
    username: who.username ?? who.name ?? null,
    updated: t.updated_time ?? null,
    last_text: last ? (last.message || (last.attachments ? '(사진 · 첨부)' : '')) : '',
    last_from_us: last ? String(last.from?.id) === igId : false,
    last_in_at: lastInAt ? new Date(lastInAt).toISOString() : null,
    can_send: !!lastInAt && Date.now() - lastInAt < WINDOW_MS,
  };
}

async function threads(req: Request, url: URL) {
  const brand = url.searchParams.get('brand') ?? '';
  if (!BRANDS[brand]) return reply(req, 400, { ok: false, error: '없는 브랜드예요.' });
  const a = await account(brand);
  if (!a) return reply(req, 400, { ok: false, error: '이 브랜드 인스타가 연결돼 있지 않아요.' });
  try {
    const out: any[] = [];
    // 받은 편지가 많은 계정은 메타가 '데이터를 줄여 달라'고 하거나 시간 초과 → 작게 다시
    let j: any;
    try {
      j = await fb(`${a.page_id}/conversations`, a.page_token, {
        platform: 'instagram',
        fields: 'id,updated_time,participants,messages.limit(10){id,message,from,created_time,attachments}',
        limit: '25',
      });
    } catch {
      j = await fb(`${a.page_id}/conversations`, a.page_token, {
        platform: 'instagram',
        fields: 'id,updated_time,participants,messages.limit(3){id,message,from,created_time}',
        limit: '10',
      });
    }
    for (let i = 0; i < 2; i++) {
      for (const t of j.data ?? []) out.push(shapeThread(t, a.ig_id));
      const next = j.paging?.next;
      if (!next) break;
      j = await fb(next, a.page_token);
    }
    return reply(req, 200, { ok: true, brand, ig: a.ig_username, threads: out });
  } catch (e) {
    return reply(req, 400, { ok: false, error: fbKo(e) });
  }
}

async function thread(req: Request, url: URL) {
  const brand = url.searchParams.get('brand') ?? '';
  const id = url.searchParams.get('id') ?? '';
  if (!BRANDS[brand] || !/^[A-Za-z0-9_=-]{5,200}$/.test(id)) return reply(req, 400, { ok: false, error: '잘못된 요청이에요.' });
  const a = await account(brand);
  if (!a) return reply(req, 400, { ok: false, error: '이 브랜드 인스타가 연결돼 있지 않아요.' });
  try {
    const j = await fb(id, a.page_token, { fields: 'messages.limit(30){id,message,from,created_time,attachments}' });
    const msgs = ((j.messages?.data ?? []) as any[]).map((m) => ({
      at: m.created_time, us: String(m.from?.id) === a.ig_id, text: m.message || '', att: !!m.attachments,
    })).reverse();
    return reply(req, 200, { ok: true, messages: msgs });
  } catch (e) {
    return reply(req, 400, { ok: false, error: fbKo(e) });
  }
}

async function send(req: Request) {
  const c = await config();
  if (!c.enabled) return reply(req, 400, { ok: false, error: '보내기가 꺼져 있어요.' });
  const body = await req.json().catch(() => ({}));
  const brand = String(body?.brand ?? '');
  const text = String(body?.text ?? '').trim();
  const by = officeName(req);
  if (!BRANDS[brand]) return reply(req, 400, { ok: false, error: '없는 브랜드예요.' });
  if (!text || text.length > TEXT_MAX) return reply(req, 400, { ok: false, error: `글은 1~${TEXT_MAX}자로 써 주세요.` });
  const to = (Array.isArray(body?.to) ? body.to : [])
    .map((x: any) => ({ id: String(x?.id ?? ''), name: String(x?.name ?? '').slice(0, 60) }))
    .filter((x: any) => /^\d{5,30}$/.test(x.id));
  const uniq = [...new Map(to.map((x: any) => [x.id, x])).values()] as { id: string; name: string }[];
  if (!uniq.length) return reply(req, 400, { ok: false, error: '받는 사람을 골라 주세요.' });
  if (uniq.length > MAX_TO) return reply(req, 400, { ok: false, error: `한 번에 ${MAX_TO}명까지 보낼 수 있어요.` });
  const a = await account(brand);
  if (!a) return reply(req, 400, { ok: false, error: '이 브랜드 인스타가 연결돼 있지 않아요.' });
  const used = (await sentToday(brand))[brand] ?? 0;
  if (used + uniq.length > DAY_MAX) return reply(req, 400, { ok: false, error: `오늘 이 브랜드는 ${DAY_MAX - used}통 더 보낼 수 있어요.` });

  // 24시간 안인지 서버가 다시 본다 (화면이 오래 열려 있었을 수 있음)
  const live = new Map<string, number>();
  try {
    let j = await fb(`${a.page_id}/conversations`, a.page_token, { platform: 'instagram', fields: 'participants,messages.limit(10){from,created_time}', limit: '50' });
    for (let i = 0; i < 4; i++) {
      for (const t of j.data ?? []) {
        const s = shapeThread(t, a.ig_id);
        if (s.user_id && s.last_in_at) live.set(s.user_id, Date.parse(s.last_in_at));
      }
      if (!j.paging?.next || [...uniq].every((u) => live.has(u.id))) break;
      j = await fb(j.paging.next, a.page_token);
    }
  } catch (e) {
    return reply(req, 400, { ok: false, error: fbKo(e) });
  }

  const results: { id: string; name: string; ok: boolean; why?: string }[] = [];
  for (const u of uniq) {
    const msg = text.replaceAll('{이름}', u.name || '고객');
    const hash = await sha256(`${brand}|${u.id}|${msg}`);
    const inAt = live.get(u.id) ?? 0;
    if (!inAt || Date.now() - inAt >= WINDOW_MS) { results.push({ id: u.id, name: u.name, ok: false, why: '24시간이 지나 보낼 수 없어요' }); continue; }
    const { data: dup } = await sb.from('ig_dm_log').select('id').eq('hash', hash).gte('at', new Date(Date.now() - 24 * 3600_000).toISOString()).neq('status', 'fail').limit(1);
    if (dup?.length) { results.push({ id: u.id, name: u.name, ok: false, why: '오늘 같은 글을 이미 보냈어요' }); continue; }
    // 기록 먼저 — 응답을 못 받아도 두 번 나가지 않게
    const { data: row, error: le } = await sb.from('ig_dm_log')
      .insert({ brand, ig_username: a.ig_username, recipient_id: u.id, recipient_name: u.name || null, text: msg, hash, status: 'sending', by_name: by })
      .select('id').single();
    if (le) { results.push({ id: u.id, name: u.name, ok: false, why: '기록을 못 남겨서 안 보냈어요' }); continue; }
    try {
      const r = await fb(`${a.page_id}/messages`, a.page_token, {}, { recipient: { id: u.id }, message: { text: msg } });
      await sb.from('ig_dm_log').update({ status: 'sent', message_id: r?.message_id ?? null }).eq('id', row.id);
      results.push({ id: u.id, name: u.name, ok: true });
    } catch (e) {
      const why = fbKo(e);
      await sb.from('ig_dm_log').update({ status: 'fail', error: why.slice(0, 300) }).eq('id', row.id);
      results.push({ id: u.id, name: u.name, ok: false, why });
      if (e instanceof FbError && [190, 230, 200, 4, 17, 32, 613].includes(e.code ?? 0)) {
        // 권한 · 한도 문제는 다음 사람도 같다 — 여기서 멈춤
        for (const rest of uniq.slice(uniq.indexOf(u) + 1)) results.push({ id: rest.id, name: rest.name, ok: false, why: '앞에서 멈춰서 안 보냈어요' });
        break;
      }
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  return reply(req, 200, { ok: true, sent: results.filter((r) => r.ok).length, results });
}

async function draft(req: Request) {
  const c = await config();
  if (!c.gemini_key && !c.claude_secret) return reply(req, 400, { ok: false, error: '초안 기능이 아직 꺼져 있어요.' });
  const body = await req.json().catch(() => ({}));
  const brand = String(body?.brand ?? '');
  const goal = String(body?.goal ?? '').trim().slice(0, 500);
  const context = String(body?.context ?? '').trim().slice(0, 1500);
  if (!BRANDS[brand] || !goal) return reply(req, 400, { ok: false, error: '브랜드와 보낼 내용을 적어 주세요.' });
  const prompt = [
    `너는 패션 · 주얼리 브랜드 "${BRANDS[brand]}" 인스타그램 담당 직원이다. 고객에게 보낼 인스타 DM 한 통을 한국어로 쓴다.`,
    '규칙: 귀한 손님을 모시듯 상냥하고 다정하게, 짧게(3~5문장). 과장 · 거짓 약속 금지, 가격 · 날짜는 요청에 적힌 것만. 이모지는 0~2개.',
    '사람 이름 자리는 {이름} 으로 그대로 둔다(보낼 때 고객 아이디로 바뀜). 전화번호는 넣지 않는다(상담은 카카오톡 채널). 따옴표 · 설명 없이 DM 본문만.',
    `보낼 내용: ${goal}`,
    context ? `최근 대화(참고만):\n${context}` : '',
  ].filter(Boolean).join('\n');
  // 2026-12-05 사장님 "다 오푸스로" — 맥미니 프록시의 Opus 5.5 로 먼저 쓰고, 안 되면 아래 Gemini
  if (c.claude_secret) {
    try {
      const r = await fetch('http://host.docker.internal:8787/agent/text', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Claude-Secret': c.claude_secret },
        body: JSON.stringify({ prompt, who: 'igdm' }),
        signal: AbortSignal.timeout(45_000),
      });
      const j = await r.json().catch(() => ({}));
      const text = String(j?.text ?? '').trim();
      if (r.ok && j?.ok && text) return reply(req, 200, { ok: true, text: text.slice(0, TEXT_MAX) });
    } catch { /* Gemini 로 */ }
  }
  if (!c.gemini_key) return reply(req, 400, { ok: false, error: '초안을 못 만들었어요.' });
  // 모델은 바뀌므로 차례로 시도 (12-02 gemini-2.5-flash 는 새 사용자에게 닫힘)
  let last = '초안을 못 만들었어요.';
  for (const model of ['gemini-3.1-flash-lite', 'gemini-flash-latest', 'gemini-flash-lite-latest']) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(c.gemini_key)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { temperature: 0.7, maxOutputTokens: 800 } }),
        signal: AbortSignal.timeout(25_000),
      });
      const j = await r.json().catch(() => ({}));
      const text = String(j?.candidates?.[0]?.content?.parts?.map((p: any) => p.text ?? '').join('') ?? '').trim();
      if (r.ok && text) return reply(req, 200, { ok: true, text: text.slice(0, TEXT_MAX) });
      if (r.status === 429) last = '초안 한도에 걸렸어요. 잠시 뒤 다시 해 주세요.';
    } catch { /* 다음 모델 */ }
  }
  return reply(req, 400, { ok: false, error: last });
}

// ── 태그된 게시물 · 리그램 (12-02 사장님 "브랜드를 태그한 사람들도 보고 리그램도 가능하게") ──
// 태그 목록 = /{ig-id}/tags (사진 속 계정 태그). 캡션 @언급만 한 글은 인스타가 목록으로 주지 않는다.
// 리그램 = 인스타에 '다시 올리기' API 가 없어서, 그 사진 · 영상을 브랜드 계정에 새 게시물로 올리고 캡션 첫 줄에 📷 @원작자 를 넣는다.
//   권한 instagram_content_publish 필요. 같은 게시물은 브랜드마다 한 번만(ig_regram_log unique). 하루 25개(인스타 한도 50의 절반).
const TAG_FIELDS = 'id,username,caption,media_type,media_url,thumbnail_url,permalink,timestamp,like_count,comments_count,children{media_type,media_url,thumbnail_url}';
const REGRAM_DAY_MAX = 25;

async function tags(req: Request, url: URL) {
  const brand = url.searchParams.get('brand') ?? '';
  if (!BRANDS[brand]) return reply(req, 400, { ok: false, error: '없는 브랜드예요.' });
  const a = await account(brand);
  if (!a) return reply(req, 400, { ok: false, error: '이 브랜드 인스타가 연결돼 있지 않아요.' });
  try {
    const out: any[] = [];
    let j = await fb(`${a.ig_id}/tags`, a.page_token, { fields: TAG_FIELDS, limit: '50' });
    for (let i = 0; i < 2; i++) {
      out.push(...(j.data ?? []));
      if (!j.paging?.next) break;
      j = await fb(j.paging.next, a.page_token);
    }
    const { data: done } = await sb.from('ig_regram_log').select('media_id, status, permalink').eq('brand', brand);
    const dm = new Map(((done ?? []) as any[]).map((d) => [d.media_id, d]));
    return reply(req, 200, {
      ok: true, brand, ig: a.ig_username,
      posts: out.map((m) => ({
        id: String(m.id), username: m.username ?? null, caption: m.caption ?? '', type: m.media_type, permalink: m.permalink ?? null,
        at: m.timestamp ?? null, likes: m.like_count ?? null, comments: m.comments_count ?? null,
        thumb: m.media_type === 'VIDEO' ? (m.thumbnail_url ?? null) : (m.media_url ?? m.children?.data?.[0]?.media_url ?? null),
        n: m.children?.data?.length ?? 1,
        regram: dm.get(String(m.id)) ?? null,
      })),
    });
  } catch (e) {
    return reply(req, 400, { ok: false, error: fbKo(e, "instagram_manage_comments") });
  }
}

async function waitReady(container: string, token: string) {
  for (let i = 0; i < 40; i++) {
    const s = await fb(container, token, { fields: 'status_code' });
    if (s.status_code === 'FINISHED') return;
    if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') throw new Error('인스타가 사진 · 영상을 처리하지 못했어요.');
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw new Error('인스타 처리가 너무 오래 걸려요. 잠시 뒤 기록을 확인해 주세요.');
}

async function regram(req: Request) {
  const c = await config();
  if (!c.enabled) return reply(req, 400, { ok: false, error: '꺼져 있어요.' });
  const body = await req.json().catch(() => ({}));
  const brand = String(body?.brand ?? '');
  const mediaId = String(body?.id ?? '');
  const caption = String(body?.caption ?? '').trim();
  const by = officeName(req);
  if (!BRANDS[brand] || !/^\d{5,40}$/.test(mediaId)) return reply(req, 400, { ok: false, error: '잘못된 요청이에요.' });
  if (caption.length > 2200) return reply(req, 400, { ok: false, error: '캡션은 2,200자까지예요.' });
  const a = await account(brand);
  if (!a) return reply(req, 400, { ok: false, error: '이 브랜드 인스타가 연결돼 있지 않아요.' });
  const { count } = await sb.from('ig_regram_log').select('id', { count: 'exact', head: true }).eq('brand', brand).gte('at', kstDayStart()).neq('status', 'fail');
  if ((count ?? 0) >= REGRAM_DAY_MAX) return reply(req, 400, { ok: false, error: `오늘 리그램은 ${REGRAM_DAY_MAX}개까지예요.` });

  // 정말 우리를 태그한 게시물인지 태그 목록에서 다시 찾는다
  let m: any = null;
  try {
    let j = await fb(`${a.ig_id}/tags`, a.page_token, { fields: TAG_FIELDS, limit: '50' });
    for (let i = 0; i < 4 && !m; i++) {
      m = (j.data ?? []).find((x: any) => String(x.id) === mediaId) ?? null;
      if (m || !j.paging?.next) break;
      j = await fb(j.paging.next, a.page_token);
    }
  } catch (e) {
    return reply(req, 400, { ok: false, error: fbKo(e, "instagram_manage_comments") });
  }
  if (!m) return reply(req, 400, { ok: false, error: '태그 목록에서 이 게시물을 찾지 못했어요.' });
  const credit = m.username ? `📷 @${m.username}` : '';
  const finalCaption = (caption || credit).includes(`@${m.username}`) || !credit ? (caption || credit) : `${credit}\n\n${caption}`;

  // 기록 먼저 (unique: 같은 게시물 두 번 안 올림)
  const { data: row, error: le } = await sb.from('ig_regram_log')
    .insert({ brand, media_id: mediaId, owner: m.username ?? null, source_permalink: m.permalink ?? null, caption: finalCaption, status: 'posting', by_name: by })
    .select('id').single();
  if (le) return reply(req, 400, { ok: false, error: (le as any).code === '23505' ? '이미 리그램한 게시물이에요.' : '기록을 못 남겨서 안 올렸어요.' });

  try {
    let creation: string;
    const kids = (m.children?.data ?? []) as any[];
    if (m.media_type === 'CAROUSEL_ALBUM' && kids.length > 1) {
      const ids: string[] = [];
      for (const k of kids.slice(0, 10)) {
        const p = k.media_type === 'VIDEO'
          ? { media_type: 'VIDEO', video_url: k.media_url, is_carousel_item: 'true' }
          : { image_url: k.media_url, is_carousel_item: 'true' };
        const r = await fb(`${a.ig_id}/media`, a.page_token, p as Record<string, string>, {});
        if (k.media_type === 'VIDEO') await waitReady(r.id, a.page_token);
        ids.push(r.id);
      }
      creation = (await fb(`${a.ig_id}/media`, a.page_token, { media_type: 'CAROUSEL', children: ids.join(','), caption: finalCaption }, {})).id;
    } else if (m.media_type === 'VIDEO') {
      creation = (await fb(`${a.ig_id}/media`, a.page_token, { media_type: 'REELS', video_url: m.media_url, caption: finalCaption }, {})).id;
    } else {
      const img = m.media_url ?? kids[0]?.media_url;
      if (!img) throw new Error('사진 주소를 받지 못했어요.');
      creation = (await fb(`${a.ig_id}/media`, a.page_token, { image_url: img, caption: finalCaption }, {})).id;
    }
    await waitReady(creation, a.page_token);
    const pub = await fb(`${a.ig_id}/media_publish`, a.page_token, { creation_id: creation }, {});
    let permalink: string | null = null;
    try { permalink = (await fb(pub.id, a.page_token, { fields: 'permalink' })).permalink ?? null; } catch { /* 주소는 없어도 됨 */ }
    await sb.from('ig_regram_log').update({ status: 'posted', posted_id: pub.id, permalink }).eq('id', row.id);
    return reply(req, 200, { ok: true, permalink });
  } catch (e) {
    const why = e instanceof FbError && (e.code === 10 || e.code === 200)
      ? '게시 권한이 없어요 — 토큰을 다시 만들 때 instagram_content_publish 권한을 넣어 주세요.'
      : fbKo(e, "instagram_content_publish");
    await sb.from('ig_regram_log').update({ status: 'fail', error: why.slice(0, 300) }).eq('id', row.id);
    // 실패한 줄은 지워야 다시 시도할 수 있다 (unique)
    await sb.from('ig_regram_log').update({ media_id: `${mediaId}:fail:${Date.now()}` }).eq('id', row.id);
    return reply(req, 400, { ok: false, error: why });
  }
}

async function log(req: Request, url: URL) {
  const brand = url.searchParams.get('brand') ?? '';
  let q = sb.from('ig_dm_log').select('at, brand, recipient_name, text, status, error, by_name').order('at', { ascending: false }).limit(100);
  if (BRANDS[brand]) q = q.eq('brand', brand);
  const { data, error } = await q;
  if (error) throw error;
  return reply(req, 200, { ok: true, rows: data ?? [] });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  const url = new URL(req.url);
  const parts = url.pathname.split('/').filter(Boolean);
  const at = parts.indexOf('ig-dm');
  const route = (at >= 0 ? parts.slice(at + 1) : parts).join('/');
  try {
    const bad = await checkPin(req);
    if (bad) return reply(req, 403, { ok: false, error: bad });
    const M = req.method;
    if (M === 'GET' && (route === '' || route === 'status')) return await status(req);
    if (M === 'GET' && route === 'threads') return await threads(req, url);
    if (M === 'GET' && route === 'thread') return await thread(req, url);
    if (M === 'GET' && route === 'log') return await log(req, url);
    if (M === 'POST' && route === 'send') return await send(req);
    if (M === 'POST' && route === 'draft') return await draft(req);
    if (M === 'GET' && route === 'tags') return await tags(req, url);
    if (M === 'POST' && route === 'regram') return await regram(req);
    return reply(req, 404, { ok: false, error: '없는 경로예요.' });
  } catch (e) {
    console.error('ig-dm', route, errMsg(e));
    return reply(req, 500, { ok: false, error: errMsg(e) });
  }
});
