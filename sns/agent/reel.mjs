// 꿀꿀집 카드뉴스 → 릴스 영상 (Node 22+, 의존성 없음)
//
//   node reel.mjs --dir cards --out reel.mp4 [--intro intro.mp4] [--music music.mp3] [--data cards.json]
//                 [--sec 3] [--cover-sec 2.5] [--last-sec 2] [--intro-sec 5] [--volume 0.8] [--fps 30] [--mbps 6]
//
// render.mjs 가 만든 카드 JPG(1080×1350, 이름순)를 1080×1920(9:16) 영상으로 — 카드를 옆으로 넘기듯 바뀌고,
// 위쪽 줄(스토리처럼)이 몇 번째 카드인지 보여 준다. 소리가 없으면 무음 트랙(인스타가 소리 트랙 없는 영상을 거절할 때가 있어서).
// 2026-11-11 승훈 님 "매그내픽으로 … 자연스럽게 릴스" → 매그내픽 AI 로 만든
//   --intro  인트로 영상(꿀꿀이 캐릭터 5초, 9:16) — 맨 앞에 붙이고, 그 위 빈 곳에 표지 제목(--data cards.json 의 cover.kicker · title)을 얹는다.
//            첫 장면이 릴스 썸네일이 되므로 제목은 처음부터 보인다. 끝 0.5초는 표지 카드로 겹쳐 바뀐다.
//            제목 아래에 '꿀딜 N개' 빨간 배지(N = cards.json 딜 수, 없으면 카드 수 - 2) — 2026-11-12 승훈 님 "꿀딜 4개 5개 이런식으로 썸네일".
//   --music  배경음악(mp3 · wav · m4a) — 영상 길이에 맞춰 자르고 처음 0.25초 · 끝 1.5초를 줄여 넣는다(모자라면 반복).
//
// 헤드리스 Edge(없으면 Chrome)의 WebCodecs 로 H.264 · AAC 를 만들고, MP4 는 이 스크립트가 직접 묶는다
//   (moov 를 앞에 · 편집 목록 없음 — 인스타 릴스 규격). 다 만든 뒤 같은 브라우저로 재생해 보고 길이 · 크기를 확인한다.
// 띄운 브라우저는 따로 만든 임시 프로필을 쓰고, 끝나면 그 프로세스만 닫는다 (사용자 브라우저는 건드리지 않음).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

const args = Object.fromEntries(
  process.argv.slice(2).reduce((a, v, i, all) => (v.startsWith('--') ? [...a, [v.slice(2), all[i + 1]?.startsWith('--') || all[i + 1] === undefined ? '1' : all[i + 1]]] : a), []),
);
if (!args.dir || !args.out) {
  console.error('쓰는 법: node reel.mjs --dir 카드폴더 --out reel.mp4 [--sec 3] [--cover-sec 2.5] [--last-sec 2]');
  process.exit(1);
}
const num = (v, d, lo, hi) => { const n = Number(v ?? d); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };
const W = 1080, H = 1920;
const OPT = {
  fps: Math.round(num(args.fps, 30, 24, 60)),
  sec: num(args.sec, 3, 1.5, 8), // 딜 카드 한 장 머무는 시간
  coverSec: num(args['cover-sec'], 2.5, 1, 8), // 표지
  lastSec: num(args['last-sec'], 2, 1, 8), // 마지막 장
  trans: 0.4, // 넘기는 시간
  zoom: num(args.zoom, 0, 0, 0.05), // 머무는 동안 조금씩 커지기 (기본 0 — 움직이면 용량이 커지고 글자가 덜 또렷해서)
  dither: args.dither === "1", // 배경 그러데이션 줄무늬가 보이면 --dither (아주 옅은 점무늬, 용량 약 +20%)
  scale: 0.88, // 카드 크기 (1080 → 950) — 아래 문구 · 오른쪽 버튼에 덜 가리게
  top: 300, // 카드 위쪽 (위 220px 쯤은 릴스 화면 제목이 덮는다)
  bitrate: Math.round(num(args.mbps, 6, 2, 20) * 1_000_000),
  introSec: num(args['intro-sec'], 2, 1, 10), // 인트로 길이 (2026-11-11 승훈 님 "인트로가 너무 길다, 바로바로 제품 소개로") — 영상 앞부분만 쓴다
  xfade: 0.4, // 인트로 → 첫 카드로 넘기는 시간
  volume: num(args.volume, 0.8, 0.05, 1), // 배경음악 크기
  hook: null, // 인트로 위 제목 {kicker, title}
  count: null, // 인트로 위 '꿀딜 N개' 배지 — 첫 장면이 릴스 썸네일 (2026-11-12 승훈 님 "꿀딜 4개 5개 이런식으로 썸네일")
  maxOff: null, // 배지 옆 '최대 N%↓' 스티커 — 카드와 같은 계산(정가 · 판매가), 10% 미만이면 안 붙임 (2026-11-12 "더 어그로 끌 수 있게")
  // 제품 카드 내내 카드 아래 '💬 댓글 → 링크' 말풍선, 카드가 바뀔 때마다 톡 튀어나옴 (2026-11-12 승훈 님 "댓글 적어 주시면 링크 보내 드린다고 계속 팝업").
  // cards.json 에 cta 가 있을 때만 = DM 이 실제로 될 때만 넣는 칸 (GUIDE '댓글 → 링크 DM 안내') — 안 되는데 띄우면 거짓 안내
  dmPopup: null,
  // --lead : 첫 장면(= 릴스 썸네일)을 꿀꿀이 인트로 대신 '오늘 1등 딜' 제품 사진 + 가격 + 할인율로 (2026-11-16 표지가 전부 같은 돼지라 구분이 안 되고
  // 첫 화면에 상품이 없어 바로 넘김 → 매번 다른 상품이 썸네일이 되게). 사진을 못 찾으면 예전처럼 인트로로 만든다
  lead: null,
  leadSec: num(args['lead-sec'], 2.2, 1, 5),
};
let LEAD = null; // { ref, title, price, was, pct, kicker, file, crop }
// 밈 모드 (기본, --classic 이면 예전 카드 넘기기) — 딜마다 쓸 사진 후보 [{file, crop}]
let MEME_SRC = [];
const MEME_ON = !args.classic;
// 에이전트가 밈 자막 · 반응을 안 적었을 때 쓰는 말 (딜마다 돌려 씀)
const REACT_POOL = ['실화냐?!', '이건 못 참지', '통장 살았다 💸', '줍줍 각 🐷', '미쳤다 🔥', '바로 장바구니', '이 가격 맞아?', '쟁여 각!'];
// 카드(template.html won · discount)와 같은 할인율 계산 — 썸네일 숫자가 카드 숫자와 어긋나지 않게
const won = (s) => {
  s = String(s || '').replace(/정가|판매가|\s/g, '');
  if (!s || /[~～]|부터|최대|%/.test(s)) return null;
  let m = s.match(/^([\d,.]+)만(\d{1,4})?원?$/);
  if (m) return Math.round(parseFloat(m[1].replace(/,/g, '')) * 10000) + (m[2] ? Number(m[2]) : 0);
  m = s.match(/^([\d,]+)원?$/);
  return m ? Number(m[1].replace(/,/g, '')) : null;
};
const pctOf = (x) => {
  const was = won(x?.was), now = won(x?.price);
  if (was && now && now < was) return Math.floor(((was - now) / was) * 100);
  const off = /^(?:최대\s*)?(\d{1,2})\s*%/.exec(String(x?.off ?? '').trim()); // 정가 없이 '30%' 만 있는 딜 (카드 배지와 같은 값)
  return off ? Number(off[1]) : null;
};
// 표지 제목 — cards.json 의 cover (== 강조 == 는 꿀색 밑줄) · 딜 수 (표지 목록처럼 6개까지)
if (args.data && args.data !== '1') {
  try {
    const d = JSON.parse(fs.readFileSync(path.resolve(args.data), 'utf8'));
    if (d?.cover?.title) OPT.hook = { kicker: String(d.cover.kicker ?? '').slice(0, 40), title: String(d.cover.title).slice(0, 80) };
    if (String(d?.cta ?? '').trim()) OPT.dmPopup = '💬 댓글 남겨 주시면 링크 바로 보내 드려요!';
    if (Array.isArray(d?.deals) && d.deals.length && MEME_ON) {
      const base = path.dirname(path.resolve(args.data));
      OPT.meme = true;
      OPT.outroMeme = String(d?.outro?.meme ?? '').slice(0, 60);
      OPT.memeDeals = d.deals.slice(0, 10).map((x, i) => {
        const brand = String(x.brand ?? '').trim(), nm = String(x.short || x.name || '').replace(/\s+/g, ' ').trim();
        const wasN = won(x.was), nowN = won(x.price), pct = pctOf(x), m = x.meme && typeof x.meme === 'object' ? x.meme : {};
        const ref = String(x.ref ?? '');
        MEME_SRC[i] = [
          x.image ? { file: path.resolve(base, String(x.image)), crop: Array.isArray(x.imageCrop) && x.imageCrop.length === 4 ? x.imageCrop.map(Number) : null } : null,
          args.ph && args.ph !== '1' && ref ? { file: path.join(path.resolve(args.ph), ref.replace(/[^\w-]+/g, '-') + '.jpg'), crop: null } : null,
        ].filter((c) => c && fs.existsSync(c.file));
        return {
          title: brand && !nm.startsWith(brand) ? brand + ' ' + nm : nm,
          price: String(x.price ?? '').trim(), was: wasN ? String(x.was).trim() : '', wasN, nowN, pct,
          nowLabel: String(x.nowLabel ?? '').trim().slice(0, 8), emoji: String(x.emoji ?? '').trim().slice(0, 4),
          top: String(m.top ?? x.hook ?? '').replace(/\s+$/, '').slice(0, 44),
          react: String(m.react ?? '').trim().slice(0, 14) || (pct >= 50 ? '반값 실화?!' : REACT_POOL[(i * 3 + new Date().getHours()) % REACT_POOL.length]),
        };
      });
      OPT.leadSec = num(args['lead-sec'], 1.8, 1, 5); // 첫 장면은 짧게 — 바로 가격 장면으로
      OPT.xfade = 0.16;
      if (!args.mbps) OPT.bitrate = 9_000_000; // 화면이 계속 움직여서 조금 더
    }
    if (Array.isArray(d?.deals) && d.deals.length) {
      OPT.count = Math.min(10, d.deals.length); // 카드와 같이 10개까지 (template.html render)
      const best = Math.max(0, ...d.deals.slice(0, 10).map((x) => pctOf(x) ?? 0));
      if (best >= 10 && best < 100) OPT.maxOff = best;
      if (args.lead) { // 맨 앞 딜 = 1등 딜 (GUIDE: 할인율 크고 사진 있는 딜을 맨 앞에)
        const x = d.deals[0], base = path.dirname(path.resolve(args.data));
        const brand = String(x.brand ?? '').trim(), nm = String(x.short || x.name || '').replace(/\s+/g, ' ').trim();
        const ref = String(x.ref ?? '');
        const cand = [
          x.image ? { file: path.resolve(base, String(x.image)), crop: Array.isArray(x.imageCrop) && x.imageCrop.length === 4 ? x.imageCrop.map(Number) : null } : null,
          args.ph && args.ph !== '1' && ref ? { file: path.join(path.resolve(args.ph), ref.replace(/[^\w-]+/g, '-') + '.jpg'), crop: null } : null, // 원본이 없으면 render.mjs --ph 가 카드에서 찍어 둔 사진(작음)
        ].filter((c) => c && fs.existsSync(c.file));
        // 시간대 주제(패션 · 식품 · 리빙 · TOP)마다 첫 장면 색 · 무늬 · 딱지를 다르게 (2026-11-24 사장님 "썸네일도 바꾸고 종류별로").
        // cards.json 의 theme 이 먼저, 없으면 같은 폴더 deals.json (긴급은 주제가 없어 예전 꿀색 그대로)
        let theme = String(d?.theme ?? '');
        if (!theme) { try { theme = String(JSON.parse(fs.readFileSync(path.join(base, 'deals.json'), 'utf8'))?.theme ?? ''); } catch { /* 없으면 예전 모양 */ } }
        if (!['fashion', 'food', 'living', 'top'].includes(theme)) theme = '';
        if (cand.length && nm && String(x.price ?? '').trim()) {
          LEAD = {
            ref, title: brand && !nm.startsWith(brand) ? brand + ' ' + nm : nm, price: String(x.price).trim(),
            was: won(x.was) ? String(x.was).trim() : '', pct: pctOf(x), kicker: String(d?.cover?.kicker ?? '').slice(0, 40),
            theme, hook: String(d?.cover?.title ?? '').slice(0, 80), // 첫 장면 맨 위 훅 두 줄 (없으면 "이 가격 / 실화?!")
            more: Math.max(0, Math.min(10, d.deals.length) - 1), handle: String(d.handle ?? '').slice(0, 30), ...cand[0],
          };
        } else console.error('⚠ --lead: 맨 앞 딜의 사진 · 이름 · 가격을 찾지 못해 예전 인트로로 만들어요.');
      }
    }
  } catch (e) { console.error(`⚠ ${args.data} 를 읽지 못했어요 — 인트로 제목 없이 만들어요 (${e.message})`); }
}
const readMedia = (p, what) => {
  if (!p || p === '1') return null;
  const f = path.resolve(p);
  if (!fs.existsSync(f)) { console.error(`⚠ ${what} 파일이 없어요: ${f} — 빼고 만들어요.`); return null; }
  const b = fs.readFileSync(f);
  if (b.length > 60 * 1024 * 1024) { console.error(`⚠ ${what} 파일이 너무 커요 — 빼고 만들어요.`); return null; }
  return b;
};
let INTRO = readMedia(args.intro, '인트로 영상');
let MUSIC = readMedia(args.music, '배경음악');
let MUSIC_NAME = args.music ?? '';
const MEDIA = { intro: args.intro ? path.basename(args.intro) : null, music: args.music ? path.basename(args.music) : null };
const mime = (p) => (/\.wav$/i.test(p) ? 'audio/wav' : /\.(m4a|mp4|aac)$/i.test(p) ? 'audio/mp4' : 'audio/mpeg');

// --media auto : 매그내픽으로 미리 만든 인트로 · 배경음악 목록(레포 sns/agent/assets/assets.json)에서 시각마다 돌려 가며 고른다
//   (맥미니 · 예약 작업에서 매그내픽을 직접 부르지 않아도 되게). 못 받으면 인트로 · 음악 없이 만든다.
// --media <폴더> : 그 폴더의 assets.json 으로 (시험용)
const ASSET_BASE = 'https://raw.githubusercontent.com/j65209/beaduniverse/main/sns/agent/assets/';
async function loadMedia(spec) {
  const local = spec !== 'auto' && spec !== '1';
  const get = async (name) => {
    if (local) return fs.readFileSync(path.join(path.resolve(spec), name));
    const res = await fetch(ASSET_BASE + encodeURIComponent(name), { signal: AbortSignal.timeout(60_000) });
    if (!res.ok) throw new Error(`${name} HTTP ${res.status}`);
    return Buffer.from(await res.arrayBuffer());
  };
  try {
    const list = JSON.parse((await get('assets.json')).toString('utf8'));
    const hour = Math.floor(Date.now() / 3_600_000); // 실행 시각마다 다른 조합
    const intros = (list.intros ?? []).filter(Boolean), musics = (list.music ?? []).filter(Boolean);
    if (!INTRO && !LEAD && intros.length) { const n = intros[hour % intros.length]; INTRO = await get(n); MEDIA.intro = n; }
    if (!MUSIC && musics.length) { const n = musics[(hour * 7 + 3) % musics.length]; MUSIC = await get(n); MUSIC_NAME = n; MEDIA.music = n; }
  } catch (e) { console.error(`⚠ 인트로 · 배경음악을 받지 못했어요 (${e.message}) — 없이 만들어요.`); }
}
const MAX_BYTES = 50 * 1024 * 1024; // 받는 쪽(sns-media 버킷 · agent-video) 한도

const dir = path.resolve(args.dir);
const outFile = path.resolve(args.out);
const files = fs.readdirSync(dir).filter((f) => /\.jpe?g$/i.test(f)).sort();
if (files.length < 2) { console.error(`${dir} 에 카드 JPG 가 2장 이상 있어야 해요 (지금 ${files.length}장).`); process.exit(1); }
if (files.length > 20) { console.error(`카드가 너무 많아요 (${files.length}장, 20장까지).`); process.exit(1); }

function findBrowser() {
  const c = [
    process.env.EDGE_PATH,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  ].filter(Boolean);
  const hit = c.find((p) => fs.existsSync(p));
  if (!hit) throw new Error('Edge/Chrome 을 찾지 못했어요 (EDGE_PATH 로 알려 주세요).');
  return hit;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ── 브라우저 쪽: 그림 그리기 · 인코딩 (WebCodecs 는 보안 출처에서만 돼서 file:// 페이지로 연다) ─────────────
const PAGE = String.raw`<!doctype html><meta charset="utf-8"><title>reel</title>
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/pretendard@1.3.9/dist/web/static/pretendard-dynamic-subset.css">
<body style="margin:0;background:#f8f1e7">
<video id="v" muted playsinline style="display:none"></video>
<video id="iv" muted playsinline preload="auto" style="display:none"></video>
<script>
window.cards = [];
window.addCard = async (src) => { const bmp = await createImageBitmap(await (await fetch(src)).blob()); cards.push(bmp); return [bmp.width, bmp.height]; };
// 인트로 영상 — blob 주소로 열어야 캔버스가 '오염'되지 않는다 (file:// 영상은 VideoFrame 이 막힘)
window.setIntro = (src) => new Promise(async (res, rej) => {
  const v = document.getElementById('iv');
  v.onloadeddata = () => res({ duration: v.duration, w: v.videoWidth, h: v.videoHeight });
  v.onerror = () => rej(new Error('인트로 영상을 열지 못했어요 (' + (v.error && v.error.code) + ')'));
  v.src = URL.createObjectURL(await (await fetch(src)).blob());
});
window.photos = [];
window.addPhoto = async (i, src) => { const bmp = await createImageBitmap(await (await fetch(src)).blob()); photos[i] = bmp; return [bmp.width, bmp.height]; };
window.setLead = async (src) => { window.leadImg = await createImageBitmap(await (await fetch(src)).blob()); return [leadImg.width, leadImg.height]; };
window.setMusic = async (src) => { window.musicBuf = await (await fetch(src)).arrayBuffer(); return musicBuf.byteLength; };

window.build = async (o) => {
  const W = ${W}, H = ${H}, FPS = o.fps, n = cards.length, T = o.trans;
  const holds = cards.map((_, i) => (i === 0 ? o.coverSec : i === n - 1 ? o.lastSec : o.sec));
  const starts = []; let t = 0;
  for (let i = 0; i < n; i++) { starts.push(t); t += holds[i] + (i < n - 1 ? T : 0); }
  // 밈 모드 (--meme, 기본): 딜마다 장면 mD 초 + 끝장면 mOut 초
  const MEME = o.meme && Array.isArray(o.memeDeals) && o.memeDeals.length && (window.photos || []).filter(Boolean).length >= o.memeDeals.length ? o.memeDeals : null;
  const mD = MEME ? (MEME.length <= 5 ? 2.6 : 2.3) : 0, mOut = 2.0;
  if (MEME) t = MEME.length * mD + mOut;
  const iv = document.getElementById('iv');
  const introDur = o.lead && window.leadImg ? o.leadSec
    : iv.src ? Math.min(o.introSec, Math.floor(iv.duration * FPS) / FPS - 1 / FPS) : 0; // 마지막 프레임은 빼고
  const slideTotal = t, total = introDur + slideTotal, frames = Math.round(total * FPS);

  // 배경 — 카드와 같은 크림 · 분홍 · 꿀 (한 번만 그려 둔다)
  const bg = new OffscreenCanvas(W, H), b = bg.getContext('2d');
  b.fillStyle = '#f8f1e7'; b.fillRect(0, 0, W, H);
  const glow = (x, y, r, c) => { const g = b.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, c); g.addColorStop(1, 'rgba(248,241,231,0)'); b.fillStyle = g; b.fillRect(x - r, y - r, r * 2, r * 2); };
  glow(960, 120, 460, 'rgba(243,163,156,0.55)'); glow(80, 1840, 520, 'rgba(255,201,74,0.42)');
  glow(70, 250, 220, 'rgba(255,201,74,0.28)'); glow(1060, 1690, 260, 'rgba(243,163,156,0.32)');
  if (o.dither) { // 8비트 그러데이션은 압축하면 동심원 줄무늬가 보여서 ±1 단계 점무늬를 섞는다
    const im = b.getImageData(0, 0, W, H), px = im.data;
    let seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    for (let i = 0; i < px.length; i += 4) { const d = rnd() < 0.5 ? -1 : 1; px[i] += d; px[i + 1] += d; px[i + 2] += d; }
    b.putImageData(im, 0, 0);
  }

  const cv = new OffscreenCanvas(W, H), ctx = cv.getContext('2d', { alpha: false });
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  const cw = Math.round(1080 * o.scale), ch = Math.round(1350 * o.scale), cx = (W - cw) / 2, cy = o.top, R = 34;
  const ease = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const card = (i, dx, z) => {
    const w = cw * z, h = ch * z, x = cx + (cw - w) / 2 + dx, y = cy + (ch - h) / 2;
    if (x > W || x + w < 0) return;
    ctx.save();
    ctx.shadowColor = 'rgba(110,72,40,0.20)'; ctx.shadowBlur = 46; ctx.shadowOffsetY = 18;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, R * z); ctx.fillStyle = '#fff'; ctx.fill();
    ctx.shadowColor = 'transparent'; ctx.clip();
    ctx.drawImage(cards[i], x, y, w, h);
    ctx.restore();
  };
  const segGap = 10, segH = 8, segY = cy - 40, segW = (cw - segGap * (n - 1)) / n;
  const bars = (i, fill) => {
    for (let k = 0; k < n; k++) {
      const x = cx + k * (segW + segGap);
      ctx.fillStyle = '#ead9c6'; ctx.beginPath(); ctx.roundRect(x, segY, segW, segH, segH / 2); ctx.fill();
      const f = k < i ? 1 : k === i ? fill : 0;
      if (f > 0) { ctx.fillStyle = '#ef5d50'; ctx.beginPath(); ctx.roundRect(x, segY, Math.max(segH, segW * f), segH, segH / 2); ctx.fill(); }
    }
  };
  // 💬 댓글 → 링크 말풍선 — 카드 아래 가운데에서 조금 왼쪽(오른쪽 좋아요 · 댓글 버튼 · 아래 글자에 덜 가리게),
  // 카드가 자리 잡을 때마다 작게 시작해 톡 튀어나오고(0.45초) 그다음엔 그대로 떠 있다
  const popFont = (px) => px + 'px Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
  if (o.dmPopup) await document.fonts.load('800 40px Pretendard', o.dmPopup).catch(() => null);
  const popup = (since) => {
    if (!o.dmPopup) return;
    const x1 = Math.min(1, Math.max(0, since / 0.45)), c1 = 1.70158;
    const s = 0.55 + 0.45 * (1 + (c1 + 1) * Math.pow(x1 - 1, 3) + c1 * Math.pow(x1 - 1, 2)); // 살짝 넘쳤다 돌아오기
    ctx.save();
    let size = 40; ctx.font = '800 ' + popFont(size);
    while (size > 28 && ctx.measureText(o.dmPopup).width > 760) { size -= 2; ctx.font = '800 ' + popFont(size); }
    const tw = ctx.measureText(o.dmPopup).width, bw = tw + 76, bh = size + 46;
    const mx = W / 2 - 40, my = cy + ch + 40 + bh / 2; // 카드 아래
    ctx.translate(mx, my); ctx.scale(s, s); ctx.rotate((1 - x1) * -0.05);
    ctx.shadowColor = 'rgba(110,72,40,0.25)'; ctx.shadowBlur = 24; ctx.shadowOffsetY = 8;
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.roundRect(-bw / 2, -bh / 2, bw, bh, bh / 2); ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.beginPath(); ctx.moveTo(bw / 2 - 90, bh / 2 - 6); ctx.lineTo(bw / 2 - 40, bh / 2 + 26); ctx.lineTo(bw / 2 - 52, bh / 2 - 6); ctx.closePath(); ctx.fill(); // 꼬리
    ctx.lineWidth = 6; ctx.strokeStyle = '#ffc94a'; ctx.beginPath(); ctx.roundRect(-bw / 2, -bh / 2, bw, bh, bh / 2); ctx.stroke();
    ctx.fillStyle = '#3a2c25'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(o.dmPopup, 0, 2);
    ctx.restore();
  };
  const draw = (time) => {
    let i = n - 1;
    for (let k = 0; k < n; k++) if (time < starts[k] + holds[k] + (k < n - 1 ? T : 0)) { i = k; break; }
    const local = time - starts[i];
    ctx.drawImage(bg, 0, 0);
    if (local <= holds[i] || i === n - 1) { // 머무는 중
      card(i, 0, 1 + o.zoom * Math.min(1, local / holds[i]));
      bars(i, Math.min(1, local / holds[i]));
      popup(local);
    } else { // i → i+1 넘기는 중 (나가는 카드는 조금 작아지며 왼쪽으로, 들어오는 카드는 오른쪽에서)
      const p = ease(Math.min(1, (local - holds[i]) / T)), z0 = 1 + o.zoom;
      card(i, -p * W, z0 - (z0 - 0.94) * p);
      card(i + 1, (1 - p) * W, 0.94 + 0.06 * p);
      bars(i + 1, 0);
      popup(99); // 넘기는 동안은 그대로 떠 있다
    }
  };

  // ── 인트로: AI 영상(꽉 채움) + 위쪽 빈 곳에 표지 제목, 끝에서 표지 카드로 겹쳐 바뀜 ──
  const first = new OffscreenCanvas(W, H); // 카드 영상 첫 장면 (겹쳐 바뀔 때 씀)
  draw(0); first.getContext('2d').drawImage(cv, 0, 0);
  if (introDur && (o.hook || o.count || o.lead)) await document.fonts.load('900 100px Pretendard', (o.hook?.kicker || '') + (o.hook?.title || '') + (o.lead ? '패션장보기살림오늘의TOP특가' + o.lead.title + o.lead.price + o.lead.was + o.lead.kicker + (o.lead.hook || '이 가격실화?!') + '정가할인외꿀딜개더보기▶,원 댓글달면링크DM!💬' : '') + '꿀딜 0123456789개 최대%↓').catch(() => null);
  const hookFont = (px) => px + 'px Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
  const drawHook = () => {
    if (!o.hook && !o.count) return;
    const left = 84, maxW = W - left * 2;
    let y = 290;
    ctx.save();
    ctx.textBaseline = 'alphabetic';
    if (o.hook?.kicker) { // 꿀색 알약
      ctx.font = '900 ' + hookFont(44);
      const kw = Math.min(maxW, ctx.measureText(o.hook.kicker).width + 60);
      ctx.fillStyle = '#ffc94a'; ctx.beginPath(); ctx.roundRect(left, y - 54, kw, 76, 18); ctx.fill();
      ctx.fillStyle = '#3a2c25'; ctx.fillText(o.hook.kicker, left + 30, y, maxW - 60);
      y += 70;
    }
    // 제목 — 줄마다 글자 크기를 맞추고 == 사이는 꿀색 밑줄
    if (o.hook) {
      const lines = o.hook.title.split('\n').slice(0, 3);
      let size = 108;
      const plain = (s) => s.replace(/==/g, '');
      ctx.font = '900 ' + hookFont(size);
      while (size > 64 && lines.some((l) => ctx.measureText(plain(l)).width > maxW)) { size -= 4; ctx.font = '900 ' + hookFont(size); }
      for (const line of lines) {
        y += size * 1.14;
        let x = left;
        line.split(/(==[^=]+==)/).filter(Boolean).forEach((part) => {
          const hi = /^==.*==$/.test(part), text = hi ? part.slice(2, -2) : part, w = ctx.measureText(text).width;
          if (hi) { ctx.fillStyle = '#ffc94a'; ctx.fillRect(x - 4, y - size * 0.32, w + 8, size * 0.36); }
          ctx.fillStyle = '#3a2c25'; ctx.fillText(text, x, y);
          x += w;
        });
      }
    }
    // '꿀딜 N개' 배지 — 첫 장면이 릴스 썸네일이 되니 제목 아래 크게 (빨간 바탕 · 숫자는 꿀색, 프로필 3:4 · 1:1 잘림 안쪽)
    if (o.count) {
      const size = 132, padX = 54, bh = 190, top = y + 66;
      const a = '꿀딜 ', num = String(o.count), b = '개';
      ctx.font = '900 ' + hookFont(size);
      const wa = ctx.measureText(a).width, wn = ctx.measureText(num).width, wb = ctx.measureText(b).width, bw = wa + wn + wb + padX * 2;
      ctx.fillStyle = 'rgba(58,44,37,0.2)'; ctx.beginPath(); ctx.roundRect(left + 8, top + 12, bw, bh, 48); ctx.fill();
      ctx.fillStyle = '#ef5d50'; ctx.beginPath(); ctx.roundRect(left, top, bw, bh, 48); ctx.fill();
      const base = top + bh / 2 + size * 0.36;
      let x = left + padX;
      ctx.fillStyle = '#ffffff'; ctx.fillText(a, x, base); x += wa;
      ctx.fillStyle = '#ffc94a'; ctx.fillText(num, x, base); x += wn;
      ctx.fillStyle = '#ffffff'; ctx.fillText(b, x, base);
      // '최대 N%↓' 꿀색 동그라미 스티커 — 배지 오른쪽 끝에 살짝 걸치게 (세로로 더 내려가지 않아 꿀꿀이를 안 가림)
      if (o.maxOff) {
        const dm = 236, cx = Math.min(W - dm / 2 - 24, left + bw + dm * 0.3), cy = top + bh / 2;
        ctx.save();
        ctx.translate(cx, cy); ctx.rotate(-0.12);
        ctx.fillStyle = 'rgba(58,44,37,0.22)'; ctx.beginPath(); ctx.arc(6, 10, dm / 2, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffc94a'; ctx.beginPath(); ctx.arc(0, 0, dm / 2, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 8; ctx.stroke();
        ctx.fillStyle = '#3a2c25'; ctx.textAlign = 'center';
        ctx.font = '900 ' + hookFont(52); ctx.fillText('최대', 0, -26);
        ctx.font = '900 ' + hookFont(80); ctx.fillText(o.maxOff + '%↓', 0, 56, dm - 36);
        ctx.restore();
      }
    }
    ctx.restore();
  };
  // ── 1등 딜 첫 장면 (--lead) — 2026-11-16 승훈 님 "어그로를 끌 수 있게 첫화면을 바꾸자" ──
  // 꿀색 바탕 + 사진 뒤에서 천천히 도는 햇살 + 맨 위 훅 두 줄(cards.json cover.title, ==…== 는 빨간 상자)
  // + 제품 사진(진한 테두리 스티커) + 할인율 도장 + 정가(빨간 줄) → 판매가 크게 + 오른쪽 위 '외 꿀딜 N개 더 ▶'.
  // 첫 프레임(= 릴스 썸네일)이 다 갖춘 모습이고, 그 뒤엔 햇살이 돌고 도장 · 가격이 톡톡 튀며 ▶ 가 깜빡인다 (멈춘 사진보다 손가락이 멈춘다).
  // 글자 · 사진은 y 256~1495 안 (위는 릴스 화면 제목, 아래는 문구 · 계정 이름이 덮고, 프로필 3:4 썸네일은 위아래 240px 이 잘린다),
  // 아래쪽 오른쪽(좋아요 · 댓글 버튼 자리, x 940~ · y 1000~)에는 글자를 두지 않는다.
  const INK = '#2a1d17', RED = '#ef3b2d', HONEY = '#ffc94a';
  // 시간대 주제별 첫 장면 — 바탕색 · 무늬 · 딱지 (2026-11-24 사장님 "썸네일도 바꾸고 종류별로"). 프로필에서 무슨 특가인지 색만 봐도 갈리게.
  const THEMES = {
    fashion: { bg: '#ffb1c8', tag: '👗 패션 특가', pattern: 'stripe' },
    food: { bg: '#b9e26b', tag: '🛒 장보기 특가', pattern: 'gingham' },
    living: { bg: '#8fd4ff', tag: '🏠 살림 특가', pattern: 'bubble' },
    top: { bg: HONEY, tag: '🔥 오늘의 TOP', pattern: 'dot' },
  };
  const bump = (t, at, len, amp) => { const x = (t - at) / len; return x > 0 && x < 1 ? 1 + amp * Math.sin(Math.PI * x) : 1; };
  const drawLead = (t) => {
    const L = o.lead, left = 84, maxW = W - left * 2, im = window.leadImg, TOP = 256; // TOP: 프로필 3:4 썸네일에서도 안 잘리게
    t = t || 0;
    ctx.save();
    ctx.textBaseline = 'alphabetic';

    // ① 자리 재기 (그리기 전에 — 햇살을 글자보다 먼저 깔아야 해서)
    const lines = String(L.hook || '이 가격\n==실화?!==').split('\n').map((s) => s.trim()).filter(Boolean).slice(0, 2);
    const segs = (line) => line.split(/(==[^=]+==)/).filter(Boolean).map((p) => (/^==.*==$/.test(p) ? { hi: true, s: p.slice(2, -2) } : { hi: false, s: p }));
    const padOf = (sz) => Math.round(sz * 0.17);
    const lineW = (line, sz) => segs(line).reduce((a, g) => a + ctx.measureText(g.s).width + (g.hi ? padOf(sz) * 2 + 10 : 0), 0);
    let size = 136;
    ctx.font = '900 ' + hookFont(size);
    while (size > 72 && lines.some((l) => lineW(l, size) > maxW)) { size -= 4; ctx.font = '900 ' + hookFont(size); }
    const base0 = TOP + 100 + size * 0.9, titleBottom = base0 + (lines.length - 1) * size * 1.17 + size * 0.24;
    // 제품 사진 — 훅 아래 ~ y 1230 칸 안에. 꽉 채워 12% 넘게 잘리면 (2026-11-16 승훈 님 "제품 이미지는 최대한 리얼하게")
    // 사진을 통째로 넣고 상자를 사진 비율에 맞춘다 (흰 여백 없이)
    const areaTop = Math.round(titleBottom + 40), areaH = Math.max(440, 1230 - areaTop);
    const c = L.crop && L.crop.every((v) => v >= 0 && v <= 1) && L.crop[2] > L.crop[0] && L.crop[3] > L.crop[1] ? L.crop : [0, 0, 1, 1];
    const sx = c[0] * im.width, sy = c[1] * im.height, sw = (c[2] - c[0]) * im.width, sh = (c[3] - c[1]) * im.height;
    const k = Math.max(maxW / sw, areaH / sh), vw = maxW / k, vh = areaH / k, lost = 1 - (vw * vh) / (sw * sh);
    let px = left, py = areaTop, pw = maxW, ph = areaH;
    if (lost > 0.12) { const k2 = Math.min(maxW / sw, areaH / sh); pw = Math.round(sw * k2); ph = Math.round(sh * k2); px = Math.round((W - pw) / 2); py = Math.round(areaTop + (areaH - ph) / 2); }

    // ② 꿀색 바탕 + 천천히 흐르는 망점 + 사진 뒤 흰 빛 + 사진에서 퍼지는 고리
    //    (가운데서 뻗는 햇살 줄무늬는 쓰지 않는다 — 욱일기처럼 보일 수 있어 국내 계정엔 위험)
    const TH = THEMES[L.theme] || null;
    ctx.fillStyle = TH ? TH.bg : HONEY; ctx.fillRect(0, 0, W, H);
    const pat = TH ? TH.pattern : 'dot';
    if (pat === 'stripe') { // 패션 — 비스듬한 줄
      const step = 120, off = (t * 40) % step;
      ctx.fillStyle = 'rgba(255,255,255,0.30)';
      for (let x = -H - step; x < W + step; x += step) { ctx.beginPath(); ctx.moveTo(x + off, H); ctx.lineTo(x + off + 60, H); ctx.lineTo(x + off + 60 + H * 0.5, 0); ctx.lineTo(x + off + H * 0.5, 0); ctx.closePath(); ctx.fill(); }
    } else if (pat === 'gingham') { // 식품 — 식탁보 체크
      const step = 152, off = (t * 24) % step;
      ctx.fillStyle = 'rgba(255,255,255,0.30)';
      for (let x = -step; x < W + step; x += step) ctx.fillRect(x + off, 0, step / 2, H);
      for (let y = -step; y < H + step; y += step) ctx.fillRect(0, y + off, W, step / 2);
    } else if (pat === 'bubble') { // 리빙 — 떠오르는 비눗방울
      for (let i = 0; i < 46; i++) {
        const rr = 18 + ((i * 37) % 52), bx = (i * 197) % (W + 120) - 60, by = H - (((i * 271) % (H + 240)) + t * (30 + ((i * 13) % 40))) % (H + 240) + 60;
        ctx.globalAlpha = 0.55; ctx.lineWidth = 7; ctx.strokeStyle = '#ffffff'; ctx.beginPath(); ctx.arc(bx, by, rr, 0, Math.PI * 2); ctx.stroke();
        ctx.globalAlpha = 0.8; ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(bx - rr * 0.35, by - rr * 0.35, rr * 0.16, 0, Math.PI * 2); ctx.fill();
      }
      ctx.globalAlpha = 1;
    } else { // TOP · 긴급 — 예전 꿀색 망점
      const gap = 46, drift = (t * 26) % gap;
      ctx.fillStyle = 'rgba(42,29,23,0.07)';
      for (let yy = -gap; yy < H + gap; yy += gap) {
        const row = Math.round(yy / gap);
        for (let xx = -gap; xx < W + gap; xx += gap) { ctx.beginPath(); ctx.arc(xx + drift + (row % 2 ? gap / 2 : 0), yy + drift, 7, 0, Math.PI * 2); ctx.fill(); }
      }
    }
    const gx = px + pw / 2, gy = py + ph / 2, gr = Math.max(pw, ph) * 0.95;
    const glow = ctx.createRadialGradient(gx, gy, gr * 0.2, gx, gy, gr);
    glow.addColorStop(0, 'rgba(255,255,255,0.7)'); glow.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = glow; ctx.fillRect(0, 0, W, H);
    for (let r = 0; r < 2; r++) { // 0.15초부터 0.9초마다 고리 하나
      const p = (t - 0.15 - r * 0.45) / 0.9;
      if (p < 0) continue;
      const q = p % 1, a = (1 - q) * 0.75;
      ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(255,255,255,' + a.toFixed(3) + ')';
      ctx.beginPath(); ctx.roundRect(px - q * 150, py - q * 150, pw + q * 300, ph + q * 300, 40 + q * 120); ctx.stroke();
    }

    // ③ 맨 위 줄: 왼쪽 kicker(진한 알약) · 오른쪽 '외 꿀딜 N개 더 ▶'(빨간 알약)
    let chipW = 0;
    if (L.more > 0) {
      const t1 = '외 꿀딜 ', t2 = String(L.more), t3 = '개 더 ';
      ctx.font = '900 ' + hookFont(42);
      const w1 = ctx.measureText(t1).width, w2 = ctx.measureText(t2).width, w3 = ctx.measureText(t3).width, w4 = ctx.measureText('▶').width;
      chipW = w1 + w2 + w3 + w4 + 64;
      const x0 = W - left - chipW;
      ctx.fillStyle = RED; ctx.beginPath(); ctx.roundRect(x0, TOP, chipW, 76, 38); ctx.fill();
      let x = x0 + 32;
      ctx.fillStyle = '#ffffff'; ctx.fillText(t1, x, TOP + 53); x += w1;
      ctx.fillStyle = HONEY; ctx.fillText(t2, x, TOP + 53); x += w2;
      ctx.fillStyle = '#ffffff'; ctx.fillText(t3, x, TOP + 53); x += w3;
      ctx.globalAlpha = 0.35 + 0.65 * (0.5 + 0.5 * Math.cos((t * Math.PI * 2) / 0.7)); // ▶ 깜빡임 (첫 프레임은 또렷하게)
      ctx.fillText('▶', x, TOP + 53); ctx.globalAlpha = 1;
    }
    const topRoom = maxW - (chipW ? chipW + 24 : 0);
    if (o.dmPopup) {
      // 댓글 → 링크 DM 약속 — kicker 자리(맨 위 왼쪽, 가장 먼저 읽히는 곳)에 흰 말풍선 (2026-11-16 승훈 님 "댓글달면 링크 주겠다고 꼭!")
      // DM 이 실제로 될 때(cards.json cta)만 뜬다 — 안 되는데 약속하면 거짓 안내
      const a = '💬 댓글 달면 ', b = '링크 DM!';
      let cs = 44;
      ctx.font = '900 ' + hookFont(cs);
      while (cs > 34 && ctx.measureText(a + b).width + 56 > topRoom) { cs -= 2; ctx.font = '900 ' + hookFont(cs); }
      const wa = ctx.measureText(a).width, wb = ctx.measureText(b).width, bw = Math.min(topRoom, wa + wb + 56), bh = 76;
      const s = bump(t, 0.9, 0.3, 0.1) * bump(t, 1.75, 0.3, 0.1);
      ctx.save();
      ctx.translate(left + bw / 2, TOP + bh / 2); ctx.scale(s, s); ctx.translate(-bw / 2, -bh / 2);
      ctx.fillStyle = 'rgba(42,29,23,0.9)'; ctx.beginPath(); ctx.roundRect(5, 7, bw, bh, 38); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.roundRect(0, 0, bw, bh, 38); ctx.fill();
      ctx.beginPath(); ctx.moveTo(46, bh - 4); ctx.lineTo(34, bh + 24); ctx.lineTo(76, bh - 4); ctx.closePath(); ctx.fill(); // 꼬리
      ctx.lineWidth = 5; ctx.strokeStyle = INK; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.roundRect(0, 0, bw, bh, 38); ctx.stroke();
      ctx.fillStyle = INK; ctx.fillText(a, 28, bh / 2 + cs * 0.36, bw - 56);
      ctx.fillStyle = RED; ctx.fillText(b, 28 + wa, bh / 2 + cs * 0.36);
      ctx.restore();
    } else if (L.kicker) {
      ctx.font = '900 ' + hookFont(44);
      const kw = Math.min(topRoom, ctx.measureText(L.kicker).width + 64);
      ctx.fillStyle = INK; ctx.beginPath(); ctx.roundRect(left, TOP, kw, 76, 38); ctx.fill();
      ctx.fillStyle = HONEY; ctx.fillText(L.kicker, left + 32, TOP + 54, kw - 64);
    }

    // ④ 훅 두 줄 — ==…== 는 빨간 상자 · 흰 글자, 살짝 기울어 있다가 0.45초쯤 한 번 흔들린다
    ctx.font = '900 ' + hookFont(size);
    let base = base0;
    lines.forEach((line, li) => {
      if (li) base += size * 1.17;
      let x = left;
      for (const g of segs(line)) {
        const w = ctx.measureText(g.s).width;
        if (g.hi) {
          const pad = padOf(size), bw = w + pad * 2, bh = size * 1.08, by = base - size * 0.86;
          const wob = t > 0.45 && t < 0.95 ? 0.03 * Math.sin((t - 0.45) * Math.PI * 6) : 0;
          ctx.save();
          ctx.translate(x + bw / 2, by + bh / 2); ctx.rotate(-0.035 + wob);
          ctx.fillStyle = 'rgba(42,29,23,0.9)'; ctx.beginPath(); ctx.roundRect(-bw / 2 + 7, -bh / 2 + 10, bw, bh, 22); ctx.fill();
          ctx.fillStyle = RED; ctx.beginPath(); ctx.roundRect(-bw / 2, -bh / 2, bw, bh, 22); ctx.fill();
          ctx.fillStyle = '#ffffff'; ctx.fillText(g.s, -bw / 2 + pad, base - (by + bh / 2));
          ctx.restore();
          x += bw + 10;
        } else {
          ctx.fillStyle = INK; ctx.fillText(g.s, x, base);
          x += w;
        }
      }
    });

    // ⑤ 제품 사진 (진한 테두리 · 진한 그림자 = 스티커)
    ctx.fillStyle = 'rgba(42,29,23,0.9)'; ctx.beginPath(); ctx.roundRect(px + 8, py + 14, pw, ph, 40); ctx.fill();
    ctx.save();
    ctx.beginPath(); ctx.roundRect(px, py, pw, ph, 40); ctx.fillStyle = '#fff'; ctx.fill(); ctx.clip();
    if (lost <= 0.12) ctx.drawImage(im, sx + (sw - vw) / 2, sy + (sh - vh) / 2, vw, vh, px, py, pw, ph);
    else ctx.drawImage(im, sx, sy, sw, sh, px, py, pw, ph);
    ctx.restore();
    ctx.lineWidth = 8; ctx.strokeStyle = INK; ctx.beginPath(); ctx.roundRect(px, py, pw, ph, 40); ctx.stroke();

    // ⑥ 할인율 도장 — 사진 오른쪽 위 모서리에 걸치게 (0.28초 · 1.2초에 톡 튄다)
    if (L.pct >= 10 && L.pct < 100) {
      const dm = 300, s = bump(t, 0.28, 0.32, 0.13) * bump(t, 1.2, 0.32, 0.13);
      ctx.save();
      ctx.translate(Math.min(px + pw - 80, W - 170), py + 90); ctx.rotate(0.12); ctx.scale(s, s);
      const burst = (ox, oy) => { // 톱니 별 모양 '특가' 딱지
        ctx.beginPath();
        for (let i = 0; i < 36; i++) { const a = (i / 36) * Math.PI * 2, r = i % 2 ? dm / 2 - 20 : dm / 2 + 6; ctx.lineTo(ox + Math.cos(a) * r, oy + Math.sin(a) * r); }
        ctx.closePath();
      };
      ctx.fillStyle = 'rgba(42,29,23,0.9)'; burst(7, 11); ctx.fill();
      ctx.fillStyle = RED; burst(0, 0); ctx.fill();
      ctx.lineJoin = 'round'; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 9; ctx.stroke();
      ctx.textAlign = 'center';
      ctx.fillStyle = '#ffffff'; ctx.font = '900 ' + hookFont(124); ctx.fillText(L.pct + '%', 0, 30, dm - 44);
      ctx.fillStyle = HONEY; ctx.font = '900 ' + hookFont(56); ctx.fillText('할인', 0, 100);
      ctx.restore();
    }

    // ⑥-2 주제 딱지 — 사진 왼쪽 위에 걸친 흰 딱지 (0.1초에 톡). 긴급은 주제가 없어 안 붙인다
    if (TH) {
      let gs = 52;
      ctx.font = '900 ' + hookFont(gs);
      while (gs > 38 && ctx.measureText(TH.tag).width > 360) { gs -= 2; ctx.font = '900 ' + hookFont(gs); }
      const gw = ctx.measureText(TH.tag).width + 60, gh = 92, bx = Math.min(px - 24, left - 4), by = py - 34, s = bump(t, 0.1, 0.3, 0.12) * bump(t, 1.5, 0.3, 0.1);
      ctx.save();
      ctx.translate(bx + gw / 2, by + gh / 2); ctx.rotate(-0.05); ctx.scale(s, s); ctx.translate(-gw / 2, -gh / 2);
      ctx.fillStyle = 'rgba(42,29,23,0.9)'; ctx.beginPath(); ctx.roundRect(6, 9, gw, gh, 24); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.roundRect(0, 0, gw, gh, 24); ctx.fill();
      ctx.lineWidth = 6; ctx.strokeStyle = INK; ctx.beginPath(); ctx.roundRect(0, 0, gw, gh, 24); ctx.stroke();
      ctx.fillStyle = INK; ctx.fillText(TH.tag, 30, gh / 2 + gs * 0.36);
      ctx.restore();
    }

    // ⑦ 상품 이름 — 사진 아래 테두리에 걸친 진한 알약 (왼쪽에서 시작, 오른쪽 버튼 자리 x 920~ 는 피함)
    const nx = Math.max(left - 20, px - 28), room = 920 - nx - 64;
    let ns = 54, name = L.title;
    ctx.font = '900 ' + hookFont(ns);
    while (ns > 42 && ctx.measureText(name).width > room) { ns -= 2; ctx.font = '900 ' + hookFont(ns); }
    while (name.length > 4 && ctx.measureText(name).width > room) name = name.slice(0, -2).trimEnd() + '…';
    const nw = ctx.measureText(name).width + 64, ny = py + ph - 46;
    ctx.fillStyle = INK; ctx.beginPath(); ctx.roundRect(nx, ny, nw, 92, 46); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.fillText(name, nx + 32, ny + 46 + ns * 0.36);

    // ⑧ 정가(빨간 줄) → 판매가 크게 (흰 테두리 빨간 글자, 0.65초에 한 번 튄다)
    const pb = L.was ? 1490 : 1462;
    if (L.was) {
      ctx.font = '800 ' + hookFont(50);
      const lab = '정가 ', lw = ctx.measureText(lab).width, ww = ctx.measureText(L.was).width;
      ctx.fillStyle = 'rgba(42,29,23,0.72)'; ctx.fillText(lab, left + 6, 1350); ctx.fillText(L.was, left + 6 + lw, 1350);
      ctx.fillStyle = RED; ctx.save(); ctx.translate(left + 6 + lw + ww / 2, 1350 - 18); ctx.rotate(-0.06); ctx.fillRect(-ww / 2 - 8, -4, ww + 16, 8); ctx.restore();
    }
    let ps = 172;
    ctx.font = '900 ' + hookFont(ps);
    while (ps > 104 && ctx.measureText(L.price).width > 830) { ps -= 6; ctx.font = '900 ' + hookFont(ps); }
    const sp = bump(t, 0.65, 0.3, 0.07);
    ctx.save();
    ctx.translate(left, pb); ctx.scale(sp, sp);
    ctx.lineJoin = 'round'; ctx.lineWidth = 18; ctx.strokeStyle = '#ffffff'; ctx.strokeText(L.price, 0, 0);
    ctx.fillStyle = RED; ctx.fillText(L.price, 0, 0);
    ctx.restore();
    ctx.restore();
  };
  // ── 밈 장면 (2026-12-04 사장님 "토큰 10배 더 써도 되니까 재밌고 후킹 제대로") ─────────────────────────
  // 카드 사진을 옆으로 넘기던 것(평균 1초 시청) 대신 딜마다 장면을 새로 그린다:
  //   흐린 제품 사진 바탕 + 실제 제품 사진 크게(천천히 확대) + 맨 위 밈 자막(타자 치듯) + 정가 '탕!' 빨간 줄 → 가격 촤르륵 떨어짐 →
  //   '카칭' 번쩍 + 할인 도장 쾅 + 이모지 터짐 → 반응 스티커('실화냐?!') 쾅, 장면마다 화면 흔들림 · 효과음(소리 트랙에 직접 만들어 섞음).
  // 끝장면은 오늘 딜 모아 보기 → 마지막 0.25초에 첫 장면(썸네일)으로 겹쳐 바뀐다 (릴스가 다시 돌 때 끊김 없이 = 다시 보기).
  const clamp01 = (x) => Math.max(0, Math.min(1, x));
  const easeOutBack = (x) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2); };
  const easeOut = (x) => 1 - Math.pow(1 - x, 3);
  const slamS = (s, at, len) => { const x = clamp01((s - at) / (len || 0.24)); return x <= 0 ? 0 : 2.3 - 1.3 * easeOutBack(x); }; // 크게 → 제자리 (살짝 넘침)
  const shakeOf = (s, evs) => { let a = 0; for (const [at, amp] of evs) { const d = s - at; if (d >= 0 && d < 0.32) a += amp * Math.pow(1 - d / 0.32, 2); } return a; };
  const fmtWon = (n) => Math.round(n).toLocaleString('ko-KR') + '원';
  const MF = (px) => '900 ' + px + 'px Pretendard, "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';
  const outline = (s, x, y, size, fill, stroke, lw, align) => {
    ctx.font = MF(size); ctx.textAlign = align || 'left'; ctx.lineJoin = 'round';
    if (lw) { ctx.lineWidth = lw; ctx.strokeStyle = stroke; ctx.strokeText(s, x, y); }
    ctx.fillStyle = fill; ctx.fillText(s, x, y);
  };
  const wrapLines = (text, size, maxW, maxLines) => { // '\n' 은 그대로, 넘치면 띄어쓰기에서 자름
    ctx.font = MF(size);
    const out = [];
    for (const para of String(text).split('\n')) {
      let cur = '';
      for (const w of para.split(' ')) {
        const nx = cur ? cur + ' ' + w : w;
        if (cur && ctx.measureText(nx).width > maxW) { out.push(cur); cur = w; } else cur = nx;
      }
      if (cur) out.push(cur);
    }
    return out.slice(0, maxLines);
  };
  const fitWrap = (text, big, small, maxW, maxLines) => {
    let size = big, lines = wrapLines(text, size, maxW, 9);
    while (size > small && (lines.length > maxLines || lines.some((l) => ctx.measureText(l).width > maxW))) { size -= 4; lines = wrapLines(text, size, maxW, 9); }
    return { size, lines: lines.slice(0, maxLines) };
  };
  const SFX = []; // [시각(초), 종류] — 소리 트랙에 섞는다
  const leadEndCv = new OffscreenCanvas(W, H); // 끝 → 첫 장면 이어 붙이기용
  if (MEME) {
    const texts = MEME.map((d) => [d.top, d.react, d.title, d.price, d.was, d.nowLabel, d.emoji].join('')).join('') + (o.outroMeme || '') + '정가원#0123456789,%할인놓치면손해지금저장📌💬댓글달면링크DM!오늘의꿀딜💸🔥💰🤑';
    await document.fonts.load(MF(100), texts).catch(() => null);
    await document.fonts.load('800 40px Pretendard', texts).catch(() => null);
  }
  const photos = window.photos || [];
  const prep = MEME ? MEME.map((d, i) => {
    const im = photos[i];
    if (!im) return null;
    const c = Array.isArray(d.crop) && d.crop.length === 4 && d.crop.every((v) => v >= 0 && v <= 1) && d.crop[2] > d.crop[0] && d.crop[3] > d.crop[1] ? d.crop : [0, 0, 1, 1];
    const sx = c[0] * im.width, sy = c[1] * im.height, sw = (c[2] - c[0]) * im.width, sh = (c[3] - c[1]) * im.height;
    const bw = 270, bh = 480, bgc = new OffscreenCanvas(bw, bh), g = bgc.getContext('2d');
    const k = Math.max(bw / sw, bh / sh), vw = bw / k, vh = bh / k;
    g.fillStyle = '#2a1d17'; g.fillRect(0, 0, bw, bh);
    g.filter = 'blur(9px) saturate(1.35)';
    g.drawImage(im, sx + (sw - vw) / 2, sy + (sh - vh) / 2, vw, vh, -24, -24, bw + 48, bh + 48);
    g.filter = 'none';
    const vg = g.createLinearGradient(0, 0, 0, bh);
    vg.addColorStop(0, 'rgba(20,12,8,0.72)'); vg.addColorStop(0.3, 'rgba(20,12,8,0.30)'); vg.addColorStop(0.62, 'rgba(20,12,8,0.30)'); vg.addColorStop(1, 'rgba(20,12,8,0.78)');
    g.fillStyle = vg; g.fillRect(0, 0, bw, bh);
    return { im, sx, sy, sw, sh, bg: bgc };
  }) : [];
  // 소리 시각 — 첫 장면(썸네일) 효과
  if (MEME && introDur) {
    SFX.push([0.02, 'boom'], [0.12, 'pop'], [0.3, 'hit'], [0.66, 'cash'], [Math.max(0, introDur - 0.14), 'whoosh']);
  }
  const sceneT = { cap: 0.04, was: 0.34, slash: 0.6, c0: 0.7, c1: 1.2, cash: 1.24, react: 1.56 };
  if (MEME) {
    MEME.forEach((d, k) => {
      const S = introDur + k * mD, hasWas = d.wasN && d.nowN && d.nowN < d.wasN;
      if (k) SFX.push([S - 0.06, 'whoosh']);
      SFX.push([S + 0.05, 'pop']);
      if (hasWas) {
        SFX.push([S + sceneT.was, 'tick'], [S + sceneT.slash, 'hit']);
        for (let q = sceneT.c0; q < sceneT.c1; q += 0.07) SFX.push([S + q, 'tick']);
        SFX.push([S + sceneT.cash, 'cash']);
      } else SFX.push([S + 0.5, 'cash']);
      SFX.push([S + sceneT.react, 'boom']);
    });
    const O = introDur + MEME.length * mD;
    SFX.push([O - 0.06, 'whoosh'], [O + 0.1, 'boom']);
    MEME.slice(0, 6).forEach((_, i) => SFX.push([O + 0.42 + i * 0.09, 'pop']));
    SFX.push([O + 1.15, 'cash']);
  }
  const accent = (THEMES[o.lead && o.lead.theme] || {}).bg || HONEY;
  const fitContain = (P, maxW, maxH) => { const k = Math.min(maxW / P.sw, maxH / P.sh); return [P.sw * k, P.sh * k]; };
  const memeBars = (k, fill) => {
    const n = MEME.length, x0 = 60, gap = 8, w = (W - x0 * 2 - gap * (n - 1)) / n, y = 236;
    for (let i = 0; i < n; i++) {
      const x = x0 + i * (w + gap);
      ctx.fillStyle = 'rgba(255,255,255,0.32)'; ctx.beginPath(); ctx.roundRect(x, y, w, 8, 4); ctx.fill();
      const f = i < k ? 1 : i === k ? fill : 0;
      if (f > 0) { ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.roundRect(x, y, Math.max(8, w * f), 8, 4); ctx.fill(); }
    }
  };
  const burstShape = (r1, r2, ox, oy, spikes) => {
    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i++) { const a = (i / (spikes * 2)) * Math.PI * 2, r = i % 2 ? r1 : r2; ctx.lineTo(ox + Math.cos(a) * r, oy + Math.sin(a) * r); }
    ctx.closePath();
  };
  const particles = (s, at, ox, oy, emo, seed) => {
    const d = s - at;
    if (d < 0 || d > 1.1) return;
    const list = [emo || '💸', '💸', '🔥', '💰', '✨'];
    ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (let i = 0; i < 22; i++) {
      const r1 = Math.sin(seed * 13.1 + i * 7.7) * 0.5 + 0.5, r2 = Math.sin(seed * 5.3 + i * 3.1) * 0.5 + 0.5;
      const ang = -Math.PI * (0.08 + 0.84 * r1), sp = 900 + 900 * r2;
      const x = ox + Math.cos(ang) * sp * d, y = oy + Math.sin(ang) * sp * d + 1800 * d * d;
      ctx.globalAlpha = clamp01(1.25 - d * 1.2);
      ctx.font = (54 + 40 * r2) + 'px "Apple Color Emoji", "Segoe UI Emoji", sans-serif';
      ctx.fillText(list[i % list.length], x, y);
    }
    ctx.restore();
  };
  const drawScene = (k, s) => {
    const d = MEME[k], P = prep[k], T = sceneT;
    const hasWas = d.wasN && d.nowN && d.nowN < d.wasN;
    const tCash = hasWas ? T.cash : 0.5;
    const sh = shakeOf(s, hasWas ? [[T.slash, 14], [T.cash, 26], [T.react, 18]] : [[tCash, 26], [T.react, 18]]);
    ctx.save();
    ctx.translate(sh * Math.sin(s * 97 + k * 3), sh * Math.cos(s * 131 + k * 5));
    // ① 흐린 제품 사진 바탕 (천천히 확대)
    const bz = 1.08 + 0.05 * (s / mD);
    ctx.drawImage(P.bg, (W - W * bz) / 2 - 30, (H - H * bz) / 2 - 30, W * bz + 60, H * bz + 60);
    // ② 제품 사진 — 원본 그대로(잘라 내지 않음), 들어올 때 크게 → 제자리, 머무는 동안 안에서 천천히 확대
    const [pw, ph] = fitContain(P, 900, 700), px = (W - pw) / 2, py = 560 + (700 - ph) / 2;
    const ent = clamp01(s / 0.24), z = 1.22 - 0.22 * easeOut(ent), rot = (k % 2 ? 1 : -1) * 0.022 * (0.4 + 0.6 * ent);
    ctx.save();
    ctx.translate(W / 2, py + ph / 2); ctx.rotate(rot); ctx.scale(z, z); ctx.translate(-W / 2, -(py + ph / 2));
    ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 50; ctx.shadowOffsetY = 22;
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.roundRect(px - 14, py - 14, pw + 28, ph + 28, 34); ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.save(); ctx.beginPath(); ctx.roundRect(px, py, pw, ph, 22); ctx.clip();
    const kb = 1 + 0.07 * (s / mD), vw = P.sw / kb, vh = P.sh / kb;
    ctx.drawImage(P.im, P.sx + (P.sw - vw) / 2, P.sy + (P.sh - vh) / 2, vw, vh, px, py, pw, ph);
    ctx.restore();
    // 순위 딱지
    const rk = '#' + (k + 1);
    ctx.font = MF(66);
    const rw = ctx.measureText(rk).width + 52;
    ctx.fillStyle = INK; ctx.beginPath(); ctx.roundRect(px - 30, py - 40, rw, 96, 30); ctx.fill();
    ctx.fillStyle = accent; ctx.textAlign = 'left'; ctx.fillText(rk, px - 4, py + 31);
    // 상품 이름 — 사진 아래 테두리에 걸친 진한 알약
    let ns = 48, name = d.title;
    ctx.font = MF(ns);
    while (ns > 36 && ctx.measureText(name).width > 760) { ns -= 2; ctx.font = MF(ns); }
    while (name.length > 4 && ctx.measureText(name).width > 760) name = name.slice(0, -2).trimEnd() + '…';
    const nw = ctx.measureText(name).width + 56;
    ctx.fillStyle = INK; ctx.beginPath(); ctx.roundRect(W / 2 - nw / 2, py + ph - 10, nw, 80, 40); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.fillText(name, W / 2, py + ph + 30 + ns * 0.36);
    ctx.restore();
    // ③ 할인 도장 — 가격이 다 떨어지는 순간 쾅
    if (d.pct >= 10 && d.pct < 100) {
      const sc = slamS(s, tCash, 0.26);
      if (sc > 0) {
        ctx.save();
        ctx.translate(Math.min(px + pw - 40, W - 175), py + 40); ctx.rotate(0.14); ctx.scale(sc, sc);
        ctx.fillStyle = 'rgba(42,29,23,0.9)'; burstShape(128, 152, 7, 11, 18); ctx.fill();
        ctx.fillStyle = RED; burstShape(128, 152, 0, 0, 18); ctx.fill();
        ctx.lineJoin = 'round'; ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 9; ctx.stroke();
        ctx.textAlign = 'center'; ctx.fillStyle = '#ffffff'; ctx.font = MF(104); ctx.fillText(d.pct + '%', 0, 26, 230);
        ctx.fillStyle = HONEY; ctx.font = MF(48); ctx.fillText('할인', 0, 86);
        ctx.restore();
      }
    }
    // ④ 맨 위 밈 자막 — 흰 글자 · 검은 테두리, 타자 치듯 나온다
    const cap = String(d.top || '').trim();
    if (cap) {
      let fw = fitWrap(cap, 92, 70, 940, 1); // 한 줄에 들어가면 한 줄로 (어색한 줄바꿈 방지)
      ctx.font = MF(fw.size);
      if (cap.includes('\n') || fw.lines.length > 1 || ctx.measureText(fw.lines[0] || '').width > 940) fw = fitWrap(cap, 92, 58, 930, 2);
      const { size, lines } = fw;
      const total = lines.join('').length, shown = Math.ceil(total * clamp01((s - T.cap) / 0.32));
      let used = 0;
      lines.forEach((ln, li) => {
        const part = ln.slice(0, Math.max(0, shown - used)); used += ln.length;
        if (part) outline(part, W / 2, 330 + size * 0.9 + li * size * 1.16, size, '#ffffff', '#111111', Math.round(size * 0.2), 'center');
      });
    }
    // ⑤ 정가 → '탕!' 빨간 줄 → 가격 촤르륵 → 카칭
    const left = 84;
    if (hasWas) {
      const a = clamp01((s - T.was) / 0.12);
      if (a > 0) {
        ctx.save(); ctx.globalAlpha = a;
        const lab = (d.wasLabel || '정가') + ' ';
        ctx.font = MF(56);
        const lw = ctx.measureText(lab).width, ww = ctx.measureText(d.was).width;
        outline(lab + d.was, left, 1396, 56, '#ffffff', '#111111', 12, 'left');
        const sl = clamp01((s - T.slash) / 0.1);
        if (sl > 0) {
          ctx.save(); ctx.translate(left + lw - 8, 1376); ctx.rotate(-0.08);
          ctx.fillStyle = RED; ctx.fillRect(0, -6, (ww + 24) * sl, 12);
          ctx.restore();
        }
        if (d.nowLabel && s > T.c0) {
          ctx.font = MF(44);
          const tw = ctx.measureText(d.nowLabel).width + 40, xx = left + lw + ww + 40;
          ctx.fillStyle = accent; ctx.beginPath(); ctx.roundRect(xx, 1338, tw, 70, 35); ctx.fill();
          ctx.fillStyle = INK; ctx.textAlign = 'left'; ctx.fillText(d.nowLabel, xx + 20, 1389);
        }
        ctx.restore();
      }
    }
    let priceText = null, ps = 1;
    if (hasWas && s >= T.c0) {
      const p = clamp01((s - T.c0) / (T.c1 - T.c0));
      priceText = p >= 1 ? d.price : fmtWon(d.wasN - (d.wasN - d.nowN) * easeOut(p));
      ps = s >= tCash ? slamS(s, tCash, 0.22) : 1;
    } else if (!hasWas && s >= tCash) { priceText = d.price; ps = slamS(s, tCash, 0.24); }
    if (priceText && ps > 0) {
      let size = 176;
      ctx.font = MF(size);
      while (size > 100 && ctx.measureText(d.price).width > 800) { size -= 6; ctx.font = MF(size); }
      ctx.save();
      ctx.translate(left, 1580); ctx.scale(ps, ps);
      outline(priceText, 0, 0, size, s >= tCash ? RED : '#ffffff', s >= tCash ? '#ffffff' : '#111111', 20, 'left');
      ctx.restore();
    }
    particles(s, tCash, left + 330, 1500, d.emoji, k + 1);
    // ⑥ 반응 스티커 — 쾅
    const react = String(d.react || '').trim();
    const rs = slamS(s, T.react, 0.24);
    if (react && rs > 0) {
      let size = 104;
      ctx.font = MF(size);
      while (size > 64 && ctx.measureText(react).width > 760) { size -= 4; ctx.font = MF(size); }
      const tw = ctx.measureText(react).width, bw2 = tw + 80, bh2 = size + 56;
      ctx.save();
      ctx.translate(W / 2 + (k % 2 ? 60 : -60), py + ph * 0.62); ctx.rotate(k % 2 ? 0.07 : -0.08); ctx.scale(rs, rs);
      ctx.fillStyle = 'rgba(0,0,0,0.55)'; ctx.beginPath(); ctx.roundRect(-bw2 / 2 + 9, -bh2 / 2 + 13, bw2, bh2, 30); ctx.fill();
      ctx.fillStyle = HONEY; ctx.beginPath(); ctx.roundRect(-bw2 / 2, -bh2 / 2, bw2, bh2, 30); ctx.fill();
      ctx.lineWidth = 8; ctx.strokeStyle = INK; ctx.stroke();
      ctx.fillStyle = INK; ctx.textAlign = 'center'; ctx.font = MF(size); ctx.fillText(react, 0, size * 0.36);
      ctx.restore();
    }
    // ⑦ 댓글 → 링크 DM 약속 (DM 이 될 때만)
    if (o.dmPopup) {
      const msg = '💬 댓글 달면 링크 DM!';
      ctx.font = '800 ' + popFont(40);
      const tw = ctx.measureText(msg).width, bw3 = tw + 60;
      const sc = 0.6 + 0.4 * easeOutBack(clamp01((s - 0.1) / 0.3));
      ctx.save(); ctx.translate(left + bw3 / 2 - 10, 1700); ctx.scale(sc, sc);
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.roundRect(-bw3 / 2, -40, bw3, 80, 40); ctx.fill();
      ctx.fillStyle = INK; ctx.textAlign = 'center'; ctx.fillText(msg, 0, 14);
      ctx.restore();
    }
    ctx.restore();
    memeBars(k, clamp01(s / mD));
    // 번쩍 — 들어올 때 · 카칭
    const fl = Math.max(0.6 * (1 - clamp01(s / 0.14)), 0.4 * (1 - clamp01((s - tCash) / 0.12)) * (s >= tCash ? 1 : 0));
    if (fl > 0) { ctx.fillStyle = 'rgba(255,255,255,' + fl.toFixed(3) + ')'; ctx.fillRect(0, 0, W, H); }
  };
  const drawOutro = (s) => {
    ctx.save();
    const sh = shakeOf(s, [[0.1, 22], [1.15, 14]]);
    ctx.translate(sh * Math.sin(s * 97), sh * Math.cos(s * 131));
    ctx.fillStyle = accent; ctx.fillRect(-40, -40, W + 80, H + 80);
    const gap = 46, drift = (s * 30) % gap;
    ctx.fillStyle = 'rgba(42,29,23,0.08)';
    for (let yy = -gap; yy < H + gap; yy += gap) for (let xx = -gap; xx < W + gap; xx += gap) { ctx.beginPath(); ctx.arc(xx + drift, yy + drift, 7, 0, Math.PI * 2); ctx.fill(); }
    // 큰 글자 (== 는 빨간 상자)
    const title = String(o.outroMeme || '놓치면 ==손해!==\n지금 저장 📌');
    const lines = title.split('\n').slice(0, 2);
    const ts = slamS(s, 0.06, 0.26);
    if (ts > 0) {
      ctx.save(); ctx.translate(W / 2, 470); ctx.scale(ts, ts); ctx.rotate(-0.03);
      lines.forEach((ln, li) => {
        const segs = ln.split(/(==[^=]+==)/).filter(Boolean).map((p) => (/^==.*==$/.test(p) ? { hi: true, s: p.slice(2, -2) } : { hi: false, s: p }));
        let size = 120; ctx.font = MF(size);
        const wOf = () => segs.reduce((a, g) => a + ctx.measureText(g.s).width + (g.hi ? 44 : 0), 0);
        while (size > 70 && wOf() > 920) { size -= 4; ctx.font = MF(size); }
        let x = -wOf() / 2; const y = (li - (lines.length - 1) / 2) * size * 1.2 + size * 0.36;
        for (const g of segs) {
          const w = ctx.measureText(g.s).width;
          if (g.hi) {
            ctx.fillStyle = 'rgba(42,29,23,0.9)'; ctx.beginPath(); ctx.roundRect(x + 6, y - size * 0.86 + 9, w + 44, size * 1.08, 20); ctx.fill();
            ctx.fillStyle = RED; ctx.beginPath(); ctx.roundRect(x, y - size * 0.86, w + 44, size * 1.08, 20); ctx.fill();
            ctx.fillStyle = '#ffffff'; ctx.textAlign = 'left'; ctx.fillText(g.s, x + 22, y);
            x += w + 44;
          } else { ctx.fillStyle = INK; ctx.textAlign = 'left'; ctx.fillText(g.s, x, y); x += w; }
        }
      });
      ctx.restore();
    }
    // 오늘 딜 모아 보기 (3 × 2, 차례로 톡톡)
    const show = MEME.slice(0, 6), cols = 3, cw2 = 290, chh = 290, gx = (W - cols * cw2 - (cols - 1) * 24) / 2;
    show.forEach((d, i) => {
      const P = prep[i]; if (!P) return;
      const sc = 0.4 + 0.6 * easeOutBack(clamp01((s - 0.42 - i * 0.09) / 0.26));
      if (s < 0.42 + i * 0.09) return;
      const cxx = gx + (i % cols) * (cw2 + 24) + cw2 / 2, cyy = 820 + Math.floor(i / cols) * (chh + 96) + chh / 2;
      ctx.save(); ctx.translate(cxx, cyy); ctx.rotate(((i * 37) % 7 - 3) * 0.012); ctx.scale(sc, sc);
      ctx.fillStyle = 'rgba(42,29,23,0.9)'; ctx.beginPath(); ctx.roundRect(-cw2 / 2 + 6, -chh / 2 + 9, cw2, chh, 26); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.roundRect(-cw2 / 2, -chh / 2, cw2, chh, 26); ctx.fill();
      ctx.save(); ctx.beginPath(); ctx.roundRect(-cw2 / 2 + 10, -chh / 2 + 10, cw2 - 20, chh - 20, 18); ctx.clip();
      const k2 = Math.max((cw2 - 20) / P.sw, (chh - 20) / P.sh), vw = (cw2 - 20) / k2, vh = (chh - 20) / k2;
      ctx.drawImage(P.im, P.sx + (P.sw - vw) / 2, P.sy + (P.sh - vh) / 2, vw, vh, -cw2 / 2 + 10, -chh / 2 + 10, cw2 - 20, chh - 20);
      ctx.restore();
      let fs = 50; ctx.font = MF(fs);
      while (fs > 30 && ctx.measureText(d.price).width > cw2 - 10) { fs -= 2; ctx.font = MF(fs); }
      outline(d.price, 0, chh / 2 + 52, fs, RED, '#ffffff', 12, 'center');
      ctx.restore();
    });
    const msg = o.dmPopup ? '💬 댓글 달면 링크 DM!' : '📌 저장해 두고 천천히 보기';
    const ms = slamS(s, 1.15, 0.24);
    if (ms > 0) {
      ctx.font = MF(62);
      const bw3 = ctx.measureText(msg).width + 80;
      ctx.save(); ctx.translate(W / 2, 1520); ctx.scale(ms, ms);
      ctx.fillStyle = 'rgba(42,29,23,0.9)'; ctx.beginPath(); ctx.roundRect(-bw3 / 2 + 6, -56, bw3, 112, 56); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.roundRect(-bw3 / 2, -62, bw3, 112, 56); ctx.fill();
      ctx.lineWidth = 7; ctx.strokeStyle = INK; ctx.stroke();
      ctx.fillStyle = INK; ctx.textAlign = 'center'; ctx.fillText(msg, 0, 16);
      ctx.restore();
    }
    ctx.restore();
    const fl = 0.55 * (1 - clamp01(s / 0.14));
    if (fl > 0) { ctx.fillStyle = 'rgba(255,255,255,' + fl.toFixed(3) + ')'; ctx.fillRect(0, 0, W, H); }
    // 마지막 0.25초: 첫 장면으로 겹쳐 바뀜 (다시 돌 때 끊김 없이)
    const lp = clamp01((s - (mOut - 0.25)) / 0.25);
    if (lp > 0 && o.lead && window.leadImg) { ctx.globalAlpha = lp; ctx.drawImage(leadEndCv, 0, 0); ctx.globalAlpha = 1; }
  };
  const drawMeme = (time) => {
    ctx.textBaseline = 'alphabetic';
    const k = Math.floor(time / mD);
    if (k < MEME.length) drawScene(k, time - k * mD);
    else drawOutro(time - MEME.length * mD);
  };
  if (MEME) {
    if (o.lead && window.leadImg) { drawLead(0); leadEndCv.getContext('2d').drawImage(cv, 0, 0); }
    drawMeme(0); first.getContext('2d').drawImage(cv, 0, 0); // 첫 장면 → 첫 딜로 넘어갈 때 쓰는 그림
  }
  const seekTo = (s) => new Promise((res) => {
    if (Math.abs(iv.currentTime - s) < 1e-6 && iv.readyState >= 2) return res();
    const done = () => { iv.removeEventListener('seeked', done); res(); };
    iv.addEventListener('seeked', done); iv.currentTime = s;
  });
  // 끝 0.5초는 카드 넘기듯 — 인트로가 왼쪽으로 나가고 표지 카드 화면이 오른쪽에서 들어온다 (글자가 겹쳐 보이지 않게)
  const drawIntro = async (time) => {
    const p = time > introDur - o.xfade ? ease(Math.min(1, (time - (introDur - o.xfade)) / o.xfade)) : 0;
    ctx.save();
    ctx.translate(-p * W, 0);
    if (o.lead && window.leadImg) {
      const sh = MEME ? shakeOf(time, [[0.02, 18], [0.3, 14], [0.66, 20]]) : 0;
      if (sh) ctx.translate(sh * Math.sin(time * 97), sh * Math.cos(time * 131));
      drawLead(time);
      const fl = MEME ? 0.5 * (1 - clamp01(time / 0.1)) * (time > 0 ? 1 : 0) : 0; // 첫 프레임(썸네일)은 깨끗하게
      if (fl > 0) { ctx.fillStyle = 'rgba(255,255,255,' + fl.toFixed(3) + ')'; ctx.fillRect(0, 0, W, H); }
    }
    else {
      await seekTo(time);
      const vw = iv.videoWidth, vh = iv.videoHeight, k = Math.max(W / vw, H / vh); // 꽉 채움 (넘치는 쪽은 잘림)
      ctx.drawImage(iv, (W - vw * k) / 2, (H - vh * k) / 2, vw * k, vh * k);
      drawHook();
    }
    ctx.restore();
    if (p > 0) ctx.drawImage(first, (1 - p) * W, 0);
  };

  // 영상 (H.264 High, 가변 비트레이트, 2초마다 키프레임)
  let err = null, avcC = null, asc = null;
  const vch = [], ach = [];
  const copyDesc = (d) => new Uint8Array(ArrayBuffer.isView(d) ? d.buffer.slice(d.byteOffset, d.byteOffset + d.byteLength) : d.slice(0));
  const venc = new VideoEncoder({
    output: (c, m) => { const d = new Uint8Array(c.byteLength); c.copyTo(d); vch.push({ k: c.type === 'key', t: c.timestamp, d }); if (!avcC && m?.decoderConfig?.description) avcC = copyDesc(m.decoderConfig.description); },
    error: (e) => { err = err || e; },
  });
  const vcfg = { codec: 'avc1.640028', width: W, height: H, bitrate: o.bitrate, framerate: FPS, bitrateMode: 'variable', latencyMode: 'quality', avc: { format: 'avc' } };
  if (!(await VideoEncoder.isConfigSupported(vcfg)).supported) throw new Error('이 브라우저는 H.264 인코딩을 못 해요');
  venc.configure(vcfg);
  for (let f = 0; f < frames; f++) {
    if (err) throw err;
    const time = f / FPS;
    if (time < introDur) await drawIntro(time); else if (MEME) drawMeme(time - introDur); else draw(time - introDur);
    const fr = new VideoFrame(cv, { timestamp: Math.round((f * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
    venc.encode(fr, { keyFrame: f % (FPS * 2) === 0 });
    fr.close();
    while (venc.encodeQueueSize > 6) await new Promise((r) => setTimeout(r, 2));
  }
  await venc.flush(); venc.close();
  if (err) throw err;
  if (!avcC) throw new Error('H.264 설정값(avcC)을 못 받았어요');
  for (let i = 1; i < vch.length; i++) if (vch[i].t <= vch[i - 1].t) throw new Error('프레임 순서가 뒤섞였어요 (B 프레임) — 지원하지 않는 인코더');

  // 소리 (AAC-LC 48kHz 스테레오) — 배경음악이 있으면 길이에 맞춰 섞고, 없으면 무음
  let audio = null, music = null;
  try {
    const SR = 48000, total_s = Math.round(total * SR);
    let pcm = null; // [왼쪽, 오른쪽] Float32Array
    if (window.musicBuf || SFX.length) {
      try {
        const off = new OfflineAudioContext(2, total_s, SR);
        const comp = off.createDynamicsCompressor(); comp.threshold.value = -12; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.15;
        comp.connect(off.destination);
        // 효과음 — 파일 없이 여기서 만든다 (휙 · 톡 · 틱 · 탕 · 카칭 · 쿵)
        const nb = off.createBuffer(1, SR, SR), nd = nb.getChannelData(0);
        let sd = 11; for (let i = 0; i < nd.length; i++) { sd = (sd * 1103515245 + 12345) & 0x7fffffff; nd[i] = (sd / 0x7fffffff) * 2 - 1; }
        const env = (g, at, peak, a, d) => { g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(peak, at + a); g.gain.exponentialRampToValueAtTime(0.0001, at + a + d); };
        const noise = (at, dur, type, f0, f1, peak, q) => {
          const s = off.createBufferSource(); s.buffer = nb;
          const f = off.createBiquadFilter(); f.type = type; f.Q.value = q || 1; f.frequency.setValueAtTime(f0, at); if (f1) f.frequency.exponentialRampToValueAtTime(f1, at + dur);
          const g = off.createGain(); env(g, at, peak, Math.min(0.12, dur * 0.4), dur);
          s.connect(f).connect(g).connect(comp); s.start(at); s.stop(at + dur + 0.2);
        };
        const tone = (at, type, f0, f1, dur, peak, a) => {
          const os = off.createOscillator(); os.type = type; os.frequency.setValueAtTime(f0, at); if (f1) os.frequency.exponentialRampToValueAtTime(f1, at + dur);
          const g = off.createGain(); env(g, at, peak, a || 0.004, dur);
          os.connect(g).connect(comp); os.start(at); os.stop(at + dur + 0.1);
        };
        for (const [at0, kind] of SFX) {
          const at = Math.max(0.001, at0);
          if (at > total - 0.05) continue;
          if (kind === 'whoosh') noise(at, 0.26, 'bandpass', 350, 5200, 0.55, 1.4);
          else if (kind === 'pop') tone(at, 'sine', 520, 1250, 0.09, 0.45);
          else if (kind === 'tick') tone(at, 'square', 1700, 0, 0.025, 0.07);
          else if (kind === 'hit') { tone(at, 'sine', 170, 42, 0.32, 0.9); noise(at, 0.06, 'highpass', 2500, 0, 0.5); }
          else if (kind === 'cash') { noise(at, 0.05, 'highpass', 4000, 0, 0.45); tone(at + 0.03, 'triangle', 2093, 0, 0.5, 0.32); tone(at + 0.1, 'triangle', 2637, 0, 0.6, 0.3); tone(at + 0.03, 'sine', 4186, 0, 0.3, 0.1); }
          else if (kind === 'boom') { tone(at, 'sine', 110, 34, 0.55, 1.0); noise(at, 0.22, 'lowpass', 900, 120, 0.5); }
        }
        if (SFX.length) music = { sfx: SFX.length };
        if (window.musicBuf) try { // 음악을 못 읽어도 효과음은 남긴다
        const buf = await off.decodeAudioData(musicBuf.slice(0)); // 48kHz 로 바꿔 준다
        const src = off.createBufferSource(); src.buffer = buf; src.loop = buf.duration < total;
        const g = off.createGain(), end = total, vol = SFX.length ? o.volume * 0.6 : o.volume; // 효과음이 있으면 음악은 조금 낮게
        g.gain.setValueAtTime(0, 0); g.gain.linearRampToValueAtTime(vol, 0.25);
        g.gain.setValueAtTime(vol, Math.max(0.3, end - 1.5)); g.gain.linearRampToValueAtTime(0, end);
        src.connect(g).connect(comp); src.start(0);
        music = { seconds: +buf.duration.toFixed(2), looped: src.loop, sfx: SFX.length };
        } catch (e) { music = SFX.length ? { sfx: SFX.length, music_error: String(e && e.message || e) } : { error: String(e && e.message || e) }; }
        const r = await off.startRendering();
        pcm = [r.getChannelData(0), r.getChannelData(1)];
      } catch (e) { music = { error: String(e && e.message || e) }; }
    }
    const aenc = new AudioEncoder({
      output: (c, m) => { const d = new Uint8Array(c.byteLength); c.copyTo(d); ach.push(d); if (!asc && m?.decoderConfig?.description) asc = copyDesc(m.decoderConfig.description); },
      error: (e) => { err = err || e; },
    });
    const acfg = { codec: 'mp4a.40.2', sampleRate: SR, numberOfChannels: 2, bitrate: 128000 };
    if (!(await AudioEncoder.isConfigSupported(acfg)).supported) throw new Error('AAC 인코딩을 못 해요');
    aenc.configure(acfg);
    for (let s = 0; s < total_s; s += 1024) {
      const nf = Math.min(1024, total_s - s), data = new Float32Array(nf * 2);
      if (pcm) { data.set(pcm[0].subarray(s, s + nf), 0); data.set(pcm[1].subarray(s, s + nf), nf); } // planar: 왼쪽 다음 오른쪽
      aenc.encode(new AudioData({ format: 'f32-planar', sampleRate: SR, numberOfFrames: nf, numberOfChannels: 2, timestamp: Math.round((s * 1e6) / SR), data }));
    }
    await aenc.flush(); aenc.close();
    if (err) throw err;
    audio = { sizes: ach.map((d) => d.length), asc: asc ? [...asc] : [0x11, 0x90] }; // 0x1190 = AAC-LC · 48kHz · 2ch
  } catch (e) { audio = { error: String(e && e.message || e) }; err = null; }

  // 한 덩어리로 (영상 다음 소리) — Node 가 잘라 받아 MP4 로 묶는다
  const parts = [...vch.map((c) => c.d), ...(audio.sizes ? ach : [])];
  const size = parts.reduce((s, p) => s + p.length, 0);
  const buf = new Uint8Array(size); let off = 0;
  for (const p of parts) { buf.set(p, off); off += p.length; }
  window.outBuf = buf;
  return {
    fps: FPS, frames, total, cards: n, meme: MEME ? { deals: MEME.length, scene_s: mD, outro_s: mOut, sfx: SFX.length } : null, bytes: size, intro: introDur ? +introDur.toFixed(2) : 0, music,
    avcC: [...avcC], vSizes: vch.map((c) => c.d.length), vKeys: vch.map((c, i) => (c.k ? i : -1)).filter((i) => i >= 0),
    audio,
  };
};
window.slice = (start, len) => new Promise((res) => {
  const r = new FileReader();
  r.onload = () => res(String(r.result).split(',')[1] || '');
  r.readAsDataURL(new Blob([outBuf.subarray(start, start + len)]));
});
// 만든 MP4 를 실제로 재생해 보기 — 길이 · 크기 · 프레임이 나오는지
window.check = (src) => new Promise((res) => {
  const v = document.getElementById('v');
  const done = (x) => { v.pause(); res(x); };
  const to = setTimeout(() => done({ ok: false, error: '재생 확인 시간 초과' }), 20000);
  v.onerror = () => { clearTimeout(to); done({ ok: false, error: 'MP4 를 열지 못했어요 (' + (v.error && v.error.code) + ')' }); };
  v.onloadedmetadata = async () => {
    const meta = { duration: v.duration, w: v.videoWidth, h: v.videoHeight };
    try { await v.play(); } catch (e) { clearTimeout(to); return done({ ok: false, error: '재생 실패 ' + e.message, ...meta }); }
    setTimeout(() => { clearTimeout(to); const q = v.getVideoPlaybackQuality(); done({ ok: v.currentTime > 0.3 && q.totalVideoFrames > 5, played: v.currentTime, decoded: q.totalVideoFrames, ...meta }); }, 1500);
  };
  v.src = src;
});
</script>`;

// ── MP4 묶기 (ftyp · moov · mdat, 1초마다 영상/소리 번갈아) ────────────────────────────────────────
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; };
const u16 = (n) => { const b = Buffer.alloc(2); b.writeUInt16BE(n & 0xffff); return b; };
const zeros = (n) => Buffer.alloc(n);
function box(type, ...payload) { const body = Buffer.concat(payload); return Buffer.concat([u32(8 + body.length), Buffer.from(type, 'latin1'), body]); }
function full(type, version, flags, ...payload) { return box(type, u32(((version & 0xff) << 24) | (flags & 0xffffff)), ...payload); }
const MATRIX = Buffer.concat([0x00010000, 0, 0, 0, 0x00010000, 0, 0, 0, 0x40000000].map(u32));
function desc(tag, body) { if (body.length > 127) throw new Error('esds 가 너무 길어요'); return Buffer.concat([Buffer.from([tag, body.length]), body]); }

function mux(meta, data) {
  const v = { ts: meta.fps * 1000, delta: 1000, sizes: meta.vSizes, keys: meta.vKeys };
  const a = meta.audio?.sizes ? { ts: 48000, delta: 1024, sizes: meta.audio.sizes, asc: Buffer.from(meta.audio.asc) } : null;
  const vBytes = v.sizes.reduce((s, x) => s + x, 0);
  // 샘플 위치 (data 안): 영상 먼저 다음 소리
  const vOff = []; let o = 0; for (const s of v.sizes) { vOff.push(o); o += s; }
  const aOff = []; if (a) for (const s of a.sizes) { aOff.push(o); o += s; }
  if (o !== data.length) throw new Error(`받은 데이터 크기가 안 맞아요 (${data.length} ≠ ${o})`);

  // 덩어리(chunk): 트랙마다 1초씩, 시작 시각 순서로
  const chunks = [];
  const per = (count, perChunk, track) => { for (let i = 0; i < count; i += perChunk) chunks.push({ track, first: i, n: Math.min(perChunk, count - i) }); };
  per(v.sizes.length, meta.fps, 'v');
  if (a) per(a.sizes.length, Math.ceil(48000 / 1024), 'a');
  const startSec = (c) => (c.track === 'v' ? c.first / meta.fps : (c.first * 1024) / 48000);
  chunks.sort((x, y) => startSec(x) - startSec(y) || (x.track === 'v' ? -1 : 1));

  const vDur = v.sizes.length * v.delta, aDur = a ? a.sizes.length * a.delta : 0;
  const movieMs = Math.ceil(Math.max(vDur / v.ts, a ? aDur / a.ts : 0) * 1000);

  const stsc = (list) => { // 같은 개수 덩어리는 한 줄로
    const rows = []; list.forEach((c, i) => { if (!rows.length || rows[rows.length - 1][1] !== c.n) rows.push([i + 1, c.n, 1]); });
    return full('stsc', 0, 0, u32(rows.length), ...rows.flat().map(u32));
  };
  const build = (base) => {
    // base = mdat 안 데이터가 파일에서 시작하는 위치 → 덩어리 위치 계산
    let pos = base; const off = new Map();
    for (const c of chunks) {
      off.set(c, pos);
      const sz = c.track === 'v' ? v.sizes : a.sizes;
      for (let i = c.first; i < c.first + c.n; i++) pos += sz[i];
    }
    const vc = chunks.filter((c) => c.track === 'v'), ac = chunks.filter((c) => c.track === 'a');
    const hdlr = (type, name) => full('hdlr', 0, 0, u32(0), Buffer.from(type, 'latin1'), zeros(12), Buffer.from(name + '\0', 'latin1'));
    const dinf = box('dinf', full('dref', 0, 0, u32(1), full('url ', 0, 1)));
    const mdhd = (ts, dur) => full('mdhd', 0, 0, u32(0), u32(0), u32(ts), u32(dur), u16(0x55c4), u16(0));
    const tkhd = (id, durMs, audio) => full('tkhd', 0, 3, u32(0), u32(0), u32(id), u32(0), u32(durMs), zeros(8), u16(0), u16(audio ? 1 : 0), u16(audio ? 0x0100 : 0), u16(0), MATRIX, u32(audio ? 0 : W << 16), u32(audio ? 0 : H << 16));
    const name = Buffer.alloc(32); name[0] = 'ggul reel'.length; name.write('ggul reel', 1, 'latin1');
    const avc1 = box('avc1', zeros(6), u16(1), u16(0), u16(0), zeros(12), u16(W), u16(H), u32(0x00480000), u32(0x00480000), u32(0), u16(1), name, u16(0x0018), u16(0xffff),
      box('avcC', Buffer.from(meta.avcC)), box('pasp', u32(1), u32(1)));
    const vtrak = box('trak',
      tkhd(1, Math.round((vDur / v.ts) * 1000), false),
      box('mdia', mdhd(v.ts, vDur), hdlr('vide', 'VideoHandler'),
        box('minf', full('vmhd', 0, 1, zeros(8)), dinf,
          box('stbl',
            full('stsd', 0, 0, u32(1), avc1),
            full('stts', 0, 0, u32(1), u32(v.sizes.length), u32(v.delta)),
            full('stss', 0, 0, u32(v.keys.length), ...v.keys.map((k) => u32(k + 1))),
            stsc(vc),
            full('stsz', 0, 0, u32(0), u32(v.sizes.length), ...v.sizes.map(u32)),
            full('stco', 0, 0, u32(vc.length), ...vc.map((c) => u32(off.get(c))))))));
    let atrak = Buffer.alloc(0);
    if (a) {
      const esds = full('esds', 0, 0, desc(0x03, Buffer.concat([u16(2), Buffer.from([0]),
        desc(0x04, Buffer.concat([Buffer.from([0x40, 0x15, 0, 0, 0]), u32(128000), u32(128000), desc(0x05, a.asc)])),
        desc(0x06, Buffer.from([0x02]))])));
      const mp4a = box('mp4a', zeros(6), u16(1), zeros(8), u16(2), u16(16), u16(0), u16(0), u32(48000 * 65536), esds);
      atrak = box('trak',
        tkhd(2, Math.round((aDur / a.ts) * 1000), true),
        box('mdia', mdhd(a.ts, aDur), hdlr('soun', 'SoundHandler'),
          box('minf', full('smhd', 0, 0, u16(0), u16(0)), dinf,
            box('stbl',
              full('stsd', 0, 0, u32(1), mp4a),
              full('stts', 0, 0, u32(1), u32(a.sizes.length), u32(a.delta)),
              stsc(ac),
              full('stsz', 0, 0, u32(0), u32(a.sizes.length), ...a.sizes.map(u32)),
              full('stco', 0, 0, u32(ac.length), ...ac.map((c) => u32(off.get(c))))))));
    }
    const mvhd = full('mvhd', 0, 0, u32(0), u32(0), u32(1000), u32(movieMs), u32(0x00010000), u16(0x0100), u16(0), zeros(8), MATRIX, zeros(24), u32(a ? 3 : 2));
    return box('moov', mvhd, vtrak, atrak);
  };
  const ftyp = box('ftyp', Buffer.from('isom', 'latin1'), u32(512), Buffer.from('isomiso2avc1mp41', 'latin1'));
  const probe = build(0); // 크기만 알려고 (위치 값은 크기에 영향 없음)
  const base = ftyp.length + probe.length + 8;
  const moov = build(base);
  if (moov.length !== probe.length) throw new Error('moov 크기 계산이 어긋났어요');
  // mdat 안 순서 = 덩어리 순서
  const body = [];
  for (const c of chunks) {
    const offs = c.track === 'v' ? vOff : aOff, sz = c.track === 'v' ? v.sizes : a.sizes;
    body.push(data.subarray(offs[c.first], offs[c.first + c.n - 1] + sz[c.first + c.n - 1]));
  }
  const mdatLen = 8 + data.length;
  return { mp4: Buffer.concat([ftyp, moov, u32(mdatLen), Buffer.from('mdat', 'latin1'), ...body]), movieMs, vBytes };
}

async function main() {
  if (args.media) await loadMedia(args.media); // 인트로 · 배경음악 고르기 (--intro · --music 을 직접 주면 그게 먼저)
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ggul-reel-'));
  const profile = path.join(tmp, 'profile');
  const pageFile = path.join(tmp, 'reel.html');
  const checkFile = path.join(tmp, 'check.mp4');
  fs.writeFileSync(pageFile, PAGE);
  const proc = spawn(findBrowser(), [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync', '--mute-audio',
    '--autoplay-policy=no-user-gesture-required',
    // 맥미니 무인 실행: 크롬이 키체인 암호 창을 띄우면 아무도 못 눌러 멈춘다 → 가짜 키체인 (render.mjs 와 같게)
    ...(process.platform === 'darwin' ? ['--use-mock-keychain', '--password-store=basic'] : []),
    'about:blank',
  ], { stdio: 'ignore', windowsHide: true });
  const cleanup = () => {
    try {
      if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true });
      else proc.kill('SIGKILL');
    } catch { /* 이미 닫힘 */ }
    for (let i = 0; i < 5; i++) {
      try { fs.rmSync(tmp, { recursive: true, force: true }); break; } catch { spawnSync(process.execPath, ['-e', 'setTimeout(()=>{},400)']); }
    }
  };

  try {
    const portFile = path.join(profile, 'DevToolsActivePort');
    let port = 0;
    for (let i = 0; i < 100 && !port; i++) {
      if (fs.existsSync(portFile)) port = Number(fs.readFileSync(portFile, 'utf8').split('\n')[0]) || 0;
      if (!port) await sleep(200);
    }
    if (!port) throw new Error('헤드리스 브라우저가 열리지 않았어요.');
    const base = `http://127.0.0.1:${port}`;
    let page = (await (await fetch(`${base}/json/list`)).json()).find((t) => t.type === 'page');
    if (!page) page = await (await fetch(`${base}/json/new?about:blank`, { method: 'PUT' })).json();
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((res, rej) => { ws.onopen = res; ws.onerror = () => rej(new Error('DevTools 연결 실패')); });
    let seq = 0;
    const pending = new Map(), waiters = [];
    ws.onmessage = (ev) => {
      const m = JSON.parse(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString('utf8'));
      if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); if (m.error) p.rej(new Error(m.error.message)); else p.res(m.result); }
      else if (m.method) for (let i = waiters.length - 1; i >= 0; i--) if (waiters[i].method === m.method) { waiters[i].res(m.params); waiters.splice(i, 1); }
    };
    const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
    const once = (method, ms = 30000) => new Promise((res, rej) => { waiters.push({ method, res }); setTimeout(() => rej(new Error(method + ' 기다리다 시간 초과')), ms); });
    const js = async (expression) => {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    };

    await send('Page.enable');
    const loaded = once('Page.loadEventFired');
    await send('Page.navigate', { url: pathToFileURL(pageFile).href });
    await loaded;
    if (!(await js('isSecureContext && typeof VideoEncoder === "function"'))) throw new Error('이 브라우저는 WebCodecs(VideoEncoder)를 못 써요.');

    let introOk = false;
    if (LEAD) { // 1등 딜 첫 장면 — 사진을 못 열면 예전 인트로(받아 둔 게 있으면)로
      try {
        const ext = path.extname(LEAD.file).toLowerCase(), mt = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
        const [lw, lh] = await js(`setLead(${JSON.stringify(`data:${mt};base64,` + fs.readFileSync(LEAD.file).toString('base64'))})`);
        const cr = LEAD.crop ?? [0, 0, 1, 1], uw = Math.round((cr[2] - cr[0]) * lw), uh = Math.round((cr[3] - cr[1]) * lh);
        if (!(Math.min(uw, uh) >= 600)) throw new Error(`사진이 첫 장면에 쓰기엔 작아요 (쓰는 부분 ${uw}×${uh}, 짧은 쪽 600px 부터)`);
        const { file, ...rest } = LEAD; OPT.lead = rest; introOk = true;
      } catch (e) {
        console.error(`⚠ 1등 딜 사진을 못 써요 (${e.message}) — 예전 꿀꿀이 인트로로 만들어요.`);
        await js('window.leadImg = null, true'); OPT.lead = null;
        if (!INTRO && args.media) { LEAD = null; await loadMedia(args.media); } // 인트로를 안 받아 뒀으니 지금 받는다
      }
    }
    if (INTRO && !OPT.lead) { // 매그내픽 인트로 — 못 열면 인트로 없이
      try {
        const iv = await js(`setIntro(${JSON.stringify('data:video/mp4;base64,' + INTRO.toString('base64'))})`);
        if (!(iv.duration >= 1)) throw new Error(`길이 ${iv.duration}초`);
        introOk = true;
      } catch (e) { console.error(`⚠ 인트로 영상을 못 써요 (${e.message}) — 인트로 없이 만들어요.`); await js(`document.getElementById('iv').removeAttribute('src'), true`); }
    }
    // 인트로가 있으면 표지 카드(01)는 빼고 바로 제품 카드부터 — 표지 제목은 인트로 위에 얹었으니 (--keep-cover 면 남김)
    const use = introOk && !args['keep-cover'] && files.length > 2 ? files.slice(1) : files;
    for (const f of use) {
      const b64 = fs.readFileSync(path.join(dir, f)).toString('base64');
      const [w, h] = await js(`addCard(${JSON.stringify('data:image/jpeg;base64,' + b64)})`);
      if (w !== 1080 || h !== 1350) console.error(`⚠ ${f} 크기가 ${w}×${h} 예요 (1080×1350 기준으로 늘이거나 줄여 넣음).`);
    }
    if (OPT.meme) { // 딜마다 진짜 제품 사진 — 원본(판매처) → 카드에서 찍은 사진 → 그 딜 카드 통째로
      let miss = 0;
      for (let i = 0; i < OPT.memeDeals.length; i++) {
        const cand = [...(MEME_SRC[i] || []), files[i + 1] ? { file: path.join(dir, files[i + 1]), crop: null, card: true } : null].filter(Boolean);
        let ok = false;
        for (const c of cand) {
          try {
            const ext = path.extname(c.file).toLowerCase(), mt = ext === '.png' ? 'image/png' : ext === '.webp' ? 'image/webp' : 'image/jpeg';
            const [pw, ph] = await js(`addPhoto(${i}, ${JSON.stringify(`data:${mt};base64,` + fs.readFileSync(c.file).toString('base64'))})`);
            const cr = c.crop ?? [0, 0, 1, 1];
            if (!c.card && Math.min((cr[2] - cr[0]) * pw, (cr[3] - cr[1]) * ph) < 280) continue; // 너무 작으면 다음 후보
            OPT.memeDeals[i].crop = c.crop; OPT.memeDeals[i].photo = c.card ? 'card' : path.basename(c.file); ok = true; break;
          } catch { /* 다음 후보 */ }
        }
        if (!ok) miss++;
      }
      if (miss) { console.error(`⚠ 밈 장면: 사진을 못 찾은 딜 ${miss}개 — 예전 카드 넘기기로 만들어요.`); OPT.meme = false; OPT.leadSec = num(args['lead-sec'], 2.2, 1, 5); OPT.xfade = 0.4; }
    }
    if (use.length !== files.length) OPT.coverSec = OPT.sec; // 첫 장도 제품 카드라 같은 시간
    if (!OPT.count && files.length >= 3) OPT.count = Math.min(10, files.length - 2); // cards.json 이 없으면 표지 · 마무리 빼고 센다
    if (MUSIC) await js(`setMusic(${JSON.stringify(`data:${mime(MUSIC_NAME)};base64,` + MUSIC.toString('base64'))})`);
    const t0 = Date.now();
    let meta;
    try { meta = await js(`build(${JSON.stringify(OPT)})`); }
    catch (e) {
      if (!OPT.meme) throw e;
      console.error(`⚠ 밈 장면 만들기 실패 (${e.message}) — 예전 카드 넘기기로 다시 만들어요.`);
      OPT.meme = false; OPT.leadSec = num(args['lead-sec'], 2.2, 1, 5); OPT.xfade = 0.4;
      meta = await js(`build(${JSON.stringify(OPT)})`);
    }
    if (meta.audio?.error) console.error(`⚠ 소리 트랙을 못 만들었어요 (${meta.audio.error}) — 영상만 넣어요. 인스타가 거절하면 이게 원인일 수 있어요.`);
    if (meta.music?.error) console.error(`⚠ 배경음악을 못 넣었어요 (${meta.music.error}) — 무음으로 만들어요.`);
    // 데이터 받기 (4MB 씩)
    const parts = [];
    for (let at = 0; at < meta.bytes; at += 4 * 1024 * 1024) parts.push(Buffer.from(await js(`slice(${at}, ${4 * 1024 * 1024})`), 'base64'));
    const data = Buffer.concat(parts);
    const { mp4, movieMs } = mux(meta, data);
    if (mp4.length > MAX_BYTES) throw new Error(`영상이 너무 커요 (${(mp4.length / 1048576).toFixed(1)}MB) — --mbps 를 낮춰 주세요.`);

    // 재생해 보기
    fs.writeFileSync(checkFile, mp4);
    const chk = await js(`check(${JSON.stringify(pathToFileURL(checkFile).href)})`);
    if (!chk.ok) throw new Error(`만든 영상이 재생되지 않아요 — ${chk.error ?? JSON.stringify(chk)}`);
    if (chk.w !== W || chk.h !== H) throw new Error(`영상 크기가 이상해요 (${chk.w}×${chk.h})`);
    if (Math.abs(chk.duration - meta.total) > 0.5) throw new Error(`영상 길이가 이상해요 (${chk.duration}초, ${meta.total}초여야 함)`);

    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, mp4);
    ws.close();
    console.log(JSON.stringify({
      ok: true, file: outFile, bytes: mp4.length, mb: +(mp4.length / 1048576).toFixed(2), seconds: +(movieMs / 1000).toFixed(2),
      size: `${W}x${H}`, fps: meta.fps, frames: meta.frames, cards: meta.cards, audio: !!meta.audio?.sizes, keyframes: meta.vKeys.length,
      intro_s: meta.intro, music: meta.music && !meta.music.error ? meta.music : false, hook: !!(meta.intro && OPT.hook),
      thumb_count: meta.intro && OPT.count ? OPT.count : null, // 썸네일(첫 장면)의 '꿀딜 N개'
      thumb_max_off: meta.intro && OPT.count && OPT.maxOff ? OPT.maxOff : null, // 그 옆 '최대 N%↓'
      lead: OPT.lead ? { theme: OPT.lead.theme || null, ref: OPT.lead.ref, title: OPT.lead.title, price: OPT.lead.price, pct: OPT.lead.pct, hook: OPT.lead.hook || '이 가격\n==실화?!==' } : null, // 첫 장면이 1등 딜이면 (--lead)
      meme: meta.meme ? { ...meta.meme, photos: OPT.memeDeals.map((x) => x.photo), react: OPT.memeDeals.map((x) => x.react) } : null, // 밈 장면으로 만들어졌으면
      dm_popup: !!OPT.dmPopup, // 제품 카드 내내 '💬 댓글 → 링크' 말풍선 (cards.json cta 가 있을 때만)
      media: { intro: meta.intro && !OPT.lead ? MEDIA.intro : null, music: meta.music && !meta.music.error ? MEDIA.music : null },
      took_s: Math.round((Date.now() - t0) / 1000),
    }, null, 2));
  } finally {
    cleanup();
  }
}

main().catch((e) => { console.error('릴스 영상 만들기 실패:', e.message); process.exit(1); });
