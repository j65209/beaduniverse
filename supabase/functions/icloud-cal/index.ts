// 대표 캘린더에 아이클라우드 일정 함께 띄우기 (2026-11-30 사장님 "아이클라우드도 띄워줘").
// 아이클라우드 캘린더 '공개 캘린더' 링크(webcal://…icloud.com/published/…)를 표 ceo_ical_links 에 둔다
// (RLS 켜고 정책 없음 = 공개 키로 못 읽음, 이 함수만 서비스 키로 읽음 — 링크는 레포·app_kv 에 두지 않는다).
// GET → {ok, events:[{id,title,date,time,memo,createdBy,category:'icloud'}], at}. 읽기만(오피스에서 아이클라우드로 쓰지 않음).
// 시각은 한국 시간으로 바꿔 날짜 · 'HH:MM'. 반복 일정(RRULE)은 90일 전 ~ 400일 뒤까지 펼침, 빠진 날(EXDATE) · 바꾼 회차(RECURRENCE-ID) 반영.
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-office-act',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Max-Age': '86400',
};
const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'private, max-age=120' } });

const DAY = 86400000;
const KST = 9 * 3600000;
const pad = (n: number) => String(n).padStart(2, '0');

// 벽시계 시각(연월일시분) — 계산은 UTC 메서드로 '가짜 UTC' 로 한다
type Wall = { y: number; mo: number; d: number; h: number; mi: number };
const wallMs = (w: Wall) => Date.UTC(w.y, w.mo - 1, w.d, w.h, w.mi);
const msWall = (ms: number): Wall => { const t = new Date(ms); return { y: t.getUTCFullYear(), mo: t.getUTCMonth() + 1, d: t.getUTCDate(), h: t.getUTCHours(), mi: t.getUTCMinutes() }; };
const wallKey = (w: Wall) => `${w.y}${pad(w.mo)}${pad(w.d)}T${pad(w.h)}${pad(w.mi)}`;

// 그 시간대의 벽시계 → 실제 시각(ms)
function tzOffset(tz: string, ms: number): number {
  try {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const p: Record<string, number> = {};
    for (const x of f.formatToParts(new Date(ms))) if (x.type !== 'literal') p[x.type] = +x.value;
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - ms;
  } catch { return KST; }
}
function realMs(w: Wall, tz: string | null, utc: boolean): number {
  const fake = wallMs(w);
  if (utc) return fake;
  const zone = tz || 'Asia/Seoul';
  let ms = fake - tzOffset(zone, fake);
  ms = fake - tzOffset(zone, ms);
  return ms;
}

type Prop = { params: Record<string, string>; value: string };
type VEvent = Record<string, Prop[]>;

function parseICS(text: string): VEvent[] {
  const lines = text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  const out: VEvent[] = [];
  let cur: VEvent | null = null;
  let depth = 0; // VEVENT 안의 VALARM 등은 건너뜀
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { cur = {}; depth = 0; continue; }
    if (line === 'END:VEVENT') { if (cur) out.push(cur); cur = null; continue; }
    if (!cur) continue;
    if (line.startsWith('BEGIN:')) { depth++; continue; }
    if (line.startsWith('END:')) { depth--; continue; }
    if (depth > 0) continue;
    const i = line.indexOf(':');
    if (i < 0) continue;
    const head = line.slice(0, i).split(';');
    const name = head[0].toUpperCase();
    const params: Record<string, string> = {};
    for (const h of head.slice(1)) { const j = h.indexOf('='); if (j > 0) params[h.slice(0, j).toUpperCase()] = h.slice(j + 1).replace(/^"|"$/g, ''); }
    (cur[name] = cur[name] || []).push({ params, value: line.slice(i + 1) });
  }
  return out;
}
const txt = (s: string) => s.replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1').trim();

type DT = { w: Wall; allDay: boolean; tz: string | null; utc: boolean };
function parseDT(p: Prop | undefined): DT | null {
  if (!p) return null;
  const m = p.value.match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?/);
  if (!m) return null;
  const allDay = !m[4];
  return { w: { y: +m[1], mo: +m[2], d: +m[3], h: allDay ? 0 : +m[4], mi: allDay ? 0 : +m[5] }, allDay, tz: p.params.TZID || null, utc: !!m[7] };
}

const DOW: Record<string, number> = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };

// 반복 회차(벽시계) 펼치기. untilMs 는 실제 시각.
function expand(start: DT, rule: string, to: number): Wall[] {
  const r: Record<string, string> = {};
  for (const kv of rule.split(';')) { const [k, v] = kv.split('='); if (k && v) r[k.toUpperCase()] = v; }
  const freq = r.FREQ;
  const interval = Math.max(1, +(r.INTERVAL || 1));
  const count = r.COUNT ? +r.COUNT : Infinity;
  let until = to;
  if (r.UNTIL) { const u = parseDT({ params: {}, value: r.UNTIL }); if (u) until = Math.min(to, u.utc ? wallMs(u.w) : realMs(u.allDay ? { ...u.w, h: 23, mi: 59 } : u.w, start.tz, false)); }
  const byday = (r.BYDAY || '').split(',').filter(Boolean).map((s) => { const m = s.match(/^([+-]?\d+)?([A-Z]{2})$/); return m ? { n: m[1] ? +m[1] : 0, dow: DOW[m[2]] } : null; }).filter(Boolean) as { n: number; dow: number }[];
  const bymd = (r.BYMONTHDAY || '').split(',').filter(Boolean).map(Number);
  const s = start.w;
  const out: Wall[] = [];
  const startFake = wallMs(s);
  const push = (w: Wall) => {
    if (wallMs(w) < startFake) return true;
    if (realMs(w, start.tz, start.utc) > until) return false;
    out.push(w);
    return out.length < count && out.length < 1500;
  };
  const withTime = (y: number, mo: number, d: number): Wall | null => {
    const t = new Date(Date.UTC(y, mo - 1, d));
    if (t.getUTCMonth() !== mo - 1) return null; // 31일 없는 달 등
    return { y, mo, d, h: s.h, mi: s.mi };
  };
  for (let k = 0; k < 3000; k++) {
    if (freq === 'DAILY') {
      if (!push(msWall(startFake + k * interval * DAY))) break;
    } else if (freq === 'WEEKLY') {
      const days = byday.length ? byday.map((b) => b.dow).sort((a, b) => a - b) : [new Date(startFake).getUTCDay()];
      const weekStart = startFake - new Date(startFake).getUTCDay() * DAY + k * interval * 7 * DAY;
      let go = true;
      for (const dw of days) { if (!push(msWall(weekStart + dw * DAY))) { go = false; break; } }
      if (!go) break;
    } else if (freq === 'MONTHLY' || freq === 'YEARLY') {
      const step = freq === 'MONTHLY' ? k * interval : k * interval * 12;
      const mIdx = s.mo - 1 + step;
      const y = s.y + Math.floor(mIdx / 12), mo = (mIdx % 12) + 1;
      const cands: Wall[] = [];
      if (freq === 'MONTHLY' && byday.length) {
        const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
        for (const b of byday) {
          const all: number[] = [];
          for (let d = 1; d <= last; d++) if (new Date(Date.UTC(y, mo - 1, d)).getUTCDay() === b.dow) all.push(d);
          const pick = b.n > 0 ? [all[b.n - 1]] : b.n < 0 ? [all[all.length + b.n]] : all;
          for (const d of pick) if (d) cands.push({ y, mo, d, h: s.h, mi: s.mi });
        }
      } else if (freq === 'MONTHLY' && bymd.length) {
        const last = new Date(Date.UTC(y, mo, 0)).getUTCDate();
        for (const md of bymd) { const d = md > 0 ? md : last + md + 1; const w = withTime(y, mo, d); if (w) cands.push(w); }
      } else {
        const w = withTime(y, mo, s.d); if (w) cands.push(w);
      }
      cands.sort((a, b) => wallMs(a) - wallMs(b));
      let go = true;
      for (const w of cands) { if (!push(w)) { go = false; break; } }
      if (!go) break;
      if (realMs({ y, mo, d: 1, h: 0, mi: 0 }, start.tz, start.utc) > until) break;
    } else {
      push(s); break;
    }
  }
  return out;
}

type Out = { id: string; title: string; date: string; time: string; memo: string; createdBy: string; category: 'icloud' };

function kstParts(ms: number) { const t = new Date(ms + KST); return { date: `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`, time: `${pad(t.getUTCHours())}:${pad(t.getUTCMinutes())}` }; }

function toEvents(vevs: VEvent[], who: string, from: number, to: number): Out[] {
  const out: Out[] = [];
  // 바꾼 회차: UID → 원래 회차 키 모음
  const moved = new Map<string, Set<string>>();
  for (const v of vevs) {
    const rid = parseDT(v['RECURRENCE-ID']?.[0]);
    const uid = v.UID?.[0]?.value || '';
    if (rid && uid) { if (!moved.has(uid)) moved.set(uid, new Set()); moved.get(uid)!.add(wallKey(rid.w).slice(0, rid.allDay ? 8 : 13)); }
  }
  for (const v of vevs) {
    if ((v.STATUS?.[0]?.value || '').toUpperCase() === 'CANCELLED') continue;
    const st = parseDT(v.DTSTART?.[0]);
    if (!st) continue;
    const uid = v.UID?.[0]?.value || Math.random().toString(36).slice(2);
    const title = txt(v.SUMMARY?.[0]?.value || '') || '(제목 없음)';
    const loc = txt(v.LOCATION?.[0]?.value || '');
    const en = parseDT(v.DTEND?.[0]);
    // 종일 일정 길이(일) — DTEND 는 다음 날(배타)
    let spanDays = 1;
    if (st.allDay && en) spanDays = Math.max(1, Math.min(31, Math.round((wallMs(en.w) - wallMs(st.w)) / DAY)));
    const isOverride = !!v['RECURRENCE-ID'];
    const rule = !isOverride ? v.RRULE?.[0]?.value : undefined;
    let occ: Wall[] = rule ? expand(st, rule, to) : [st.w];
    if (rule) {
      const ex = new Set<string>();
      for (const p of v.EXDATE || []) for (const one of p.value.split(',')) { const d = parseDT({ params: p.params, value: one }); if (d) ex.add(wallKey(d.w).slice(0, st.allDay ? 8 : 13)); }
      const mv = moved.get(uid);
      occ = occ.filter((w) => { const k = wallKey(w).slice(0, st.allDay ? 8 : 13); return !ex.has(k) && !(mv && mv.has(k)); });
    }
    for (const w of occ) {
      if (st.allDay) {
        for (let i = 0; i < spanDays; i++) {
          const dw = msWall(wallMs(w) + i * DAY);
          const at = wallMs(dw) - KST; // 대충 한국 자정
          if (at < from || at > to) continue;
          const date = `${dw.y}-${pad(dw.mo)}-${pad(dw.d)}`;
          out.push({ id: `ical:${who}:${uid}:${date}`, title, date, time: '', memo: loc, createdBy: who, category: 'icloud' });
        }
      } else {
        const ms = realMs(w, st.tz, st.utc);
        if (ms < from || ms > to) continue;
        const { date, time } = kstParts(ms);
        out.push({ id: `ical:${who}:${uid}:${date}T${time}`, title, date, time, memo: loc, createdBy: who, category: 'icloud' });
      }
    }
  }
  return out;
}

function feedUrl(raw: string): string | null {
  try {
    const u = new URL(raw.trim().replace(/^webcals?:\/\//i, 'https://'));
    if (u.protocol !== 'https:' || u.username || u.password || (u.port && u.port !== '443')) return null;
    if (!/(^|\.)icloud\.com$/i.test(u.hostname)) return null;
    return u.toString();
  } catch { return null; }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'GET') return json({ ok: false, error: 'GET only' }, 405);
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { data: links, error } = await sb.from('ceo_ical_links').select('who,url').eq('active', true);
  if (error) return json({ ok: false, error: error.message }, 500);
  const now = Date.now();
  const from = now - 90 * DAY, to = now + 400 * DAY;
  const events: Out[] = [];
  const errors: string[] = [];
  await Promise.all((links || []).map(async (l: { who: string; url: string }) => {
    const url = feedUrl(l.url);
    if (!url) { errors.push(`${l.who}: 아이클라우드 링크가 아님`); return; }
    try {
      const r = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (Macintosh) Calendar' }, redirect: 'follow' });
      if (!r.ok) { errors.push(`${l.who}: HTTP ${r.status}`); return; }
      if (!/(^|\.)icloud\.com$/i.test(new URL(r.url).hostname)) { errors.push(`${l.who}: 다른 곳으로 옮겨짐`); return; }
      const text = (await r.text()).slice(0, 5_000_000);
      events.push(...toEvents(parseICS(text), l.who, from, to));
    } catch (e) { errors.push(`${l.who}: ${String((e as Error).message || e)}`); }
  }));
  return json({ ok: true, events, errors, at: new Date(now).toISOString() });
});
