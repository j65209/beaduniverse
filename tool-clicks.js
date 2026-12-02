/* 업무용 툴 — 누가 얼마나 눌렀는지 (2026-12-01 사장님 "대표한테만 보이게 누가 클릭을 자주했는지. 클릭을 하는사람들. 클릭률도 마우스오버로 볼 수 있게 해줘. 시계 아이콘만들어주고")
   · 기록: 업무용 툴 카드를 누르면 누구나 tool_click_add(카드 key, 고른 이름) 한 줄 — 표 tool_clicks 는 화면에서 직접 못 읽음.
   · 보기: 대표 PIN(관리자) 화면에만 카드 오른쪽 아래 🕒 → 마우스를 올리면(휴대폰은 누르면) 최근 30일 횟수 · 업무용 툴 전체 중 비율 · 누른 사람별 횟수 · 마지막 누른 때.
     읽기는 tool_click_stats(대표 PIN) 로만 — 보기 PIN 으로는 서버가 거절한다.
   · 관리자 전용 폴더는 대상 아님 (사장님 "관리자 전용은 냅둬"). */
(function () {
'use strict';
try { if (window.parent !== window) return; } catch (e) { return; }
if (/[?&]embed=/.test(location.search) || window.BBToolClicks) return;
const ls = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const ready = () => typeof SUPABASE_URL !== 'undefined' && typeof _sbHeaders === 'function';
const me = () => ls('brightbeed_unlocked') === '1' ? String(ls('brightbeed_diary_me') || '').trim().slice(0, 40) : '';
const boss = () => ls('brightbeed_unlocked') === '1' && typeof isMaster === 'function' && isMaster() && typeof PIN_MASTER !== 'undefined';
const CARD = '#viewHome .sub-modules-tools > .sub-modules > .sub-module';
const keyOf = el => { const c = [...el.classList].find(x => /^m-/.test(x)); return c ? c.slice(2) : ''; };
const E = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
async function rpc(fn, body) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {method: 'POST', headers: _sbHeaders(), body: JSON.stringify(body), cache: 'no-store', keepalive: true});
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const t = await r.text(); return t ? JSON.parse(t) : null;
}

// ① 기록 — 카드 안 어디를 눌러도 한 번 (🕒 누름은 빼고)
document.addEventListener('click', e => {
  if (e.target.closest('.tc-clock')) return;
  const c = e.target.closest(CARD); if (!c || !ready() || ls('brightbeed_unlocked') !== '1') return;
  const k = keyOf(c); if (!k) return;
  rpc('tool_click_add', {p_key: k, p_name: me()}).then(() => { stats = null; }).catch(() => {});
}, true);

// ② 대표 화면 — 🕒 와 마우스오버 창
let stats = null, at = 0, loading = null;
async function load(force) {
  if (!force && stats && Date.now() - at < 60e3) return stats;
  if (loading) return loading;
  loading = rpc('tool_click_stats', {p_pin: PIN_MASTER, p_days: 30})
    .then(x => { stats = x; at = Date.now(); return x; })
    .catch(() => stats)
    .finally(() => { loading = null; });
  return loading;
}
const ago = t => {
  const m = Math.floor((Date.now() - new Date(t).getTime()) / 6e4);
  if (m < 1) return '방금'; if (m < 60) return m + '분 전';
  const h = Math.floor(m / 60); if (h < 24) return h + '시간 전';
  return Math.floor(h / 24) + '일 전';
};
function css() {
  if (document.getElementById('tcCss')) return;
  const s = document.createElement('style'); s.id = 'tcCss';
  s.textContent = `.tc-clock{position:absolute;right:8px;bottom:7px;z-index:2;width:22px;height:22px;display:flex;align-items:center;justify-content:center;border:0;border-radius:50%;background:transparent;color:var(--text-3,#999);cursor:help;padding:0}
.tc-clock:hover,.tc-clock.on{background:var(--bg-2,#f2f2f2);color:var(--text-0,#111)}
.tc-clock svg{width:14px;height:14px}
.tc-clock b{position:absolute;top:-3px;right:-5px;font:700 9.5px/1 var(--mono,monospace);color:var(--text-2,#777)}
/* 업무용 툴 알약 버튼 안에서는 글자 위에 겹치지 않게 줄 안(오른쪽 끝)에 — 2026-12-02 휴대폰에서 글자 끝을 가림 */
#viewHome .sub-modules-tools .sub-module{min-width:0}
#viewHome .sub-modules-tools .sub-module-title{min-width:0}
#viewHome .sub-modules-tools .sub-module > .tc-clock{position:relative;right:auto;bottom:auto;flex:0 0 auto;width:auto;min-width:20px;height:20px;gap:1px;margin:0 -6px 0 auto;padding:0 3px;border-radius:10px}
#viewHome .sub-modules-tools .sub-module > .tc-clock b{position:static;font-size:10px}
#tcPop{position:fixed;z-index:9999;width:250px;max-height:60vh;overflow:auto;background:var(--bg-1,#fff);color:var(--text-0,#111);border:1px solid var(--line-2,#ddd);border-radius:10px;box-shadow:0 8px 28px rgba(0,0,0,.16);padding:12px 14px;font:13px/1.5 var(--sans,-apple-system,"Apple SD Gothic Neo","Malgun Gothic",sans-serif);pointer-events:auto}
#tcPop[hidden]{display:none}
#tcPop .h{font-weight:700;margin-bottom:6px;word-break:keep-all}
#tcPop .big{font-size:20px;font-weight:800;letter-spacing:-.02em}
#tcPop .s{color:var(--text-3,#888);font-size:12px}
#tcPop ul{list-style:none;margin:8px 0 0;padding:8px 0 0;border-top:1px solid var(--line,#eee)}
#tcPop li{display:flex;gap:8px;align-items:baseline;padding:2px 0}
#tcPop li .n{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
#tcPop li .c{font-weight:700;font-variant-numeric:tabular-nums}
#tcPop li .t{color:var(--text-3,#888);font-size:11.5px;min-width:52px;text-align:right}`;
  document.head.appendChild(s);
}
const ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
let pop = null, cur = null, hideT = 0;
function popEl() {
  if (pop) return pop;
  pop = document.createElement('div'); pop.id = 'tcPop'; pop.hidden = true; pop.setAttribute('role', 'tooltip');
  pop.addEventListener('mouseenter', () => clearTimeout(hideT));
  pop.addEventListener('mouseleave', () => hide());
  document.body.appendChild(pop); return pop;
}
function body(card, x) {
  const k = keyOf(card), title = (card.querySelector('.sub-module-title') || {}).textContent || k;
  if (!x) return `<div class="h">${E(title)}</div><div class="s">불러오는 중…</div>`;
  const t = (x.tools || {})[k], total = +x.total || 0, n = t ? +t.n : 0;
  const pct = total ? Math.round(n / total * 1000) / 10 : 0;
  const people = t && Array.isArray(t.people) ? t.people : [];
  const staff = typeof activeStaff === 'function' ? activeStaff().length : 0;
  let h = `<div class="h">${E(title)}</div>`;
  if (!n) return h + `<div class="s">최근 ${x.days}일 동안 누른 사람이 없어요</div><div class="s">12월 1일부터 세기 시작했어요</div>`;
  h += `<div><span class="big">${n}회</span> <span class="s">최근 ${x.days}일</span></div>`;
  h += `<div class="s">업무용 툴 전체 클릭의 ${pct}% · 누른 사람 ${people.length}명${staff ? ` / 직원 ${staff}명` : ''}</div>`;
  h += `<div class="s">마지막 ${E(ago(t.last))}</div><ul>`;
  people.forEach(p => { h += `<li><span class="n">${E(p.name)}</span><span class="c">${p.n}회</span><span class="t">${E(ago(p.last))}</span></li>`; });
  return h + '</ul>';
}
function place(btn) {
  const r = btn.getBoundingClientRect(), p = popEl(), w = 250;
  let left = Math.min(window.innerWidth - w - 8, Math.max(8, r.right - w));
  p.style.left = left + 'px';
  const below = r.bottom + 6, hgt = p.offsetHeight || 160;
  p.style.top = (below + hgt > window.innerHeight - 8 ? Math.max(8, r.top - hgt - 6) : below) + 'px';
}
async function show(btn) {
  clearTimeout(hideT);
  const card = btn.closest('.sub-module'); if (!card) return;
  document.querySelectorAll('.tc-clock.on').forEach(b => b !== btn && b.classList.remove('on'));
  cur = btn; btn.classList.add('on');
  const p = popEl(); p.innerHTML = body(card, stats); p.hidden = false; place(btn);
  const x = await load(); if (cur !== btn) return;
  p.innerHTML = body(card, x); place(btn);
}
function hide(now) {
  clearTimeout(hideT);
  hideT = setTimeout(() => { if (pop) pop.hidden = true; if (cur) cur.classList.remove('on'); cur = null; }, now ? 0 : 180);
}
function paint() {
  const on = boss();
  document.querySelectorAll(CARD).forEach(c => {
    let b = c.querySelector(':scope > .tc-clock');
    if (!on) { if (b) b.remove(); return; }
    if (!b) {
      b = document.createElement('button'); b.type = 'button'; b.className = 'tc-clock'; b.title = ''; b.setAttribute('aria-label', '누른 기록 보기');
      b.innerHTML = ICON;
      b.addEventListener('mouseenter', () => show(b));
      b.addEventListener('mouseleave', () => hide());
      b.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); if (cur === b && pop && !pop.hidden) hide(true); else show(b); });
      c.appendChild(b);
    }
  });
  if (!on && pop) pop.hidden = true;
}
document.addEventListener('click', e => { if (cur && !e.target.closest('.tc-clock') && !e.target.closest('#tcPop')) hide(true); });
window.addEventListener('scroll', () => { if (cur) hide(true); }, {passive: true});
function boot() {
  css(); paint();
  if (boss()) load(true);
  setInterval(() => { paint(); if (boss() && !document.hidden) load(); }, 60e3);
  window.addEventListener('storage', e => { if (/brightbeed_(unlocked|role)|ROLE/i.test(e.key || '')) paint(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) paint(); });
}
window.BBToolClicks = {paint, load};
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else boot();
})();
