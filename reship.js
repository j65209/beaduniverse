/* 오늘 나갈 재배송 · 교환 · 불량 (2026-11-26 사장님 "오늘 불량 · 교환 · 재배송 나가야 하는 건은 에이전트가 매일매일 다 건별로 모아줘",
   같은 날 "대화내용 텍스트로 정리 및 이미지도 정리. 마우스오버로").
   · 장부 = 맥미니 sixshop-collector kakao-agent 의 drafts.json reship (2분, 14일) + 카톡 불량 사진 건 /cs/kakao-defects (장부에 없는 그날 건은 '확인 필요').
   · CS팀(#rsBoxCs) 맨 위 — 물류팀에는 띄우지 않음(11-30). 표 하나(11-26 [오늘] · [재배송 목록] 탭 합침) — 아직 안 나간 건만, 날짜 넘기기 없음.
   · 줄에 마우스를 올리면(휴대폰은 누르면) 대화 정리 글 + 고객이 보낸 사진이 크게. 사진 · 글은 사무실 인터넷에서만(프록시가 밖이면 비움).
   · 주문번호 · 받는 분 이름 · 연락처 · 주소는 여기 없다 — [대화]로 채팅방을 열거나 주문 찾기에서. 고객 글은 가린 글. */
(function () {
  var S = {drafts: null, defects: null, full: null, marks: {}, mkErr: '', at: 0, err: '', loading: false, ret: null, pick: null, lab: {}, labOut: false, pkw: pkwLoad()};
  var BOX = ['rsBoxCs'];   // CS팀에만 (11-30 사장님 "다 cs팀에서만 띄워" — 물류팀 #rsBoxLg · #pkBoxLg 뺌, 다시 넣지 말 것)
  var PKBOX = ['pkBoxCs'];   // 자동수거 필요 — 재배송 표에서 뺀 따로 카드, CS팀은 사고접수 밑 (11-27 사장님 "자동수거는 따로 빼줘. 사고접수하는것밑에")
  var ST = {'정보 대기': 'wait', '발송 대기': 'todo', '발송함': 'done', '반품처리': 'done', '확인 필요': 'check'};
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return {'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]; }); }
  function kst(ms) { return new Date(ms + 9 * 3600000).toISOString().slice(0, 10); }
  function today() { return kst(Date.now()); }
  function css() {
    if (document.getElementById('rsCss')) return;
    var st = document.createElement('style'); st.id = 'rsCss';
    st.textContent = '.rs-card{background:#fff;border:1px solid #e6e9ee;border-radius:14px;padding:14px 16px;margin:0 0 14px}'
      + '.rs-head{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.rs-title{font-weight:800;font-size:15px}.rs-title small{font-weight:600;color:#8a94a0;font-size:12px;margin-left:6px}'
      + '.rs-nav{display:flex;align-items:center;gap:4px;margin-left:auto}.rs-nav button{border:1px solid #dde2e8;background:#fff;border-radius:8px;padding:3px 9px;cursor:pointer;font:inherit;font-size:13px}.rs-nav b{min-width:84px;text-align:center;font-size:13px}'
      + '.rs-cnt{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0 4px}.rs-cnt span{font-size:12px;border-radius:999px;padding:2px 9px;background:#f1f3f6;color:#4a5562}'
      + '.rs-list{display:flex;flex-direction:column;gap:4px;margin-top:6px}.rs-row{display:grid;grid-template-columns:64px 52px minmax(0,1fr) auto auto auto;gap:8px;align-items:center;padding:7px 8px;border-radius:9px;border:1px solid #eef0f3;cursor:default;text-align:left}'
      + '.rs-row:hover,.rs-row:focus-within{background:#f6f8fb;border-color:#dfe5ee}.rs-br{font-weight:700;font-size:12.5px}.rs-kd{font-size:11.5px;font-weight:700;border-radius:6px;padding:1px 6px;background:#eef3fb;color:#3c63a8;text-align:center}'
      + '.rs-pd{font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.rs-pd small{color:#8a94a0;margin-left:6px}.rs-ph{font-size:12px;color:#6b7580}'
      + '.rs-st{font-size:11.5px;font-weight:700;border-radius:999px;padding:2px 8px}.rs-st.todo{background:#4f7fcf;color:#fff}.rs-st.wait{background:#fff4d6;color:#8a6100}.rs-st.done{background:#e8f5ec;color:#2f7a45}.rs-st.check{background:#f1f3f6;color:#4a5562}'
      + '.rs-go{border:1px solid #dde2e8;background:#fff;border-radius:8px;padding:2px 8px;font:inherit;font-size:12px;cursor:pointer}.rs-empty{color:#8a94a0;font-size:13px;padding:8px 2px}'
      + '.rs-tip{position:fixed;z-index:9999;width:min(460px,92vw);max-height:80vh;overflow:auto;background:#fff;border:1px solid #d9dee6;border-radius:12px;box-shadow:0 10px 30px rgba(20,30,50,.18);padding:12px 14px;font-size:13px;line-height:1.55}'
      + '.rs-sh{margin:0 0 10px}.rs-sh-h{display:block;font-size:14px;font-weight:800;color:#1f2a37;margin:0 0 8px}.rs-sh dl{display:grid;grid-template-columns:52px minmax(0,1fr);gap:5px 10px;margin:0}.rs-sh dt{color:#8a94a0;font-size:12px;font-weight:600;padding-top:1px}.rs-sh dd{margin:0;color:#1f2a37;overflow-wrap:anywhere}'
      + '.rs-full{border-top:1px solid #eef0f3;padding-top:8px;margin-bottom:8px}.rs-full summary{cursor:pointer;color:#8a94a0;font-size:12px;list-style:none}.rs-full summary::-webkit-details-marker{display:none}.rs-full summary::before{content:\'▸ \'}.rs-full[open] summary::before{content:\'▾ \'}.rs-full pre{margin:6px 0 0;color:#4a5562;font-size:12px}'
      + '.rs-tip pre{white-space:pre-wrap;font:inherit;margin:0 0 8px}.rs-tip .rs-imgs{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:6px}.rs-tip img{width:100%;border-radius:8px;background:#f1f3f6;aspect-ratio:1/1;object-fit:cover}.rs-tip .rs-note{color:#8a94a0;font-size:12px}'
      + '.rs-tabs{display:flex;gap:4px;margin:-2px 0 10px;border-bottom:1px solid #eef0f3}.rs-tabs button{border:0;background:none;font:inherit;font-size:13.5px;font-weight:700;color:#8a94a0;padding:6px 10px;border-bottom:2px solid transparent;cursor:pointer}.rs-tabs button[aria-selected="true"]{color:#1f2a37;border-bottom-color:#4f7fcf}'
      + '.rs-warn{font-size:12.5px;color:#8a6100;background:#fff8e6;border-radius:8px;padding:6px 10px;margin:8px 0}.rs-chk{font-size:12.5px;display:flex;align-items:center;gap:4px;margin-right:6px}'
      + '.rs-tblw{overflow:auto;max-height:70vh;margin-top:8px;border:1px solid #eef0f3;border-radius:10px}.rs-tbl{border-collapse:collapse;width:100%;font-size:12.5px;text-align:left}.rs-tbl th{position:sticky;top:0;background:#f6f8fb;font-weight:700;padding:7px 8px;white-space:nowrap;text-align:left}.rs-tbl td{padding:6px 8px;border-top:1px solid #f0f2f5;vertical-align:top;text-align:left}.rs-tbl tr.rs-row{display:table-row;border:0}.rs-tbl .c-day,.rs-tbl .c-brand,.rs-tbl .c-kind,.rs-tbl .c-zip,.rs-tbl .c-tel,.rs-tbl .c-nm,.rs-tbl .c-order,.rs-tbl .rs-st{white-space:nowrap}.rs-tbl .c-addr{min-width:220px}.rs-tbl .c-goods{min-width:180px}.rs-tbl .c-why{min-width:160px;color:#4a5562}.rs-act{white-space:nowrap;display:flex;gap:4px}.rs-tbl tr.rs-grp td{background:#f6f8fb;font-weight:800;color:#1f2a37;font-size:13px;padding:6px 8px;border-top:2px solid #e3e7ec}.rs-tbl tr.rs-grp small{font-weight:600;color:#6b7580;margin-left:6px}'
      + '.rs-in{width:118px;border:1px solid #dde2e8;border-radius:6px;padding:3px 6px;font:inherit;font-size:12.5px}.rs-tbl .c-goods{min-width:240px}.rs-it{display:flex;flex-wrap:wrap;align-items:baseline;gap:4px 6px;padding:2px 0}.rs-it+.rs-it{border-top:1px dashed #e6e9ee;margin-top:3px;padding-top:4px}.rs-it b{font-size:13.5px;color:#1f2a37}.rs-op{font-size:12.5px;font-weight:700;color:#3c63a8;background:#eef3fb;border-radius:6px;padding:1px 7px}.rs-q{font-size:12px;color:#6b7580}.rs-q.many{color:#c0392b;font-weight:800}'
      + '.rs-inv{font-weight:700;font-variant-numeric:tabular-nums;margin-right:4px}.rs-tag{font-size:11px;font-weight:700;border-radius:999px;padding:1px 7px;background:#f1f3f6;color:#4a5562;white-space:nowrap}.rs-tag.ok{background:#e8f5ec;color:#2f7a45}.rs-tag.dev{background:#fff4d6;color:#8a6100}.rs-cj{border-color:#4f7fcf;color:#3c63a8;font-weight:700}'
      + '.rs-hand-box{margin:8px 0;padding:8px 10px;border-radius:10px;background:#fff1f0;border:1px solid #f5c2bd;font-size:13px}.rs-hand-box div{display:flex;gap:6px;align-items:center;flex-wrap:wrap;margin-top:4px}.rs-sent{background:#4f7fcf;color:#fff;border-color:#4f7fcf}'
      + '.rs-sub{margin:14px 0 2px;font-size:13px;font-weight:700;color:#4a5562}.rs-sub small{font-weight:600;color:#8a94a0;font-size:12px;margin-left:6px}'
      + '@media (max-width:700px){.rs-row{grid-template-columns:52px 46px minmax(0,1fr) auto}.rs-row .rs-ph,.rs-row .rs-go{display:none}}'
      /* 11-27 정돈 — 무채색 + 경고 빨강 하나, 표는 화면 폭 안에(가로 밀기 없음), 긴 글은 2~3줄 */
      + '#rsBoxCs,#rsBoxLg,#acBoxCs,#pkBoxCs,#pkBoxLg{padding:18px 20px;margin:0 0 16px;border-color:#e3e6eb;box-shadow:0 1px 2px rgba(20,30,50,.04)}'
      + '.rs-head{gap:12px;padding-bottom:10px;border-bottom:1px solid #eef0f3;margin-bottom:10px}.rs-title{font-size:16px;letter-spacing:-.2px}.rs-title small{font-size:12.5px;font-weight:500;color:#9aa3ad;margin-left:8px}'
      + '.rs-nav button{border-color:#e3e6eb;color:#4a5562;padding:4px 10px}.rs-nav button:hover{background:#f6f8fb}'
      + '.rs-cnt{margin:0 0 10px;gap:6px}.rs-cnt span{background:#f3f4f6;color:#374151;font-weight:600;padding:3px 10px}'
      + '.rs-tblw{max-height:none;overflow-x:auto;border:1px solid #eceef2;border-radius:12px;margin-top:4px}'
      + '.rs-tbl{font-size:13px;table-layout:auto}.rs-tbl th{background:#fafbfc;color:#6b7280;font-size:12px;font-weight:600;padding:9px 10px;border-bottom:1px solid #eceef2}'
      + '.rs-tbl td{padding:10px;border-top:1px solid #f1f3f5;vertical-align:top;line-height:1.45}.rs-tbl tr.rs-row:hover td{background:#fafbfc}'
      + '.rs-tbl tr.rs-grp td{background:#f6f7f9;font-weight:800;font-size:12.5px;color:#1f2a37;padding:7px 10px;border-top:1px solid #eceef2}.rs-tbl tr.rs-grp small{font-weight:600;color:#9aa3ad;margin-left:6px}'
      + '.rs-tbl .c-day{color:#6b7280;font-variant-numeric:tabular-nums;width:44px}.rs-tbl .c-kind{width:56px}.rs-kd{background:#f3f4f6;color:#374151;font-weight:700}.rs-kd.pk{background:#fff;border:1px solid #d1d5db}'
      + '.rs-tbl .c-goods{min-width:220px;max-width:340px}.rs-it b{font-size:13px;font-weight:700}.rs-op{background:#f3f4f6;color:#374151}.rs-tbl .c-why{min-width:150px;max-width:240px;color:#4b5563}'
      + '.rs-clamp{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}.c-why .rs-clamp{-webkit-line-clamp:2}'
      + '.rs-tbl .c-ship{min-width:190px;max-width:260px}.rs-who{font-weight:700;color:#1f2a37}.rs-who span{font-weight:500;color:#6b7280;margin-left:6px;font-variant-numeric:tabular-nums}.rs-addr{font-size:12px;color:#6b7280;margin-top:2px}.rs-mute{color:#c0c6cd}'
      + '.rs-tbl .c-order{font-variant-numeric:tabular-nums;color:#4b5563;font-size:12.5px}'
      + '.rs-st{font-weight:700;border-radius:999px;padding:3px 9px;white-space:nowrap}.rs-st.todo{background:#1f2a37;color:#fff}.rs-st.wait,.rs-st.check{background:#f3f4f6;color:#4b5563}.rs-st.done{background:#f3f4f6;color:#9aa3ad}.rs-st.wd{background:#c62828;color:#fff}'
      + '.rs-tag{background:#f3f4f6;color:#6b7280}.rs-tag.ok{background:#f3f4f6;color:#374151}.rs-tag.dev{background:#fff1f0;color:#c0392b}'
      + '.rs-tbl td.rs-act{position:sticky;right:0;background:#fff;box-shadow:-6px 0 8px -8px rgba(20,30,50,.25);display:table-cell;white-space:nowrap}.rs-tbl tr.rs-row:hover td.rs-act{background:#fafbfc}.rs-tbl th:last-child{position:sticky;right:0;background:#fafbfc}'
      + 'a.rs-direct{display:inline-block;text-decoration:none;color:#374151;text-align:center;white-space:nowrap}.rs-act .rs-go{margin:0 0 4px 4px}.rs-go{border-color:#e3e6eb;color:#374151;padding:3px 9px;font-weight:600}.rs-go:hover{background:#f6f8fb}.rs-cj,.rs-sent{background:#1f2a37;border-color:#1f2a37;color:#fff}.rs-cj:hover,.rs-sent:hover{background:#374151}.rs-refund{color:#b42318;border-color:#f5c2bd}.rs-refund:hover{background:#fff1f0}.rs-acc.on{background:#fff1f0;border-color:#f5c2bd;color:#b42318}.rs-lost{background:#b42318;border-color:#b42318;color:#fff}.rs-lost:hover{background:#912018}.rs-list .rs-row{grid-template-columns:72px 60px minmax(0,1fr) 44px 150px auto}.rs-list .rs-st{justify-self:end}.rs-list .rs-act{display:grid;grid-template-columns:78px 86px 122px 70px 84px 60px;gap:4px}'
      + '.rs-tbl .rs-btns{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:4px;width:100%;min-width:320px}.rs-tbl .rs-btns .rs-go{min-height:30px;padding:4px 3px;overflow:hidden;text-overflow:ellipsis}.rs-btns .rs-go,.rs-list .rs-act .rs-go{display:block;width:100%!important;margin:0!important;padding:4px 2px;white-space:nowrap;text-align:center}.rs-go:disabled{opacity:.45;cursor:default}.rs-tbl td.rs-act.rs-act3{width:auto!important;min-width:0!important}'
      + '@media (max-width:700px){.rs-list .rs-row{grid-template-columns:auto auto minmax(0,1fr)}.rs-list .rs-pd{grid-column:1/-1;grid-row:2;white-space:normal}.rs-list .rs-st{justify-self:start}.rs-list .rs-act{grid-column:1/-1;grid-template-columns:repeat(3,minmax(0,1fr))}.rs-tbl .rs-btns{width:100%;grid-template-columns:repeat(3,minmax(0,1fr))}}'
      + '.rs-tbl .rs-mini{grid-column:3/5;display:flex;justify-content:flex-end;align-items:center;gap:10px}.rs-tbl .rs-mini .rs-go{display:inline-block!important;width:auto!important;margin:0!important;min-height:0;padding:0!important;border:0;background:none;font-size:11.5px;font-weight:500;color:#8a94a0;text-decoration:underline;text-decoration-color:#d5d9df;text-underline-offset:3px}.rs-tbl .rs-mini .rs-go:hover{color:#1f2a37;background:none}.rs-tbl .rs-mini .rs-acc.on{color:#b42318;border-color:#f5c2bd}'
      + '.rs-sub{margin:18px 0 8px;padding-top:12px;border-top:1px dashed #e3e6eb;font-size:13.5px;color:#1f2a37}.rs-list{gap:6px}.rs-list .rs-row{padding:8px 10px;border-color:#eceef2}.rs-list .rs-row:hover{background:#fafbfc}'
      + '.rs-warn{background:#fafbfc;color:#4b5563;border:1px solid #eceef2}.rs-hand-box{background:#fff;border-color:#f5c2bd}'
      + '.ac-ref.need{background:#fff1f0;color:#c0392b}.ac-ref.ok,.ac-ref.re{background:#f3f4f6;color:#374151}'
      + '@media (max-width:700px){#rsBoxCs,#rsBoxLg,#pkBoxCs,#pkBoxLg{padding:14px}.rs-tblw{overflow:visible;border:0;border-radius:0}.rs-tbl thead{display:none}.rs-tbl,.rs-tbl tbody{display:block;width:100%}.rs-tbl tr.rs-grp{display:block}.rs-tbl tr.rs-grp td{display:block;border-radius:8px;margin:10px 0 6px}.rs-tbl tr.rs-row{display:flex;flex-wrap:wrap;gap:4px 8px;align-items:center;border:1px solid #eceef2;border-radius:12px;padding:10px 12px;margin:0 0 8px}.rs-tbl td{display:block;border:0;padding:0;min-width:0!important;max-width:none!important}.rs-tbl td:empty{display:none}.rs-tbl .c-day,.rs-tbl .c-kind{width:auto}.rs-tbl .c-goods,.rs-tbl .c-why,.rs-tbl .c-ship{flex:1 1 100%}.rs-tbl .c-order{flex:1 1 auto}.rs-tbl td.rs-act{position:static;box-shadow:none;background:none;flex:1 1 100%;width:auto;min-width:0;display:flex;flex-wrap:wrap;gap:6px;white-space:normal}.rs-act .rs-go{display:inline-block;width:auto;margin:0}.rs-in{width:140px}}'
      + '@media (min-width:701px) and (max-width:1500px){.rs-tbl td.rs-act{white-space:normal;width:96px;min-width:96px}.rs-act .rs-go{display:block;width:100%;margin:0 0 4px}.rs-tbl .c-goods{min-width:180px}.rs-tbl .c-ship{min-width:160px}.rs-tbl .c-why{min-width:120px}}'
      + '.rs-list .rs-row.rs-ck{display:flex;align-items:center;gap:12px;padding:10px 12px}.rs-ckm{flex:1 1 auto;min-width:0;display:flex;flex-direction:column;gap:3px}'
      + '.rs-ck1{display:flex;align-items:center;gap:8px;min-width:0}.rs-ck1 .rs-br,.rs-ck1 .rs-kd,.rs-ck1 .rs-ph{flex:none}.rs-ck1 .rs-pd{min-width:0}'
      + '.rs-ck2{display:flex;gap:8px;min-width:0;font-size:12px;color:#8a94a0;white-space:nowrap}.rs-ck2 b{flex:none;font-weight:700;color:#4a5562}.rs-ck2 span{min-width:0;overflow:hidden;text-overflow:ellipsis}'
      + '.rs-list .rs-act.rs-ckb{flex:none;display:grid;grid-template-columns:78px 122px 70px 56px 70px 34px;gap:4px;align-items:center}'
      + '.rs-more{position:relative}.rs-more summary{list-style:none;cursor:pointer;border:1px solid #e3e6eb;border-radius:8px;text-align:center;padding:3px 0;font-weight:800;color:#4a5562;background:#fff}.rs-more summary::-webkit-details-marker{display:none}.rs-more[open] summary{background:#f1f3f6}'
      + '.rs-menu{position:absolute;right:0;top:calc(100% + 4px);z-index:20;display:flex;flex-direction:column;gap:4px;min-width:120px;padding:6px;background:#fff;border:1px solid #e3e6eb;border-radius:10px;box-shadow:0 8px 24px rgba(20,30,50,.14)}'
      + '@media (max-width:700px){.rs-list .rs-row.rs-ck{flex-direction:column;align-items:stretch}.rs-ck2{display:block;white-space:normal}.rs-ck2 span{margin-left:6px}.rs-list .rs-act.rs-ckb{grid-template-columns:1fr 1.5fr 1fr 1fr 1.2fr 40px}}';
    document.head.appendChild(st);
  }
  /** 그날 줄 — 장부 + 장부에 없는 불량 사진 건 */
  function rowsOf(day) {
    var led = ((S.drafts || {}).reship || []).filter(function (r) { return r && r.key; });
    var isToday = day === today();
    var rows = led.filter(function (r) { return r.day === day || (isToday && r.day < day && r.status !== '발송함'); })
      .map(function (r) { var m = (S.marks || {})[r.id]; return {src: 'led', r: m && (m.sent || m.refund) && r.status !== '발송함' ? Object.assign({}, r, {status: m.sent ? '발송함' : '반품처리'}) : r}; });
    var seen = {}; led.forEach(function (r) { seen[r.key] = 1; });
    ((S.defects || {}).items || []).forEach(function (d) {
      var k = d.pid + ':' + d.chatId;
      if (d.date !== day || seen[k]) return;
      seen[k] = 1;
      rows.push({src: 'def', r: {id: 'def:' + k + ':' + day, key: k, pid: d.pid, chatId: d.chatId, label: d.label, kind: '불량', status: '확인 필요', products: d.product ? [d.product] : [], photos: (d.photos || 0) + (d.videos || 0), day: day,
        summary: '[불량] 확인 필요 (카톡 불량 사진 — 에이전트 장부 밖)\n고객: ' + (d.text || '(사무실 밖이라 가림)') + '\n증상: ' + (d.symptom || '') + '\n상품: ' + (d.product || (d.needsCheck ? '확인 필요' : '')) }});
    });
    var ord = {'발송 대기': 0, '정보 대기': 1, '확인 필요': 2, '발송함': 3};
    rows.sort(function (a, b) { return (ord[a.r.status] - ord[b.r.status]) || ((a.r.firstAt || 0) - (b.r.firstAt || 0)); });
    return rows;
  }
  /* 한 화면 (2026-11-26 사장님 "오늘이나 재배송 목록 저걸 합쳐줘 · 출고된건 내역에서 없애줘") —
     [오늘] · [📦 재배송 목록] 탭을 걷고 표 하나. 나간 건(발송함)은 안 보임. 재배송을 아직 안 정한 문의(확인 필요)는 표 밑 작은 칸 — 복사 · 엑셀에는 안 들어감 */
  /** 지난 날 "금일 재발송" 약속인데 보냈다는 글이 대화에 없음 (2026-11-26 사장님 "대화내용 분석하던지 아니면 확인 필요로 띄워봐")
      — 표에서 빼 확인 칸으로. [보냈어요] = 발송함, [아직 안 보냄] = 표로 되돌림 */
  function stale(r) { var m = (S.marks || {})[r.id] || {}; return r.status === '발송 대기' && r.day && r.day < today() && !m.notYet && !m.sent && !m.hand && !m.refund; }
  /* 회수할 송장 손입력 (12-02 사장님 "송장번호를 줘야 우리가 자동수거를 하지") — 카톡 수거 줄은 서버(kakao-pickup)에도, 반품 현황 줄은 이 PC 에만 */
  function pkwLoad() { try { return JSON.parse(localStorage.getItem('bb_pk_wbl_v1') || '{}') || {}; } catch (e) { return {}; } }
  function pkwSave() { try { localStorage.setItem('bb_pk_wbl_v1', JSON.stringify(S.pkw)); } catch (e) { /* 꽉 참 */ } }
  function md(d) { return Number(d.slice(5, 7)) + '/' + Number(d.slice(8, 10)); }
  /* 확인 필요 짧은 요약 (2026-12-03 사장님 "확인필요 내용을 더 간단하게") — 무엇 · 상품 · 고객 말 · 우리 답 · 사진 한 줄씩. 긴 원문은 접어 둠 */
  function cut(s, n) { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1) + '…' : s; }
  var NOISE = /^(관리자 호출|감사합니다\.?|네 ?알겠습니다\.?|주문 ?& ?배송에 관한 문의)$/;
  function clean(x) { return x.replace(/-?\s*주문자 (성함|연락처)\s*:\s*(○○|\(전화번호\))/g, '').replace(/-?\s*○○ 내용\s*:/g, '').replace(/○○|\((전화번호|번호)\)/g, '').replace(/\s+/g, ' ').replace(/^[\s\/.-]+|[\s\/-]+$/g, ''); }
  function shortSum(s) {
    var L = String(s || '').split('\n'), head = '', o = {};
    L.forEach(function (l, i) {
      var m;
      if ((m = l.match(/^\[출고 확인 필요\] (\S+?)에/))) { head = m[1] + ' 재발송 약속 — 보낸 기록 없음'; return; }
      if (!head && (m = l.match(/^\[([^\]]+)\]\s*확인 필요/))) { head = m[1] + ' — 할지 아직 안 정함'; return; }
      if (!head && i === 0 && (m = l.match(/^\[([^\]]+)\]/))) { head = m[1]; return; }
      if ((m = l.match(/^(?:다시 보낼 )?상품: ?(.*)$/))) { o.p = o.p || m[1]; return; }
      if ((m = l.match(/^고객: ?(.*)$/))) {
        var seg = m[1].replace(/…$/, '').split(/ \/ /).map(clean).filter(function (x) { return x.length > 3 && !NOISE.test(x); });
        o.c = seg.slice(-2).join(' / '); return;
      }
      if ((m = l.match(/^증상: ?(.+)$/))) { o.s = m[1]; return; }
      if ((m = l.match(/^우리가 한 말: ?(.*)$/))) {
        var t = m[1].replace(/^안녕하세요[^,.]*[,.]\s*/, '').replace(/^[^,.]{0,12}고객님,\s*/, '');
        var ss = t.split(/(?<=[.?!])\s/), k = ss.filter(function (x) { return !/죄송|불편을 드려|걱정되셨/.test(x); });
        o.w = k[0] || ss[0] || t; return;
      }
      if ((m = l.match(/^받은 사진 · 영상: ?(.+)$/))) { o.ph = m[1]; return; }
    });
    var rows = [];
    if (o.p) rows.push(['상품', cut(o.p, 50)]);
    if (o.c) rows.push(['고객', cut(o.c, 60)]);
    if (o.s) rows.push(['증상', cut(o.s, 50)]);
    if (o.w) rows.push(['우리 답', cut(o.w, 60)]);
    if (o.ph) rows.push(['사진', o.ph]);
    return {h: head || cut(L[0], 60), rows: rows};
  }
  function shortHtml(x) {
    return '<div class="rs-sh"><b class="rs-sh-h">' + esc(x.h) + '</b><dl>' + x.rows.map(function (kv) { return '<dt>' + esc(kv[0]) + '</dt><dd>' + esc(kv[1]) + '</dd>'; }).join('') + '</dl></div>';
  }
  function checkRows() {
    var t = today();
    var old = fullRows().filter(stale).map(function (r) { return {stale: 1, r: Object.assign({}, r, {summary: '[출고 확인 필요] ' + md(r.day) + '에 재발송하겠다고 답했지만, 보냈다는 글(출고 · 송장)이 대화에 없어요\n' + (r.summary || '')})}; });
    var all = old.concat(rowsOf(t).filter(function (x) { return x.r.status === '확인 필요'; }).map(function (x) { var m = (S.marks || {})[x.r.id]; return m && (m.sent || m.refund || m.notYet || m.hand) ? null : x; }).filter(Boolean));
    return all.map(function (x) { return {stale: x.stale, src: x.src, r: Object.assign({}, x.r, {short: shortSum(x.r.summary)})}; });
  }
  /* 수거 접수 필요 (2026-11-27 사장님 "어제부터 자동수거 필요한것도 상단에 띄워줘. 나가야하는거랑 같이")
     = 반품 현황(/cs/returns, 식스샵프로 반품 · 교환)의 할 일 '수거 접수' + 카톡 자동 수거(/cs/kakao-pickup)의 접수 대기 · 확인 필요.
     어제(KST) 0시 뒤 들어온 것만, 같은 주문은 한 줄. 수거가 잡히면(회수 운송장 · 접수됨) 저절로 빠짐 */
  var AFTER = {refund: '환불 요청', exchange: '교환 요청', none: '회수만'};
  function pickRows() {
    var y = kst(Date.now() - 86400000), out = [], seen = {}, older = 0;
    ((S.pick || {}).items || []).forEach(function (p) {
      /* 자동접수 철회 (12-03 사장님 "고객이 안 꺼내놓으면 자동접수 철회 … 꼭 뜨게 해줘야해 실시간으로") — 날짜와 상관없이 맨 위.
         철회 = 빨강 '자동접수 철회' + [다시 자동접수] · 저절로 다시 접수한 것은 수거될 때까지 '철회 → 다시 접수 n번째' */
      var wd = p.wd && (p.state === 'withdrawn' ? 'now' : (p.state === 'wait' || p.state === 'asking' || p.state === 'asked') ? 're' : '');
      if (wd) {
        var canRe = p.src === 'agent' && !!p.orderId, went = wd === 'now' && p.wd.go;
        if (p.orderId) seen[p.orderId] = 1;
        out.push({r: {id: p.id, pick: 1, src: 'kakao', brand: p.brand || '', pkind: p.kind || '', wbl: (p.wbls || [])[0] || '', wbls: p.wbls || [], key: p.pid && p.chatId ? p.pid + ':' + p.chatId : '', label: p.label || '', kind: p.title || '회수', goods: p.goods || '', nm: p.nick || '', orderId: p.orderId || '', day: kst(p.wd.at), at: p.wd.at,
          stop: false, said: false, wd: wd, canRe: canRe && !went, st: wd === 'now' ? (went ? '다시 자동접수 대기' : '자동접수 철회') : '철회 → 다시 접수 ' + (p.rebook || 1) + '번째',
          why: String(p.wd.why || '') + (p.why ? ' · ' + String(p.why).slice(0, 60) : ''),
          summary: '[자동접수 철회' + (p.wd.n > 1 ? ' ' + p.wd.n + '번째' : '') + '] ' + (p.wd.why || '') + '\n' + (wd === 'now' ? (p.why || '') : '대한통운에 다시 자동접수했어요 (' + (p.rebook || 1) + '번째) — 고객께 물건을 내놓아 달라고 안내해 주세요') + '\n' + (p.title || '회수') + ' · 상품: ' + (p.goods || '확인 필요') + '\n주문 ' + (p.orderId || '')}});
        return;
      }
      // 고객이 채팅으로 '수거했어요 · 보냈어요' = 수거 완료 → 환불 · 교환 요청 (11-27 사장님), [처리 끝] 전까지 날짜와 상관없이 남김
      var said = p.state === 'picked' && p.custSaid && !(p.bookingId || p.invc);   // 12-05 접수된 회수는 아래 '회수 따라가기'로 (도착까지)
      // 12-03 — 자동 수거가 접수 · 진행 중인 주문은 반품 현황 '수거 접수 필요' 줄을 띄우지 않음 (반품 현황 줄도 자동 접수)
      if (p.orderId && ['asking', 'asked', 'picked', 'arrived', 'checked'].indexOf(p.state) >= 0) seen[p.orderId] = 1;
      if (p.state !== 'wait' && p.state !== 'stop' && !said) return;
      var d = kst(p.at || 0);
      if (d < y && !said) { older++; return; }
      if (p.orderId) seen[p.orderId] = 1;
      out.push({r: {id: p.id, pick: 1, src: 'kakao', brand: p.brand || '', pkind: p.kind || '', wbl: (p.wbls || [])[0] || S.pkw[p.id] || '', wbls: p.wbls || [], key: p.pid && p.chatId ? p.pid + ':' + p.chatId : '', label: p.label || '', kind: p.title || '회수', goods: p.goods || '', nm: p.nick || '', orderId: p.orderId || '', day: d, at: p.at || 0,
        stop: p.state === 'stop', said: !!said, after: p.after || '', auto: p.state === 'wait' && !!(p.pid && p.chatId),
        /* 12-05 사장님 "꺼내놨다고 말한 대화만 자동수거 자동으로" — 대화가 있는 줄은 고객이 '꺼냈어요' 하면 맥미니가 바로 접수 (버튼 없음) */
        st: said ? '수거 완료' : p.state === 'wait' && p.pid && p.chatId ? ((p.cf && p.cf.okAt) ? '꺼냈어요 · 접수 중' : (p.cf && p.cf.n) ? '꺼냈어요 답 기다림 (' + p.cf.n + '번 여쭘)' : '자동 접수 대기 · 고객 안내 중') : '수거 접수 필요', why: String(p.why || '').replace(/^사장님 \d+-\d+:\s*/, '').split(' — ')[0].slice(0, 40) + ((p.wbls || []).length ? ' · 운송장 ' + p.wbls.join(' / ') : ''),
        summary: (said ? '[수거 완료 · ' + (AFTER[p.after] || '확인') + '] 고객이 채팅으로 보냈다고 했어요\n' : '[수거 접수 필요] ') + (p.title || '회수') + ' · 카톡 자동 수거\n' + (p.why ? '확인할 것: ' + p.why + '\n' : '') + '상품: ' + (p.goods || '확인 필요') + (p.orderId ? '\n주문 ' + p.orderId : '') + ((p.wbls || []).length ? '\n보낸 운송장 ' + p.wbls.join(' · ') : '')}});
    });
    ((S.ret || {}).rows || []).forEach(function (r) {
      if (r.todo !== 'book') return;
      var t = Date.parse(r.requestedAt), d = isNaN(t) ? '' : kst(t);
      if (!d || d < y) { older++; return; }
      if (r.orderId && seen[r.orderId]) return;
      seen[r.orderId] = 1;
      var ck = r.chat && /^https:\/\//.test(r.chat.link || '') ? r.chat.link : '';
      // 12-03 — 파트너센터 주소(business.kakao.com/{채널}/chats/{방})에서 열쇠를 뽑아 [대화]도 오피스 안 채팅방으로
      var cm = /business\.kakao\.com\/(_[A-Za-z0-9]{3,20})\/chats\/(\d{6,25})/.exec(ck), ckey = cm ? cm[1] + ':' + cm[2] : '';
      out.push({r: {id: r.key, pick: 1, src: 'ret', brand: r.brand || '', pkind: r.kind === '교환' ? 'exchange' : 'return', wbl: r.sentWbl || S.pkw[r.key] || '', wbls: r.sentWbl ? [r.sentWbl] : [], key: ckey, link: ck, label: r.brandName || r.brand || '', kind: r.kind || '반품', goods: (r.items || []).join(' / '), nm: r.nm || '', orderId: r.orderId || '', day: d, at: t,
        stop: false, st: '수거 접수 필요', why: (r.late ? '늦음 · ' : '') + '식스샵프로 ' + (r.claimStatus || '반품') + ' · 회수 운송장 없음',
        summary: '[수거 접수 필요] ' + (r.kind || '반품') + ' · 식스샵프로 ' + (r.claimStatus || '') + '\n' + (r.todoKo || '회수 운송장 없음') + '\n상품: ' + (r.items || []).join(' · ') + '\n주문 ' + (r.orderId || '')}});
    });
    out.sort(function (a, b) { return ((b.r.wd === 'now') - (a.r.wd === 'now')) || (!!b.r.wd - !!a.r.wd) || (!!b.r.said - !!a.r.said) || (b.r.stop - a.r.stop) || (a.r.at - b.r.at); });
    return {rows: out, older: older};
  }
  function draw() {
    css();
    // 송장번호 · 메모를 쓰는 중이면 다시 그리지 않음 (글자가 날아가지 않게)
    var ae = document.activeElement; if (ae && ae.classList && ae.classList.contains('rs-in')) return;
    var t = listView(), chk = checkRows(), n0 = t.rows.length;
    var chkHtml = chk.length ? '<div class="rs-sub">확인 필요 ' + chk.length + '<small>보낸 기록 없는 약속 · 아직 안 정한 재배송 — 줄을 누르면 자세히</small></div><div class="rs-list">' + chk.map(function (x, i) {
      var r = x.r, p = (r.products || []);
      var sh = r.short || {h: '', rows: []}, cu = (sh.rows.filter(function (kv) { return kv[0] === '고객'; })[0] || [])[1] || '';
      /* 깔끔하게 (12-03 사장님) — 위 줄 = 브랜드 · 종류 · 상품, 아래 줄 = 한 줄 요약(무엇 · 고객 말). 버튼은 4개 + ⋯(아직 안 보냄 · 사고신고) */
      return '<div class="rs-row rs-ck" tabindex="0" data-i="' + (n0 + i) + '"><div class="rs-ckm"><div class="rs-ck1"><span class="rs-br">' + esc(r.label || '') + '</span><span class="rs-kd">' + esc(r.kind) + '</span>'
        + '<span class="rs-pd">' + esc(p.length ? p.join(' / ') : '상품 확인 필요') + '</span>' + (r.photos ? '<span class="rs-ph">📷 ' + r.photos + '</span>' : '') + '</div>'
        + '<div class="rs-ck2"><b>' + esc(sh.h || '확인 필요') + '</b>' + (cu ? '<span>' + esc(cu) + '</span>' : '') + '</div></div>'
        + '<span class="rs-act rs-ckb"><button type="button" class="rs-go rs-sent" data-id="' + esc(r.id) + '">보냈어요</button>'
        + lostBtn(r)
        + '<button type="button" class="rs-go rs-re" data-id="' + esc(r.id) + '" title="위 표(발송 대기)로 옮기고, 받는 곳을 알면 CJ 접수 칸을 채워요">재배송</button>'
        + '<button type="button" class="rs-go" data-k="' + esc(r.key) + '" title="대화 보기 — 오피스 안 채팅방">대화</button>' + directBtn(r.key) + ''
        + '<details class="rs-more"><summary title="더보기">⋯</summary><div class="rs-menu"><button type="button" class="rs-go rs-notyet" data-id="' + esc(r.id) + '" title="위 표(발송 대기)로 옮겨요">아직 안 보냄</button>' + accBtn(r) + '</div></details></span></div>';
    }).join('') + '</div>' : '';
    BOX.forEach(function (id) {
      var b = document.getElementById(id); if (!b) return;
      // 바뀐 게 없으면 다시 그리지 않음 · 그릴 때는 표 안 스크롤 자리를 지킴 — 5초마다 표가 통째로 바뀌어 스크롤이 튀고 버벅이던 것 (11-27 사장님 "cs팀 렉")
      var html = t.html + chkHtml;
      b._rows = t.rows.concat(chk);
      if (b._html === html) return;
      var tw = b.querySelector('.rs-tblw'), st = tw ? tw.scrollTop : 0, sl = tw ? tw.scrollLeft : 0;
      b.innerHTML = html; b._html = html;
      tw = b.querySelector('.rs-tblw'); if (tw && (st || sl)) { tw.scrollTop = st; tw.scrollLeft = sl; }
    });
    var pv = pickView();
    PKBOX.forEach(function (id) {
      var b = document.getElementById(id); if (!b) return;
      b._rows = pv.rows; b.hidden = !pv.html;
      if (b._html === pv.html) return;
      var tw = b.querySelector('.rs-tblw'), st = tw ? tw.scrollTop : 0, sl = tw ? tw.scrollLeft : 0;
      b.innerHTML = pv.html; b._html = pv.html;
      tw = b.querySelector('.rs-tblw'); if (tw && (st || sl)) { tw.scrollTop = st; tw.scrollLeft = sl; }
    });
  }

  /* ===== 📦 재배송 목록 (2026-11-26 사장님 "지금 대한통운 연결이 안되어서 우선 재배송 목록들은 정리해줘. 탭 만들어서") =====
     한 줄 = 한 건. 받는 분 · 연락처 · 주소 · 주문번호 · 옵션 · 수량은 프록시 /cs/kakao-reship(맥미니 reship.json, 사무실 인터넷에서만)이 있을 때만 — 없으면 빈칸 + 안내.
     직원 손 작업: 송장번호 · 메모(app_kv 'reship_marks'), [발송함] = 오피스 [처리함](/cs/kakao-done, 사무실에서만)과 같음 → 에이전트 장부도 발송함. 복사 · 엑셀(CSV) 내려받기 */
  var MK_KEY = 'reship_marks';
  function fullRows() {
    var full = {}; ((S.full || {}).rows || []).forEach(function (r) { full[r.id] = r; });
    return ((S.drafts || {}).reship || []).map(function (r) { var f = full[r.id] || {}; var m = (S.marks || {})[r.id] || {}; return Object.assign({}, r, {ship: shipOr({ship: f.ship, key: r.key}), orderIds: f.orderIds || null, mark: m, status: m.sent ? '발송함' : m.refund ? '반품처리' : m.notYet && r.status === '확인 필요' ? '발송 대기' : r.status}); }).concat(snapRows(full));
  }
  /** 확인 필요에서 [아직 안 보냄] · [재배송]으로 올린 건 중 에이전트 장부에 없는 것(사진만 있는 불량 · 장부에서 지워진 줄) — 표시에 적어 둔 snap 으로 이어 감 (12-03) */
  function snapRows(full) {
    if (!S.drafts) return [];
    var led = (S.drafts.reship || []).filter(Boolean), ids = {}; led.forEach(function (r) { ids[r.id] = 1; });
    return Object.keys(S.marks || {}).filter(function (id) {
      var m = S.marks[id], s = m && m.snap;
      if (!s || !s.key || !m.notYet || ids[id]) return false;
      return !(id.indexOf('def:') === 0 && led.some(function (r) { return r.key === s.key && r.day >= s.day; }));   // 그 뒤 에이전트 장부에 올랐으면 장부 줄만
    }).map(function (id) { var m = S.marks[id], f = full[id] || {}; return Object.assign({}, m.snap, {id: id, ship: shipOr({ship: f.ship, key: m.snap.key}), orderIds: f.orderIds || null, mark: m, status: m.sent ? '발송함' : m.refund ? '반품처리' : '발송 대기'}); });
  }
  /** 장부 줄 + 확인 필요 줄에서 찾기 */
  function findRow(id) { return fullRows().concat(checkRows().map(function (x) { return x.r; })).filter(function (x) { return x.id === id; })[0]; }
  /** 표시에 남길 줄 정보 — 고객 글 · 이름 · 연락처는 넣지 않음 */
  function snapOf(r) { return {key: r.key, pid: r.pid, chatId: r.chatId || String(r.key || '').split(':')[1], label: r.label || '', brand: r.brand || '', kind: r.kind || '', products: (r.products || []).slice(0, 3), day: r.day, photos: r.photos || 0, todo: r.todo || '', firstAt: r.firstAt || Date.now()}; }
  function accBtn(r) {
    var a = ((S.marks || {})[r.id] || {}).accident;
    return '<button type="button" class="rs-go rs-acc' + (a ? ' on' : '') + '" data-id="' + esc(r.id) + '" title="' + (a ? '누르면 사고신고를 취소해요' : '사고접수 내역에 올려요 (10분 안에 주문 · 운송장 · 캡처)') + '">' + (a ? '사고신고됨' : '사고신고') + '</button>';
  }
  function saveMsg(x) { S.mkErr = '저장하지 못했어요 — ' + ((x && x.message) || x); }
  /* [사고신고] (12-03 사장님 "사고신고 및 재배송 버튼도 만들어줘 전체적으로") — marks.accident → 맥미니 cs-accident(10분)가 사고접수 내역에 올림. 다시 누르면 취소. 줄은 그대로 남음 */
  function accClick(b) {
    var r = findRow(b.dataset.id); if (!r) return;
    var on = ((S.marks || {})[r.id] || {}).accident;
    if (!window.confirm((r.label || '') + ' ' + r.kind + ' 건' + (on ? '의 사고신고를 취소할까요?' : '을 택배 사고로 신고할까요?\n(사고접수 내역에 10분 안에 올라가요 — 택배사 접수는 따로 해 주세요)'))) return;
    b.disabled = true;
    markSave(r.id, {accident: on ? null : {at: Date.now(), by: meName() || '직원', key: r.key}}).then(function () { S.mkErr = ''; }).catch(saveMsg).then(draw);
  }
  /** [아직 안 보냄] · [재배송] — 위 표(발송 대기)로. 재배송은 받는 곳을 알면 CJ 건별 접수 칸까지 채움 */
  function toList(b, cj) {
    var r = findRow(b.dataset.id); if (!r) return;
    b.disabled = true;
    markSave(r.id, {notYet: Date.now(), snap: snapOf(r)}).then(function () {
      S.mkErr = ''; draw();
      var f = cj && findRow(r.id);
      if (f && !(f.mark || {}).bk) cjFill(r.id);
    }).catch(function (x) { saveMsg(x); draw(); });
  }
  /* [분실 접수 · 재배송] (2026-12-03 사장님 아페티 김지민 "기사님이랑 통화해서 분실로 합의 · 재배송 진행 — 희선님이 확인하고 분실신고 접수 및 재배송 요청될 수 있게 버튼")
     = [사고신고] + [재배송] 한 번에: marks.accident(맥미니 cs-accident 10분 → 🚨 사고접수 내역 · 주문 캡처) + notYet · snap(위 재배송 표 = 발송 대기)
     + 받는 곳을 알면 CJ 건별 접수 칸 채움. 고객에게 따로 안 나감(송장 안내는 CJ 출력 뒤 원래대로). CS 처리 요청 카드(cs-inbox)에서도 부름. */
  function lostOk(r) { if (!r || r.kind === '불량' || r.kind === '교환' || r.status === '발송함' || r.status === '반품처리') return false; var m = (S.marks || {})[r.id] || {}; return !(m.accident && m.notYet); }
  /** 모든 줄에 같은 자리 (12-03 사장님 "분실 접수 및 재배송은 다 버튼 만들어줘. 버튼 흐트러지잖아") — 끝난 줄은 흐리게 */
  function lostBtn(r, short) {   // short = 재배송 표 안 (12-03 사장님 "밸런스 맞추고 칸에 꽉차게" — 4칸 같은 폭)
    var m = (S.marks || {})[r.id] || {}, done = m.accident && m.notYet;
    return '<button type="button" class="rs-go rs-lost" data-id="' + esc(r.id) + '"' + (done ? ' disabled' : '') + ' title="택배 분실 — 사고접수 내역에 올리고 재배송 표로 넘겨요 (사고신고 + 재배송 한 번에)">' + (done ? '분실 접수됨' : short ? '분실 접수' : '분실 접수 · 재배송') + '</button>';
  }
  function lostRowOf(key) {
    return checkRows().map(function (x) { return x.r; }).concat(fullRows()).filter(function (r) { return r.key === key && lostOk(r); }).sort(function (a, b) { return (b.at || 0) - (a.at || 0); })[0] || null;
  }
  async function lostGo(id) {
    var r = findRow(id); if (!r) throw new Error('재배송 장부에서 이 건을 못 찾았어요');
    var nm = (r.ship || {}).nm || '', p = (r.products || []).join(' / ');
    if (!window.confirm((r.label || '') + (nm ? ' ' + nm : '') + ' 건을 택배 분실로 처리할까요?\n\n· 🚨 사고접수 내역에 올라가요 (주문 화면 캡처 10분 안) — 택배사 분실 접수는 따로 해 주세요\n· 새 제품 재배송 표(발송 대기)로 넘어가요' + (p ? '\n· 상품: ' + p : '') + '\n\n고객에게 따로 안내는 안 나가요 (송장이 나오면 원래대로 안내)')) return false;
    var m0 = (S.marks || {})[r.id] || {}, me = meName() || '직원';
    await markSave(r.id, {notYet: m0.notYet || Date.now(), snap: m0.snap || snapOf(r), accident: m0.accident || {at: Date.now(), by: me, key: r.key}});
    S.mkErr = ''; draw();
    try { if (window.CsInbox && CsInbox.settle) CsInbox.settle({chat: r.key}, '분실 접수 · 재배송 요청'); } catch (x) { /* noop */ }
    var f = findRow(r.id);
    if (f && !(f.mark || {}).bk) cjFill(r.id);
    return true;
  }
  /** 사유 한 줄 (2026-11-26 사장님 "사유는 대화내용을 보고 간략하게") — 고객 글 · 우리 약속에서 증상과 처리만 뽑음. 긴 대화는 마우스 올리면 */
  var SYM = [[/장식|큐빅|알(이)?\s*빠|떨어져|떨어졌|분리/, '장식 떨어짐'], [/부러|끊어|깨졌|깨져|파손|휘어|찌그러/, '파손'], [/변색|녹(이)?\s*(슬|생|났)|검게|까매|까맣/, '변색'],
    [/오배송|다른\s*(상품|제품|색|옵션|사이즈)|잘못\s*(왔|온|보내)/, '다른 상품 받음'], [/누락|빠져\s*(있|왔)|덜\s*(왔|온)|하나만\s*(왔|옴)/, '구성 누락'],
    [/분실|멈춰|멈췄|멈춤|정체|안\s*(와|옴|왔)|도착\s*(안|을\s*안)|배송.*(늦|안\s*됨)/, '배송 멈춤 · 분실'], [/불량|하자|스크래치|기스|찍힘|얼룩/, '불량']];
  function shortWhy(r) {
    var said = String(r.problem || ''), pr = String(r.promise || ''), sym = '';
    for (var i = 0; i < SYM.length && !sym; i++) if (SYM[i][0].test(said)) sym = SYM[i][1];
    for (var j = 0; j < SYM.length && !sym; j++) if (SYM[j][0].test(pr)) sym = SYM[j][1];
    if (!sym) sym = r.kind === '교환' ? '교환 요청' : r.kind === '재발송' ? '재발송 요청' : (r.kind || '');
    var act = /환불/.test(pr) && !/재발송|재출고|재배송/.test(pr) ? '환불' : /(재발송|재출고|재배송|새\s*(제품|상품)|다시\s*보내|교환)/.test(pr) ? (r.kind === '교환' ? '교환 상품 발송' : '새 제품 재발송') : '';
    var extra = /회수|수거/.test(pr) ? ' · 기존 상품 회수' : /폐기/.test(pr) ? ' · 기존 상품 폐기' : '';
    var pay = (pr.match(/(왕복|편도)?\s*배송비\s*[\d,]+\s*원[^.]{0,12}(입금|결제)/) || [])[0];
    return sym + (act ? ' → ' + act + extra : '') + (pay ? ' (' + pay.replace(/\s+/g, ' ').trim() + ' 확인 뒤)' : '');
  }
  /** 옵션 보기 좋게 — 'Style: SET (할인가 적용)' → 'SET', 'Color: White' → 'White' */
  function optShow(o) { return String(o || '').split(' / ').map(function (x) { return x.replace(/\((할인가?|특가|이벤트)[^)]*\)/g, '').replace(/^[^:]{1,14}:\s*/, '').trim(); }).filter(Boolean).join(' / '); }
  function cols(r) {
    var s = r.ship || {}, it = (s.items && s.items.length) ? s.items : (r.products || []).map(function (n) { return {name: n, option: '', qty: ''}; });
    var why = shortWhy(r), mk = r.mark || {};
    return {
      day: r.day, brand: r.label || r.brand, kind: r.kind, nm: s.nm || '', tel: s.tel || '', zip: s.zip || '', addr: [s.addr, s.detail].filter(Boolean).join(' '),
      goods: it.map(function (i) { return i.name; }).join(' / '), opt: it.some(function (i) { return i.option; }) ? it.map(function (i) { return i.option || '-'; }).join(' / ') : '', qty: it.some(function (i) { return i.qty; }) ? it.map(function (i) { return i.qty || '-'; }).join(' / ') : '',
      order: (s.orderId || (r.orderIds || [])[0] || ''), why: why, status: r.status, inv: mk.inv || '', items: it
    };
  }
  /* 복사 · 엑셀 칸 (메모 칸은 11-26 사장님 "메모칸은 없애줘"로 뺌) */
  var HEAD = [['day', '날짜'], ['brand', '브랜드'], ['kind', '구분'], ['why', '사유'], ['goods', '보낼 상품'], ['opt', '옵션'], ['qty', '수량'], ['nm', '받는 분'], ['tel', '연락처'], ['zip', '우편번호'], ['addr', '주소'], ['order', '주문번호'], ['status', '상태'], ['inv', '송장번호']];
  /* 화면 칸 — 날짜 · 브랜드 · 구분 · 사유 · 보낼 상품-옵션 순서, 브랜드별로 묶음 (11-27 사장님) · 보낼 상품 · 옵션 · 수량은 한 칸에 크게 (11-26) */
  /* 11-27 사장님 "레이아웃 깔끔하게 · 가독성 좋게" — 브랜드는 묶음 머리 줄에만, 받는 분 · 연락처 · 우편번호 · 주소는 '받는 곳' 한 칸(복사 · 엑셀은 그대로 따로) */
  var VIEW = [['day', '날짜'], ['kind', '구분'], ['goods', '보낼 상품 · 옵션'], ['why', '사유'], ['ship', '받는 곳'], ['order', '주문번호'], ['status', '상태'], ['inv', '송장번호']];
  function dayShow(d) { return /^\d{4}-\d{2}-\d{2}/.test(String(d || '')) ? md(d) : (d || ''); }
  function shipHtml(nm, tel, zip, addr) {
    if (!nm && !tel && !addr) return '<td class="c-ship"><span class="rs-mute">—</span></td>';
    return '<td class="c-ship"><div class="rs-who">' + esc(nm || '') + (tel ? '<span>' + esc(tel) + '</span>' : '') + '</div>' + (addr || zip ? '<div class="rs-addr">' + (zip ? '(' + esc(zip) + ') ' : '') + esc(addr || '') + '</div>' : '') + '</td>';
  }
  function goodsHtml(c) {
    if (!c.items.length) return '<span class="rs-op">상품 확인 필요</span>';
    return c.items.map(function (i) {
      var o = optShow(i.option), q = Number(i.qty) || 0;
      return '<div class="rs-it"><b>' + esc(i.name) + '</b>' + (o ? '<span class="rs-op">' + esc(o) + '</span>' : '') + (q ? '<span class="rs-q' + (q > 1 ? ' many' : '') + '">' + q + '개</span>' : '') + '</div>';
    }).join('');
  }
  /** 송장번호 칸 — CJ 접수로 붙은 번호는 글자로(자동), 아니면 손으로 쓰는 칸 */
  function invHtml(r, c) {
    var m = r.mark || {};
    if (m.bk && m.inv) {
      var tag = m.env !== 'prod' ? '<span class="rs-tag dev" title="CJ 운영 승인 전 개발 서버 번호 — 실제 송장 아님, 고객에게 안 보냄">시험</span>'
        : m.notify ? '<span class="rs-tag ok" title="카톡 상담 에이전트가 고객에게 송장번호를 보내요">고객 안내</span>' : m.printed ? '<span class="rs-tag">출력됨</span>' : '<span class="rs-tag" title="운송장을 출력하면 고객에게 송장번호가 나가요">출력 전</span>';
      return '<td class="c-inv"><span class="rs-inv">' + esc(m.inv) + '</span>' + tag + '</td>';
    }
    return '<td><input class="rs-in" data-f="inv" data-id="' + esc(r.id) + '" value="' + esc(c.inv) + '" placeholder="송장번호" inputmode="numeric" aria-label="송장번호"></td>';
  }
  /** 나갈 것만 — 확인 필요 · 발송함(직원 대화 · [발송함] · 대화 분석) · 희선님께 넘긴 건 빼고 */
  /** 브랜드별로 묶기 — 브랜드 이름 순, 같은 브랜드 안에서는 원래 순서 (11-27 사장님 "브랜드별로 분류해줘") */
  function byBrand(list, brandOf) { return list.map(function (x, i) { return {x: x, i: i, b: String(brandOf(x) || '')}; }).sort(function (a, b) { return a.b.localeCompare(b.b, 'ko') || a.i - b.i; }).map(function (y) { return y.x; }); }
  /* 12-05 사장님 "재배송 자동처리된건 띄워놓으면 확인해야하니까 숨김 · 그냥 안보이게" — 대한통운에 자동 접수된 줄(book, 멈춤 아님)은 희선님이 볼 일이 없어 표에서 뺌. 자동 접수 멈춤(stop)만 남김 */
  function autoBooked(r) { return !!(r && r.book && r.book.state !== 'stop'); }
  function openRows() { return fullRows().filter(function (r) { return r.status !== '확인 필요' && r.status !== '발송함' && r.status !== '반품처리' && !stale(r) && !(r.mark || {}).hand && !autoBooked(r); }); }
  function listView() {
    var rows = openRows().sort(function (a, b) { return (a.status === '정보 대기') - (b.status === '정보 대기') || (a.firstAt || 0) - (b.firstAt || 0); });
    var shipMiss = !S.full;
    var cnt = {}; rows.forEach(function (r) { cnt[r.status] = (cnt[r.status] || 0) + 1; });
    var top = '<div class="rs-head"><span class="rs-title">나갈 재배송 · 교환 · 불량<small>보낸 건은 안 보여요 · 줄에 마우스를 올리면 대화 · 사진</small></span>'
      + '<span class="rs-nav"><button type="button" data-rs="copy">표 복사</button><button type="button" data-rs="csv">엑셀 내려받기</button><button type="button" data-rs="re" aria-label="다시 불러오기">↻</button></span></div>'
      + '<div class="rs-cnt">' + ['발송 대기', '정보 대기'].filter(function (k) { return cnt[k]; }).map(function (k) { return '<span>' + k + ' ' + cnt[k] + '</span>'; }).join('') + '</div>'
      + (shipMiss ? '<div class="rs-warn">받는 분 · 연락처 · 주소 · 주문번호는 서버(맥미니 프록시 /cs/kakao-reship) 연결 뒤 사무실 인터넷에서 채워져요. 그 전에는 [대화]로 채팅방을 열어 확인해 주세요.</div>' : (S.full.outside ? '<div class="rs-warn">사무실 밖이라 받는 분 정보는 가렸어요.</div>' : ''))
      + (S.mkErr ? '<div class="rs-warn">' + esc(S.mkErr) + '</div>' : '') + handBox();
    // 브랜드별로 묶음, 브랜드마다 머리 줄 (11-27) — 수거 줄은 따로 카드(pickView)
    var all = byBrand(rows.map(function (r) { return {led: r}; }), function (y) { return y.led.label || y.led.brand; });
    var brOf = function (y) { return y.led ? (y.led.label || y.led.brand) : y.pk.r.label; };
    var nBr = {}; all.forEach(function (y) { var b = brOf(y) || '-'; nBr[b] = (nBr[b] || 0) + 1; });
    var lastBr = null;
    var grp = function (y) { var b = brOf(y) || '-'; if (b === lastBr) return ''; lastBr = b; return '<tr class="rs-grp"><td colspan="' + (VIEW.length + 1) + '">' + esc(b) + '<small>' + nBr[b] + '건</small></td></tr>'; };
    var body = all.length ? '<div class="rs-tblw"><table class="rs-tbl"><thead><tr>' + VIEW.map(function (h) { return '<th>' + h[1] + '</th>'; }).join('') + '<th></th></tr></thead><tbody>'
      + all.map(function (y, i) {
        if (y.pk) return grp(y) + pkRow(y.pk, i);
        var r = y.led;
        return grp(y) + ledRow(r, i);
      }).join('') + '</tbody></table></div>' : '<div class="rs-empty">' + (S.err && !S.drafts ? '불러오지 못했어요 (' + esc(S.err) + ')' : '지금 나갈 건이 없어요') + '</div>';
    return {html: top + body, rows: all.map(function (y) { return y.led ? {r: y.led} : y.pk; })};
  }
  /* 자동수거 필요 — 따로 카드 (11-27 사장님 "자동수거는 따로 빼줘. 사고접수하는것밑에"). 줄 모양 · 버튼은 재배송 표의 수거 줄(pkRow) 그대로, 건이 없으면 카드를 숨김 */
  /* 회수 따라가기 (12-05 사장님 "수거요청된 모든건은 수거완료되어 상암까지 도착을 잘 했는지 확인해야해. 중간에 끊기면안돼" · "상암도착해서 회수완료되면 그때 숨겨도돼")
     접수된 뒤(기사님 대기 · 이동 중 · 도착)도 계속 띄움. 숨김 = 도착 뒤 [처리 끝]만. 접수 다음 영업일까지 대한통운 집화 기록이 없으면 빨강 */
  function bdaysSince(ms) { var n = 0, t = Number(ms) || Date.now(); while (t + 86400000 <= Date.now()) { t += 86400000; var w = new Date(t + 9 * 3600000).getUTCDay(); if (w !== 0 && w !== 6) n++; } return n; }
  function trackRows() {
    return ((S.pick || {}).items || []).filter(function (p) { return (p.state === 'asked' || p.state === 'asking' || p.state === 'arrived' || p.state === 'picked') && (p.bookingId || p.invc); })
      .map(function (p) {
        var t = p.trk || {}, bd = bdaysSince(p.askedAt || p.at), noScan = !t.code && (p.state === 'asked' || p.state === 'asking' || p.state === 'picked');
        var odd = /미배송|반송|사고|분실|파손/.test(String(t.name || ''));
        if (p.prevRtn) return {p: p, st: '접수 전에 이미 회수돼 물류 도착 (' + String(p.prevRtn.at || '').slice(5, 10) + ' · ' + p.prevRtn.invc + ') — 중복 접수인지 확인', bad: true, bd: bd};
        if (odd) return {p: p, st: '대한통운 \'' + t.name + '\' — 확인 필요', bad: true, bd: bd};
        var st = p.state === 'arrived' ? '물류 도착 — 물건 확인 뒤 [처리 끝]' : p.state === 'picked' && noScan ? '고객은 보냈다고 함 · 대한통운 기록 없음 ' + bd + '영업일' : p.state === 'picked' ? '이동 중 · ' + (t.name || '집화') : noScan ? (bd >= 1 ? '집화 기록 없음 ' + bd + '영업일 — 대한통운 지점 확인' : '기사님 대기') : (t.name || '접수됨');
        return {p: p, st: st, bad: noScan && bd >= 1, bd: bd};
      }).sort(function (a, b) { return (b.bad ? 1 : 0) - (a.bad ? 1 : 0) || (a.p.askedAt || a.p.at) - (b.p.askedAt || b.p.at); });
  }
  function trackView() {
    var T = trackRows(); if (!T.length) return '';
    var bad = T.filter(function (x) { return x.bad; }).length, arr = T.filter(function (x) { return x.p.state === 'arrived'; }).length;
    return '<div class="rs-sub" style="margin:18px 0 6px;font-weight:800">회수 따라가기 ' + T.length + '<small style="font-weight:500;color:#6b7580;margin-left:8px">접수 → 기사님 집화 → 이동 → 물류 도착 · 도착해서 [처리 끝]을 눌러야 빠져요</small>'
      + (bad ? ' <span style="color:#c62828">· 집화 기록 없음 ' + bad + '</span>' : '') + (arr ? ' <span>· 도착 ' + arr + '</span>' : '') + '</div>'
      + '<div class="rs-tblw"><table class="rs-tbl"><thead><tr><th>브랜드</th><th>건</th><th>주문</th><th>접수</th><th>회수 송장</th><th>지금 단계</th><th></th></tr></thead><tbody>'
      + T.map(function (x) {
        var p = x.p, t = p.trk || {};
        return '<tr' + (x.bad ? ' style="background:#fdecea"' : '') + '><td>' + esc(p.label || ({kop: '코페리', apt: '아페티', koz: '코즈미', '6a': '식스에이', yar: '야르', akoi: '아코이하우스', pp: '프로덕트피알'})[p.brand] || p.brand || '') + '</td><td>' + esc(p.title || '회수') + '</td><td>' + esc(p.orderId || '') + (p.plat ? ' <small>' + esc(p.plat.mall) + '</small>' : '') + '</td>'
          + '<td>' + esc(p.askedAt ? kst(p.askedAt).slice(5) : '') + '</td><td>' + esc(p.invc || '아직 없음') + '</td>'
          + '<td' + (x.bad ? ' style="color:#c62828;font-weight:700"' : '') + '>' + esc(x.st) + (t.at ? ' <small>' + esc(String(t.at).slice(5, 16)) + (t.place ? ' · ' + esc(t.place) : '') + '</small>' : '') + '</td>'
          + '<td>' + (p.state === 'arrived' ? '<button type="button" class="rs-go rs-pkdone" data-id="' + esc(p.id) + '">처리 끝</button>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div>';
  }
  function pickView() {
    var pk = pickRows(), tv = trackView();
    if (!pk.rows.length && !pk.older && !tv) return {html: '', rows: []};
    var wdN = pk.rows.filter(function (x) { return x.r.wd === 'now'; }).length, reN = pk.rows.filter(function (x) { return x.r.wd === 're'; }).length;
    var stop = pk.rows.filter(function (x) { return !x.r.said && !x.r.wd; }).length, said = pk.rows.length - stop - wdN - reN;
    var top = '<div class="rs-head"><span class="rs-title">자동수거 필요<small>회수 운송장이 잡히면 저절로 빠져요 · 고객이 채팅으로 보냈다고 하면 수거 완료 · 줄에 마우스를 올리면 대화 · 사진</small></span>'
      + '<span class="rs-nav"><button type="button" data-rs="re" aria-label="다시 불러오기">↻</button></span></div>'
      + '<div class="rs-cnt">' + (wdN ? '<span style="color:#c62828;font-weight:700">자동접수 철회 ' + wdN + '</span>' : '') + (reN ? '<span>철회 뒤 다시 접수 ' + reN + '</span>' : '') + (stop ? '<span>수거 접수 필요 ' + stop + '</span>' : '') + (said ? '<span>수거 완료 ' + said + '</span>' : '') + (pk.older ? '<span title="어제 전에 들어온 수거 접수 필요는 반품 현황에서">그 전 수거 ' + pk.older + '건은 반품 현황</span>' : '') + '</div>'
      + (S.mkErr ? '<div class="rs-warn">' + esc(S.mkErr) + '</div>' : '');
    var all = byBrand(pk.rows, function (x) { return x.r.label; });
    var nBr = {}; all.forEach(function (x) { var b = x.r.label || '-'; nBr[b] = (nBr[b] || 0) + 1; });
    var lastBr = null;
    var grp = function (x) { var b = x.r.label || '-'; if (b === lastBr) return ''; lastBr = b; return '<tr class="rs-grp"><td colspan="' + (VIEW.length + 1) + '">' + esc(b) + '<small>' + nBr[b] + '건</small></td></tr>'; };
    var body = all.length ? '<div class="rs-tblw"><table class="rs-tbl"><thead><tr>' + VIEW.map(function (h) { return '<th>' + h[1] + '</th>'; }).join('') + '<th></th></tr></thead><tbody>'
      + all.map(function (x, i) { return grp(x) + pkRow(x, i); }).join('') + '</tbody></table></div>' : '';
    return {html: top + body + tv, rows: all};
  }
  function ledRow(r, i) {
        var c = cols(r), m = r.mark || {};
        return '<tr class="rs-row" tabindex="0" data-i="' + i + '">' + VIEW.map(function (h) {
          var k = h[0];
          if (k === 'inv') return invHtml(r, c);
          if (k === 'goods') return '<td class="c-goods">' + goodsHtml(c) + '</td>';
          if (k === 'status') return '<td><span class="rs-st ' + (ST[c.status] || 'check') + '">' + esc(cfmWait(r) || c.status) + '</span></td>';
          if (k === 'day') return '<td class="c-day">' + esc(dayShow(c.day)) + '</td>';
          if (k === 'kind') return '<td class="c-kind"><span class="rs-kd">' + esc(c.kind) + '</span></td>';
          if (k === 'ship') return shipHtml(c.nm, c.tel, c.zip, c.addr);
          if (k === 'why') return '<td class="c-why"><div class="rs-clamp">' + esc(c.why) + '</div></td>';
          return '<td class="c-' + k + '">' + esc(c[k]) + '</td>';
        }).join('') + '<td class="rs-act rs-act3"><div class="rs-btns">'
          + chkBtn(r)
          + '<button type="button" class="rs-go rs-cj" data-id="' + esc(r.id) + '"' + (m.bk || !chkOk(r) || (r.book && r.book.state !== 'stop') ? ' disabled' : '') + ' title="' + (m.bk ? 'CJ 접수가 끝난 건이에요' : !chkOk(r) ? '고객 확인 답장을 받은 뒤에 눌러요' : 'CJ 건별 접수(물류 발송)로 바로 넣어요 — 출력하면 고객께 송장 안내') + '">재배송</button>' + lostBtn(r, true)
          + (r.status === '발송함' ? '' : '<button type="button" class="rs-go rs-sent" data-chk="1" data-id="' + esc(r.id) + '"' + (chkOk(r) ? '' : ' disabled title="고객 확인 답장을 받은 뒤에 눌러요"') + '>발송함</button>')
          + (r.status === '발송함' ? '' : '<button type="button" class="rs-go rs-refund" data-id="' + esc(r.id) + '" title="재배송 대신 환불 — 표에서 빼요">반품처리</button>')
          + (meName() === HAND_BY ? '<button type="button" class="rs-go rs-hand" data-id="' + esc(r.id) + '" title="표에서 빼고 희선님 PC에 알림">희선님께</button>' : '')
          + '<button type="button" class="rs-go" data-k="' + esc(r.key) + '" title="대화 보기 — 오피스 안 채팅방">대화</button>'
          + '<div class="rs-mini">' + accBtn(r) + directBtn(r.key) + '</div></div></td></tr>';   // 12-03 사장님 "사고신고랑 직접 대화 버튼은 작게" — 둘째 줄 오른쪽 두 칸에 작게
  }
  /* 수거 줄 (11-27 사장님 "송장번호에 자동수거해야하는 송장번호 넣어주고 자동수거 요청 배지 우측에 · 연락처 주소 우편번호는 기본적으로 다 문의한 사람들") —
     받는 분 · 연락처 · 우편번호 · 주소 = 식스샵프로 주문 상세(프록시 /cs/label, 사무실 인터넷만, 화면 메모리에만 — 저장 안 함).
     송장번호 칸 = 회수할 택배의 운송장(이중 배송은 처음 보낸 것). [자동수거 요청] = CS 도구 건별 접수를 '반품 회수'로 채움 */
  // 받는 분 · 연락처 · 주소 — 운송장 다시 찍기 자료(S.lab) → 없으면 반품 현황이 주문에서 읽은 것(/cs/kakao-reship returns, 사무실 안에서만) (11-27 사장님 "주소 연락처랑 다 왜 안뜨냐고")
  // 주문을 못 찾은 줄 — 고객이 그 카톡 방에 남긴 성함 · 연락처 (맥미니 cs-return-board fillChat, 사무실 안에서만, 12-03 사장님 "개인정보가 왜 안 되냐고")
  function chatRcv(key) {
    var c = key && (((S.full || {}).returns) || {})['chat:' + key];
    return c && (c.nm || c.tel) ? c : null;
  }
  // 장부 줄 받는 곳 — 장부에 없으면 대화 속 성함 · 연락처
  function shipOr(r) {
    var s = r.ship; if (s && s.nm && s.tel) return s;
    var c = chatRcv(r.key); if (!c) return s || null;
    s = s || {orderId: '', items: [], at: c.at};
    return Object.assign({}, s, {nm: s.nm || c.nm, tel: s.tel || c.tel, zip: s.addr ? s.zip : c.zip, addr: s.addr || c.addr, detail: s.addr ? s.detail : c.detail, err: s.addr || c.addr ? s.err : '주소 확인 필요'});
  }
  function pkRcv(r) {
    if (!r.orderId) return chatRcv(r.key);
    var a = S.lab[r.orderId]; if (a) return a;
    var b = (((S.full || {}).returns) || {})[r.orderId];
    return b && !b.err && b.nm ? b : chatRcv(r.key);
  }
  function pkRow(x, i) {
        var r = x.r, v = pkRcv(r) || {};
        return '<tr class="rs-row" tabindex="0" data-i="' + i + '">' + VIEW.map(function (h) {
          var k = h[0];
          if (k === 'day') return '<td class="c-day">' + esc(dayShow(r.day)) + '</td>';
          if (k === 'ship') return shipHtml(v.nm || r.nm, v.tel, v.zip, [v.addr, v.detail].filter(Boolean).join(' '));
          if (k === 'kind') return '<td class="c-kind"><span class="rs-kd pk">수거</span></td>';
          if (k === 'goods') return '<td class="c-goods"><div class="rs-it rs-clamp" title="' + esc(r.goods || '') + '"><b>' + esc(r.goods || '상품 확인 필요') + '</b></div></td>';
          if (k === 'why') return '<td class="c-why"><div class="rs-clamp">' + esc(r.kind + (r.why ? ' · ' + r.why : '')) + '</div></td>';
          if (k === 'nm') return '<td class="c-nm">' + esc(v.nm || r.nm) + '</td>';
          if (k === 'tel') return '<td class="c-tel">' + esc(v.tel || '') + '</td>';
          if (k === 'zip') return '<td class="c-zip">' + esc(v.zip || '') + '</td>';
          if (k === 'addr') return '<td class="c-addr">' + esc([v.addr, v.detail].filter(Boolean).join(' ')) + '</td>';
          if (k === 'order') return '<td class="c-order">' + esc(r.orderId) + '</td>';
          if (k === 'status' && r.wd) return '<td><span class="rs-st ' + (r.wd === 'now' ? 'wd' : 'todo') + '" title="' + esc(r.why || '') + '">' + esc(r.st) + '</span></td>';
          if (k === 'status') return '<td><span class="rs-st ' + (r.said ? 'done' : r.stop ? 'wait' : 'todo') + '">' + esc(r.st) + '</span>' + (r.said ? ' <span class="rs-st todo" title="고객이 채팅으로 보냈다고 했어요 — 물건이 오면 ' + esc(AFTER[r.after] || '확인') + ' 처리">' + esc(AFTER[r.after] || '확인 필요') + '</span>' : '') + '</td>';
          if (k === 'inv') return '<td class="c-inv">' + (r.wbl ? '<span class="rs-inv" title="이 택배를 회수해요">' + esc(r.wbl) + '</span><span class="rs-tag">회수할 송장</span>'
            : r.said || r.wd ? '' : '<input class="rs-in rs-pkw" data-f="pkwbl" data-id="' + esc(r.id) + '" data-src="' + esc(r.src || '') + '" placeholder="회수할 송장 넣기" inputmode="numeric" aria-label="회수할 송장" title="식스샵프로에 송장이 없는 주문(네이버페이 등)이에요 — 보낸 송장번호를 넣으면 [자동수거 요청]에 채워져요">') + '</td>';
          return '<td></td>';
        }).join('') + '<td class="rs-act">'
          + (r.wd === 'now' && r.canRe ? '<button type="button" class="rs-go rs-cj rs-pkre" data-id="' + esc(r.id) + '" title="고객께 물건을 내놓아 달라고 안내했으면 눌러요 — 대한통운에 다시 회수 접수해요 (5분 안)">다시 자동접수</button>' : '')
          + (r.wd === 'now' ? '<button type="button" class="rs-go rs-pkdone" data-id="' + esc(r.id) + '" data-wd="1" title="회수하지 않기로 했거나 따로 처리했으면 표에서 빼요">처리 끝</button>' : '')
          + (r.said ? '<button type="button" class="rs-go rs-pkdone" data-id="' + esc(r.id) + '" title="환불 · 교환까지 끝냈으면 표에서 빼요">처리 끝</button>' : '')
          + (!r.said && !r.auto && (!r.wd || (r.wd === 'now' && !r.canRe)) && typeof window.cjbFromPickup === 'function' ? '<button type="button" class="rs-go rs-cj rs-pkreq" data-id="' + esc(r.id) + '" title="CJ 건별 접수(반품 회수)로 바로 넣어요 — 받는 분 · 주소 · 회수할 송장 · 상품">자동수거 요청</button>' : '')
          + (r.key ? '<button type="button" class="rs-go" data-k="' + esc(r.key) + '" title="대화 보기 — 오피스 안 채팅방">대화</button>' + directBtn(r.key) + '' : (r.link ? '<a class="rs-go rs-link rs-direct" href="' + esc(r.link) + '" target="_blank" rel="noopener" title="카카오 파트너센터 채팅방에서 직접 대화">직접 대화</a>' : '')) + '</td></tr>';
  }
  /** 수거 줄 받는 분 정보 — 주문마다 한 번 (실패 · 사무실 밖이면 다시 묻지 않음) */
  async function labLoad(base) {
    var need = pickRows().rows.map(function (x) { return x.r; }).filter(function (r) { return r.orderId && r.wbl && r.brand && !(r.orderId in S.lab); });
    if (!need.length || S.labOut) return;
    need.forEach(function (r) { S.lab[r.orderId] = null; });
    try {
      var q = new URLSearchParams({items: JSON.stringify(need.slice(0, 30).map(function (r) { return {brand: r.brand, orderId: r.orderId, wbl: r.wbl}; }))});
      var res = await fetch(base + '/cs/label?' + q, {headers: {'X-Brightbeed-PIN': ghPin(), Accept: 'application/json'}, cache: 'no-store'});
      var j = await res.json().catch(function () { return {}; });
      if (j && j.outside) { S.labOut = true; return; }
      ((j && j.labels) || []).forEach(function (x) { if (x && x.rcvr && !x.err) S.lab[x.orderId] = Object.assign({}, x.rcvr, {goods: x.goods || []}); });
    } catch (e) { /* 다음에 다시 */ need.forEach(function (r) { delete S.lab[r.orderId]; }); }
  }
  /** 수거 완료(고객이 보냈다고 함) 줄 [처리 끝] — 맥미니 kakao-pickup 에 done (다음 차례에 빠짐, 화면에선 바로 뺌) */
  async function pkDone(b) {
    var id = b.dataset.id;
    if (!window.confirm(b.dataset.wd ? '자동접수 철회 건을 표에서 뺄까요? (다시 접수하지 않아요)' : '환불 · 교환까지 끝냈나요? 표에서 뺄게요')) return;
    b.disabled = true;
    try {
      var base = await loadProxyBase(); if (!base) throw new Error('서버 연결 안 됨');
      var r = await fetch(base + '/cs/kakao-pickup', {method: 'POST', headers: {'X-Brightbeed-PIN': ghPin(), 'Content-Type': 'application/json', Accept: 'application/json'}, body: JSON.stringify({id: id, act: 'done', by: meName()})});
      if (!r.ok) throw new Error('HTTP ' + r.status);
      ((S.pick || {}).items || []).forEach(function (p) { if (p.id === id) p.state = 'done'; });
      try { if (window.CsInbox && CsInbox.settle) CsInbox.settle({pick: id}, '수거 처리 끝'); } catch (x) { /* noop */ }
      S.mkErr = '';
    } catch (e) { S.mkErr = '처리 끝을 저장하지 못했어요 — ' + ((e && e.message) || e); b.disabled = false; }
    draw();
  }
  /** 자동접수 철회 줄 [다시 자동접수] (12-03 사장님 "자동접수 추가로 가능하게끔") — 맥미니 kakao-pickup 이 다음 차례(5분)에 대한통운에 다시 접수 */
  async function pkRebook(b) {
    var id = b.dataset.id;
    if (!window.confirm('대한통운에 다시 회수 접수할까요? 고객께 물건을 내놓아 달라고 안내했는지 먼저 확인해 주세요')) return;
    b.disabled = true;
    try {
      var base = await loadProxyBase(); if (!base) throw new Error('서버 연결 안 됨');
      var r = await fetch(base + '/cs/kakao-pickup', {method: 'POST', headers: {'X-Brightbeed-PIN': ghPin(), 'Content-Type': 'application/json', Accept: 'application/json'}, body: JSON.stringify({id: id, act: 'rebook', by: meName()})});
      var j = await r.json().catch(function () { return {}; });
      if (!r.ok || j.ok === false) throw new Error(j.error || ('HTTP ' + r.status));
      ((S.pick || {}).items || []).forEach(function (p) { if (p.id === id && p.wd) p.wd.go = Date.now(); });
      S.mkErr = '';
    } catch (e) { S.mkErr = '다시 자동접수를 저장하지 못했어요 — ' + ((e && e.message) || e); b.disabled = false; }
    draw();
  }
  async function pkWbl(t) {
    var id = t.dataset.id, w = String(t.value || '').replace(/\D/g, '');
    if (!w) return;
    if (!/^\d{10,14}$/.test(w)) { S.mkErr = '송장번호는 숫자 10~14자리예요'; t.blur(); draw(); return; }
    t.disabled = true;
    S.pkw[id] = w; pkwSave();
    if (t.dataset.src === 'kakao') {
      try {
        var base = await loadProxyBase(); if (!base) throw new Error('서버 연결 안 됨');
        var r = await fetch(base + '/cs/kakao-pickup', {method: 'POST', headers: {'X-Brightbeed-PIN': ghPin(), 'Content-Type': 'application/json', Accept: 'application/json'}, body: JSON.stringify({id: id, act: 'wbl', wbl: w, by: meName()})});
        var j = await r.json().catch(function () { return {}; });
        if (!r.ok || !j.ok) throw new Error(j.error || ('HTTP ' + r.status));
        ((S.pick || {}).items || []).forEach(function (p) { if (p.id === id) p.wbls = [w].concat((p.wbls || []).filter(function (x) { return x !== w; })); });
        S.mkErr = '';
      } catch (e) { S.mkErr = '송장은 이 PC 에만 적었어요 (서버 저장 실패 — ' + ((e && e.message) || e) + ')'; }
    } else S.mkErr = '';
    t.blur(); draw();
    try { var base2 = await loadProxyBase(); if (base2) { await labLoad(base2); draw(); } } catch (e) { /* 주소는 다음에 */ }
  }
  /** [자동수거 요청] — 12-03 사장님 "자동접수 · 재배송 접수 이런건 자동으로 건별 접수로" : 칸을 채우지 않고 CJ 건별 접수(반품 회수)로 바로. 빈칸이 있으면 예전처럼 칸만 채움 */
  async function pkFill(id, b) {
    var x = pickRows().rows.filter(function (y) { return y.r.id === id; })[0]; if (!x) return;
    var r = x.r, v = pkRcv(r) || {};
    var o = {id: r.id, label: r.label, kind: r.kind, pkind: r.pkind, brand: r.brand, nm: v.nm || '', tel: v.tel || '', zip: v.zip || '', addr: v.addr || '', detail: v.detail || '',
      goods: String(r.goods || '').slice(0, 100), orderId: r.orderId || '', wbl: r.wbl || ''};
    if (typeof window.cjbBookAuto !== 'function') { window.cjbFromPickup(o); return; }
    if (!window.confirm((r.label || '') + ' ' + (r.kind || '') + ' 회수를 CJ대한통운 건별 접수로 바로 넣을까요?\n· 회수할 곳: ' + (o.nm || '비어 있음') + '\n· 상품: ' + (o.goods || '비어 있음'))) return;
    if (b) b.disabled = true;
    try {
      var j = await window.cjbBookAuto(o, '02');
      if (j && j.ok) { S.mkErr = ''; window.alert('✅ 회수 건별 접수됐어요' + (j.env === 'dev' ? ' (개발 서버 시험)' : '') + ' — CS 도구 건별 접수 내역에 떠요'); }
      else if (j && j.fill) { window.alert(j.error + ' — 건별 접수 칸에 채워 둘게요. 빈칸을 채우고 [접수하기]'); window.cjbFromPickup(o); }
      else window.alert('회수 접수 실패 — ' + ((j && (j.detail || j.error)) || '알 수 없음'));
    } catch (e) { window.alert('회수 접수 실패 — ' + ((e && e.message) || e) + ' · 접수됐는지 건별 접수 내역에서 확인해 주세요'); }
    finally { if (b) b.disabled = false; draw(); }
  }
  function tsv(sep) {
    var rows = byBrand(openRows(), function (r) { return r.label || r.brand; });
    var q = function (v) { v = String(v == null ? '' : v); return sep === ',' ? '"' + v.replace(/"/g, '""') + '"' : v.replace(/[\t\n]/g, ' '); };
    return [HEAD.map(function (h) { return q(h[1]); }).join(sep)].concat(rows.map(function (r) { var c = cols(r); return HEAD.map(function (h) { return q(c[h[0]]); }).join(sep); })).join('\n');
  }
  async function marksLoad() {
    if (typeof SUPABASE_URL === 'undefined' || typeof _sbHeaders !== 'function') return;
    try {
      var r = await fetch(SUPABASE_URL + '/rest/v1/app_kv?key=eq.' + MK_KEY + '&select=value', {headers: _sbHeaders(), cache: 'no-cache'});
      var j = await r.json(); S.marks = (j && j[0] && j[0].value) || {}; S.mkErr = '';
    } catch (e) { S.mkErr = '송장번호 · 메모를 못 불러왔어요'; }
  }
  async function markSave(id, patch) {
    await marksLoad();
    var me = ''; try { me = (localStorage.getItem('brightbeed_diary_me') || '').trim().slice(0, 20); } catch (e) { /* noop */ }
    var m = Object.assign({}, (S.marks || {})[id] || {}, patch, {by: me, at: Date.now()});
    var all = Object.assign({}, S.marks || {}); all[id] = m;
    // 30일 지난 것은 정리
    Object.keys(all).forEach(function (k) { if (Date.now() - (all[k].at || 0) > 30 * 86400000) delete all[k]; });
    var r = await fetch(SUPABASE_URL + '/rest/v1/app_kv?on_conflict=key', {method: 'POST', headers: _sbHeaders({'Prefer': 'resolution=merge-duplicates,return=minimal'}), body: JSON.stringify({key: MK_KEY, value: all, updated_by: me})});
    if (!r.ok) throw new Error('저장 HTTP ' + r.status);
    S.marks = all;
  }
  /* ===== 재배송 고객 확인 (2026-12-03 사장님 "고객한테 확실하게 물어보는게 좋을듯해 … 확답을 받고 진행하자" — 같은 날 넣은 직원 1차 · 2차 확인을 이것으로 바꿈)
     맥미니 kakao-agent 가 고객에게 성함 · 주소 · 연락처 · 제품명 및 옵션을 보여 주고 묻고(장부 cfm), 고객이 '맞아요'로 답해야 cfm.ok.
     확답 전에는 [재배송](CJ 접수) · [발송함]이 안 눌림. cfm 이 없는 줄(기능 전 · 손으로 넣은 줄)은 그대로. */
  function chkOk(r) { var c = r && r.cfm; return !c || !!c.ok; }
  function cfmWait(r) { var c = r && r.cfm; return c && !c.ok && r.status !== '발송함' && r.status !== '반품처리' ? (c.say ? '고객 답 확인' : '고객 확인 대기') : ''; }
  /* 자동 접수 (12-03 사장님 "더블체크를 했기때문에 자동 접수까지") — 맥미니 kakao-agent 가 고객이 확인한 분실 · 불량을 대한통운에 바로 넣음(장부 book).
     아페티 · 코페리 · 코즈미는 분실 말고는 회수해서 확인한 뒤 직원이 [재배송] (사장님 "직접 반품 수거 후 재배송") */
  var RECALL = {apt: 1, kop: 1, koz: 1};
  function bookBadge(r) {
    var k = r.book; if (!k || r.status === '발송함' || r.status === '반품처리') return '';
    if (k.state === 'stop') return '<button type="button" class="rs-go" disabled title="' + esc(k.why || '') + ' — [재배송]으로 직접 넣어 주세요">자동 접수 멈춤</button>';
    return '<button type="button" class="rs-go" disabled title="고객 확인 뒤 대한통운에 자동으로 넣었어요' + (k.invc ? ' · 송장 ' + esc(k.invc) : '') + ' — 출력하면 고객께 송장 안내">자동 접수됨</button>';
  }
  function chkBtn(r) {
    var bb = bookBadge(r); if (bb) return bb;
    if (r.cfm && r.cfm.ok && RECALL[r.brand] && r.kind !== '재발송' && r.status !== '발송함' && r.status !== '반품처리') return '<button type="button" class="rs-go" disabled title="아페티 · 코페리 · 코즈미는 보내 주신 제품을 회수해 확인한 뒤 재배송(또는 환불)해요">회수 확인 뒤</button>';
    var w = cfmWait(r); if (!w) return '';
    var c = r.cfm;
    var t = !c.at ? '에이전트가 고객에게 받는 분 · 주소 · 연락처 · 제품명 및 옵션을 물을 차례예요' : c.say ? '고객이 확인 말고 다른 답을 했어요 — 대화를 보고 정보가 맞는지 확인해 주세요' : '고객에게 정보를 보여 주고 확인 답장을 기다려요 (' + new Date(c.at).toLocaleString('ko-KR') + (c.n > 1 ? ' · ' + c.n + '번째' : '') + ')';
    return '<button type="button" class="rs-go" disabled title="' + esc(t) + '">' + w + '</button>';
  }
  async function sentClick(id, need) {
    var r = findRow(id); if (!r) return;
    if (need && !chkOk(r)) { window.alert('고객이 받는 분 정보를 확인해 준 뒤에 발송함으로 적어요'); return; }
    if (!window.confirm((r.label || '') + ' ' + r.kind + ' 건을 발송함으로 적을까요?' + (r.mark && r.mark.inv ? '' : '\n(송장번호가 비어 있어요)'))) return;
    try {
      var base = await loadProxyBase(); if (!base) throw new Error('서버 연결 안 됨');
      var me = ''; try { me = (localStorage.getItem('brightbeed_diary_me') || '').trim().slice(0, 20); } catch (e) { /* noop */ }
      var res = await fetch(base + '/cs/kakao-done', {method: 'POST', headers: {'X-Brightbeed-PIN': ghPin(), 'Content-Type': 'application/json', Accept: 'application/json'}, body: JSON.stringify({pid: r.pid, chatId: r.key.split(':')[1], todo: r.todo || '불량 · 오배송 처리', id: 'none', by: me})});
      var j = await res.json().catch(function () { return {}; });
      if ((!res.ok || !j.ok) && res.status !== 409) throw new Error(j.error || 'HTTP ' + res.status);  // 409 = 할 일이 이미 닫힘 — 표시만 적음
      await markSave(id, {sent: Date.now()});
      try { if (window.CsInbox && CsInbox.settle) CsInbox.settle({chat: r.key}, '재배송 발송함'); } catch (x) { /* noop */ }
      S.mkErr = '';
    } catch (e) { S.mkErr = '발송함으로 적지 못했어요 — ' + ((e && e.message) || e); }
    draw();
  }
  /* ===== 반품처리 (2026-11-30 희선님 "반품처리 가 추가 되면 좋을거같습니다! 재배송이 아닌 환불로 원하시는 분도 생겨서요")
     marks[id].refund = {at, by} → 재배송 표 · 복사 · 엑셀 · CJ 자동 연결에서 빠짐. 에이전트 할 일도 닫음(사무실에서만, 안 되면 표시만). */
  async function refundClick(id) {
    var r = fullRows().filter(function (x) { return x.id === id; })[0]; if (!r) return;
    if (!window.confirm((r.label || '') + ' ' + r.kind + ' 건을 재배송 대신 반품(환불)으로 처리할까요?\n(표에서 빠져요 — 환불 · 수거 접수는 각 판매처에서 따로 해 주세요)')) return;
    var me = ''; try { me = (localStorage.getItem('brightbeed_diary_me') || '').trim().slice(0, 20); } catch (e) { /* noop */ }
    try {
      await markSave(id, {refund: {at: Date.now(), by: me}});
      S.mkErr = '';
      try { if (window.CsInbox && CsInbox.settle) CsInbox.settle({chat: r.key}, '반품(환불) 처리'); } catch (x) { /* noop */ }
      try {
        var base = await loadProxyBase();
        if (base) await fetch(base + '/cs/kakao-done', {method: 'POST', headers: {'X-Brightbeed-PIN': ghPin(), 'Content-Type': 'application/json', Accept: 'application/json'}, body: JSON.stringify({pid: r.pid, chatId: r.key.split(':')[1], todo: r.todo || '불량 · 오배송 처리', id: 'none', by: (me || '직원') + ' · 반품처리'})});
      } catch (x) { /* noop — 표에선 이미 빠짐 */ }
    } catch (e) { S.mkErr = '반품처리로 적지 못했어요 — ' + ((e && e.message) || e); }
    draw();
  }
  /* ===== 희선님께 넘기기 (2026-11-26 사장님 "최미주는 희선님이 개입해서 해결할꺼니까 저기서 없애고 희선님한테 알림만 띄워줘")
     marks[id].hand = {to, at} → 표 · 복사 · 엑셀 · 확인 칸에서 빠짐. 희선님 PC 에서만 표 위 빨간 칸 + 크롬 알림(건마다 한 번).
     희선님이 [처리 끝] → hand.done (그대로 표에선 안 보임). */
  var HAND_TO = '지희선';
  var HAND_BY = '전승훈';   // [희선님께] 버튼은 사장님 PC에만 (11-30 사장님 "희선님께 버튼은 나한테만 보이게")
  // 12-03 사장님 "보는것만 저기서하고 직접 대화 버튼도 추가하자" — [대화] = 오피스 안 채팅방(보기), [직접 대화] = 카카오 파트너센터 그 방(답하기, 카카오 로그인)
  function directBtn(key) {
    var kk = String(key || '').split(':');
    if (!/^_[A-Za-z0-9]{3,20}$/.test(kk[0] || '') || !/^\d{6,25}$/.test(kk[1] || '')) return '';
    return '<a class="rs-go rs-link rs-direct" href="https://business.kakao.com/' + kk[0] + '/chats/' + kk[1] + '" target="_blank" rel="noopener" title="카카오 파트너센터 채팅방에서 직접 대화">직접 대화</a>';
  }
  function meName() { try { return localStorage.getItem('brightbeed_unlocked') === '1' ? String(localStorage.getItem('brightbeed_diary_me') || '').trim() : ''; } catch (e) { return ''; } }
  function handRows() { return fullRows().filter(function (r) { var h = (r.mark || {}).hand; return h && !h.done; }); }
  function handBox() {
    if (meName() !== HAND_TO) return '';
    var hs = handRows(); if (!hs.length) return '';
    return '<div class="rs-hand-box"><b>희선님 처리 요청 ' + hs.length + '건</b> — 재배송 표에서 빼 둔 건이에요' + hs.map(function (r) {
      return '<div><b>' + esc(r.label || '') + ' ' + esc(r.kind) + '</b> ' + esc(shortWhy(r)) + ' <span class="rs-op">' + esc((r.products || []).join(' / ').slice(0, 60)) + '</span>'
        + '<button type="button" class="rs-go" data-k="' + esc(r.key) + '" title="대화 보기 — 오피스 안 채팅방">대화</button>' + directBtn(r.key) + '<button type="button" class="rs-go rs-handdone" data-id="' + esc(r.id) + '">처리 끝</button></div>';
    }).join('') + '</div>';
  }
  var notified = {};
  function handNotify() {
    if (meName() !== HAND_TO || typeof Notification === 'undefined') return;
    var LSK = 'bb_reship_hand_v1', seen = {}; try { seen = JSON.parse(localStorage.getItem(LSK) || '{}') || {}; } catch (e) { seen = {}; }
    handRows().forEach(function (r) {
      var k = r.id + '|' + r.mark.hand.at; if (seen[k] || notified[k]) return; notified[k] = 1;
      var go = function () {
        try {
          var n = new Notification('🙋 희선님 개입 요청 — ' + (r.label || '') + ' ' + r.kind, {body: shortWhy(r) + '\n' + (r.products || []).join(' / ').slice(0, 80) + '\n누르면 채팅방으로', tag: 'reship-hand-' + r.id, requireInteraction: true});
          n.onclick = function () { window.focus(); n.close(); openChat(r.key); };
          seen[k] = Date.now(); try { localStorage.setItem(LSK, JSON.stringify(seen)); } catch (e) { /* noop */ }
        } catch (e) { /* noop */ }
      };
      if (Notification.permission === 'granted') go(); else if (Notification.permission !== 'denied') Notification.requestPermission().then(function (p) { if (p === 'granted') go(); });
    });
  }
  function openChat(key) {
    try { if (typeof triggerCs === 'function' && document.getElementById('viewCs').hidden) triggerCs(); } catch (x) { /* noop */ }
    setTimeout(function () { try { var k = document.getElementById('kkoBox'); if (k) k.scrollIntoView({behavior: 'smooth', block: 'start'}); if (typeof kkoTab === 'function') kkoTab('chat'); kkoOpenChat(key); } catch (x) { console.warn('재배송 장부 대화 열기', x); } }, 400);
  }

  /* ===== CJ 접수 → 송장번호 자동 (2026-11-26 사장님 "운송장번호 입력 안하고 cs팀에 건별접수나 파일접수를 하고 출력하면 자동으로 송장번호가 기재되면서 송장번호를 고객한테 전달해줘")
     · [CJ 접수] = CS 도구 건별 접수 칸 채움(cjbFromReship) → 접수되면 그 접수(bk)와 송장번호를 이 줄에 바로 적음.
     · 파일 접수 · 손으로 한 건별 접수도: 함수 cj list(최근 발송 80건)에서 받는 분 이름 + 전화 뒷 4자리가 같고 장부에 오른 뒤 접수된 것을 찾아 붙임.
     · 출력(printed_at)되면 — 운영(env prod) 접수일 때만 — notify 를 적고 발송함 처리 → 맥미니 카톡 에이전트가 고객에게 송장번호 안내를 보냄
       (kakao-agent 가 app_kv reship_marks 의 notify 를 읽어 '처리 완료 안내'로, 보내기는 kakao-send 잠금 그대로).
       개발 서버(지금) 접수는 번호만 '시험'으로 보이고 고객 안내 · 발송함은 안 함. */
  var CJ = {at: 0, rows: null};
  function last4(t) { var d = String(t || '').replace(/\D/g, ''); return d.slice(-4); }
  function nmEq(a, b) { return String(a || '').replace(/\s/g, '') === String(b || '').replace(/\s/g, ''); }
  async function cjSync(force) {
    if (typeof _cjbCall !== 'function') return;
    if (!force && CJ.rows && Date.now() - CJ.at < 100000) return;
    try { var j = await _cjbCall({action: 'list', limit: 80, dv: '01'}); if (j && j.ok) { CJ.rows = j.rows || []; CJ.at = Date.now(); } } catch (e) { return; }
    var rows = (CJ.rows || []).filter(function (b) { return b.invc_no && b.status !== 'failed' && b.status !== 'cancelled' && !b.cancelled_at; });
    var used = {}; Object.keys(S.marks || {}).forEach(function (k) { var m = S.marks[k]; if (m && m.bk) used[m.bk] = k; });
    var opens = fullRows().filter(function (r) { return r.status !== '발송함' && r.status !== '반품처리' && r.status !== '확인 필요' && !(r.mark || {}).hand; });
    for (var i = 0; i < opens.length; i++) {
      var r = opens[i], m = r.mark || {}, s = r.ship || {}, b = null;
      if (m.bk) b = rows.filter(function (x) { return x.id === m.bk; })[0];
      else if (s.nm && s.tel) b = rows.filter(function (x) { return !used[x.id] && nmEq(x.rcvr_nm, s.nm) && last4(x.rcvr_tel) === last4(s.tel) && Date.parse(x.created_at) >= (r.firstAt || 0) - 3600000; }).sort(function (a, c) { return c.id - a.id; })[0];
      if (!b) continue;
      var p = {};
      if (m.bk !== b.id || m.inv !== b.invc_no) Object.assign(p, {bk: b.id, inv: b.invc_no, env: b.env});
      if (b.printed_at && !m.printed) p.printed = Date.parse(b.printed_at) || Date.now();
      if (b.printed_at && b.env === 'prod' && !m.notify) { p.notify = Date.now(); p.sent = Date.now(); }
      if (!Object.keys(p).length) continue;
      used[b.id] = r.id;
      try {
        await markSave(r.id, p);
        if (p.notify) closeTodo(r);
      } catch (e) { S.mkErr = '송장번호를 적지 못했어요 — ' + ((e && e.message) || e); }
    }
  }
  /** 에이전트 할 일도 닫음 (사무실에서만 됨 — 안 되면 그대로, 표에선 이미 발송함) */
  async function closeTodo(r) {
    try {
      var base = await loadProxyBase(); if (!base) return;
      await fetch(base + '/cs/kakao-done', {method: 'POST', headers: {'X-Brightbeed-PIN': ghPin(), 'Content-Type': 'application/json', Accept: 'application/json'}, body: JSON.stringify({pid: r.pid, chatId: r.key.split(':')[1], todo: r.todo || '불량 · 오배송 처리', id: 'none', by: 'CJ 출력'})});
    } catch (e) { /* noop */ }
    try { if (window.CsInbox && CsInbox.settle) CsInbox.settle({chat: r.key}, 'CJ 송장 출력'); } catch (x) { /* noop */ }
  }
  /** 건별 접수가 끝나면 index.html 이 부름 — 바로 이 줄에 적음 */
  async function booked(id, j) {
    if (!id || !j || !j.invc_no) return;
    try { await markSave(id, {bk: Number(j.id), inv: String(j.invc_no), env: j.env || ''}); S.mkErr = ''; } catch (e) { S.mkErr = '송장번호를 적지 못했어요 — ' + ((e && e.message) || e); }
    draw();
  }
  /** 재배송 CJ 접수 — 12-03 사장님 "자동접수 · 재배송 접수 이런건 자동으로 건별 접수로 넣어줘야해"
      [재배송]을 누르면 칸을 채우지 않고 CJ 건별 접수(물류 발송)로 바로 → 접수되면 booked 가 송장번호를 이 줄에.
      고객 확답 전이면 접수하지 않음(12-03 고객 확인 규칙). 받는 분 · 주소 · 상품이 비면 예전처럼 칸만 채움. 보낼 것이 애매한 줄은 맥미니 reship-call 이 희선님을 부름 */
  var CJ_BUSY = {};
  async function cjFill(id) {
    var r = findRow(id); if (!r || (r.mark || {}).bk || CJ_BUSY[id]) return;
    if (!chkOk(r)) { S.mkErr = '고객이 받는 분 정보를 확인해 준 뒤에 접수해요'; draw(); return; }
    var c = cols(r), s = r.ship || {}, it = c.items;
    var o = {id: r.id, label: r.label, kind: r.kind, brand: r.brand, nm: s.nm || '', tel: s.tel || '', zip: s.zip || '', addr: s.addr || '', detail: s.detail || '',
      goods: it.map(function (i) { return i.name; }).join(' / ').slice(0, 100), opt: it.map(function (i) { return optShow(i.option); }).filter(Boolean).join(' / ').slice(0, 100),
      qty: it.reduce(function (a, i) { return a + (Number(i.qty) || 1); }, 0) || 1};
    if (typeof window.cjbBookAuto !== 'function') { if (typeof window.cjbFromReship === 'function') window.cjbFromReship(o); return; }
    CJ_BUSY[id] = 1;
    try {
      var j = await window.cjbBookAuto(o, '01');
      if (j && j.ok) { S.mkErr = ''; if (j.invc_no) await booked(r.id, j); try { await cjSync(true); } catch (e) { /* noop */ } }
      else if (j && j.fill) { S.mkErr = (r.label || '') + ' ' + (r.kind || '') + ' — ' + j.error + ' · 건별 접수 칸에 채워 뒀어요'; if (typeof window.cjbFromReship === 'function') window.cjbFromReship(o); }
      else S.mkErr = (r.label || '') + ' 재배송 접수 실패 — ' + ((j && (j.detail || j.error)) || '알 수 없음');
    } catch (e) { S.mkErr = (r.label || '') + ' 재배송 접수 실패 — ' + ((e && e.message) || e) + ' · 건별 접수 내역에서 확인해 주세요'; }
    finally { delete CJ_BUSY[id]; draw(); }
  }


  async function load(force) {
    if (S.loading) return;
    if (!force && Date.now() - S.at < 110000 && S.drafts) return draw();
    S.loading = true;
    try {
      var base = await loadProxyBase(); if (!base) throw new Error('서버 연결 안 됨');
      var r = await fetch(base + '/cs/kakao-drafts', {headers: {'X-Brightbeed-PIN': ghPin(), Accept: 'application/json'}, cache: 'no-store'});
      var j = await r.json().catch(function () { return null; });
      if (!r.ok || !j) throw new Error('HTTP ' + r.status);
      S.drafts = j; S.err = '';
      try { var d = await bbKakaoDefects(force); if (d && d.data) S.defects = d.data; } catch (e) { /* 사진 건은 없어도 됨 */ }
      // 받는 분 · 주소가 든 장부 (프록시가 생기면) — 없거나 실패하면 그냥 빈칸
      try { var rf = await fetch(base + '/cs/kakao-reship', {headers: {'X-Brightbeed-PIN': ghPin(), Accept: 'application/json'}, cache: 'no-store'}); var jf = rf.ok ? await rf.json().catch(function () { return null; }) : null; S.full = jf && Array.isArray(jf.rows) ? jf : null; } catch (e) { S.full = null; }
      // 수거 접수 필요 칸 (11-27) — 반품 현황 · 카톡 자동 수거, 없어도 됨
      try { var rr = await fetch(base + '/cs/returns', {headers: {'X-Brightbeed-PIN': ghPin(), Accept: 'application/json'}, cache: 'no-store'}); var jr = rr.ok ? await rr.json().catch(function () { return null; }) : null; if (jr && jr.ok) S.ret = jr; } catch (e) { /* noop */ }
      try { var rp = await fetch(base + '/cs/kakao-pickup', {headers: {'X-Brightbeed-PIN': ghPin(), Accept: 'application/json'}, cache: 'no-store'}); var jp = rp.ok ? await rp.json().catch(function () { return null; }) : null; if (jp && Array.isArray(jp.items)) S.pick = jp; } catch (e) { /* noop */ }
      await marksLoad();
      try { await labLoad(base); } catch (e) { /* 받는 분 칸은 없어도 됨 */ }
      try { await cjSync(force); } catch (e) { /* CJ 기록은 없어도 됨 */ }
      handNotify();
    } catch (e) { S.err = (e && e.message) || String(e); }
    finally { S.at = Date.now(); S.loading = false; draw(); }
  }
  /* 마우스 올리면 정리 글 + 사진 */
  var tip = null, tipFor = null;
  function hideTip() { if (tip) tip.remove(); tip = null; tipFor = null; }
  function photosOf(r) {
    var it = ((S.defects || {}).items || []).filter(function (d) { return d.pid + ':' + d.chatId === r.key; });
    var out = []; it.forEach(function (d) { (d.images || []).forEach(function (m) { if (out.length < 8) out.push(m); }); });
    return out;
  }
  function showTip(row, r) {
    if (tipFor === row) return;
    hideTip(); tipFor = row;
    tip = document.createElement('div'); tip.className = 'rs-tip'; tip.setAttribute('role', 'tooltip');
    var imgs = photosOf(r);
    tip.innerHTML = (r.short ? shortHtml(r.short) + '<details class="rs-full"><summary>원문 보기</summary><pre>' + esc(r.summary || '') + '</pre></details>' : '<pre>' + esc(r.summary || '') + '</pre>') + (r.doneAt ? '<div class="rs-note">발송함 ' + esc(new Date(r.doneAt).toLocaleString('ko-KR')) + (r.doneBy ? ' · ' + esc(r.doneBy) : '') + '</div>' : '')
      + (imgs.length ? '<div class="rs-imgs">' + imgs.map(function (m, i) { return '<img alt="고객이 보낸 사진 ' + (i + 1) + '" data-u="' + esc(m.full || m.thumb) + '">'; }).join('') + '</div>'
        : '<div class="rs-note">' + (r.photos ? '사진은 대화창에서 (보관 사진이 없거나 사무실 인터넷이 아님)' : '받은 사진 없음') + '</div>');
    document.body.appendChild(tip);
    var b = row.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
    var x = Math.min(window.innerWidth - w - 8, Math.max(8, b.left + 80)), y = b.bottom + 6;
    if (y + h > window.innerHeight - 8) y = Math.max(8, b.top - h - 6);
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
    tip.querySelectorAll('img[data-u]').forEach(function (im) {
      if (typeof bbCsImg !== 'function') return;
      bbCsImg(im.dataset.u).then(function (src) { im.src = src; }).catch(function () { im.alt = '사진을 못 불러옴'; });
    });
  }
  function rowAt(el) { var row = el && el.closest && el.closest('.rs-row'); var box = row && row.closest('.rs-card'); return row && box && box._rows ? {row: row, r: box._rows[Number(row.dataset.i)].r} : null; }
  document.addEventListener('mouseover', function (e) { var x = rowAt(e.target); if (x) showTip(x.row, x.r); else if (tip && !(e.target.closest && e.target.closest('.rs-tip'))) hideTip(); });
  document.addEventListener('focusin', function (e) { var x = rowAt(e.target); if (x) showTip(x.row, x.r); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') hideTip(); });
  document.addEventListener('click', function (e) {
    if (e.target.closest && e.target.closest('.rs-link')) return;   // 카톡 방 링크는 그대로 열림
    if (e.target.closest && e.target.closest('.rs-more summary')) { hideTip(); return; }   // ⋯ 더보기 — 펼치기만
    if (e.target.closest && !e.target.closest('.rs-more')) document.querySelectorAll('.rs-more[open]').forEach(function (d) { d.open = false; });   // 바깥을 누르면 접기
    var b = e.target.closest && e.target.closest('[data-rs],.rs-go');
    if (!b) { if (e.target.closest && e.target.closest('.rs-in')) return; var x = rowAt(e.target); if (x) showTip(x.row, x.r); return; }
    if (b.classList.contains('rs-pkreq')) { hideTip(); pkFill(b.dataset.id, b); return; }
    if (b.classList.contains('rs-pkdone')) { hideTip(); pkDone(b); return; }
    if (b.classList.contains('rs-pkre')) { hideTip(); pkRebook(b); return; }
    if (b.classList.contains('rs-cj')) { hideTip(); var cr = fullRows().filter(function (x) { return x.id === b.dataset.id; })[0]; if (cr && !chkOk(cr)) { window.alert('고객이 받는 분 정보를 확인해 준 뒤에 재배송 접수해요'); return; } if (cr && !window.confirm((cr.label || '') + ' ' + (cr.kind || '') + ' 재배송을 CJ대한통운 건별 접수(물류 발송)로 바로 넣을까요?')) return; cjFill(b.dataset.id); return; }
    if (b.classList.contains('rs-hand')) {
      hideTip();
      var hr = fullRows().filter(function (x) { return x.id === b.dataset.id; })[0];
      if (!hr || !window.confirm((hr.label || '') + ' ' + hr.kind + ' 건을 표에서 빼고 희선님께 넘길까요?\n(희선님 PC에 알림이 떠요)')) return;
      b.disabled = true; markSave(b.dataset.id, {hand: {to: HAND_TO, at: Date.now(), by: meName()}}).then(function () { S.mkErr = ''; }).catch(function (x) { S.mkErr = '저장하지 못했어요 — ' + ((x && x.message) || x); }).then(draw);
      return;
    }
    if (b.classList.contains('rs-handdone')) {
      var hm = ((S.marks || {})[b.dataset.id] || {}).hand || {};
      var hdr = fullRows().filter(function (x) { return x.id === b.dataset.id; })[0];
      b.disabled = true; markSave(b.dataset.id, {hand: Object.assign({}, hm, {done: Date.now()})}).then(function () { S.mkErr = ''; if (hdr) try { if (window.CsInbox && CsInbox.settle) CsInbox.settle({chat: hdr.key}, '희선님 처리 끝'); } catch (x) { /* noop */ } }).catch(function (x) { S.mkErr = '저장하지 못했어요 — ' + ((x && x.message) || x); }).then(draw);
      return;
    }
    if (b.classList.contains('rs-sent')) { hideTip(); sentClick(b.dataset.id, !!b.dataset.chk); return; }
    if (b.classList.contains('rs-refund')) { hideTip(); refundClick(b.dataset.id); return; }
    if (b.classList.contains('rs-notyet')) { hideTip(); toList(b, false); return; }
    if (b.classList.contains('rs-re')) { hideTip(); toList(b, true); return; }
    if (b.classList.contains('rs-acc')) { hideTip(); accClick(b); return; }
    if (b.classList.contains('rs-lost')) { hideTip(); b.disabled = true; lostGo(b.dataset.id).catch(saveMsg).then(function () { b.disabled = false; draw(); }); return; }
    if (b.dataset.rs === 'copy' || b.dataset.rs === 'csv') {
      if (b.dataset.rs === 'copy') { try { navigator.clipboard.writeText(tsv('\t')).then(function () { b.textContent = '복사했어요'; setTimeout(function () { b.textContent = '표 복사'; }, 1500); }); } catch (x) { /* noop */ } return; }
      var blob = new Blob(['﻿' + tsv(',')], {type: 'text/csv;charset=utf-8'}), u = URL.createObjectURL(blob), a2 = document.createElement('a');
      a2.href = u; a2.download = '재배송목록_' + today() + '.csv'; document.body.appendChild(a2); a2.click(); a2.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 2000);
      return;
    }
    if (b.classList.contains('rs-go')) {
      hideTip();
      var key = b.dataset.k;
      // 12-03 사장님 "카카오채널 대화 내용은 에이전트에서 바로 보이게 · 카카오채널 로그인해서 안 보이게" → 오피스 안 채팅방 창으로
      //   (11-27 의 파트너센터 바로 가기는 걷어 냄 — 파트너센터는 채팅방 창 아래 [파트너센터 열기]로 그대로 갈 수 있음)
      try { if (typeof triggerCs === 'function' && document.getElementById('viewCs').hidden) triggerCs(); } catch (x) { /* noop */ }
      setTimeout(function () { try { var k = document.getElementById('kkoBox'); if (k) k.scrollIntoView({behavior: 'smooth', block: 'start'}); if (typeof kkoTab === 'function') kkoTab('chat'); kkoOpenChat(key); } catch (x) { console.warn('재배송 장부 대화 열기', x); } }, 400);
      return;
    }
    if (b.dataset.rs === 're') return load(true);
  });
  document.addEventListener('change', function (e) {
    var t = e.target;
    if (!(t.classList && t.classList.contains('rs-in'))) return;
    if (t.dataset.f === 'pkwbl') { pkWbl(t); return; }
    var p = {}; p[t.dataset.f] = String(t.value || '').trim().slice(0, t.dataset.f === 'inv' ? 20 : 120);
    t.disabled = true;
    markSave(t.dataset.id, p).then(function () { S.mkErr = ''; }).catch(function (x) { S.mkErr = '저장하지 못했어요 — ' + ((x && x.message) || x); }).then(function () { t.disabled = false; if (S.mkErr) draw(); });
  });
  function visible() { return BOX.concat(PKBOX).some(function (id) { var b = document.getElementById(id); return b && b.offsetParent; }); }
  setInterval(function () { if (!document.hidden && visible()) load(false); }, 5000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden && visible()) load(false); });
  window.Reship = {load: load, draw: draw, rows: function () { return openRows(); }, state: S, booked: booked, lostRowOf: lostRowOf, lost: lostGo};
  function boot() { if (visible()) load(true); }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(boot, 1500); }); else setTimeout(boot, 1500);
})();
