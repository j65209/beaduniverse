// 꿀꿀집 마케팅 회사 / 텔레그램 컨펌 (Supabase 엣지 함수 "sns-tg")
// 흐름: 카드뉴스(임시저장) → 단톡방에 미리보기(사진 + 문구 + 버튼) → 승인자(승훈 님)만 버튼 →
//       sns 함수가 인스타·X·스레드에 올림 → sns 가 /notify 로 알려 주면 같은 메시지에 결과(링크·실패 이유)
// 바로 올리기(2026-11-11~ 승훈 님 요청 "컨펌 안 받고 바로 업로드 · 텔레그램은 업로드 완료만"):
//       제작 에이전트가 intake{auto:true}(미리보기 없음) → 링크 모음(ggul-links /agent-set) → /agent-publish →
//       sns 가 올림 → 단톡방에 한 줄(✅ 업로드 완료 / ❌ 업로드 실패). sns_settings.tg_auto_publish 가 'on' 이 아니면 올리지 않고 미리보기(승인)로.
//
// 배포: 맥미니 자체 슈파베이스 — ~/server/office-db/functions/<이름>/index.ts 에 같은 파일을 두고 docker restart supabase-edge-functions · verify_jwt=false (안내 ~/server/office-db/README.md). 옛 클라우드 ckyjkxbqsyjoqpuqwoce 는 백업 보관소라 배포 금지(12-01). (텔레그램이 부르는 주소라서)
// 비밀값(봇 토큰·웹훅 비밀·에이전트 열쇠 해시)은 public.sns_settings(서버 전용)에만. 응답·로그로 내보내지 않는다.
//
//   GET  /sns-tg/status            봇·단톡방 연결 상태 · 바로 올리기 켜짐(auto) (비밀값 없음)
//   POST /sns-tg/setup {token}     봇 토큰 저장 + 웹훅 연결 (등록된 브라우저만 · 토큰은 화면에서 승훈 님이 붙여넣음)
//   POST /sns-tg/link-code         단톡방 연결 코드(15분) — 단톡방에서 /link@봇 코드 를 보낸 사람이 승인자가 된다 (등록된 브라우저만)
//   POST /sns-tg/send {id}         임시저장을 단톡방에 미리보기로 보내기 (등록된 브라우저만)
//   POST /sns-tg/agent-key         카드뉴스 제작 에이전트 열쇠 새로 만들기 — 한 번만 보여 줌 (등록된 브라우저만)
//   POST /sns-tg/intake            제작 에이전트가 카드뉴스를 보내는 곳 (헤더 x-ggul-agent) → 임시저장 + 미리보기 (auto:true 면 미리보기 없이 임시저장만)
//   POST /sns-tg/agent-publish {id} 에이전트 임시저장을 컨펌 없이 바로 올리기 (x-ggul-agent · 시험은 x-ggul-cron + quiet) → 단톡방에 한 줄
//   POST /sns-tg/agent-cancel {id, reason?} 에이전트 임시저장 버리기 (x-ggul-agent 또는 x-ggul-cron) → 미리보기가 있으면 버튼 끄고 '버렸어요'
//   GET  /sns-tg/agent-check       열쇠만 확인 (헤더 x-ggul-agent) → {ok:true} 또는 401 — 큰 본문을 보내기 전에
//   POST /sns-tg/agent-job/claim   맥서버가 긴급 작업 하나 집기 (x-ggul-agent) → {job:{id, kind, instruction, created_at}} 또는 {job:null}
//   POST /sns-tg/agent-job/finish {id, ok, note?, queue_id?} 긴급 작업 끝 → 단톡방의 그 /긴급 메시지에 결과로 답장
//   단톡방 명령(연결된 방의 승인자만): /긴급 <지시> (또는 /urgent · @봇 긴급 …) → ggul_agent_jobs 에 넣고 접수 답장 · /긴급 상태 · /긴급 취소
//   2026-11-12~ 텔레그램 웹훅은 문지기 함수 ggul-tg-gate 를 거쳐 온다 ('긴급' · '긴급 <지시>' 슬래시 없이 → '/긴급 …', 빈 지시 → '(지시 없음)').
//     아래 /setup 을 다시 하면 웹훅이 이 함수로 바로 돌아가니, 그 뒤엔 ggul-tg-gate /install 을 한 번 다시 부른다. (이 줄은 주석만 — 다시 배포할 필요 없음)
//   에이전트 열쇠는 두 개까지 받는다: sns_settings.agent_key_hash(이 PC) · agent_key_hash_2(맥서버) — 둘 다 sha256 hex 만 저장
//   POST /sns-tg/notify {id, event?} sns 함수가 올린 뒤 결과 알림 (헤더 x-ggul-cron = sns_settings.cron_key)
//                                  event 'reel' = 나중에 끝난 릴스 — 바로 올리기 행(tg.auto)은 단톡방에 한 줄, 미리보기 행은 그 메시지를 고친다
//   POST /sns-tg/agent-video       릴스 영상 올리기 (x-ggul-agent, 본문 = MP4 그대로 · 50MB 까지) → {path} — intake 의 video_path 로 넘긴다
//   POST /sns-tg/webhook           텔레그램 (헤더 X-Telegram-Bot-Api-Secret-Token)
// 릴스(2026-11-11 승훈 님 "카드뉴스 여러 장을 릴스 영상으로 … 릴스도 업로드되게"): intake 에 video_path 가 있으면 올릴 곳에 'reels' 를 더한다
//   (platforms 를 안 정했을 때). 인스타가 영상을 처리하는 동안 sns 는 'publishing' + results.reels.pending 으로 답할 수 있다 —
//   다른 곳이 끝났으면 '업로드 완료'로 보고, 릴스는 sns 가 마무리한 뒤 /notify event 'reel' 로 한 줄 더.
// 올리기·예약·다시 시도는 sns 함수(/queue/publish · /queue/retry · /queue)를 cron 열쇠로 불러서 한다 — 검사·게시 코드는 sns 한 곳에만.

import { createClient } from 'npm:@supabase/supabase-js@2';

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const PUBLIC_URL = Deno.env.get('SUPABASE_PUBLIC_URL') || 'https://db.beaduniverse.kr'; // 맥미니 자체 서버: 브라우저 · 외부 서비스(텔레그램 · 인스타 · X)에 주는 주소. SUPABASE_URL 은 안쪽 주소(http://api-gw:8000)
const SNS = `${SUPABASE_URL}/functions/v1/sns`;
const WEBHOOK_URL = `${PUBLIC_URL}/functions/v1/sns-tg/webhook`;
const ORIGINS = new Set(['https://j65209.github.io', 'https://beaduniverse.kr', 'https://www.beaduniverse.kr']);
const BUCKET = 'sns-media';
const DAY_MS = 86_400_000;
const MAX_IMAGES = 10;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_VIDEO_BYTES = 50 * 1024 * 1024; // 릴스 영상 (sns-media 버킷 한도와 같게)
const LINK_TTL_MS = 15 * 60_000;
const JOB_STALE_MS = 90 * 60_000;
const JOB_STATE: Record<string, string> = { pending: '대기 중', running: '맥서버가 만드는 중', done: '끝남', failed: '실패', canceled: '취소됨' };
const NAMES: Record<string, string> = { instagram: '인스타', threads: '스레드', x: 'X', reels: '릴스' };
const QFIELDS = 'id, status, source, platforms, image_paths, video_path, caption, threads_text, x_text, results, tg, scheduled_at, note';
const SETTING_KEYS = ['tg_bot_token', 'tg_bot_username', 'tg_webhook_secret', 'tg_chat_id', 'tg_chat_title', 'tg_approver_id', 'tg_approver_name', 'tg_link_code', 'tg_link_expires', 'tg_auto_publish'];

const sb = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

type Settings = Record<string, string | undefined>;
type Row = {
  id: number; status: string; source: string | null; platforms: string[]; image_paths: string[]; video_path?: string | null; caption: string | null; threads_text: string | null;
  // tg: 미리보기를 보냈으면 {chat_id, card_id, …} · 바로 올리기를 시작했으면 {auto:true, at} (card_id 없음)
  x_text: string | null; results: Record<string, any> | null; tg: { chat_id: string; card_id: number; media_ids?: number[]; auto?: boolean } | null;
  scheduled_at: string | null; note: string | null;
};

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const publicUrl = (path: string) => `${PUBLIC_URL}/storage/v1/object/public/${BUCKET}/${path}`;

function cors(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') ?? '';
  return {
    'Access-Control-Allow-Origin': ORIGINS.has(origin) ? origin : 'https://j65209.github.io',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-ggul-device',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Vary': 'Origin',
  };
}
function reply(req: Request, status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors(req), 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' } });
}
// 오래 걸리는 일(올리기)은 텔레그램에 먼저 답하고 뒤에서 계속한다
function background(p: Promise<unknown>) {
  const safe = p.catch((e) => console.error('sns-tg bg', errMsg(e)));
  if (typeof EdgeRuntime !== 'undefined' && EdgeRuntime?.waitUntil) EdgeRuntime.waitUntil(safe);
}

// ── 설정 · 인증 ───────────────────────────────────────────────────────────

async function getSettings(keys: string[]): Promise<Settings> {
  const { data, error } = await sb.from('sns_settings').select('key, value').in('key', keys);
  if (error) throw error;
  return Object.fromEntries((data ?? []).map((r: any) => [r.key, r.value]));
}
async function setSettings(kv: Record<string, string | null>) {
  const now = new Date().toISOString();
  const up = Object.entries(kv).filter(([, v]) => v !== null).map(([key, value]) => ({ key, value: value as string, updated_at: now }));
  const del = Object.entries(kv).filter(([, v]) => v === null).map(([k]) => k);
  if (up.length) { const { error } = await sb.from('sns_settings').upsert(up, { onConflict: 'key' }); if (error) throw error; }
  if (del.length) { const { error } = await sb.from('sns_settings').delete().in('key', del); if (error) throw error; }
}
function safeEq(a: string, b: string) {
  if (!a || !b || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
async function sha256hex(s: string) {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}
function randomToken(n: number, alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-') {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return [...b].map((x) => alphabet[x % alphabet.length]).join('');
}
// 등록된 브라우저 (sns 함수와 같은 방식 — 헤더 키의 sha256 이 sns_devices 에 approved 로 있어야)
async function approvedDevice(req: Request) {
  const key = req.headers.get('x-ggul-device') ?? '';
  if (key.length < 32 || key.length > 128 || !/^[A-Za-z0-9_-]+$/.test(key)) return false;
  const { data } = await sb.from('sns_devices').select('id, status').eq('key_hash', await sha256hex(key)).maybeSingle();
  if (!data || data.status !== 'approved') return false;
  await sb.from('sns_devices').update({ last_seen_at: new Date().toISOString() }).eq('id', data.id);
  return true;
}
let cronKey: string | null = null;
async function loadCronKey() {
  if (!cronKey) cronKey = (await getSettings(['cron_key'])).cron_key ?? null;
  return cronKey;
}
async function isInternal(req: Request) {
  const key = await loadCronKey();
  return !!key && safeEq(req.headers.get('x-ggul-cron') ?? '', key);
}
async function agentOk(req: Request) { // 열쇠 두 개까지 — agent_key_hash(이 PC) · agent_key_hash_2(맥서버)
  const got = req.headers.get('x-ggul-agent') ?? '';
  if (got.length < 20) return false;
  const s = await getSettings(['agent_key_hash', 'agent_key_hash_2']);
  const h = await sha256hex(got);
  return [s.agent_key_hash, s.agent_key_hash_2].some((x) => !!x && safeEq(h, x));
}
// sns 함수 부르기 — 검사·게시는 그쪽에 (cron 열쇠로 '내부 요청' 표시)
async function callSns(path: string, body: unknown) {
  const res = await fetch(SNS + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-ggul-cron': (await loadCronKey()) ?? '' },
    body: JSON.stringify(body),
  });
  return await res.json().catch(() => ({ ok: false, error: `sns 응답 ${res.status}` }));
}

// ── 텔레그램 ─────────────────────────────────────────────────────────────

async function tg(token: string, method: string, payload: Record<string, unknown>) {
  const res = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const j = await res.json().catch(() => ({}));
  if (!j?.ok) throw new Error(`텔레그램 ${method} 실패 — ${j?.description || res.status}`); // 토큰(주소)은 메시지에 넣지 않는다
  return j.result;
}
const btn = (text: string, data: string) => ({ text, callback_data: data });
const draftKeyboard = (id: number) => [
  [btn('✅ 지금 올리기', `go:${id}`), btn('⏰ 저녁 7시', `at:${id}:19`), btn('⏰ 아침 9시', `at:${id}:9`)],
  [btn('✏️ 수정 요청', `ed:${id}`), btn('🗑 버리기', `no:${id}`)],
];
async function editCard(token: string, chatId: string | number, messageId: number, text: string, keyboard: unknown[][] | null) {
  await tg(token, 'editMessageText', {
    chat_id: chatId, message_id: messageId, text: text.slice(0, 4000),
    link_preview_options: { is_disabled: true },
    ...(keyboard ? { reply_markup: { inline_keyboard: keyboard } } : {}),
  });
}

function xWeightedLength(text: string) { // sns 함수 · 화면과 같은 계산 (한글·이모지 2, 링크 23)
  const s = text.normalize('NFC').replace(/https?:\/\/\S+/gi, 'x'.repeat(23));
  let n = 0;
  for (const ch of s) {
    const c = ch.codePointAt(0)!;
    n += c <= 0x10ff || (c >= 0x2000 && c <= 0x200d) || (c >= 0x2010 && c <= 0x201f) || (c >= 0x2032 && c <= 0x2037) ? 1 : 2;
  }
  return n;
}
function clip(s: string, n: number) { return s.length > n ? s.slice(0, n) + '…' : s; }
function fmtKst(d: Date) {
  return new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(d);
}
// 다음 '한국 시각 hour:00' (5분 안쪽이면 다음 날)
function nextKst(hour: number) {
  const now = Date.now();
  const k = new Date(now + 9 * 3_600_000);
  let t = Date.UTC(k.getUTCFullYear(), k.getUTCMonth(), k.getUTCDate(), hour, 0) - 9 * 3_600_000;
  if (t < now + 5 * 60_000) t += DAY_MS;
  return new Date(t);
}

function cardText(row: Row) {
  const plats = row.platforms ?? [];
  const n = (row.image_paths ?? []).length;
  const out = [`📝 카드뉴스 #${row.id} · ${plats.map((p) => NAMES[p] ?? p).join('·')} · 사진 ${n}장${plats.includes('x') && n > 4 ? ' (X 는 앞 4장)' : ''}${plats.includes('reels') && row.video_path ? ' + 🎬 릴스 영상' : ''}`];
  if (plats.includes('instagram') && row.caption) out.push('', '— 인스타 —', clip(row.caption, 1500));
  if (plats.includes('threads') && row.threads_text && row.threads_text !== (row.caption ?? '').slice(0, 500)) out.push('', '— 스레드 —', clip(row.threads_text, 500));
  if (plats.includes('x') && row.x_text) out.push('', `— X (${xWeightedLength(row.x_text)}/280) —`, row.x_text);
  return out.join('\n');
}
function resultLines(row: Row) {
  const r = row.results ?? {};
  return (row.platforms ?? []).map((p) => (r[p]?.ok ? `✓ ${NAMES[p] ?? p}${r[p].permalink ? ' ' + r[p].permalink : ''}`
    : r[p]?.pending ? `⏳ ${NAMES[p] ?? p}: 인스타가 영상 처리 중 — 끝나면 여기 고쳐 드려요`
    : `✕ ${NAMES[p] ?? p}: ${r[p]?.error ?? '결과 없음'}`)).join('\n');
}
const stateText = (row: Row) => ({ draft: '아직 임시저장이에요.', scheduled: '이미 예약됐어요.', publishing: '지금 올리는 중이에요.', published: '이미 올라갔어요.', partial: '일부만 올라갔어요.', failed: '올리지 못한 상태예요.', canceled: '버린 카드뉴스예요.' } as Record<string, string>)[row.status] ?? row.status;

async function loadRow(id: number): Promise<Row | null> {
  if (!Number.isFinite(id) || id <= 0) return null;
  const { data, error } = await sb.from('sns_queue').select(QFIELDS).eq('id', id).maybeSingle();
  if (error) throw error;
  return data as Row | null;
}

// 단톡방에 미리보기 — 사진 묶음(버튼을 못 단다) + 문구·버튼 메시지
async function sendPreview(row: Row, s: Settings) {
  const token = s.tg_bot_token!, chatId = s.tg_chat_id!;
  const urls = (row.image_paths ?? []).slice(0, MAX_IMAGES).map(publicUrl);
  const mediaIds: number[] = [];
  if (urls.length >= 2) {
    const res = await tg(token, 'sendMediaGroup', { chat_id: chatId, media: urls.map((u, i) => ({ type: 'photo', media: u, ...(i === 0 ? { caption: `카드뉴스 #${row.id}` } : {}) })) });
    for (const m of res ?? []) mediaIds.push(m.message_id);
  } else if (urls.length === 1) {
    const m = await tg(token, 'sendPhoto', { chat_id: chatId, photo: urls[0], caption: `카드뉴스 #${row.id}` });
    mediaIds.push(m.message_id);
  }
  if ((row.platforms ?? []).includes('reels') && row.video_path) { // 릴스 영상도 같이 (못 보내도 미리보기는 계속)
    try {
      const v = await tg(token, 'sendVideo', { chat_id: chatId, video: publicUrl(row.video_path), caption: `릴스 #${row.id}`, supports_streaming: true });
      mediaIds.push(v.message_id);
    } catch (e) { console.error('preview video', errMsg(e)); }
  }
  const who = s.tg_approver_name ? `${s.tg_approver_name} 님` : '승인자';
  const card = await tg(token, 'sendMessage', {
    chat_id: chatId,
    text: (cardText(row) + `\n\n버튼은 ${who}만 누를 수 있어요.`).slice(0, 4000),
    link_preview_options: { is_disabled: true },
    reply_markup: { inline_keyboard: draftKeyboard(row.id) },
  });
  const { error } = await sb.from('sns_queue').update({ tg: { chat_id: String(chatId), card_id: card.message_id, media_ids: mediaIds, sent_at: new Date().toISOString() } }).eq('id', row.id);
  if (error) throw error;
}

// ── 화면에서 부르는 곳 ─────────────────────────────────────────────────────

async function status(req: Request) {
  const s = await getSettings(['tg_bot_username', 'tg_chat_id', 'tg_chat_title', 'tg_approver_name', 'agent_key_hash', 'agent_key_hash_2', 'tg_auto_publish']);
  return reply(req, 200, { ok: true, bot: s.tg_bot_username ?? null, linked: !!s.tg_chat_id, chat_title: s.tg_chat_title ?? null, approver: s.tg_approver_name ?? null, agent_key: !!s.agent_key_hash, mac_key: !!s.agent_key_hash_2, auto: s.tg_auto_publish === 'on' });
}

async function setup(req: Request) {
  if (!(await approvedDevice(req))) return reply(req, 403, { ok: false, error: '등록된 브라우저에서만 할 수 있어요.' });
  const body = await req.json().catch(() => ({}));
  const token = String(body?.token ?? '').trim();
  if (!/^\d{5,15}:[A-Za-z0-9_-]{30,60}$/.test(token)) {
    return reply(req, 400, { ok: false, error: "봇 토큰 모양이 아니에요. BotFather 가 준 '숫자:긴 글자' 값을 그대로 붙여넣어 주세요." });
  }
  let me: any;
  try { me = await tg(token, 'getMe', {}); } catch (e) { return reply(req, 400, { ok: false, error: `텔레그램이 이 토큰을 받지 않았어요 — ${errMsg(e)}` }); }
  const before = await getSettings(['tg_bot_username']);
  const secret = randomToken(48);
  try {
    await tg(token, 'setWebhook', { url: WEBHOOK_URL, secret_token: secret, allowed_updates: ['message', 'callback_query', 'my_chat_member'], drop_pending_updates: true });
  } catch (e) { return reply(req, 400, { ok: false, error: `웹훅을 연결하지 못했어요 — ${errMsg(e)}` }); }
  const kv: Record<string, string | null> = { tg_bot_token: token, tg_bot_username: String(me.username ?? ''), tg_webhook_secret: secret };
  if (before.tg_bot_username && before.tg_bot_username !== me.username) { // 다른 봇이면 단톡방 연결은 새로
    Object.assign(kv, { tg_chat_id: null, tg_chat_title: null, tg_approver_id: null, tg_approver_name: null });
  }
  await setSettings(kv);
  return reply(req, 200, { ok: true, bot: me.username });
}

async function linkCode(req: Request) {
  if (!(await approvedDevice(req))) return reply(req, 403, { ok: false, error: '등록된 브라우저에서만 할 수 있어요.' });
  const s = await getSettings(['tg_bot_username']);
  if (!s.tg_bot_username) return reply(req, 400, { ok: false, error: '먼저 봇 토큰을 저장해 주세요.' });
  const code = randomToken(6, 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789');
  await setSettings({ tg_link_code: code, tg_link_expires: new Date(Date.now() + LINK_TTL_MS).toISOString() });
  return reply(req, 200, { ok: true, code, bot: s.tg_bot_username, command: `/link@${s.tg_bot_username} ${code}` });
}

async function send(req: Request) {
  if (!(await approvedDevice(req))) return reply(req, 403, { ok: false, error: '등록된 브라우저에서만 할 수 있어요.' });
  const body = await req.json().catch(() => ({}));
  const s = await getSettings(SETTING_KEYS);
  if (!s.tg_bot_token || !s.tg_chat_id) return reply(req, 400, { ok: false, error: '텔레그램 봇과 단톡방부터 연결해 주세요.' });
  const row = await loadRow(Number(body?.id));
  if (!row) return reply(req, 404, { ok: false, error: '없는 카드뉴스예요.' });
  if (row.status !== 'draft') return reply(req, 409, { ok: false, error: '임시저장 상태인 것만 보낼 수 있어요.' });
  if (row.tg?.card_id) { // 예전에 보낸 미리보기의 버튼은 끈다
    await editCard(s.tg_bot_token, row.tg.chat_id, row.tg.card_id, cardText(row) + '\n\n↪ 고친 내용으로 새 미리보기를 보냈어요 (이 메시지 버튼은 꺼짐).', null).catch(() => {});
  }
  try { await sendPreview(row, s); } catch (e) { return reply(req, 502, { ok: false, error: errMsg(e) }); }
  return reply(req, 200, { ok: true });
}

async function agentKey(req: Request) {
  if (!(await approvedDevice(req))) return reply(req, 403, { ok: false, error: '등록된 브라우저에서만 할 수 있어요.' });
  const key = 'ggul_' + randomToken(40);
  await setSettings({ agent_key_hash: await sha256hex(key) });
  return reply(req, 200, { ok: true, key, intake_url: `${PUBLIC_URL}/functions/v1/sns-tg/intake` });
}

// ── 제작 에이전트가 보내는 곳 ───────────────────────────────────────────────
// 본문: { images: ['https://… .jpg' 또는 base64 JPEG], caption, threads_text?, x_text?, platforms?, auto? }
// → 사진을 sns-media 에 올리고 sns 의 /queue(draft) 로 임시저장(검사·X 길이 맞추기는 sns 가) → 단톡방 미리보기
//   auto:true 면 미리보기 없이 임시저장만 — 링크 모음을 올린 뒤 /agent-publish 로 올린다

async function loadImage(src: unknown): Promise<Uint8Array> {
  const s = String(src ?? '');
  let bytes: Uint8Array;
  if (/^https:\/\//i.test(s)) {
    const res = await fetch(s);
    if (!res.ok) throw new Error(`사진을 받지 못했어요 (${res.status})`);
    bytes = new Uint8Array(await res.arrayBuffer());
  } else {
    const b64 = s.replace(/^data:image\/\w+;base64,/, '').replace(/\s/g, '');
    const bin = atob(b64);
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  }
  if (bytes.length < 1024 || bytes.length > MAX_IMAGE_BYTES) throw new Error('사진 크기가 이상해요 (1KB~8MB).');
  if (!(bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff)) throw new Error('JPG 사진만 받아요.');
  return bytes;
}

// 릴스 영상 올리기 — 본문 = MP4 그대로 (base64 로 부풀리지 않게 intake 와 따로). 받은 path 를 intake 의 video_path 로
const isVideoPath = (p: string) => /^posts\/\d{4}-\d{2}\/[0-9a-f-]{36}\.mp4$/.test(p);
async function agentVideo(req: Request) {
  if (!(await agentOk(req))) {
    await req.arrayBuffer().catch(() => {});
    return reply(req, 401, { ok: false, error: '에이전트 열쇠가 맞지 않아요.' });
  }
  const bytes = new Uint8Array(await req.arrayBuffer());
  if (bytes.length < 10 * 1024 || bytes.length > MAX_VIDEO_BYTES) return reply(req, 400, { ok: false, error: '영상 크기가 이상해요 (10KB~50MB).' });
  const isMp4 = String.fromCharCode(bytes[4], bytes[5], bytes[6], bytes[7]) === 'ftyp';
  if (!isMp4) return reply(req, 415, { ok: false, error: 'MP4 영상만 받아요.' });
  const path = `posts/${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.mp4`;
  const { error } = await sb.storage.from(BUCKET).upload(path, bytes, { contentType: 'video/mp4', upsert: false });
  if (error) return reply(req, 400, { ok: false, error: `영상을 저장하지 못했어요 — ${errMsg(error)}` });
  return reply(req, 200, { ok: true, path, url: publicUrl(path), bytes: bytes.length });
}

// 열쇠만 확인 — 제작 에이전트가 큰 본문을 보내기 전에 부른다
async function agentCheck(req: Request) {
  await req.arrayBuffer().catch(() => {});
  return (await agentOk(req)) ? reply(req, 200, { ok: true }) : reply(req, 401, { ok: false, error: '에이전트 열쇠가 맞지 않아요.' });
}

async function intake(req: Request) {
  if (!(await agentOk(req))) {
    await req.arrayBuffer().catch(() => {}); // 큰 본문(사진 base64)을 다 받은 뒤 답해야 연결이 안 끊긴다(안 비우면 503)
    return reply(req, 401, { ok: false, error: '에이전트 열쇠가 맞지 않아요.' });
  }
  const body = await req.json().catch(() => ({}));
  const images = Array.isArray(body?.images) ? body.images : [];
  if (images.length > MAX_IMAGES) return reply(req, 400, { ok: false, error: `사진은 ${MAX_IMAGES}장까지예요.` });
  const paths: string[] = [];
  try {
    for (const img of images) {
      const bytes = await loadImage(img);
      const path = `posts/${new Date().toISOString().slice(0, 7)}/${crypto.randomUUID()}.jpg`;
      const { error } = await sb.storage.from(BUCKET).upload(path, bytes, { contentType: 'image/jpeg', upsert: false });
      if (error) throw error;
      paths.push(path);
    }
  } catch (e) { return reply(req, 400, { ok: false, error: errMsg(e) }); }
  // 릴스 영상 — 먼저 /agent-video 로 올린 path. 저장소에 정말 있는지 확인한다
  const videoPath = body?.video_path ? String(body.video_path) : '';
  if (videoPath) {
    if (!isVideoPath(videoPath)) return reply(req, 400, { ok: false, error: '영상 경로가 이상해요 (/agent-video 가 준 path 를 그대로).' });
    const head = await fetch(publicUrl(videoPath), { method: 'HEAD' }).catch(() => null);
    if (!head?.ok) return reply(req, 400, { ok: false, error: '올린 영상을 찾지 못했어요 — /agent-video 로 다시 올려 주세요.' });
  }
  let platforms: string[] = Array.isArray(body?.platforms) ? body.platforms.map(String) : [];
  if (!platforms.length) { // 안 정하면 연결된 곳 전부 (+ 영상이 있으면 인스타 계정으로 릴스)
    const { data } = await sb.from('sns_accounts').select('platform, platform_user_id').not('access_token', 'is', null);
    platforms = [...new Set((data ?? []).filter((a: any) => !String(a.platform_user_id ?? '').startsWith('pending:')).map((a: any) => String(a.platform)))];
    if (videoPath && platforms.includes('instagram')) platforms.push('reels');
  }
  // 스레드도 같이 (2026-12-04 사장님 "자동 업로드 같이 인스타랑") — 릴스를 올릴 때 스레드 계정이 연결돼 있으면 카드 사진 묶음으로 같이 올린다.
  // 연결 전(pending · 토큰 없음)이면 그냥 릴스만. 스레드는 해시태그가 1개만 먹어서 문구의 해시태그는 빼고 보낸다.
  let threadsText = body?.threads_text ? String(body.threads_text) : '';
  if (platforms.includes('reels') && !platforms.includes('threads') && paths.length) {
    const { data: th } = await sb.from('sns_accounts').select('platform_user_id').eq('platform', 'threads').not('access_token', 'is', null).limit(1);
    if (th?.length && !String(th[0].platform_user_id ?? '').startsWith('pending:')) {
      platforms.push('threads');
      if (!threadsText) threadsText = String(body?.caption ?? '').replace(/#[^\s#]+/g, '').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    }
  }
  const j = await callSns('/queue', {
    draft: true, source: 'agent', platforms, image_paths: paths, ...(videoPath ? { video_path: videoPath } : {}),
    caption: body?.caption ?? '', ...(threadsText ? { threads_text: threadsText } : {}), ...(body?.x_text ? { x_text: body.x_text } : {}),
  });
  if (!j?.ok) return reply(req, 400, { ok: false, error: j?.error || '임시저장하지 못했어요.' });
  if (body?.auto === true) return reply(req, 200, { ok: true, id: j.id, telegram: false, auto: true });
  const s = await getSettings(SETTING_KEYS);
  let telegram = false;
  if (s.tg_bot_token && s.tg_chat_id) {
    const row = await loadRow(Number(j.id));
    if (row) { try { await sendPreview(row, s); telegram = true; } catch (e) { console.error('intake preview', errMsg(e)); } }
  }
  return reply(req, 200, { ok: true, id: j.id, telegram });
}

// ── 바로 올리기 (컨펌 없음) ─────────────────────────────────────────────────
// 제작 에이전트가 링크 모음(ggul-links /agent-set)을 먼저 올린 뒤 부른다 — 게시물이 '올리는 중'이 되는 순간 사이트에 공개된다.
// 응답: 전부·일부 올라감 {ok:true, id, status, results, telegram, line} · 못 올림 {ok:false, error, …} (못 올리면 임시저장으로 남긴다)
// 같은 id 를 두 번 받아도 한 번만 올린다(tg 칸에 먼저 표시한 쪽만). 응답은 다 올라간 뒤(보통 1분) — 연결이 끊겨도 뒤에서 끝까지 한다.

const AUTO_NOTE = '바로 올리기 (컨펌 없음)';
const firstPart = (e: unknown) => clip(String(e ?? '').split(' — ')[0].trim() || '알 수 없는 오류', 70);

async function agentCaller(req: Request) {
  if (await isInternal(req)) return 'internal';
  return (await agentOk(req)) ? 'agent' : null;
}
async function cardTitle(row: Row) {
  const { data } = await sb.from('ggul_sets').select('title').eq('queue_id', row.id).maybeSingle();
  const first = String(row.caption || row.x_text || '').split('\n')[0].trim();
  return { title: clip(String(data?.title ?? '').trim() || first || `카드뉴스 #${row.id}`, 40), site: !!data };
}
function resultSummary(plats: string[], res: Record<string, any>) {
  return Object.fromEntries(plats.map((p) => [p, res[p]?.ok ? { ok: true, permalink: res[p].permalink ?? null }
    : res[p]?.pending ? { ok: false, pending: true } : { ok: false, error: String(res[p]?.error ?? '결과 없음') }]));
}
// 릴스만 인스타가 처리 중이고 나머지는 결과가 나왔는지 (sns 가 'publishing' 으로 답한 경우)
const reelWaiting = (plats: string[], res: Record<string, any>) =>
  !!res?.reels?.pending && plats.filter((p) => p !== 'reels').every((p) => res[p]?.ok || res[p]?.error);
function doneLine(plats: string[], res: Record<string, any>, title: string) {
  const wait = plats.filter((p) => !res[p]?.ok && res[p]?.pending);
  const bad = plats.filter((p) => !res[p]?.ok && !res[p]?.pending);
  const why = bad.map((p) => {
    const n = NAMES[p] ?? p, e = firstPart(res[p]?.error ?? '결과 없음');
    return e.startsWith(n) ? e : `${n} ${e}`;
  }).join(' · ');
  const later = wait.length ? ` · 🎬 ${wait.map((p) => NAMES[p] ?? p).join('·')}는 처리 중 — 끝나면 알려 드려요` : '';
  if (bad.length === plats.length) return `❌ 업로드 실패 · ${title} — ${why}`;
  if (bad.length + wait.length === plats.length) return `⏳ 업로드 중 · ${title}${later}${bad.length ? ` (못 올림: ${why})` : ''}`;
  return `✅ 업로드 완료 · ${title}${bad.length ? ` (못 올림: ${why})` : ''}${later}`;
}

async function autoPublish(row: Row, s: Settings, quiet: boolean): Promise<Record<string, unknown>> {
  const t0 = Date.now();
  const plats = row.platforms ?? [];
  let title = `카드뉴스 #${row.id}`, site = false;
  try { ({ title, site } = await cardTitle(row)); } catch { /* 제목은 기본값 */ }
  let out: Record<string, unknown>;
  let line: string | null = null;
  try {
    let j: any;
    try { j = await callSns('/queue/publish', { id: row.id, now: true }); } catch (e) { j = { ok: false, error: errMsg(e) }; }
    let status = String(j?.status ?? ''), res: Record<string, any> = j?.results ?? {};
    if (!j?.ok || status === 'skipped') { // 시작부터 막혔거나 응답만 못 받음(예약 처리가 먼저 집어 갔거나 늦음) — 지금 상태로 판단
      let cur = await loadRow(row.id);
      while (cur && (cur.status === 'publishing' || cur.status === 'scheduled') && !reelWaiting(plats, cur.results ?? {}) && Date.now() - t0 < 110_000) {
        await new Promise((r) => setTimeout(r, 5000)); // 끝날 때까지 조금 기다린다 (함수 시간 안에서)
        cur = await loadRow(row.id);
      }
      status = cur?.status ?? 'draft';
      res = cur?.results ?? {};
    }
    const now = new Date().toISOString();
    const reelWait = status === 'publishing' && reelWaiting(plats, res); // 다른 곳은 끝났고 릴스만 처리 중 → sns 가 마무리하며 /notify event 'reel'
    if (status === 'published' || status === 'partial' || reelWait) {
      line = doneLine(plats, res, title);
      out = { ok: true, id: row.id, status, results: resultSummary(plats, res), ...(reelWait ? { reel_pending: true } : {}) };
    } else if (status === 'failed') { // 전부 못 올림 → 임시저장으로 되돌려 다시 부를 수 있게
      line = doneLine(plats, res, title);
      await sb.from('sns_queue').update({ status: 'draft', tg: null, note: `바로 올리기 실패 — ${clip(line, 180)}`, updated_at: now }).eq('id', row.id).eq('status', 'failed');
      out = { ok: false, id: row.id, status: 'draft', results: resultSummary(plats, res), error: line };
    } else if (status === 'draft') { // sns 가 시작 전에 막음(검사 등) → 표시를 지워 다시 부를 수 있게
      const why = firstPart(j?.error ?? '알 수 없는 오류');
      line = `❌ 업로드 실패 · ${title} — ${why}`;
      await sb.from('sns_queue').update({ tg: null, note: `바로 올리기 실패 — ${why}`, updated_at: now }).eq('id', row.id).eq('status', 'draft');
      out = { ok: false, id: row.id, status: 'draft', error: j?.error ?? why };
    } else if (status === 'publishing' || status === 'scheduled') { // 응답이 늦음 — 올리기는 계속되는 중
      line = `⏳ 아직 올리는 중 · ${title} — 결과는 오피스 꿀꿀집 화면에서 확인해 주세요`;
      out = { ok: false, id: row.id, status, pending: true, error: '올리는 중인데 응답이 늦어요. 다시 부르지 말고 오피스 화면에서 결과를 확인해 주세요.' };
    } else {
      out = { ok: false, id: row.id, status, error: stateText({ ...row, status }) };
    }
  } catch (e) {
    console.error('auto publish', row.id, errMsg(e));
    out = { ok: false, id: row.id, error: errMsg(e) };
  }
  let telegram = false;
  if (line && !quiet && s.tg_bot_token && s.tg_chat_id) {
    try {
      await tg(s.tg_bot_token, 'sendMessage', { chat_id: s.tg_chat_id, text: line.slice(0, 1000), link_preview_options: { is_disabled: true } });
      telegram = true;
    } catch (e) { console.error('auto publish notice', errMsg(e)); }
  }
  return { ...out, telegram, line, site };
}

async function agentPublish(req: Request) {
  const who = await agentCaller(req);
  if (!who) {
    await req.arrayBuffer().catch(() => {});
    return reply(req, 401, { ok: false, error: '에이전트 열쇠가 맞지 않아요.' });
  }
  const body = await req.json().catch(() => ({}));
  const quiet = who === 'internal' && body?.quiet === true; // 시험용 — 단톡방에 안 보내고 보낼 문장만 돌려준다
  const row = await loadRow(Number(body?.id));
  if (!row || row.source !== 'agent') return reply(req, 404, { ok: false, error: '제작 에이전트가 만든 카드뉴스가 아니에요.' });
  if (row.status !== 'draft') return reply(req, 409, { ok: false, id: row.id, status: row.status, error: stateText(row) });
  const s = await getSettings(SETTING_KEYS);
  if (s.tg_auto_publish !== 'on') { // 승인 모드 — 올리지 않고 미리보기로
    let telegram = !!row.tg?.card_id;
    if (!telegram && s.tg_bot_token && s.tg_chat_id) {
      try { await sendPreview(row, s); telegram = true; } catch (e) { console.error('agent-publish preview', errMsg(e)); }
    }
    return reply(req, 200, {
      ok: false, id: row.id, status: 'draft', mode: 'confirm', telegram,
      error: telegram ? '지금은 승인 모드라 단톡방 미리보기로 보냈어요 (승인하면 올라가요).' : '지금은 승인 모드인데 단톡방에 미리보기를 보내지 못했어요.',
    });
  }
  const now = new Date().toISOString();
  const { data: claimed, error } = await sb.from('sns_queue')
    .update({ tg: { auto: true, at: now }, note: AUTO_NOTE, updated_at: now })
    .eq('id', row.id).eq('status', 'draft').is('tg', null)
    .select('id').maybeSingle();
  if (error) throw error;
  if (!claimed) {
    return reply(req, 409, {
      ok: false, id: row.id, status: row.status,
      error: row.tg?.card_id ? '텔레그램 미리보기로 보낸 카드뉴스예요 — 단톡방 버튼으로 올려 주세요.' : '이미 올리기를 시작한 카드뉴스예요.',
    });
  }
  const job = autoPublish(row, s, quiet);
  background(job);
  return reply(req, 200, { ...(await job), mode: 'auto' });
}

async function agentCancel(req: Request) {
  if (!(await agentCaller(req))) {
    await req.arrayBuffer().catch(() => {});
    return reply(req, 401, { ok: false, error: '에이전트 열쇠가 맞지 않아요.' });
  }
  const body = await req.json().catch(() => ({}));
  const row = await loadRow(Number(body?.id));
  if (!row || row.source !== 'agent') return reply(req, 404, { ok: false, error: '제작 에이전트가 만든 카드뉴스가 아니에요.' });
  const why = clip(String(body?.reason ?? '').trim(), 80);
  const { data } = await sb.from('sns_queue')
    .update({ status: 'canceled', note: why ? `버림 — ${why}` : '제작 에이전트가 버림', updated_at: new Date().toISOString() })
    .eq('id', row.id).eq('status', 'draft').select('id').maybeSingle();
  if (!data) return reply(req, 409, { ok: false, id: row.id, status: row.status, error: stateText(row) });
  let telegram = false;
  if (row.tg?.card_id) {
    const s = await getSettings(['tg_bot_token']);
    if (s.tg_bot_token) {
      try {
        await editCard(s.tg_bot_token, row.tg.chat_id, row.tg.card_id, `${cardText(row)}\n\n🗑 버렸어요${why ? ` — ${why}` : ''}.`, null);
        telegram = true;
      } catch (e) { console.error('agent-cancel card', errMsg(e)); }
    }
  }
  return reply(req, 200, { ok: true, id: row.id, status: 'canceled', telegram });
}

// ── 긴급 작업 (단톡방 /긴급 → 맥서버가 claim → 카드뉴스 만들어 바로 올리기 → finish) ─────────────

type Job = { id: number; chat_id?: string | null; message_id?: number | null };

// 단톡방의 그 /긴급 메시지에 답장 (없으면 연결된 방에)
async function jobSay(job: Job, text: string) {
  const s = await getSettings(['tg_bot_token', 'tg_chat_id']);
  const chat = job.chat_id || s.tg_chat_id;
  if (!s.tg_bot_token || !chat) return false;
  try {
    await tg(s.tg_bot_token, 'sendMessage', {
      chat_id: chat, text: text.slice(0, 1000), link_preview_options: { is_disabled: true },
      ...(job.message_id ? { reply_parameters: { message_id: job.message_id, allow_sending_without_reply: true } } : {}),
    });
    return true;
  } catch (e) { console.error('job notice', job.id, errMsg(e)); return false; }
}

async function jobClaim(req: Request) {
  if (!(await agentCaller(req))) {
    await req.arrayBuffer().catch(() => {});
    return reply(req, 401, { ok: false, error: '에이전트 열쇠가 맞지 않아요.' });
  }
  await req.arrayBuffer().catch(() => {});
  const now = new Date().toISOString();
  const { data: dead } = await sb.from('ggul_agent_jobs')
    .update({ status: 'failed', finished_at: now, note: '90분 넘게 끝나지 않아 실패로 처리했어요' })
    .eq('status', 'running').lt('claimed_at', new Date(Date.now() - JOB_STALE_MS).toISOString())
    .select('id, chat_id, message_id');
  for (const d of (dead ?? []) as Job[]) await jobSay(d, `❌ 긴급 #${d.id} 실패 — 90분 넘게 끝나지 않아 멈춘 것으로 처리했어요. 다시 하려면 /긴급 지시를 새로 보내 주세요.`);
  const { data: running } = await sb.from('ggul_agent_jobs').select('id').eq('status', 'running').limit(1);
  if (running?.length) return reply(req, 200, { ok: true, job: null, running: running[0].id });
  const { data: next } = await sb.from('ggul_agent_jobs').select('id').eq('status', 'pending').order('created_at').limit(1);
  if (!next?.length) return reply(req, 200, { ok: true, job: null });
  const { data: job, error } = await sb.from('ggul_agent_jobs')
    .update({ status: 'running', claimed_at: now })
    .eq('id', next[0].id).eq('status', 'pending')
    .select('id, kind, instruction, created_at, requested_by').maybeSingle();
  if (error) throw error;
  return reply(req, 200, { ok: true, job: job ?? null });
}

async function jobFinish(req: Request) {
  const who = await agentCaller(req);
  if (!who) {
    await req.arrayBuffer().catch(() => {});
    return reply(req, 401, { ok: false, error: '에이전트 열쇠가 맞지 않아요.' });
  }
  const body = await req.json().catch(() => ({}));
  const quiet = who === 'internal' && body?.quiet === true; // 시험용 — 단톡방에 안 보내고 보낼 문장만 돌려준다
  const ok = body?.ok === true;
  const note = String(body?.note ?? '').trim().slice(0, 500);
  const qid = Number(body?.queue_id);
  const q = Number.isInteger(qid) && qid > 0 ? await loadRow(qid) : null;
  const { data: job, error } = await sb.from('ggul_agent_jobs')
    .update({ status: ok ? 'done' : 'failed', finished_at: new Date().toISOString(), note: note || null, queue_id: q?.id ?? null })
    .eq('id', Number(body?.id)).eq('status', 'running')
    .select('id, chat_id, message_id').maybeSingle();
  if (error) throw error;
  if (!job) return reply(req, 409, { ok: false, error: '진행 중인 긴급 작업이 아니에요 (이미 끝났거나 90분이 지나 실패로 처리됐어요).' });
  const r = q?.results ?? {};
  const links = (q?.platforms ?? []).filter((p) => r[p]?.ok && r[p]?.permalink).map((p) => `${NAMES[p] ?? p} ${r[p].permalink}`);
  const text = ok
    ? [`✅ 긴급 #${job.id} 끝났어요`, ...links, note].filter(Boolean).join('\n')
    : `❌ 긴급 #${job.id} 못 했어요 — ${note || '이유를 받지 못했어요'}`;
  const telegram = quiet ? false : await jobSay(job as Job, text);
  return reply(req, 200, { ok: true, id: job.id, status: ok ? 'done' : 'failed', telegram, ...(quiet ? { text } : {}) });
}

// '/긴급 지시' · '/긴급@봇 지시' · '/urgent 지시' · '@봇 긴급 지시' → 지시(빈 글자일 수 있음), 긴급 명령이 아니면 null
function parseUrgent(text: string, bot: string): string | null {
  const m = /^\/(?:긴급|urgent)(?:@(\w+))?([\s\S]*)$/i.exec(text);
  if (m) return m[1] && m[1].toLowerCase() !== bot.toLowerCase() ? null : m[2].trim();
  const at = /^@(\w+)\s+긴급([\s\S]*)$/i.exec(text);
  if (at && bot && at[1].toLowerCase() === bot.toLowerCase()) return at[2].trim();
  return null;
}

async function onUrgent(s: Settings, msg: any, instruction: string) {
  const say = (text: string) => tg(s.tg_bot_token!, 'sendMessage', {
    chat_id: msg.chat.id, text, link_preview_options: { is_disabled: true },
    reply_parameters: { message_id: msg.message_id, allow_sending_without_reply: true },
  });
  const active = async () => {
    const { data } = await sb.from('ggul_agent_jobs').select('id, status, instruction').in('status', ['pending', 'running']).order('id').limit(1);
    return (data?.[0] ?? null) as { id: number; status: string; instruction: string } | null;
  };
  if (!instruction) {
    await say('사용법: /긴급 지시 — 맥서버가 긴급 카드뉴스를 만들어 바로 올려요.\n예) /긴급 지금 무신사 블프 특가 3개만 빨리 올려줘\n· /긴급 상태 — 지금 진행 상황\n· /긴급 취소 — 대기 중인 긴급 취소');
    return;
  }
  if (instruction === '상태') {
    const a = await active();
    await say(a ? `🚨 긴급 #${a.id} · ${JOB_STATE[a.status] ?? a.status} — ${clip(a.instruction, 60)}` : '지금 대기·진행 중인 긴급 작업이 없어요.');
    return;
  }
  if (instruction === '취소') {
    const { data } = await sb.from('ggul_agent_jobs')
      .update({ status: 'canceled', finished_at: new Date().toISOString(), note: '단톡방에서 취소' })
      .eq('status', 'pending').select('id');
    if (data?.length) { await say(`🗑 긴급 #${data.map((d: any) => d.id).join(', #')} 취소했어요.`); return; }
    const a = await active();
    await say(a ? `맥서버가 이미 만들고 있어서 취소할 수 없어요 (긴급 #${a.id}).` : '취소할 긴급 작업이 없어요.');
    return;
  }
  const name = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ') || msg.from?.username || String(msg.from?.id);
  const { data, error } = await sb.from('ggul_agent_jobs')
    .insert({ kind: 'urgent', instruction: instruction.slice(0, 1000), requested_by: String(name).slice(0, 80), chat_id: String(msg.chat.id), message_id: msg.message_id })
    .select('id').single();
  if (error) {
    if ((error as any).code !== '23505') throw error;
    const a = await active(); // 대기·진행 중은 하나만
    await say(`이미 진행 중인 긴급이 있어요 — #${a?.id ?? '?'} (${JOB_STATE[a?.status ?? 'pending']}). 끝나면 다시 보내 주세요. 진행 상황: /긴급 상태`);
    return;
  }
  await say(`🚨 긴급 접수 #${data.id} — 맥서버가 1~2분 안에 시작해요. 끝나면 여기로 알려 드릴게요.`);
}

// ── sns 함수가 올린 뒤 알려 주는 곳 ─────────────────────────────────────────

async function notify(req: Request) {
  if (!(await isInternal(req))) return reply(req, 403, { ok: false });
  const body = await req.json().catch(() => ({}));
  const row = await loadRow(Number(body?.id));
  const s = await getSettings(['tg_bot_token', 'tg_chat_id']);
  // 바로 올리기 행의 릴스가 나중에 끝남 → 단톡방에 한 줄 ('업로드 완료' 줄은 이미 보냈으니)
  if (body?.event === 'reel' && row?.tg?.auto && !row.tg.card_id) {
    if (!s.tg_bot_token || !s.tg_chat_id) return reply(req, 200, { ok: true, skipped: true });
    let title = `카드뉴스 #${row.id}`;
    try { ({ title } = await cardTitle(row)); } catch { /* 기본 제목 */ }
    const r = row.results?.reels;
    const line = r?.ok ? `🎬 릴스도 업로드 완료 · ${title}` : `❌ 릴스 업로드 실패 · ${title} — ${firstPart(r?.error ?? '결과 없음')}`;
    await tg(s.tg_bot_token, 'sendMessage', { chat_id: s.tg_chat_id, text: line, link_preview_options: { is_disabled: true } });
    return reply(req, 200, { ok: true, line });
  }
  if (!row?.tg?.card_id || !s.tg_bot_token) return reply(req, 200, { ok: true, skipped: true });
  const head = row.status === 'published' ? '✅ 올라갔어요' : row.status === 'partial' ? '⚠ 일부만 올라갔어요'
    : row.status === 'publishing' ? '⏳ 릴스만 처리 중이에요' : '✕ 못 올렸어요';
  const kb = row.status === 'published' || row.status === 'publishing' ? null : [[btn('🔁 못 올라간 곳 다시 올리기', `rt:${row.id}`)]];
  await editCard(s.tg_bot_token, row.tg.chat_id, row.tg.card_id, `${cardText(row)}\n\n${head}\n${resultLines(row)}`, kb);
  return reply(req, 200, { ok: true });
}

// ── 텔레그램 웹훅 ─────────────────────────────────────────────────────────

async function onMessage(s: Settings, msg: any) {
  const token = s.tg_bot_token!;
  if (msg?.migrate_to_chat_id && String(msg.chat?.id) === s.tg_chat_id) { // 일반 그룹 → 슈퍼그룹이 되면 방 번호가 바뀐다
    await setSettings({ tg_chat_id: String(msg.migrate_to_chat_id) });
    return;
  }
  const text = String(msg?.text ?? '').trim();
  const m = /^\/link(?:@(\w+))?\s+([A-Za-z0-9]{6})\b/.exec(text);
  if (m) {
    if (m[1] && m[1].toLowerCase() !== String(s.tg_bot_username ?? '').toLowerCase()) return; // 다른 봇에게 한 말
    const ok = !!s.tg_link_code && m[2].toUpperCase() === s.tg_link_code && Date.now() < Date.parse(s.tg_link_expires ?? '');
    if (!ok) {
      await tg(token, 'sendMessage', { chat_id: msg.chat.id, text: '연결 코드가 맞지 않거나 15분이 지났어요. 꿀꿀집 화면에서 새 코드를 만들어 주세요.' });
      return;
    }
    const name = [msg.from?.first_name, msg.from?.last_name].filter(Boolean).join(' ') || msg.from?.username || String(msg.from?.id);
    await setSettings({
      tg_chat_id: String(msg.chat.id), tg_chat_title: String(msg.chat.title || name), tg_approver_id: String(msg.from.id), tg_approver_name: String(name),
      tg_link_code: null, tg_link_expires: null,
    });
    await tg(token, 'sendMessage', { chat_id: msg.chat.id, text: `✅ 꿀꿀집 마케팅 봇이 이 방에 연결됐어요.\n카드뉴스 미리보기가 여기로 와요. 올리기 버튼은 ${name} 님만 누를 수 있어요.` });
    return;
  }
  const urgent = parseUrgent(text, String(s.tg_bot_username ?? ''));
  if (urgent !== null) {
    if (String(msg.chat?.id) !== s.tg_chat_id || !s.tg_approver_id || String(msg.from?.id) !== s.tg_approver_id) return; // 연결된 방의 승인자만
    await onUrgent(s, msg, urgent);
    return;
  }
  if (/^\/start\b/.test(text) && msg?.chat?.type === 'private') {
    await tg(token, 'sendMessage', { chat_id: msg.chat.id, text: '꿀꿀집 마케팅 봇이에요. 오피스 꿀꿀집 화면에서 연결 코드를 만들고, 미리보기를 받을 방에서 /link 명령을 보내 주세요.' });
  }
}

async function onMember(s: Settings, upd: any) { // 봇이 방에서 나가면 연결을 푼다
  const st = upd?.new_chat_member?.status;
  if ((st === 'left' || st === 'kicked') && String(upd?.chat?.id) === s.tg_chat_id) {
    await setSettings({ tg_chat_id: null, tg_chat_title: null });
  }
}

async function onCallback(s: Settings, cq: any) {
  const token = s.tg_bot_token!;
  const answer = (text: string, alert = false) => tg(token, 'answerCallbackQuery', { callback_query_id: cq.id, text, show_alert: alert }).catch(() => {});
  if (!s.tg_approver_id || String(cq.from?.id) !== s.tg_approver_id) {
    return answer(`올리기 버튼은 ${s.tg_approver_name ?? '승인자'} 님만 누를 수 있어요.`, true);
  }
  const [act, idStr, arg] = String(cq.data ?? '').split(':');
  const row = await loadRow(Number(idStr));
  if (!row) return answer('없는 카드뉴스예요.', true);
  const chatId = cq.message?.chat?.id, messageId = cq.message?.message_id;
  if (!row.tg || String(row.tg.chat_id) !== String(chatId) || row.tg.card_id !== messageId) {
    return answer('지난 미리보기예요. 가장 최근 미리보기에서 눌러 주세요.', true);
  }
  const card = cardText(row);
  const now = new Date().toISOString();
  switch (act) {
    case 'go': // 지금 올리기 → 한 번 더
      if (row.status !== 'draft') return answer(stateText(row), true);
      await tg(token, 'editMessageReplyMarkup', { chat_id: chatId, message_id: messageId, reply_markup: { inline_keyboard: [[btn('✅ 정말 지금 올리기', `goy:${row.id}`), btn('↩ 취소', `back:${row.id}`)]] } });
      return answer('한 번 더 누르면 바로 공개돼요.');
    case 'goy': {
      if (row.status !== 'draft') return answer(stateText(row), true);
      await answer('올리는 중… 30초쯤 걸려요.');
      await editCard(token, chatId, messageId, `${card}\n\n⏳ 올리는 중…`, null);
      // 결과는 sns 가 올린 뒤 /notify 로 이 메시지를 고친다. 시작부터 막히면(검사 실패 등) 여기서 알린다.
      background(callSns('/queue/publish', { id: row.id, now: true }).then(async (j) => {
        if (!j?.ok) await editCard(token, chatId, messageId, `${card}\n\n✕ 올리지 못했어요 — ${j?.error ?? '알 수 없는 오류'}`, draftKeyboard(row.id));
      }));
      return;
    }
    case 'at': { // 예약 — 다음 한국 시각 hour:00
      if (row.status !== 'draft') return answer(stateText(row), true);
      const when = nextKst(Number(arg));
      const j = await callSns('/queue/publish', { id: row.id, scheduled_at: when.toISOString() });
      if (!j?.ok) return answer(j?.error ?? '예약하지 못했어요.', true);
      await editCard(token, chatId, messageId, `${card}\n\n⏰ ${fmtKst(when)} 에 올라가요.`, [[btn('↩ 예약 취소', `un:${row.id}`)]]);
      return answer('예약했어요.');
    }
    case 'un': { // 예약 취소 → 다시 임시저장
      const { data } = await sb.from('sns_queue').update({ status: 'draft', updated_at: now }).eq('id', row.id).eq('status', 'scheduled').select('id').maybeSingle();
      if (!data) return answer(stateText(row), true);
      await editCard(token, chatId, messageId, card, draftKeyboard(row.id));
      return answer('예약을 취소했어요. 다시 고를 수 있어요.');
    }
    case 'no': // 버리기 → 한 번 더
      if (row.status !== 'draft') return answer(stateText(row), true);
      await tg(token, 'editMessageReplyMarkup', { chat_id: chatId, message_id: messageId, reply_markup: { inline_keyboard: [[btn('🗑 정말 버리기', `noy:${row.id}`), btn('↩ 취소', `back:${row.id}`)]] } });
      return answer('한 번 더 누르면 버려요.');
    case 'noy': {
      const { data } = await sb.from('sns_queue').update({ status: 'canceled', note: '텔레그램에서 버림', updated_at: now }).eq('id', row.id).eq('status', 'draft').select('id').maybeSingle();
      if (!data) return answer(stateText(row), true);
      await editCard(token, chatId, messageId, `${card}\n\n🗑 버렸어요.`, null);
      return answer('버렸어요.');
    }
    case 'ed':
      if (row.status !== 'draft') return answer(stateText(row), true);
      await sb.from('sns_queue').update({ note: '텔레그램에서 수정 요청', updated_at: now }).eq('id', row.id).eq('status', 'draft');
      await editCard(token, chatId, messageId, `${card}\n\n✏️ 수정 요청 — 꿀꿀집 화면에서 불러와 고친 뒤 '텔레그램으로 보내기'를 다시 눌러 주세요.`, draftKeyboard(row.id));
      return answer('수정 요청으로 표시했어요.');
    case 'back':
      await tg(token, 'editMessageReplyMarkup', { chat_id: chatId, message_id: messageId, reply_markup: { inline_keyboard: row.status === 'draft' ? draftKeyboard(row.id) : [] } });
      return answer('취소했어요.');
    case 'rt': { // 실패·일부만 → 못 올라간 곳만 다시
      if (row.status !== 'failed' && row.status !== 'partial') return answer(stateText(row), true);
      await answer('다시 올리는 중…');
      await editCard(token, chatId, messageId, `${card}\n\n⏳ 못 올라간 곳 다시 올리는 중…`, null);
      background(callSns('/queue/retry', { id: row.id }).then(async (j) => {
        if (!j?.ok) await editCard(token, chatId, messageId, `${card}\n\n✕ 다시 올리지 못했어요 — ${j?.error ?? '알 수 없는 오류'}`, [[btn('🔁 못 올라간 곳 다시 올리기', `rt:${row.id}`)]]);
      }));
      return;
    }
    default:
      return answer('');
  }
}

async function webhook(req: Request) {
  const s = await getSettings(SETTING_KEYS);
  if (!s.tg_webhook_secret || !safeEq(req.headers.get('x-telegram-bot-api-secret-token') ?? '', s.tg_webhook_secret)) {
    return new Response('forbidden', { status: 403 });
  }
  const up = await req.json().catch(() => ({}));
  try {
    if (up?.callback_query) await onCallback(s, up.callback_query);
    else if (up?.message) await onMessage(s, up.message);
    else if (up?.my_chat_member) await onMember(s, up.my_chat_member);
  } catch (e) {
    console.error('sns-tg webhook', errMsg(e));
  }
  return new Response('ok'); // 텔레그램에는 늘 바로 200 (같은 업데이트를 다시 보내지 않게)
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors(req) });
  const parts = new URL(req.url).pathname.split('/').filter(Boolean);
  const at = parts.indexOf('sns-tg');
  const route = (at >= 0 ? parts.slice(at + 1) : parts).join('/');
  const M = req.method;
  try {
    if (M === 'POST' && route === 'webhook') return await webhook(req);
    if (M === 'GET' && route === 'status') return await status(req);
    if (M === 'POST' && route === 'setup') return await setup(req);
    if (M === 'POST' && route === 'link-code') return await linkCode(req);
    if (M === 'POST' && route === 'send') return await send(req);
    if (M === 'POST' && route === 'agent-key') return await agentKey(req);
    if (M === 'POST' && route === 'intake') return await intake(req);
    if (M === 'POST' && route === 'agent-video') return await agentVideo(req);
    if (M === 'POST' && route === 'agent-publish') return await agentPublish(req);
    if (M === 'POST' && route === 'agent-cancel') return await agentCancel(req);
    if (M === 'POST' && route === 'agent-job/claim') return await jobClaim(req);
    if (M === 'POST' && route === 'agent-job/finish') return await jobFinish(req);
    if ((M === 'GET' || M === 'POST') && route === 'agent-check') return await agentCheck(req);
    if (M === 'POST' && route === 'notify') return await notify(req);
    return reply(req, 404, { ok: false, error: '없는 경로예요.' });
  } catch (e) {
    console.error('sns-tg', route, errMsg(e));
    return reply(req, 500, { ok: false, error: '서버 오류가 났어요. 잠시 뒤 다시 해 주세요.' });
  }
});
