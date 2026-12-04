/* 떠 있는 알림 창 쌓기 (2026-12-01 사장님 "모바일에서 희선님 대화창, 발주확인필요 이런 알림이 다 겹쳐서 뜨는데")
   · 여러 파일이 각자 오른쪽 아래(16px · 16px) 같은 자리에 창을 띄워서 겹쳤다:
     CS 알림 대화창(cs-inbox.js) · 카톡 급한 호출(kko-urgent.js) · 발주 확인(index.html #poAlert) · 재고 미기재(stock-blank.js)
     왼쪽 아래: 업체 매핑(vendor-map.js) · 세금계산서(#sbTaxAlert)
   · 여기서는 보이는 창들의 아래 위치(bottom)만 차례로 올려 쌓는다. 각 창의 내용 · 동작은 그대로.
     사람이 끌어서 옮긴 창(style.top 이 있는 것 — 재고 미기재)은 건드리지 않는다.
   · 휴대폰(600px 이하): 한 줄로 모두 쌓고, 카드가 둘 이상이면 제목 한 줄로 접는다(사장님 규칙 '옆으로 밀기 말고 접기').
     제목을 누르면 그 카드만 펼쳐지고 나머지는 접힌 채. CS 대화창을 열면 나머지는 잠깐 숨긴다 — 닫으면 다시 보인다.
   · 새 떠 있는 창을 만들면 아래 RIGHT / LEFT 목록에 id, 카드면 CARD · HEAD 에도 한 줄. */
(function () {
  'use strict';
  try { if (window.parent !== window) return; } catch (e) { return; }
  if (window.FloatStack) return;

  var RIGHT = ['csInbox', 'kkoUrgent', 'cjPrintCall', 'poAlert', 'stockBlank'];   // 아래에서 위로
  var LEFT = ['vendorMap', 'sbTaxAlert'];
  var CARD = '.poa-card,.sb-card,.vm-card';
  var HEAD = '.poa-h,.sb-h,.vm-h';
  var GAP = 10, MOBILE = 600;
  var raf = 0, ro = null, mo = null, seen = new WeakSet(), openCard = null;

  var st = document.createElement('style');
  st.textContent =
    'html.fs-many :is(#poAlert,#stockBlank,#vendorMap) :is(' + CARD + '){max-height:46px!important;overflow:hidden!important}'
    + 'html.fs-many :is(#poAlert,#stockBlank,#vendorMap) :is(' + CARD + ').fs-open{max-height:var(--fs-maxh,60vh)!important}'
    + 'html.fs-many :is(' + HEAD + '){cursor:pointer!important}'
    + 'html.fs-many :is(' + HEAD + ')::after{content:"▾";flex:none;margin-left:4px;color:#9ca3af;font-size:12px}'
    + 'html.fs-many .fs-open :is(' + HEAD + ')::after{content:"▴"}'
    + 'html.fs-chat :is(#poAlert,#stockBlank,#vendorMap,#sbTaxAlert,#kkoUrgent){visibility:hidden!important}';
  document.head.appendChild(st);

  function mobile() { return innerWidth <= MOBILE; }
  function watch(e) {
    if (seen.has(e)) return;
    seen.add(e);
    if (ro) ro.observe(e);
    if (mo) mo.observe(e, {attributes: true, attributeFilter: ['style']});
  }
  function el(id) {
    var e = document.getElementById(id);
    if (!e) return null;
    watch(e);
    if (getComputedStyle(e).position !== 'fixed') return null;
    if (e.style.top && e.style.top !== 'auto') return null;   // 끌어서 옮긴 창
    var r = e.getBoundingClientRect();
    return r.height > 0 && r.width > 0 ? e : null;
  }
  function put(list) {
    var off = 16;
    list.forEach(function (e) {
      var want = 'calc(' + off + 'px + env(safe-area-inset-bottom, 0px))';
      if (e.style.getPropertyValue('bottom') !== want || e.style.getPropertyPriority('bottom') !== 'important') e.style.setProperty('bottom', want, 'important');
      off += e.getBoundingClientRect().height + GAP;
    });
  }
  function run() {
    raf = 0;
    var m = mobile(), root = document.documentElement;
    var chat = m && !!document.querySelector('#csInbox .ci-win');
    root.classList.toggle('fs-chat', chat);
    var cards = Array.prototype.filter.call(document.querySelectorAll(CARD), function (c) { return c.offsetHeight > 0; });
    var many = m && cards.length > 1;
    root.classList.toggle('fs-many', many);
    if (!many) cards.forEach(function (c) { c.classList.remove('fs-open'); });
    var r = RIGHT.map(el).filter(Boolean), l = LEFT.map(el).filter(Boolean);
    if (m) {
      var all = r.concat(l);
      if (many) {
        var other = all.reduce(function (s, e) { return s + (e.querySelector('.fs-open') ? 0 : e.getBoundingClientRect().height + GAP); }, 0);
        root.style.setProperty('--fs-maxh', Math.max(140, Math.floor(innerHeight - 90 - other)) + 'px');
      }
      if (!chat) put(all);
    } else {
      put(r); put(l);
    }
  }
  function soon() { if (!raf) raf = requestAnimationFrame(run); }

  // 접힌 카드의 제목을 누르면 그 카드만 펼침 (제목 안 버튼 · 입력은 원래대로)
  document.addEventListener('click', function (e) {
    if (!document.documentElement.classList.contains('fs-many')) return;
    var h = e.target.closest && e.target.closest(HEAD);
    if (!h || e.target.closest('button,a,input,select,textarea,label')) return;
    var c = h.closest(CARD);
    if (!c) return;
    var was = c.classList.contains('fs-open');
    document.querySelectorAll(CARD).forEach(function (x) { x.classList.remove('fs-open'); });
    if (!was) c.classList.add('fs-open');
    soon();
  }, true);

  if (window.ResizeObserver) ro = new ResizeObserver(soon);
  mo = new MutationObserver(soon);
  function start() {
    new MutationObserver(soon).observe(document.body, {childList: true, subtree: true});
    addEventListener('resize', soon);
    soon();
  }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
  window.FloatStack = {refresh: soon};
})();
