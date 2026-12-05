/* CS 처리 요청 카드 — CS팀 화면 카카오톡 상담 탭 맨 위 #csReqBox (2026-12-02 사장님 "하단 대화창 저거 지우고 그냥 요청건을 다 띄워서 완료되면 지우면서 해결하게 하자" —
   떠 있던 오른쪽 아래 대화창은 없앰, 다시 만들지 말 것. 반품 현황의 반품 완료 처리(물류 도착 · 보류 · 교환 재발송 끝)도 같이, 새 건은 희선님 PC 알림 한 번).
   아래는 옛 대화창 때의 설명 — 자료 · 완료 · 삭제 · settle 은 그대로.
   옛: CS 에이전트 알림 대화창 — 희선님 전용 플로팅 창 (2026-11-27 사장님 "오피스앱 cs에이전트 알림 대화창? 희선님 전용으로 하나 만들어줘. 나도 볼 수 있게
   · 희선님이 완료, 삭제 이런식으로 버튼 · 네이버페이 환불진행이나 반품 자동수거 이런건 희선님한테 가야해서 컴퓨터에 계속 떠있는 카카오톡 플로팅 같은걸로 접기 펴기")
   · 보이는 PC = VIEW ('나는' 이름 brightbeed_diary_me). 희선님 + 대표 2명. 사람을 바꾸려면 VIEW 한 줄만.
   · 내용 = 카톡 상담 에이전트가 직원에게 넘긴 것 (프록시 GET /cs/kakao-drafts openCalls — 처리할 일 todo · 직원 호출 call)
     + 카톡 자동 수거 대기 (GET /cs/kakao-pickup items state wait · stop — 네이버페이 반품 접수 같이 확인 등). 같은 채팅방이면 한 말풍선에 합침.
   · [완료] = 처리할 일이면 에이전트 할 일도 닫음 (POST /cs/kakao-done, id 'none' = 고객 안내 없이 닫기 — 사무실 인터넷에서만 됨. 안 되면 오피스 표시만 완료)
     [삭제] = 이 창에서만 숨김 (에이전트 쪽은 그대로). 둘 다 app_kv 'cs_inbox_marks' 에 누가 · 언제 → 대표 PC 에도 같이 보임, '완료함' 탭에서 되돌리기.
     같은 건이라도 할 일 내용(sig)이 바뀌면 다시 뜬다.
   · 컴퓨터 알림(크롬)은 kko-urgent.js 가 그대로 보낸다 (희선님만) — 여기서 완료 · 삭제한 건은 알림도 멈춤 (CsInbox.hidden).
   · 다른 곳에서 처리해도 빠짐 (2026-11-30 사장님 "희선님이 처리하거나 버튼누르거나 진행하게되면 알림에서도 지워줘야해"):
     카톡 창 [처리함] · 답 [복사](직원 호출만) · 수거 [확인 · 끝 · 빼기], 재배송 장부 [발송함] · [처리 끝] · CJ 출력 · 수거 [처리 끝] → CsInbox.settle 이 그 방 건을 완료로 적음 (누가 · 무엇으로).
     재배송 장부(reship_marks · 에이전트 장부)에서 그 방이 발송함 · 처리 끝이 된 뒤면 표시 없이도 빠짐 (부른 시각 firstAt 뒤에 처리한 것만).
     같은 방에 고객이 또 써서 에이전트가 다시 부르면(firstAt 바뀜) 다시 뜸.
   · 알림창에서 바로 처리 (2026-11-30 사장님 "처리 잘 될 수 있게 세팅해줘봐"): 처리할 일 말풍선마다 결과 고르기(faq.json done — 카톡 창 [처리함]과 같은 목록)
     → [처리함] = POST /cs/kakao-done {todo, id} (사무실 인터넷에서만) → 에이전트 할 일이 닫히고 고른 결과의 완료 안내가 고객에게(보내기 켜짐) · 꺼져 있으면 대화 열기에서 복사.
     '안내 없이 닫기' 는 안 되면 이 창에서만 완료. 결과 목록에 없는 할 일(직원 답변 필요 등)은 전체 목록에서 고름. */
(function () {
  'use strict';
  try { if (window.parent !== window) return; } catch (e) { return; }
  /* 12-05 사장님 "데스크탑은 완벽해야" — 데스크탑 CS팀은 새 탭 ?app=cs 로 열림. 예전엔 여기서 꺼져 데스크탑에 처리 요청 · 급건이 아예 없었음. CS팀 새 탭은 켬, 다른 팀 새 탭 · embed 만 끔 */
  if (/[?&]embed=/.test(location.search) || (/[?&]app=/.test(location.search) && !/[?&]app=cs(&|$)/.test(location.search))) return;
  if (window.CsInbox) return;

  var OWNER = '지희선';
  var VIEW = ['지희선', '전승훈', '전수빈'];
  var POLL = 60000, MK = 'cs_inbox_marks';
  var RAGE = /화남|욕설|욕|불쾌|신고|바통|발악/;
  var PID = {_VpxjXX: '코즈미', _qcvPn: '아페티', _GKbxjX: '아코이하우스', _Nbben: '클리어타입', _KlATG: '프로덕트피알', _iadxfX: '야르', _xjKWYG: '코페리', _ThVzb: '식스에이'};   // 카카오 채널 → 브랜드
  var BR = {kop: '코페리', apt: '아페티', koz: '코즈미', '6a': '식스에이', yar: '야르', akoi: '아코이하우스', pp: '프로덕트피알', ct: '클리어타입'};
  var S = {items: [], marks: {}, rsRows: [], rsMarks: {}, faq: null, faqAt: 0, res: {}, sendOff: true, tab: 'todo', err: '', note: '', busy: {}, at: 0, more: {}, uOpen: {}};
  var timer = null;

  function ls(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }
  function me() { return ls('brightbeed_unlocked') === '1' ? String(ls('brightbeed_diary_me') || '').trim() : ''; }
  /* 12-05 사장님 "모바일에선 처리할 일 95개 보이는데 데스크탑에서 안 보여" — PC 에 업무일지 이름이 안 골라져 있어도 관리자 PIN 이면 보이게 */
  function mine() { return VIEW.indexOf(me()) >= 0 || (ls('brightbeed_unlocked') === '1' && ls('brightbeed_role') === 'master'); }
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]; }); }
  function hm(t) { var d = new Date(Number(t) + 9 * 3600000); return (d.getUTCMonth() + 1) + '/' + d.getUTCDate() + ' ' + ('0' + d.getUTCHours()).slice(-2) + ':' + ('0' + d.getUTCMinutes()).slice(-2); }
  function ago(t) { var m = Math.max(0, Math.round((Date.now() - Number(t || Date.now())) / 60000)); return m < 60 ? m + '분 전' : m < 1440 ? Math.round(m / 60) + '시간 전' : Math.round(m / 1440) + '일 전'; }

  /* ---- 자료 ---- */
  /* 반품 현황(/cs/returns)의 할 일 중 식스샵프로에서 끝내야 하는 것 (12-02 사장님 "반품 완료 처리 요청은 따로 빼야") */
  var RET_TODO = {refund: '물류 도착 — 검품 · 반품 완료 · 환불', hold: '반품 보류 — 반품비 · 검품 확인 뒤 보류 풀고 반품 완료', close: '교환 재발송 끝 — 교환 완료 처리'};
  var CLAIM_KO = {returnRequested: '반품 요청', returnAccepted: '반품 접수', returnHoldback: '반품 보류', returnReturning: '반품 회수 중', returnReturnArrived: '반품 도착', exchangeReturnArrived: '교환 도착', fulfillmentShipped: '교환 재발송'};
  /* 12-05 사장님 "빨리 처리해야 하는 것만 다" — 한 주문의 상품 여러 줄(같은 할 일)은 한 줄로 */
  function retItems(rb) {
    var seen = {};
    return retItems0(rb).filter(function (it) {
      var g = it.order ? it.order + '|' + it.title : '';
      if (!g) return true;
      if (seen[g]) { seen[g].text = seen[g].text.split('\n')[0] + ' / ' + it.text.split('\n')[0] + (seen[g].text.indexOf('\n') >= 0 ? seen[g].text.slice(seen[g].text.indexOf('\n')) : ''); seen[g].late = seen[g].late || it.late; return false; }
      seen[g] = it; return true;
    });
  }
  function retItems0(rb) {
    return ((rb && rb.rows) || []).filter(function (r) { return r && RET_TODO[r.todo]; }).map(function (r) {
      var t = Date.parse(String(r.lastAt || '').replace(' ', 'T') + (r.lastAt && !/[zZ+]/.test(r.lastAt) ? '+09:00' : '')); if (isNaN(t)) t = Date.parse(r.requestedAt) || Date.now();
      var ck = r.chat && r.chat.pid && r.chat.chatId ? {key: r.chat.pid + ':' + r.chat.chatId, pid: r.chat.pid, chatId: r.chat.chatId, link: r.chat.link} : r.chat && /^https:\/\//.test(r.chat.link || '') ? {link: r.chat.link} : null;
      return {key: 'r:' + r.key, chat: ck, kind: 'ret', label: r.brandName || BR[r.brand] || r.brand || '', sub: (CLAIM_KO[r.claimStatus] || r.claimStatus || r.kind || '') + (r.nm ? ' · ' + r.nm : ''),
        title: RET_TODO[r.todo], text: (r.items || []).join(' / ') + (r.lastStep ? '\n' + (r.companyName || '택배') + ' ' + (r.lastAt || '') + ' ' + r.lastStep + (r.lastPlace ? ' · ' + r.lastPlace : '') : ''),
        order: r.orderId || '', late: !!r.late, at: t, first: t, sig: 'ret|' + r.todo + '|' + r.claimStatus, picks: []};
    });
  }
  function build(drafts, pick, rb) {
    var out = retItems(rb), byChat = {};
    var calls = drafts && !drafts.off && Array.isArray(drafts.openCalls) ? drafts.openCalls : [];
    calls.forEach(function (c) {
      if (!c || !c.key) return;
      var td = c.kind === 'todo', hot = !td && RAGE.test(String(c.why || '') + ' ' + String(c.topic || ''));
      var it = {key: 'c:' + c.key, chat: c, kind: td ? 'todo' : hot ? 'hot' : 'call', label: c.label || BR[c.brand] || c.brand || '카톡',
        title: td ? (c.todo || '처리할 일') : hot ? '화난 고객 — 바로 봐 주세요' : '에이전트가 직원을 불렀어요',
        text: c.brief || [c.topic, c.why].filter(Boolean).join('\n'), at: Number(c.since || c.firstAt || Date.now()), first: Number(c.firstAt || c.since || 0),
        sig: (c.kind || 'call') + '|' + (c.todo || c.topic || '') + '|' + Number(c.firstAt || c.since || 0), picks: []};
      out.push(it); byChat[c.key] = it;
    });
    ((pick && pick.items) || []).forEach(function (p) {
      if (!p || (p.state !== 'wait' && p.state !== 'stop')) return;
      var ck = p.pid && p.chatId ? p.pid + ':' + p.chatId : '';
      if (ck && byChat[ck]) { byChat[ck].picks.push(p); byChat[ck].sig += '|pk:' + p.id + ':' + p.state; return; }
      out.push({key: 'p:' + p.id, chat: ck ? {key: ck, pid: p.pid, chatId: p.chatId, link: p.link} : null, kind: 'pick', label: p.label || BR[p.brand] || '',
        title: (p.title || '회수') + ' — 수거 ' + (p.state === 'stop' ? '확인 필요' : '접수 대기'), text: '', at: Number(p.at || Date.now()), first: Number(p.at || 0), sig: 'pk|' + p.state, picks: [p]});
    });
    /* 급건 (12-05 사장님 "카카오채팅 바로 위에 빨리 처리해야 하는 것 다 띄우고" · "급건으로 반품완료 눌러야 하는 것 왜 안 보이지") —
       에이전트 장부 urgent(사장님 · 직원이 넣은 급건, 직원이 [처리함] 누르기 전까지)는 맨 위 '급건' 칸으로. 그 방의 요청 · 반품 줄도 같이 올리고, 걸린 줄이 없으면 급건 한 줄을 따로 만듦 */
    var urg = {}; ((drafts && drafts.urgent) || []).forEach(function (u) { if (u && u.key) urg[u.key] = u; });
    var hit = {};
    out.forEach(function (it) {
      var ck = it.chat && it.chat.key, u = ck && urg[ck];
      if (u || (it.chat && it.chat.urgent)) { it.urg = (u && u.note) || '급건'; if (ck) hit[ck] = 1; }
    });
    Object.keys(urg).forEach(function (ck) {
      if (hit[ck]) return;
      var u = urg[ck], kk = ck.split(':');
      out.push({key: 'u:' + ck + '|' + u.at, chat: {key: ck, pid: kk[0], chatId: kk[1]}, kind: 'urg', urg: u.note || '급건', label: PID[kk[0]] || '카톡',
        title: '🚨 급건 — ' + (u.note || ''), text: '', at: Number(u.at) || Date.now(), first: Number(u.at) || 0, sig: 'urg|' + u.at, picks: []});
    });
    out.sort(function (a, b) { return a.at - b.at; });
    return out;
  }
  function hiddenKey(k, sig) { var m = S.marks[k]; return !!(m && (m.st === 'done' || m.st === 'del') && m.sig === sig); }
  /** 재배송 장부에서 그 방을 처리한 시각 — 발송함(직원 [발송함] · CJ 출력 · 에이전트 장부) · 희선님 [처리 끝]. 없으면 0 */
  function reshipDoneAt(chatKey) {
    var t = 0;
    S.rsRows.forEach(function (r) {
      if (!r || r.key !== chatKey) return;
      var m = S.rsMarks[r.id] || {};
      t = Math.max(t, Number(m.sent) || 0, Number(m.hand && m.hand.done) || 0, r.status === '발송함' ? Number(r.doneAt || r.at) || 0 : 0,
        r.book && r.book.state !== 'stop' ? Number(r.book.at) || 0 : 0);   // 12-05 사장님 "재배송 자동처리된건 숨김" — 대한통운 자동 접수된 방도 처리된 것으로
    });
    return t;
  }
  /** 다른 곳에서 처리됨 — 에이전트가 부른(firstAt) 뒤에 재배송 장부에서 끝낸 방 */
  function autoDone(it) { return !!(it.chat && it.chat.key && it.kind !== 'pick' && it.kind !== 'ret' && it.first && reshipDoneAt(it.chat.key) >= it.first); }
  function isHidden(it) { return hiddenKey(it.key, it.sig) || autoDone(it); }
  function live() { return S.items.filter(function (it) { return !isHidden(it); }); }

  async function marksLoad() {
    if (typeof SUPABASE_URL === 'undefined' || typeof _sbHeaders !== 'function') return;
    var r = await fetch(SUPABASE_URL + '/rest/v1/app_kv?key=eq.' + MK + '&select=value', {headers: _sbHeaders(), cache: 'no-cache'});
    if (!r.ok) throw new Error('표시 불러오기 ' + r.status);
    var j = await r.json(); S.marks = (j && j[0] && j[0].value) || {};
  }
  async function markSave(k, val) {
    await marksLoad();
    var all = Object.assign({}, S.marks);
    if (val) all[k] = val; else delete all[k];
    Object.keys(all).forEach(function (x) { if (Date.now() - (all[x].at || 0) > 14 * 86400000) delete all[x]; });
    var r = await fetch(SUPABASE_URL + '/rest/v1/app_kv?on_conflict=key', {method: 'POST', headers: _sbHeaders({'Prefer': 'resolution=merge-duplicates,return=minimal'}), body: JSON.stringify({key: MK, value: all, updated_by: me().slice(0, 20)})});
    if (!r.ok) throw new Error('저장 HTTP ' + r.status);
    S.marks = all;
  }

  async function load() {
    if (typeof loadProxyBase !== 'function' || typeof ghPin !== 'function') return;
    var base = await loadProxyBase(); if (!base) throw new Error('서버 연결 안 됨');
    var h = {headers: {'X-Brightbeed-PIN': ghPin(), Accept: 'application/json'}, cache: 'no-store'};
    var res = await Promise.all([
      fetch(base + '/cs/kakao-drafts', h).then(function (r) { if (!r.ok) throw new Error('에이전트 ' + r.status); return r.json(); }),
      fetch(base + '/cs/kakao-pickup', h).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
      fetch(base + '/cs/returns', h).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }),
      marksLoad().catch(function () { /* 표시는 다음에 */ }),
      rsMarksLoad().catch(function () { /* 다음에 */ })
    ]);
    if (res[2]) S.rb = res[2];   // 반품 현황을 못 읽은 때는 지난 것 그대로
    var rs = res[0] && res[0].reship;
    S.rsRows = Array.isArray(rs) ? rs : rs && typeof rs === 'object' ? Object.values(rs) : [];
    S.items = build(res[0], res[1], S.rb); S.off = !!(res[0] && res[0].off); S.sendOff = !(res[0] && res[0].sendOff === false); S.at = Date.now(); S.err = '';
    if (Date.now() - S.faqAt > 10 * 60000) {
      try { var rf = await fetch(base + '/cs/kakao-faq', h); var jf = rf.ok ? await rf.json() : null; if (jf && jf.ok && jf.done) { S.faq = jf; S.faqAt = Date.now(); } } catch (e) { /* 결과 고르기는 다음에 */ }
    }
  }
  async function rsMarksLoad() {
    if (typeof SUPABASE_URL === 'undefined' || typeof _sbHeaders !== 'function') return;
    var r = await fetch(SUPABASE_URL + '/rest/v1/app_kv?key=eq.reship_marks&select=value', {headers: _sbHeaders(), cache: 'no-cache'});
    if (!r.ok) return;
    var j = await r.json(); S.rsMarks = (j && j[0] && j[0].value) || {};
  }

  /* ---- 다른 곳에서 처리함 → 알림에서도 빼기 ----
     CsInbox.settle({chat: 'pid:chatId', callOnly?} 또는 {pick: 수거 id}, '무엇으로') — callOnly = 직원 호출만(답 복사: 할 일은 [처리함]까지 남김) — 버튼이 성공한 뒤에 부름. 그 방 건(말풍선에 합친 수거 줄 포함)을 완료로 적어
     대표 PC · 컴퓨터 알림(kko-urgent)에서도 같이 빠지게. 보는 사람(VIEW)이 아닌 직원이 눌러도 적는다. 실패해도 버튼 쪽 일은 그대로. */
  async function settle(q, why) {
    if (!q || (!q.chat && !q.pick)) return;
    try {
      await load();
      var hit = S.items.filter(function (it) {
        if (q.pick) return it.key === 'p:' + q.pick || it.picks.some(function (p) { return p && p.id === q.pick; });
        return !!(it.chat && it.chat.key === q.chat) && !(q.callOnly && (it.kind === 'todo' || it.kind === 'pick'));
      }).filter(function (it) { return !isHidden(it); });
      if (!hit.length) { draw(); kick(); return; }
      await marksLoad();
      var all = Object.assign({}, S.marks);
      hit.forEach(function (it) { all[it.key] = Object.assign(snap(it, 'done'), {why: String(why || '').slice(0, 40)}); });
      Object.keys(all).forEach(function (x) { if (Date.now() - (all[x].at || 0) > 14 * 86400000) delete all[x]; });
      var r = await fetch(SUPABASE_URL + '/rest/v1/app_kv?on_conflict=key', {method: 'POST', headers: _sbHeaders({'Prefer': 'resolution=merge-duplicates,return=minimal'}), body: JSON.stringify({key: MK, value: all, updated_by: me().slice(0, 20) || 'office'})});
      if (r.ok) S.marks = all;
    } catch (e) { /* 다음 갱신 때 다시 봄 */ }
    draw(); kick();
  }

  /* ---- 완료 · 삭제 ---- */
  function find(k) { return S.items.filter(function (x) { return x.key === k; })[0]; }
  function snap(it, st) { return {st: st, sig: it.sig, by: me().slice(0, 20), at: Date.now(), label: it.label, title: it.title, text: String(it.text || pickLine(it.picks[0]) || '').slice(0, 240)}; }
  async function done(k) {
    var it = find(k); if (!it || S.busy[k]) return;
    S.busy[k] = 1; S.note = ''; draw();
    try {
      if (it.kind === 'todo' && it.chat) {
        try {
          var base = await loadProxyBase();
          var r = await fetch(base + '/cs/kakao-done', {method: 'POST', headers: {'X-Brightbeed-PIN': ghPin(), 'Content-Type': 'application/json', Accept: 'application/json'},
            body: JSON.stringify({pid: it.chat.pid, chatId: it.chat.chatId, todo: it.chat.todo || it.title, id: 'none', by: me().slice(0, 20)})});
          var j = await r.json().catch(function () { return {}; });
          if ((!r.ok || !j.ok) && r.status !== 409) S.note = '에이전트 할 일은 못 닫았어요(' + (j.error || r.status) + ') — 이 창에서만 완료로 적었어요';
        } catch (e) { S.note = '에이전트 할 일은 못 닫았어요 — 이 창에서만 완료로 적었어요'; }
      }
      await markSave(k, snap(it, 'done'));
    } catch (e) { S.note = '저장하지 못했어요 — ' + ((e && e.message) || e); }
    delete S.busy[k]; draw(); kick();
  }
  /** 알림창에서 바로 [처리함] — 고른 결과(g|id)로 에이전트 할 일을 닫고 완료 안내 */
  function resOpt(v) { var p = String(v || '').split('|'), g = p[0], id = p[1]; if (!id || id === 'none') return null; return (((S.faq || {}).done || {})[g] || []).filter(function (o) { return o.id === id; })[0] || null; }
  async function finish(k) {
    var it = find(k), v = S.res[k]; if (!it || !it.chat || !v || S.busy[k]) return;
    var p = v.split('|'), g = p[0], id = p[1], opt = resOpt(v);
    S.busy[k] = 1; S.note = ''; draw();
    try {
      var ok = false, why = '';
      try {
        var base = await loadProxyBase(); if (!base) throw new Error('서버 연결 안 됨');
        var r = await fetch(base + '/cs/kakao-done', {method: 'POST', headers: {'X-Brightbeed-PIN': ghPin(), 'Content-Type': 'application/json', Accept: 'application/json'},
          body: JSON.stringify({pid: it.chat.pid, chatId: it.chat.chatId, todo: g, id: id, by: me().slice(0, 20)})});
        var j = await r.json().catch(function () { return {}; });
        ok = (r.ok && j.ok) || r.status === 409; why = j.error || ('HTTP ' + r.status);
      } catch (e) { why = (e && e.message) || String(e); }
      if (ok || id === 'none') {
        await markSave(k, Object.assign(snap(it, 'done'), {why: opt ? opt.label : '안내 없이 닫기'}));
        delete S.res[k];
        if (!ok) S.note = '에이전트 할 일은 못 닫았어요(' + why + ') — 이 창에서만 완료로 적었어요';
        else if (opt && S.sendOff) S.note = '처리함으로 적었어요 — 보내기가 꺼져 있어 안내는 [대화 열기]에서 복사해 보내 주세요';
      } else S.note = '처리함을 적지 못했어요(' + why + ') — 사무실 인터넷에서 다시 눌러 주세요';
    } catch (e) { S.note = '저장하지 못했어요 — ' + ((e && e.message) || e); }
    delete S.busy[k]; draw(); kick();
  }
  async function del(k) {
    var it = find(k); if (!it || S.busy[k]) return;
    S.busy[k] = 1; S.note = ''; draw();
    try { await markSave(k, snap(it, 'del')); } catch (e) { S.note = '저장하지 못했어요 — ' + ((e && e.message) || e); }
    delete S.busy[k]; draw(); kick();
  }
  async function undo(k) {
    if (S.busy[k]) return; S.busy[k] = 1; draw();
    try { await markSave(k, null); } catch (e) { S.note = '되돌리지 못했어요 — ' + ((e && e.message) || e); }
    delete S.busy[k]; draw(); kick();
  }
  function kick() { try { if (window.KkoUrgent && window.KkoUrgent.tick) window.KkoUrgent.tick(); } catch (e) { /* noop */ } }

  // 12-03 사장님 "보는것만 저기서하고 직접 대화 버튼도 추가하자" — [대화] = 오피스 안에서 보기, [직접 대화] = 카카오 파트너센터 그 방
  function direct(c) {
    var kk = String((c && c.key) || '').split(':');
    var u = /^_[A-Za-z0-9]{3,20}$/.test(kk[0] || '') && /^\d{6,25}$/.test(kk[1] || '') ? 'https://business.kakao.com/' + kk[0] + '/chats/' + kk[1] : (c && /^https:\/\/business\.kakao\.com\//.test(c.link || '') ? c.link : '');
    return u ? '<a class="cq-direct" href="' + esc(u) + '" target="_blank" rel="noopener" title="카카오 파트너센터 채팅방에서 직접 대화">직접 대화</a>' : '';
  }
  function openChat(it) {
    var c = it && it.chat; if (!c) return;
    try {
      if (typeof triggerCs === 'function' && typeof kkoOpenChat === 'function') {
        triggerCs();
        setTimeout(function () { try { var b = document.getElementById('kkoBox'); if (b) b.scrollIntoView({block: 'start'}); } catch (e) { /* noop */ } }, 500);
        setTimeout(function () { try { kkoOpenChat(c.key); } catch (e) { /* noop */ } }, 900);
        return;
      }
    } catch (e) { /* noop */ }
    if (c.link && /^https:\/\//.test(c.link)) try { window.open(c.link, '_blank', 'noopener'); } catch (e) { /* noop */ }
  }

  /* ---- 화면 — CS팀 화면 카드 #csReqBox (2026-12-02 사장님 "하단 대화창 저거 지우고 그냥 요청건을 다 띄워서 완료되면 지우면서 해결하게 하자") ----
     떠 있는 대화창(#csInbox)은 없앰 — 다시 만들지 말 것. 카드 = 카카오톡 상담 탭 맨 위, 묶음 넷:
       직원 호출(빨강 · 주황) → 반품 완료 처리(식스샵프로 반품 현황: 물류 도착 · 보류 · 교환 재발송 끝) → 카톡 처리할 일 → 수거.
     [완료] · [처리함] · [삭제] 하면 줄이 바로 빠지고 '완료함'에 14일 남음(되돌리기). 반품 줄은 식스샵프로에서 반품 완료를 누르면 반품 현황(10분)에서도 저절로 빠짐. */
  var GROUPS = [
    ['urg', '🚨 급건', '사장님이 급건으로 넘긴 것 — 가장 먼저 (끝내면 [완료] · 카톡 [처리함])'],
    ['call', '직원 호출', '화난 고객 · 사람이 바로 봐야 하는 것'],
    ['ret', '반품 완료 처리', '식스샵프로 관리자에서 검품 → 반품 완료 · 환불 (보류는 반품비 · 검품 확인 뒤 보류 풀기)'],
    ['todo', '카톡 처리할 일', '에이전트가 손님과 대화하고 넘긴 일'],
    ['pick', '수거', '자동 수거 접수 대기 · 확인 필요']
  ];
  function grpOf(it) { if (it.urg || it.kind === 'urg') return 'urg'; return it.kind === 'hot' || it.kind === 'call' ? 'call' : it.kind; }
  function css() {
    if (document.getElementById('csInboxCss')) return;
    var s = document.createElement('style'); s.id = 'csInboxCss';
    s.textContent = ''
      + '#csReqBox{background:#fff;border:1px solid #e3e6eb;border-radius:14px;padding:16px 18px;margin:0 0 16px;box-shadow:0 1px 2px rgba(20,30,50,.04)}'
      + '#csReqBox .cq-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap}#csReqBox .cq-title{font-weight:800;font-size:16px}#csReqBox .cq-title small{font-weight:600;color:#8a94a0;font-size:12px;margin-left:8px}'
      + '#csReqBox .cq-nav{margin-left:auto;display:flex;gap:6px}#csReqBox .cq-nav button{border:1px solid #dde2e8;background:#fff;border-radius:8px;padding:4px 10px;font:inherit;font-size:13px;cursor:pointer}'
      + '#csReqBox .cq-nav button[aria-pressed="true"]{background:#1f2a37;border-color:#1f2a37;color:#fff}'
      + '#csReqBox .cq-cnt{display:flex;gap:6px;flex-wrap:wrap;margin:10px 0 2px}#csReqBox .cq-cnt span{font-size:12.5px;border-radius:999px;padding:3px 10px;background:#f1f3f6;color:#374151;font-weight:600}#csReqBox .cq-cnt span.hot{background:#fdecec;color:#b42318}'
      + '#csReqBox .cq-sub{margin:16px 0 6px;font-size:14px;font-weight:800;color:#1f2a37}#csReqBox .cq-sub small{font-weight:600;color:#8a94a0;font-size:12px;margin-left:8px}'
      + '#csReqBox .cq-list{display:flex;flex-direction:column;gap:6px}'
      + '#csReqBox .cq-row{display:grid;grid-template-columns:86px minmax(0,1fr) 92px auto;gap:12px;align-items:start;padding:10px 12px;border:1px solid #eceef2;border-radius:10px;background:#fff}'
      + '#csReqBox .cq-row.hot,#csReqBox .cq-row.urg{border-left:4px solid #c0392b}#csReqBox .cq-urg{font-size:12.5px;font-weight:800;color:#b42318;margin-bottom:2px}#csReqBox .cq-row.call{border-left:4px solid #9aa3ad}#csReqBox .cq-row.gone{opacity:.7}'
      + '#csReqBox .cq-br{font-weight:700;font-size:13px}#csReqBox .cq-br small{display:block;font-weight:600;color:#6b7580;font-size:11.5px;margin-top:2px}'
      + '#csReqBox .cq-t{font-weight:700;font-size:14px}#csReqBox .cq-tx{white-space:pre-wrap;font-size:13px;line-height:1.5;color:#374151;margin-top:3px;word-break:break-word}'
      + '#csReqBox .cq-tx.cut{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}'
      + '#csReqBox .cq-mo{border:0;background:none;color:#2563eb;font:inherit;font-size:12px;padding:2px 0;cursor:pointer}'
      + '#csReqBox .cq-tm{font-size:12px;color:#6b7580;line-height:1.4}#csReqBox .cq-tm b{display:block;color:#b42318;font-size:12px}'
      + '#csReqBox .cq-bt{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}'
      + '#csReqBox .cq-bt .cq-direct{display:inline-flex;align-items:center;font-size:13px;min-height:32px;padding:0 11px;border-radius:8px;border:1px solid #dde2e8;background:#fff;color:#1f2a37;text-decoration:none;white-space:nowrap}.cq-bt button{font:inherit;font-size:13px;min-height:32px;padding:0 11px;border-radius:8px;border:1px solid #dde2e8;background:#fff;color:#1f2a37;cursor:pointer;white-space:nowrap}'
      + '#csReqBox .cq-bt .cq-ok{background:#1f2a37;border-color:#1f2a37;color:#fff;font-weight:700}#csReqBox .cq-bt .cq-del{color:#6b7580}#csReqBox .cq-bt .cq-lost{background:#b42318;border-color:#b42318;color:#fff;font-weight:700}#csReqBox button:disabled{opacity:.5;cursor:default}'
      + '#csReqBox .cq-res{grid-column:2/-1;padding-top:8px;border-top:1px dashed #e3e6eb}#csReqBox .cq-rh{font-size:12px;color:#6b7580;margin-bottom:6px}'
      + '#csReqBox .cq-rs{display:flex;gap:6px;flex-wrap:wrap}#csReqBox .cq-rs button{font:inherit;font-size:12.5px;min-height:30px;padding:0 10px;border-radius:15px;border:1px solid #dde2e8;background:#fff;cursor:pointer}'
      + '#csReqBox .cq-rs button.on{background:#1f2a37;border-color:#1f2a37;color:#fff;font-weight:700}#csReqBox .cq-rsel{font:inherit;font-size:13px;width:100%;max-width:420px;min-height:32px;border:1px solid #dde2e8;border-radius:8px;background:#fff;padding:0 8px}'
      + '#csReqBox .cq-rp{margin-top:8px;padding:8px 10px;border-radius:8px;background:#f6f8fb;font-size:12.5px;line-height:1.5;white-space:pre-wrap;color:#374151}'
      + '#csReqBox .cq-rg{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin-top:8px}#csReqBox .cq-rg span{font-size:12px;color:#6b7580}'
      + '#csReqBox .cq-pk{margin-top:6px;padding:6px 8px;border-radius:8px;background:#f6f8fb;font-size:12.5px;line-height:1.4;white-space:pre-wrap}'
      + '#csReqBox .cq-empty{color:#6b7580;font-size:13px;padding:10px 2px}#csReqBox .cq-ft{margin-top:10px;font-size:12px;color:#6b7580}#csReqBox .cq-ft.warn{color:#b42318}'
      + '@media (max-width:720px){#csReqBox{padding:14px}#csReqBox .cq-row{grid-template-columns:minmax(0,1fr) auto;gap:6px 10px}#csReqBox .cq-br{grid-column:1/-1;display:flex;gap:8px;align-items:baseline}#csReqBox .cq-br small{margin:0}'
      + '#csReqBox .cq-main{grid-column:1/-1}#csReqBox .cq-tm{grid-column:1}#csReqBox .cq-bt{grid-column:2}#csReqBox .cq-res{grid-column:1/-1}}'
      + '@media print{#csReqBox{display:none}}';
    s.textContent = s.textContent.replace(/#csReqBox \./g, ':is(#csReqBox,#csUrgBar) .')
      + '#csUrgBar{background:#fff5f4;border:2px solid #c0392b;border-radius:14px;padding:12px 16px;margin:0 0 14px}'
      + '#csUrgBar .cq-uh{font-size:15px;font-weight:800;color:#c0392b;margin:0 0 8px}#csUrgBar .cq-uh small{font-weight:500;font-size:12px;color:#6b7580;margin-left:8px}'
      + '#csUrgBar .cu-list{display:flex;flex-direction:column;gap:4px;max-height:min(46vh,420px);overflow:auto}'
      + '#csUrgBar .cu-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px;background:#fff;border:1px solid #f0d4d0;border-radius:10px}'
      + '#csUrgBar .cu-row.on{border-color:#c0392b}'
      + '#csUrgBar .cu-line{flex:1;min-width:0;display:flex;align-items:center;gap:12px;border:0;background:none;padding:9px 12px;font:inherit;text-align:left;cursor:pointer;border-radius:10px}'
      + '#csUrgBar .cu-line:hover{background:#fdf0ee}'
      + '#csUrgBar .cu-br{flex:0 0 84px;font-weight:700;font-size:13px;color:#1f2a37}'
      + '#csUrgBar .cu-n{flex:0 1 auto;font-weight:800;font-size:14px;color:#c0392b;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:46%}'
      + '#csUrgBar .cu-t{flex:1 1 0;min-width:0;font-size:13px;color:#4a5562;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}'
      + '#csUrgBar .cu-a{flex:0 0 auto;font-size:12px;color:#6b7580}'
      + '#csUrgBar .cu-x{flex:0 0 auto;font-size:12.5px;font-weight:700;color:#1f2a37}'
      + '#csUrgBar .cu-c{flex:0 0 auto;margin-right:10px;border:1px solid #d5dae1;background:#fff;border-radius:8px;padding:5px 12px;font:inherit;font-size:13px;cursor:pointer}'
      + '#csUrgBar .cu-body{flex:0 0 100%;padding:0 8px 8px}#csUrgBar .cu-body .cq-row{border:0;margin:0}#csUrgBar .cu-body .cq-urg{display:none}';
      s.textContent += '@media (max-width:720px){#csUrgBar{padding:10px 12px}}';
    document.head.appendChild(s);
  }
  function pickLine(p) {
    if (!p) return '';
    return '🚚 ' + (p.title || '회수') + ' · 자동 수거 ' + (p.state === 'stop' ? '멈춤 — 확인 필요' : '접수 대기')
      + (p.why ? '\n확인할 것: ' + p.why : '') + (p.goods ? '\n상품: ' + String(p.goods).slice(0, 120) : '') + (p.orderId ? '\n주문 ' + p.orderId : '');
  }
  function row(it) {
    var k = it.key, busy = !!S.busy[k], long = String(it.text || '').split('\n').length > 2 || String(it.text || '').length > 120;
    var td = todoOf(it) && S.faq;
    return '<div class="cq-row ' + it.kind + (it.urg ? ' urg' : '') + '">'
      + '<div class="cq-br">' + esc(it.label) + (it.sub ? '<small>' + esc(it.sub) + '</small>' : '') + '</div>'
      + '<div class="cq-main">' + (it.urg && it.kind !== 'urg' ? '<div class="cq-urg">🚨 급건 — ' + esc(it.urg) + '</div>' : '') + '<div class="cq-t">' + esc(it.title) + '</div>'
      + (it.text ? '<div class="cq-tx' + (long && !S.more[k] ? ' cut' : '') + '">' + esc(it.text) + '</div>' + (long ? '<button type="button" class="cq-mo" data-a="more" data-k="' + esc(k) + '">' + (S.more[k] ? '접기' : '더 보기') + '</button>' : '') : '')
      + it.picks.map(function (p) { return '<div class="cq-pk">' + esc(pickLine(p)) + '</div>'; }).join('') + '</div>'
      + '<div class="cq-tm">' + (it.late ? '<b>늦음</b>' : '') + esc(ago(it.at)) + '<br>' + esc(hm(it.at)) + '</div>'
      + '<div class="cq-bt">'
      + (it.order ? '<button type="button" data-a="copy" data-k="' + esc(k) + '" title="주문번호를 복사해요 — 식스샵프로 주문 관리에서 찾기">주문번호 복사</button>' : '')
      + (it.chat ? '<button type="button" data-a="chat" data-k="' + esc(k) + '" title="대화 보기 — 오피스 안 채팅방">대화</button>' + direct(it.chat) : '')
      + (lostRow(it) ? '<button type="button" class="cq-lost" data-a="lost" data-k="' + esc(k) + '"' + (busy ? ' disabled' : '') + ' title="택배 분실 — 사고접수 내역에 올리고 새 제품 재배송 표로 넘겨요 (고객 안내는 안 나감)">분실 접수 · 재배송</button>' : '')
      + (td ? '' : '<button type="button" class="cq-ok" data-a="done" data-k="' + esc(k) + '"' + (busy ? ' disabled' : '') + '>' + (busy ? '저장 중…' : '완료') + '</button>')
      + '<button type="button" class="cq-del" data-a="del" data-k="' + esc(k) + '"' + (busy ? ' disabled' : '') + ' title="처리할 필요 없는 건 — 목록에서만 빼요">삭제</button></div>'
      + resBlock(it, busy) + '</div>';
  }
  /* [분실 접수 · 재배송] (2026-12-03 사장님 아페티 김지민) — 그 방이 재배송 장부에 아직 안 정한(확인 필요 · 정보 대기) 재발송 줄로 있으면. 처리는 reship.js Reship.lost */
  var rsKick = 0;
  function lostRow(it) {
    try {
      if (!it || !it.chat || !it.chat.key || !window.Reship || !Reship.lostRowOf) return null;
      // 재배송 장부는 그 칸이 보일 때만 불러와서 — 안 불러와 있으면 한 번 불러오고 다시 그림 (2분에 한 번)
      if (!Reship.state.drafts && Date.now() - rsKick > 120000) { rsKick = Date.now(); Promise.resolve(Reship.load(false)).then(function () { draw(); }, function () { /* noop */ }); }
      var r = Reship.lostRowOf(it.chat.key);
      return r && /분실|배송\s*확인|택배|못\s*받|안\s*(와|옴|왔)/.test([it.chat.todo, r.problem, r.promise, r.todo, it.title, it.text].join(' ')) ? r : null;
    } catch (e) { return null; }
  }
  function todoOf(it) { return it.chat && it.chat.todo ? String(it.chat.todo) : ''; }
  /** 처리할 일 → 결과 고르기 · 미리 보기 · [처리함] */
  function resBlock(it, busy) {
    var td = todoOf(it), menu = S.faq && S.faq.done; if (!td || !menu) return '';
    var k = it.key, cur = S.res[k] || '', own = menu[td] || [], opt = resOpt(cur), val = function (g, id) { return g + '|' + id; };
    var chip = function (v, l) { return '<button type="button" class="' + (cur === v ? 'on' : '') + '" data-a="res" data-k="' + esc(k) + '" data-v="' + esc(v) + '"' + (busy ? ' disabled' : '') + '>' + esc(l) + '</button>'; };
    var pick = own.length
      ? '<div class="cq-rs" role="group" aria-label="처리 결과">' + own.map(function (o) { return chip(val(td, o.id), o.label); }).join('') + chip(val(td, 'none'), '안내 없이 닫기') + '</div>'
      : '<select class="cq-rsel" data-a="res" data-k="' + esc(k) + '" aria-label="처리 결과"' + (busy ? ' disabled' : '') + '><option value="">처리 결과 고르기</option><option value="' + esc(val(td, 'none')) + '"' + (cur === val(td, 'none') ? ' selected' : '') + '>안내 없이 닫기 (답은 직접 보냈음)</option>'
        + Object.keys(menu).map(function (g) { return '<optgroup label="' + esc(g) + '">' + menu[g].map(function (o) { return '<option value="' + esc(val(g, o.id)) + '"' + (cur === val(g, o.id) ? ' selected' : '') + '>' + esc(o.label) + '</option>'; }).join('') + '</optgroup>'; }).join('') + '</select>';
    var fill = opt ? (typeof _kkoPickFill === 'function' ? _kkoPickFill(opt.a, it.chat.brand) : opt.a) : '';
    return '<div class="cq-res"><div class="cq-rh">끝냈으면 결과를 골라 [처리함]</div>' + pick
      + (fill ? '<div class="cq-rp">' + esc(fill) + '</div>' : '')
      + (cur ? '<div class="cq-rg cq-bt" style="justify-content:flex-start"><button type="button" class="cq-ok" data-a="resgo" data-k="' + esc(k) + '"' + (busy ? ' disabled' : '') + '>' + (busy ? '저장 중…' : '처리함') + '</button><span>'
        + (opt ? (S.sendOff ? '보내기가 꺼져 있어 고객에게 자동으로 안 나가요' : '누르면 위 안내가 고객에게 나가요') : '고객에게 안내 없이 닫아요') + '</span></div>' : '')
      + '</div>';
  }
  function histRow(k, m) {
    var busy = !!S.busy[k];
    return '<div class="cq-row gone"><div class="cq-br">' + esc(m.label || '') + '<small>' + (m.st === 'done' ? '완료' : '삭제') + '</small></div>'
      + '<div class="cq-main"><div class="cq-t">' + esc(m.title || '') + '</div>' + (m.text ? '<div class="cq-tx cut">' + esc(m.text) + '</div>' : '') + '</div>'
      + '<div class="cq-tm">' + esc(m.by || '?') + (m.why ? '<br>' + esc(m.why) : '') + '<br>' + esc(hm(m.at)) + '</div>'
      + '<div class="cq-bt"><button type="button" data-a="undo" data-k="' + esc(k) + '"' + (busy ? ' disabled' : '') + '>되돌리기</button></div></div>';
  }
  function box() { return document.getElementById('csReqBox'); }
  function draw() {
    var b = box(); if (!b) return;
    if (!mine()) { b.hidden = true; b.innerHTML = ''; b.__html = ''; urgBar([]); return; }
    css();
    if (!b.__wired) { b.__wired = 1; b.addEventListener('click', onClick); b.addEventListener('change', onChange); }
    var L0 = live(), U = L0.filter(function (it) { return grpOf(it) === 'urg'; }), L = L0.filter(function (it) { return grpOf(it) !== 'urg'; }), n = L.length, html;
    urgBar(U);
    var hist = Object.keys(S.marks).map(function (k) { return [k, S.marks[k]]; }).filter(function (x) { return x[1] && (x[1].st === 'done' || x[1].st === 'del'); })
      .sort(function (a, b2) { return (b2[1].at || 0) - (a[1].at || 0); }).slice(0, 80);
    var cnt = GROUPS.map(function (g) { var m = L.filter(function (it) { return grpOf(it) === g[0]; }).length; return m ? '<span class="' + (g[0] === 'call' || g[0] === 'urg' ? 'hot' : '') + '">' + g[1] + ' ' + m + '</span>' : ''; }).join('');
    var body;
    if (S.tab === 'hist') body = hist.length ? '<div class="cq-sub">완료함<small>완료 · 삭제한 건 14일 보관 — 잘못 눌렀으면 되돌리기</small></div><div class="cq-list">' + hist.map(function (x) { return histRow(x[0], x[1]); }).join('') + '</div>' : '<div class="cq-empty">완료 · 삭제한 건이 없어요</div>';
    else body = n ? GROUPS.map(function (g) {
      var xs = L.filter(function (it) { return grpOf(it) === g[0]; });
      if (g[0] === 'ret') xs.sort(function (a, c) { return (c.late ? 1 : 0) - (a.late ? 1 : 0) || a.at - c.at; });
      return xs.length ? '<div class="cq-sub">' + g[1] + ' ' + xs.length + '<small>' + g[2] + '</small></div><div class="cq-list">' + xs.map(row).join('') + '</div>' : '';
    }).join('') : '<div class="cq-empty">' + (S.at ? '처리할 요청이 없어요 👍' : '불러오는 중…') + '</div>';
    var ft = S.note || S.err ? '<div class="cq-ft warn">' + esc(S.note || ('불러오지 못했어요 — ' + S.err)) + '</div>'
      : '<div class="cq-ft">희선님 담당' + (S.off ? ' · 카톡 에이전트 꺼짐' : '') + (S.at ? ' · ' + esc(hm(S.at).split(' ')[1]) + ' 갱신' : '') + (me() === OWNER && 'Notification' in window && Notification.permission === 'default' ? ' · <button type="button" class="cq-mo" data-a="perm">컴퓨터 알림 켜기</button>' : '') + '</div>';
    html = '<div class="cq-head"><span class="cq-title">처리 요청 ' + n + '<small>끝낸 건은 [완료] — 바로 빠져요</small></span>'
      + '<span class="cq-nav"><button type="button" data-a="tab" data-t="' + (S.tab === 'hist' ? 'todo' : 'hist') + '" aria-pressed="' + (S.tab === 'hist') + '">완료함 ' + hist.length + '</button><button type="button" data-a="ref" aria-label="새로 고침" title="새로 고침">↻</button></span></div>'
      + (S.tab === 'hist' ? '' : (cnt ? '<div class="cq-cnt">' + cnt + '</div>' : '')) + body + ft;
    b.hidden = false;
    if (b.__html !== html) {
      var ae = document.activeElement; if (ae && ae.tagName === 'SELECT' && b.contains(ae)) return;   // 결과 고르는 중엔 다시 안 그림
      b.__html = html; b.innerHTML = html;
    }
  }
  /* 12-05 사장님 "씨에스팀 들어가면 바로 급건을 띄워줘야지" — 급건은 CS팀 탭 맨 위(탭 줄 위)에 따로. 휴대폰 채팅 탭 · VOC · 대한통운 어느 탭이든 보임 */
  function urgBar(U) {
    var v = document.getElementById('viewCs'), tabs = v && v.querySelector('.cs-vtabs'); if (!tabs) return;
    var u = document.getElementById('csUrgBar');
    if (!u) {
      u = document.createElement('section'); u.id = 'csUrgBar'; u.setAttribute('aria-label', '급건'); u.setAttribute('role', 'alert'); u.hidden = true;
      tabs.parentNode.insertBefore(u, tabs);
      u.addEventListener('click', onClick); u.addEventListener('change', onChange);
    }
    if (!U.length) { u.hidden = true; u.innerHTML = ''; u.__html = ''; return; }
    /* 데스크탑에서 한 건 = 한 줄 (12-05 사장님 "데스크탑은 완벽해야") — 줄을 누르면 그 자리에서 펼쳐 [처리함] · [완료] */
    var html = '<div class="cq-uh">🚨 급건 ' + U.length + '<small>사장님이 급건으로 넘긴 것 — 줄을 누르면 펼쳐져요 · 끝내면 [완료] · 카톡 [처리함]</small></div><div class="cu-list">'
      + U.map(function (it) {
        var k = it.key, on = !!S.uOpen[k];
        return '<div class="cu-row' + (on ? ' on' : '') + '"><button type="button" class="cu-line" data-a="uopen" data-k="' + esc(k) + '" aria-expanded="' + on + '">'
          + '<span class="cu-br">' + esc(it.label) + '</span><span class="cu-n">' + esc(it.urg || String(it.title || '').replace(/^🚨 급건 — /, '')) + '</span>'
          + '<span class="cu-t">' + esc(it.kind === 'urg' ? '' : it.title) + '</span><span class="cu-a">' + esc(ago(it.at)) + '</span><span class="cu-x">' + (on ? '접기 ▴' : '처리 ▾') + '</span></button>'
          + (it.chat && !on ? '<button type="button" class="cu-c" data-a="chat" data-k="' + esc(k) + '">대화</button>' : '')
          + (on ? '<div class="cu-body">' + row(it) + '</div>' : '') + '</div>';
      }).join('') + '</div>';
    u.hidden = false;
    if (u.__html !== html) { var ae = document.activeElement; if (ae && ae.tagName === 'SELECT' && u.contains(ae)) return; u.__html = html; u.innerHTML = html; }
  }
  function copyText(t) {
    try { if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(t); } catch (e) { /* 아래 */ }
    var ta = document.createElement('textarea'); ta.value = t; document.body.appendChild(ta); ta.select(); try { document.execCommand('copy'); } catch (e) { /* noop */ } ta.remove();
    return Promise.resolve();
  }
  function onClick(e) {
    var b = e.target.closest('button[data-a]'); if (!b) return;
    var a = b.dataset.a, k = b.dataset.k;
    if (a === 'tab') { S.tab = b.dataset.t; draw(); return; }
    if (a === 'perm') { try { Notification.requestPermission().then(function () { kick(); draw(); }); } catch (x) { /* noop */ } return; }
    if (a === 'ref') { S.note = ''; tick(); return; }
    if (a === 'more') { S.more[k] = !S.more[k]; draw(); return; }
    if (a === 'uopen') { S.uOpen[k] = !S.uOpen[k]; draw(); return; }
    if (a === 'chat') { openChat(find(k)); return; }
    if (a === 'copy') { var it = find(k); if (it && it.order) copyText(it.order).then(function () { S.note = '주문번호 ' + it.order + ' 복사했어요 — 식스샵프로 주문 관리에서 붙여 넣어 찾기'; draw(); }); return; }
    if (a === 'done') { done(k); return; }
    if (a === 'del') { del(k); return; }
    if (a === 'undo') { undo(k); return; }
    if (a === 'res' && b.tagName === 'BUTTON') { S.res[k] = S.res[k] === b.dataset.v ? '' : b.dataset.v; draw(); return; }
    if (a === 'resgo') { finish(k); return; }
    if (a === 'lost') {
      var lr = lostRow(find(k)); if (!lr) { S.note = '재배송 장부에서 이 건을 못 찾았어요 — 새로고침해 주세요'; draw(); return; }
      S.busy[k] = 1; draw();
      Reship.lost(lr.id).then(function (ok) { if (ok) S.note = '분실 접수 · 재배송 요청했어요 — 사고접수 내역(10분 안) · 재배송 표에서 볼 수 있어요'; })
        .catch(function (x) { S.note = '분실 접수로 적지 못했어요 — ' + ((x && x.message) || x); })
        .then(function () { delete S.busy[k]; draw(); });
      return;
    }
  }
  function onChange(e) {
    var el = e.target; if (!el || !el.dataset || el.dataset.a !== 'res' || el.tagName !== 'SELECT') return;
    S.res[el.dataset.k] = el.value; el.blur(); draw();
  }
  /* 새 반품 완료 처리 건 — 희선님 PC 컴퓨터 알림 한 번(소리 없이, 묶어서). 처음 켰을 때 이미 있던 건은 조용히 기억만 */
  var LSR = 'bb_csreq_ret_seen_v1';
  function notifyRet() {
    if (me() !== OWNER) return;
    var seen = {}; try { seen = JSON.parse(ls(LSR) || '{}') || {}; } catch (e) { seen = {}; }
    var first = !Object.keys(seen).length, fresh = live().filter(function (it) { return it.kind === 'ret' && !seen[it.key]; });
    if (!fresh.length) return;
    fresh.forEach(function (it) { seen[it.key] = Date.now(); });
    Object.keys(seen).forEach(function (x) { if (Date.now() - seen[x] > 40 * 86400000) delete seen[x]; });
    ls(LSR, JSON.stringify(seen));
    if (first || !('Notification' in window) || Notification.permission !== 'granted') return;
    try {
      var nt = new Notification('반품 완료 처리 ' + fresh.length + '건 새로', {body: fresh.slice(0, 3).map(function (it) { return it.label + ' · ' + it.title; }).join('\n'), tag: 'csreq-ret', silent: true});
      nt.onclick = function () { nt.close(); try { window.focus(); } catch (x) { /* noop */ } goBox(); };
    } catch (e) { /* noop */ }
  }
  function goBox() {
    try { if (typeof triggerCs === 'function') triggerCs(); if (typeof csVTab === 'function') csVTab('kko'); } catch (e) { /* noop */ }
    setTimeout(function () { var b = box(); if (b) try { b.scrollIntoView({block: 'start', behavior: 'smooth'}); } catch (e) { /* noop */ } }, 500);
  }

  function tick() {
    clearTimeout(timer); timer = setTimeout(tick, POLL);
    if (!mine()) { draw(); return; }
    load().catch(function (e) { S.err = (e && e.message) || String(e); }).then(function () { draw(); notifyRet(); });
  }

  window.CsInbox = {
    tick: tick, view: VIEW,
    /* kko-urgent.js 가 묻는다 — 여기서 완료 · 삭제한 openCall 은 컴퓨터 알림도 멈춤 */
    hidden: function (c) { if (!c || !c.key) return false; var it = find('c:' + c.key); return it ? isHidden(it) : false; },
    /* 다른 화면 버튼이 성공하면 부름 — 카톡 창 · 재배송 장부 (위 머리글) */
    settle: settle,
    open: goBox
  };
  document.addEventListener('visibilitychange', function () { if (!document.hidden) tick(); });
  if (document.body) setTimeout(tick, 2500); else document.addEventListener('DOMContentLoaded', function () { setTimeout(tick, 2500); });
})();
