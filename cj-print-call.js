/* 파일 접수 → 사장님 출력 알림 (2026-12-04 사장님 "파일 접수 오피스에서 직원이 넣으면 나한테 출력해주세요! 알림뜨게해줘")
   · 직원이 CS팀 [대한통운] 탭에서 파일 접수를 하면(cj_bookings kind='file') 전승훈 화면 오른쪽 아래에 카드 + 크롬 알림.
     카드 [🖨 지금 출력] = 그 묶음의 출력 전 운송장을 대한통운 탭과 같은 인쇄(cjbPrintIds) 로 바로 연다. 크롬 알림을 눌러도 바로 인쇄 창.
   · 보이는 조건 = 출고지 담당 — 오피스 건은 전승훈, 물류 건은 김성군 (12-04). 담당이 직접 올린 묶음은 안 띄운다.
   · 대상 = 최근 2일 파일 접수 중 운송장번호가 있고 · 살아 있고(booked/unknown) · 아직 아무도 안 뽑은 줄. 누가 뽑으면(직원이 뽑아도) 카드에서 저절로 빠진다.
   · [나중에] = 그 묶음을 이 PC 에서 숨김 (그 묶음에 줄이 더 붙으면 다시 뜸). 크롬 알림은 묶음마다 이 PC 에서 한 번.
   · 새로 읽는 때: cj_bookings 가 바뀌면(OfficeLive) · 1분마다 · 화면을 다시 볼 때. 서버는 cj 함수 'list' 그대로 (새 서버 일 없음). */
(function () {
  'use strict';
  try { if (window.parent !== window) return; } catch (e) { return; }
  if (window.CjPrintCall) return;
  var OWNER = '전승훈';
  var PWHO = {office: '전승훈', lg: '김성군'};   // 12-04 출고지별 출력 담당 — 오피스 건은 전승훈, 물류 건은 김성군 화면에만 (index.html CJB_PWHO 와 같음)
  var FN = 'https://db.beaduniverse.kr/functions/v1/cj';
  var KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoiYW5vbiIsImlzcyI6InN1cGFiYXNlIiwiaWF0IjoxNzk2MDg0Mjk1LCJleHAiOjE5NTM3NjQyOTV9.3kjk4GYxudPs3rhPbu2nwjO6fTICYRXCfYgOSMu1b7o';
  var SKIP = 'bb_cjpc_skip', TOLD = 'bb_cjpc_told';
  var groups = [], busy = false, el = null, hooked = false, printing = false;

  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }
  function obj(k) { try { var o = JSON.parse(ls(k) || '{}'); return o && typeof o === 'object' ? o : {}; } catch (e) { return {}; } }
  function me() { return String(ls('brightbeed_diary_me') || '').trim(); }
  function on() { var m = me(); return (m === PWHO.office || m === PWHO.lg) && ls('brightbeed_unlocked') === '1'; }
  function E(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]; }); }
  function ymd(d) { var k = new Date(d.getTime() + 9 * 3600e3); return k.toISOString().slice(0, 10); }
  function hm(t) { var k = new Date(new Date(t).getTime() + 9 * 3600e3); return (k.getUTCMonth() + 1) + '/' + k.getUTCDate() + ' ' + String(k.getUTCHours()).padStart(2, '0') + ':' + String(k.getUTCMinutes()).padStart(2, '0'); }
  function who(r) { var b = String((r && r.created_by) || '').trim(); return !b || /에이전트|클로드|claude|CS\s*자동/i.test(b) ? 'CS에이전트' : b; }

  async function load() {
    if (!on()) { groups = []; paint(); return; }
    if (busy) return; busy = true;
    try {
      var now = new Date();
      var r = await fetch(FN, {method: 'POST', headers: {'Content-Type': 'application/json', apikey: KEY, Authorization: 'Bearer ' + KEY},
        body: JSON.stringify({action: 'list', kind: 'file', limit: 300, place: '', from: ymd(new Date(now.getTime() - 864e5)), to: ymd(now)})});
      var j = await r.json().catch(function () { return {}; });
      if (!j || !j.ok) return;
      var rows = (j.rows || []).filter(function (x) {
        return (j.env !== 'prod' || x.env === 'prod') && x.invc_no && (x.status === 'booked' || x.status === 'unknown') && !x.print_count
          && PWHO[x.place === 'lg' ? 'lg' : 'office'] === me() && String(x.created_by || '').trim() !== me();
      });
      var by = {}, out = [];
      rows.forEach(function (x) { var k = x.batch_id || ('#' + x.id); if (!by[k]) { by[k] = {k: k, rows: []}; out.push(by[k]); } by[k].rows.push(x); });
      var skip = obj(SKIP);
      groups = out.filter(function (g) { return !(skip[g.k] >= g.rows.length); });
      ring();
      paint();
    } catch (e) { /* 다음 번에 */ } finally { busy = false; }
  }

  function info(g) {
    var first = g.rows[g.rows.length - 1], f = (g.rows.find(function (x) { return x.file_name; }) || {}).file_name || '';
    var names = []; g.rows.forEach(function (x) { var n = who(x); if (names.indexOf(n) < 0) names.push(n); });
    return {who: names.join(', '), at: hm(first.created_at), file: f, n: g.rows.length, ids: g.rows.map(function (x) { return Number(x.id); })};
  }

  /* 크롬 알림 — 묶음마다 이 PC 에서 한 번 (줄이 더 붙으면 다시) */
  function ring() {
    var p = ''; try { p = Notification.permission; } catch (e) { return; }
    if (p !== 'granted') return;
    var told = obj(TOLD), ch = false;
    groups.forEach(function (g) {
      if (told[g.k] >= g.rows.length) return;
      told[g.k] = g.rows.length; ch = true;
      var a = info(g);
      try {
        var n = new Notification('🖨 파일 접수 ' + a.n + '건 — ' + a.who + '님', {body: a.at + (a.file ? ' · ' + a.file : '') + '\n누르면 바로 운송장 인쇄 창', tag: 'cjpc-' + g.k, requireInteraction: true, icon: 'assets/icon-192.png?v=2'});
        n.onclick = function () { window.focus(); n.close(); go(g.k); };
      } catch (e) { /* 휴대폰 크롬 등 — 카드만 */ }
    });
    if (ch) { var keep = {}; Object.keys(told).slice(-200).forEach(function (k) { keep[k] = told[k]; }); ls(TOLD, JSON.stringify(keep)); }
  }

  function paint() {
    if (!groups.length) { if (el) { el.remove(); el = null; } return; }
    if (!el) {
      el = document.createElement('div'); el.id = 'cjPrintCall';
      el.style.cssText = 'position:fixed;right:16px;bottom:16px;z-index:9990;width:320px;max-width:calc(100vw - 32px)';
      el.addEventListener('click', function (e) {
        var b = e.target.closest('button[data-a]'); if (!b) return;
        if (b.dataset.a === 'p') go(b.dataset.k); else later(b.dataset.k);
      });
      document.body.appendChild(el);
    }
    var tot = groups.reduce(function (s, g) { return s + g.rows.length; }, 0);
    el.innerHTML = '<div class="cjpc-card" style="background:#fff;border:1px solid #d1d5db;border-left:4px solid #dc2626;border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.14);padding:12px 14px;font-size:13px;color:#111827">'
      + '<div style="font-weight:700;margin-bottom:6px">🖨 출력할 파일 접수 ' + tot + '건</div>'
      + groups.map(function (g) {
        var a = info(g);
        return '<div style="border-top:1px solid #f3f4f6;padding:8px 0 2px">'
          + '<div><b>' + E(a.who) + '</b> · ' + E(a.at) + ' · <b>' + a.n + '건</b></div>'
          + (a.file ? '<div style="color:#6b7280;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">📄 ' + E(a.file) + '</div>' : '')
          + '<div style="display:flex;gap:6px;margin-top:6px">'
          + '<button type="button" data-a="p" data-k="' + E(g.k) + '" style="flex:1;background:#111827;color:#fff;border:0;border-radius:6px;padding:7px 10px;font-weight:600;cursor:pointer">🖨 지금 출력</button>'
          + '<button type="button" data-a="l" data-k="' + E(g.k) + '" style="background:#fff;color:#374151;border:1px solid #d1d5db;border-radius:6px;padding:7px 10px;cursor:pointer">나중에</button>'
          + '</div></div>';
      }).join('')
      + '<div id="cjpcMsg" style="color:#6b7280;font-size:12px;margin-top:4px"></div></div>';
  }

  function say(t) { var m = document.getElementById('cjpcMsg'); if (m) m.textContent = t; }

  async function go(k) {
    var g = groups.find(function (x) { return x.k === k; }); if (!g || printing) return;
    if (typeof window.cjbPrintIds !== 'function' && typeof cjbPrintIds !== 'function') { say('인쇄 기능을 못 찾았어요 — 오피스를 새로고침해 주세요'); return; }
    printing = true; say('운송장 ' + g.rows.length + '건 인쇄 창을 여는 중…');
    try { await (window.cjbPrintIds || cjbPrintIds)(info(g).ids, null); }
    catch (e) { say((e && e.message) || String(e)); }
    finally { printing = false; setTimeout(load, 1500); }
  }
  function later(k) {
    var g = groups.find(function (x) { return x.k === k; }); if (!g) return;
    var s = obj(SKIP); s[k] = g.rows.length; var keep = {}; Object.keys(s).slice(-200).forEach(function (x) { keep[x] = s[x]; }); ls(SKIP, JSON.stringify(keep));
    groups = groups.filter(function (x) { return x.k !== k; }); paint();
  }

  function start() {
    if (hooked) return; hooked = true;
    var t = 0, soon = function () { clearTimeout(t); t = setTimeout(load, 1500); };
    try { if (window.OfficeLive) window.OfficeLive.on(['cj_bookings'], soon); } catch (e) { /* 1분 확인으로 */ }
    setInterval(load, 60000);
    document.addEventListener('visibilitychange', function () { if (!document.hidden) load(); });
    window.addEventListener('storage', function (e) { if (e.key === 'brightbeed_diary_me') load(); });
    setTimeout(load, 3000);
  }
  window.CjPrintCall = {load: load};
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
