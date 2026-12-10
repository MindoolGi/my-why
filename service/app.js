// 같이 시켜 먹기 — 화면.md v2 화면표(S01~S05-P)와 문구표대로 만든다.
// 화면표에 없는 기능(가입·결제·송금·연락하기)은 넣지 않는다.
'use strict';

const app = document.getElementById('app');
const cfg = window.APP_CONFIG || {};
if (!cfg.SUPABASE_URL || !cfg.SUPABASE_ANON_KEY) {
  app.innerHTML = '<p>config.js에 Supabase 주소와 키를 넣어야 합니다.</p>';
  throw new Error('config missing');
}
const db = window.supabase.createClient(cfg.SUPABASE_URL, cfg.SUPABASE_ANON_KEY);

// 만날 곳: 가상 장소 (PRD 3절 — 이번 학기는 가상 데이터)
const PLACES = ['학교 공터', 'A동 1층 앞', 'B동 1층 앞', '정문 앞'];
const POLL_MS = 3000;

// ── 나 (Supabase Auth 가입·로그인 — 이메일을 확인하지 않는다, PRD 3절) ──
let me = null;
function setMe(user) {
  const md = (user && user.user_metadata) || {};
  me = user ? { id: user.id, email: user.email, name: md.nickname || String(user.email).split('@')[0], birthDate: md.birth_date || null, birthTime: md.birth_time || null } : null;
  S.rec = null;
  S.postId = me ? localStorage.getItem('postId:' + me.id) : null;
  S.post = null; S.replies = null; S.local = null; S.errors = {}; S.flash = null; S.loading = null;
  S.rooms = null; S.chatId = null; S.msgs = null; S.joins = [];
}

// ── 상태 ──────────────────────────────────────────────────────────
const S = {
  postId: null,
  signup: false,       // S00: 가입하기 모드
  pw: '',              // 비밀번호는 저장하지 않는다
  meMsg: null,
  post: null,
  replies: null,        // S02: null = 아직 불러오지 못함
  repliesFail: false,
  local: null,          // 'S03' | 'S04E1' | 'S04P' — 서버 상태와 무관하게 잠깐 보이는 화면
  pick: null,           // S04 에러 ①을 띄운 응답
  s03: null,            // S03에서 보는 글 (undefined = 불러오는 중, null = 없음)
  openList: null,       // S07 실시간: 열린 글 목록 (null = 아직 못 불러옴)
  listFail: false,
  homeLocal: null,      // 홈 탭으로 돌아갈 때 되살릴 화면 (S04E1 / S04P)
  rooms: null,          // S08 채팅방 목록 [{ p, msgs }] (null = 아직 못 불러옴)
  roomsFail: false,
  chatId: null,         // S09 열어 둔 방(= 글 id)
  msgs: null, joins: [], chatErr: false, toBottom: false,
  drafts: JSON.parse(localStorage.getItem('drafts') || '{}'),
  errors: {},
  flash: null,
  loading: null,
};

// ── 도구 ──────────────────────────────────────────────────────────
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const won = (n) => Number(n || 0).toLocaleString('ko-KR') + '원';
const num = (v) => { const n = parseInt(String(v ?? '').replace(/[^0-9]/g, ''), 10); return Number.isFinite(n) ? n : null; };
const josa = (word, a, b) => { const c = String(word).trim().slice(-1).charCodeAt(0); if (c < 0xac00 || c > 0xd7a3) return b; return (c - 0xac00) % 28 ? a : b; };
const atToday = (hhmm) => { const [h, m] = String(hhmm).split(':').map(Number); const d = new Date(); d.setHours(h, m, 0, 0); return d; };
const isPast = (hhmm, plusMin = 0) => Date.now() > atToday(hhmm).getTime() + plusMin * 60000;
const saveDrafts = () => localStorage.setItem('drafts', JSON.stringify(S.drafts));
const setPostId = (id) => { S.postId = id; S.post = null; S.replies = null; const k = 'postId:' + me.id; if (id) localStorage.setItem(k, id); else localStorage.removeItem(k); };

function shares(p) {
  const tip = p.tip || 0;
  const aShare = p.a_price + Math.floor(tip / 2);
  const bShare = (p.b_price || 0) + Math.ceil(tip / 2);
  return { tip, aShare, bShare, sum: p.a_price + (p.b_price || 0) };
}
const noticeText = (p) => `${esc(p.a_name)}님이 ${esc(p.store)} ${esc(p.a_menu)}${josa(p.a_menu, '을', '를')} 먹길 원합니다. 셰어 하실 분?`;

// ── 어느 화면인가 ─────────────────────────────────────────────────
function view() {
  if (!me) return 'S00';
  if (S.local === 'S06') return 'S06';
  if (S.local === 'LIST') return 'LIST';
  if (S.local === 'ROOMS') return 'ROOMS';
  if (S.local === 'MENU') return 'MENU';
  if (S.local === 'CHAT') return 'CHAT';
  if (S._taken) return 'TAKEN';
  if (S.local === 'S03') return 'S03';
  const p = S.post;
  if (!S.postId) return 'S01';
  if (!p) return 'LOADING';
  const isA = p.a_id === me.id;
  if (isA) {
    if (p.status === 'open') return S.local === 'S04E1' ? 'S04E1' : 'S02';
    if (p.status === 'matched') return S.local === 'S04P' ? 'S04P' : 'S04';
    if (p.status === 'ordered') return 'S05';
    if (p.status === 'done' || p.status === 'missed') return 'S05P';
    if (p.status === 'cancelled') return 'S04E2';
  } else {
    if (p.status === 'open') return 'B_WAIT';
    if (p.b_id !== me.id) return p.status === 'cancelled' ? 'S04E2' : 'S03E1';
    if (p.status === 'matched') return 'S04';
    if (p.status === 'ordered') return 'S05';
    if (p.status === 'done' || p.status === 'missed') return 'S05P';
    if (p.status === 'cancelled') return 'S04E2';
  }
  return 'S01';
}

// ── 화면 그리기 ───────────────────────────────────────────────────
const field = (id, label, type = 'text', extra = '') =>
  `<label for="${id}">${label}</label><input id="${id}" type="${type}" value="${esc(S.drafts[id] || '')}" ${extra}>` +
  (S.errors[id] ? `<div class="err">${esc(S.errors[id])}</div>` : '');

function S00() {
  const su = S.signup; const e = S.errors;
  const af = (id, label, type, extra, keepValue = true) => `
    <div class="auth-field${e[id] ? ' has-err' : ''}"><label for="${id}">${label}</label>
    <input id="${id}" type="${type}" ${keepValue ? `value="${esc(S.drafts[id] || '')}"` : ''} ${extra}>
    ${e[id] ? `<div class="err">${esc(e[id])}</div>` : ''}</div>`;
  const label = su ? '가입하기' : '로그인';
  return `<div class="auth">
    <div class="auth-hero"><i class="blob b1"></i><i class="blob b2"></i><i class="blob b3"></i>
    <div class="auth-brand"><span class="auth-mark light"><i></i><i></i></span><span class="auth-name">같이 시켜 먹기</span></div>
    <h1>${label}</h1>
    <p class="auth-lead">같은 가게에서 같이 시킬 근처 자취생을 찾으려면 먼저 들어와 주세요.</p></div>
    <div class="auth-sheet"><form data-act="${su ? 'signup' : 'login'}" novalidate>
      ${af('f_email', '이메일', 'email', 'autocomplete="email" inputmode="email" placeholder="you@example.com"')}
      ${af('f_pw', `비밀번호${su ? ' <small>6자 이상</small>' : ''}`, 'password', `autocomplete="${su ? 'new-password' : 'current-password'}"`, false)}
      ${su ? af('f_nick', '별명 <small>같이 시킬 사람에게 보여요</small>', 'text', 'autocomplete="nickname" placeholder="예: 떡볶이러버"') : ''}
      ${e.auth ? `<div class="auth-alert">${esc(e.auth)}</div>` : ''}
      <button class="auth-primary" type="submit" ${S.loading ? 'disabled' : ''}>${S.loading ? esc(S.loading) : label}</button>
    </form>
    <button class="auth-switch" type="button" data-act="toggleSignup">${su ? '이미 가입했어요 — <b>로그인</b>' : '처음이에요 — <b>가입하기</b>'}</button>
  </div></div>`;
}

function S06() {
  const dark = document.documentElement.dataset.theme === 'dark';
  const has = !!me.birthDate;
  return `<h1>내 정보</h1>
  <div class="section-title">계정</div>
  <table><tr><td>이메일</td><td>${esc(me.email)}</td></tr><tr><td>지금 별명</td><td>${esc(me.name)}</td></tr></table>
  ${field('f_newnick', '새 별명')}
  <p class="hint">별명은 같이 시킬 사람에게 보여요. 이미 올린 글의 이름은 바뀌지 않아요.</p>
  ${S.meMsg ? `<p class="ok">${esc(S.meMsg)}</p>` : ''}
  <button class="sub" data-act="saveNick">별명 바꾸기</button>

  <div class="section-title">화면</div>
  <button class="setting" data-act="toggleTheme" role="switch" aria-checked="${dark}"><span>다크 모드</span><span class="switch${dark ? ' on' : ''}"><i></i></span></button>

  <div class="section-title">사주 정보 <small>선택</small></div>
  <p class="hint">"오늘의 메뉴" 추천에만 써요. 추천받을 때 Google Gemini로 보내져요. 넣지 않아도 다른 기능은 모두 쓸 수 있어요.</p>
  <div class="row"><div>${field('f_bdate', '생년월일', 'date', 'min="1900-01-01" max="2100-12-31"')}</div><div>${field('f_btime', '태어난 시 <span class="hint">모르면 비워요</span>', 'time')}</div></div>
  ${S.birthMsg ? `<p class="ok">${esc(S.birthMsg)}</p>` : ''}
  <div class="row"><button class="sub" data-act="saveBirth">${has ? '사주 정보 바꾸기' : '사주 정보 넣기'}</button>${has ? '<button class="sub" data-act="clearBirth">지우기</button>' : ''}</div>
  ${S.loading ? `<p class="wait">${S.loading}</p>` : ''}

  <div class="section-title"></div>
  <button class="sub" data-act="logout">로그아웃</button>`;
}

// ── S10 오늘의 메뉴 (사주 · Gemini) ───────────────────────────────
const recKey = () => 'rec:' + me.id + ':' + new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
function recState() { if (!S.rec) S.rec = { msgs: JSON.parse(localStorage.getItem(recKey()) || '[]'), loading: false, err: null }; return S.rec; }
const fmtBot = (t) => esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/^\s*[*-] /gm, '• ');
function MENU() {
  if (!me.birthDate) return `<h1>오늘의 메뉴</h1>
    <div class="box"><p>생년월일을 넣으면 사주로 오늘의 메뉴를 추천해 드려요. 넣지 않아도 다른 기능은 모두 쓸 수 있어요.</p>
    <button class="main" data-act="toMe">내 정보에서 넣기</button></div>`;
  const r = recState();
  const chat = r.msgs.map((m) => m.role === 'user'
    ? `<div class="msg mine"><div class="bubble">${esc(m.text)}</div></div>`
    : `<div class="msg bot"><div class="msg-who">메뉴 도우미</div><div class="bubble">${fmtBot(m.text)}</div></div>`).join('');
  return `<h1>오늘의 메뉴</h1>
    <p class="hint">재미로 보는 추천이에요. 사주는 과학적 근거가 없어요.</p>
    <div class="msgs">${chat}</div>
    ${r.loading ? '<p class="wait">사주를 읽고 메뉴를 고르는 중…</p>' : ''}
    ${r.err ? `<div class="box error"><p>${esc(r.err)}</p></div>` : ''}
    ${!r.msgs.length && !r.loading ? '<button class="main" data-act="askRec">오늘의 메뉴 추천받기</button>' : ''}`;
}
function recFoot() {
  const r = S.rec; if (!me.birthDate || !r || !r.msgs.length) return '';
  return `<form class="composer" data-act="sendRec"><input id="f_rec" autocomplete="off" maxlength="300" placeholder="예: 매운 건 빼 주세요"><button type="submit" aria-label="보내기" ${r.loading ? 'disabled' : ''}>${ICON_SEND}</button></form>`;
}

function S01() {
  const d = S.drafts;
  const empty = !['f_store', 'f_min', 'f_menu', 'f_price', 'f_tip', 'f_time', 'f_place'].some((k) => d[k]);
  return `
  <h1>먹고 싶은 것 올리기</h1>
  ${empty ? `<p class="guide">혼자 시키기엔 최소주문금액이 높을 때, 같은 가게에서 같이 시킬 근처 자취생을 찾아 드려요. 가게와 금액은 배달앱에서 보고 적어 주세요.</p>` : ''}
  ${field('f_store', '가게')}
  ${field('f_min', '가게 최소주문금액', 'text', 'inputmode="numeric" placeholder="예: 14000"')}
  <div class="row"><div>${field('f_menu', '내 메뉴')}</div><div>${field('f_price', '가격', 'text', 'inputmode="numeric" placeholder="예: 6000"')}</div></div>
  ${field('f_tip', '배달팁 (배달앱에 보이는 금액, 둘이 나눠요)', 'text', 'inputmode="numeric" placeholder="예: 3000"')}
  ${field('f_time', '먹을 시간', 'time')}
  <label for="f_place">만날 곳 <span class="hint">(여기서 배달을 받아요)</span></label>
  <select id="f_place"><option value="">골라 주세요</option>${PLACES.map((pl) => `<option ${d.f_place === pl ? 'selected' : ''}>${pl}</option>`).join('')}</select>
  ${S.errors.f_place ? `<div class="err">${esc(S.errors.f_place)}</div>` : ''}
  ${S.flash === 'S01E2' ? `<div class="box error"><p>알림을 보내지 못했어요. 적은 내용은 그대로 있어요.</p><button class="sub" data-act="post">다시 보내기</button></div>` : ''}
  ${S.loading ? `<p class="wait">${S.loading}</p>` : `<button class="main" data-act="post">근처에 같이 시킬 사람 찾기</button>`}`;
}

function S02() {
  const p = S.post;
  let body;
  if (S.repliesFail) body = `<div class="box error"><p>같이 시키겠다는 사람을 보여 드리지 못했어요.</p><button class="sub" data-act="reload">다시 보기</button></div>`;
  else if (S.replies === null) body = `<p class="wait">같이 시키겠다는 사람이 있는지 보는 중…</p>`;
  else if (S.replies.length) body = S.replies.map((r) => {
    const sum = p.a_price + r.b_price; const gap = p.min_order - sum;
    return `<div class="box"><p><b>${esc(r.b_name)}</b> · ${esc(r.b_menu)} ${won(r.b_price)}</p>
      <p>${gap <= 0 ? `둘이 합쳐 ${won(sum)} · 최소주문금액 ${won(p.min_order)}을 넘어요.` : `둘이 합쳐 ${won(sum)} · 최소주문금액 ${won(p.min_order)}까지 ${won(gap)}이 모자라요.`}</p>
      <button class="main" data-act="pick" data-id="${r.id}">${esc(r.b_name)}님과 같이 시키기</button></div>`;
  }).join('');
  else if (isPast(p.eat_time)) body = `<div class="box error"><p>${esc(p.eat_time)}까지 같이 시킬 사람이 없었어요. 적은 내용으로 다시 올릴 수 있어요.</p><button class="main" data-act="stopSearch">다시 올리기</button></div>`;
  else body = `<p>아직 같이 시키겠다는 사람이 없어요. ${esc(p.eat_time)} 전까지 계속 찾아요.</p><button class="sub" data-act="stopSearch">그만 찾기</button>`;
  return `<h1>같이 시킬 사람 기다리기</h1>
    <p class="guide">${esc(p.store)} · ${esc(p.a_menu)} ${won(p.a_price)} · ${esc(p.eat_time)} · ${esc(p.place)}</p>${body}`;
}

function S03() {
  if (S.s03 === undefined) return `<h1>같이 시키자는 요청</h1><p class="wait">요청을 불러오는 중…</p>`;
  if (!S.s03) return `<h1>같이 시키자는 요청</h1><p>지금 근처에 같이 시킬 사람을 찾는 글이 없어요. 먹고 싶은 걸 직접 올려 보세요.</p><button class="main" data-act="toS01">먹고 싶은 것 올리기</button>`;
  const p = S.s03;
  return `<h1>같이 시키자는 요청</h1>
    <p class="guide">${noticeText(p)}</p>
    <table><tr><td>가게</td><td>${esc(p.store)}</td></tr><tr><td>최소주문금액</td><td>${won(p.min_order)}</td></tr>
    <tr><td>${esc(p.a_name)}님 메뉴</td><td>${esc(p.a_menu)} ${won(p.a_price)}</td></tr>
    <tr><td>먹을 시간</td><td>${esc(p.eat_time)}</td></tr><tr><td>만날 곳</td><td>${esc(p.place)}</td></tr></table>
    <label class="section">같은 가게에서 내 메뉴와 가격</label>
    <div class="row"><div>${field('f_bmenu', '내 메뉴')}</div><div>${field('f_bprice', '가격', 'text', 'inputmode="numeric"')}</div></div>
    ${S.errors.b ? `<div class="err">내 메뉴와 가격을 적어 주세요.</div>` : ''}
    ${S.loading ? `<p class="wait">${S.loading}</p>` : `<button class="main" data-act="reply">이 가게에서 같이 시키기</button>`}`;
}

function S03E1() {
  return `<h1>같이 시키자는 요청</h1><div class="box error"><p>${esc(S.post.a_name)}님은 이미 다른 사람과 같이 시키기로 했어요.</p></div>
    <button class="main" data-act="leaveToS01">먹고 싶은 것 올리기</button>`;
}

function amountTable(p) {
  const { tip, aShare, bShare, sum } = shares(p);
  const isA = p.a_id === me.id;
  return `<table>
    <tr><td>가게</td><td>${esc(p.store)} (최소주문금액 ${won(p.min_order)})</td></tr>
    <tr><td>${esc(p.a_name)}님${isA ? ' (나)' : ''}</td><td>${esc(p.a_menu)} ${won(p.a_price)}</td></tr>
    <tr><td>${esc(p.b_name)}님${isA ? '' : ' (나)'}</td><td>${esc(p.b_menu)} ${won(p.b_price)}</td></tr>
    <tr><td>합계</td><td>${won(sum)} · 넘어요</td></tr>
    <tr><td>배달팁 나누기</td><td>${won(tip)} ÷ 2</td></tr>
    <tr><td><b>${isA ? '내가' : esc(p.a_name) + '님이'} 낼 돈</b></td><td><b>${won(aShare)}</b></td></tr>
    <tr><td><b>${isA ? esc(p.b_name) + '님이' : '내가'} 낼 돈</b></td><td><b>${won(bShare)}</b></td></tr></table>`;
}
const quitBtn = `<button class="sub" data-act="quit">마음이 바뀌었어요. 오늘은 배달시키지 않을래요.</button>`;

function S04() {
  const p = S.post; const { bShare } = shares(p);
  if (p.a_id === me.id) {
    return `<h1>각자 낼 금액</h1>${amountTable(p)}
      <p class="guide">${esc(p.b_name)}님이 자기 몫 ${won(bShare)}을 먼저 보내면, 받은 뒤에 내가 배달앱에서 주문해요. 이 앱에서는 돈이 오가지 않아요.</p>
      <button class="main" data-act="toS04P" ${p.b_sent ? '' : 'disabled'}>${esc(p.b_name)}님 몫을 받고 배달앱에서 주문했어요</button>
      ${p.b_sent ? '' : `<p class="hint">${esc(p.b_name)}님이 보내면 누를 수 있어요.</p>`}${quitBtn}`;
  }
  return `<h1>각자 낼 금액</h1>${amountTable(p)}
    ${p.b_sent
      ? `<p class="wait">보냈어요. ${esc(p.a_name)}님이 주문하기를 기다리는 중이에요. 주문하면 이 화면이 바뀌어요.</p>`
      : `<p class="guide">${esc(p.a_name)}님에게 내 몫 ${won(bShare)}을 먼저 보내 주세요. ${esc(p.a_name)}님이 받으면 배달앱에서 주문해요.</p><button class="main" data-act="sent">보냈어요</button>`}
    ${quitBtn}`;
}

function B_WAIT() {
  return `<h1>각자 낼 금액</h1><p class="wait">각자 낼 금액을 계산하는 중…</p>${quitBtn}`;
}

function S04E1() {
  const p = S.post; const r = S.pick; const gap = p.min_order - (p.a_price + r.b_price);
  return `<h1>각자 낼 금액</h1><div class="box error"><p>둘이 합쳐도 최소주문금액까지 ${won(gap)}이 모자라요. 더 담지 않으려면 이번엔 같이 시키지 않는 게 좋아요.</p></div>
    <button class="main" data-act="notTogether">이번엔 같이 시키지 않기</button>`;
}

function S04E2() {
  const p = S.post; const isA = p.a_id === me.id;
  const who = isA ? (p.b_name || '상대') : p.a_name;
  return `<h1>각자 낼 금액</h1><div class="box error"><p>${esc(who)}님이 같이 시키기를 그만뒀어요.</p></div>
    <button class="main" data-act="${isA ? 'reopen' : 'searchAgain'}">다시 찾기</button>`;
}

function S04P() {
  const p = S.post; const { bShare } = shares(p); const v = S.drafts.f_confirm || '';
  return `<h1>${esc(p.b_name)}님 몫을 받았나요?</h1>
    <p>송금 내역에서 ${won(bShare)}이 들어왔는지 보고, 받았으면 아래 칸에 <b>확인</b> 이라고 적어 주세요.</p>
    ${field('f_confirm', '', 'text', 'placeholder="확인"')}
    ${S.errors.confirm ? `<div class="err">'확인'이라고 적어 주세요.</div>` : ''}
    <button class="main" data-act="ordered" ${v.trim() ? '' : 'disabled'}>받았어요. 주문했어요</button>
    <button class="sub" data-act="backS04">아직 안 받았어요</button>`;
}

function S05() {
  const p = S.post; const isA = p.a_id === me.id;
  const other = isA ? p.b_name : p.a_name;
  const myMenu = isA ? p.a_menu : p.b_menu; const otherMenu = isA ? p.b_menu : p.a_menu;
  const otherCloth = isA ? p.b_cloth : p.a_cloth;
  const iGot = isA ? p.a_got : p.b_got;
  if (S.drafts.f_cloth === undefined) S.drafts.f_cloth = (isA ? p.a_cloth : p.b_cloth) || '';
  const late = isPast(p.eat_time, 10);
  return `<h1>만나서 받기</h1>
    <p class="guide"><b>${esc(p.eat_time)} · ${esc(p.place)}에서 만나요.</b></p>
    <table><tr><td>내 메뉴</td><td>${esc(myMenu)}</td></tr><tr><td>${esc(other)}님 메뉴</td><td>${esc(otherMenu)}</td></tr></table>
    ${field('f_cloth', '오늘 입은 옷 (상대가 나를 알아볼 수 있게)', 'text', 'placeholder="예: 검은 패딩, 흰 모자"')}
    <p>${otherCloth ? `${esc(other)}님: ${esc(otherCloth)}` : `${esc(other)}님이 아직 입은 옷을 적지 않았어요.`}</p>
    ${iGot ? `<p class="wait">${esc(other)}님이 받았는지 기다리는 중…</p>` : `<button class="main" data-act="got">받았어요</button>`}
    <button class="sub" data-act="openChat" data-id="${p.id}">채팅방 열기</button>
    ${late ? `<div class="box error"><p>약속 시간이 10분 지났어요. 만나지 못했다면 알려 주세요.</p><button class="sub" data-act="missed">못 만났어요</button></div>` : ''}`;
}

function S05P() {
  const p = S.post; const isA = p.a_id === me.id; const { aShare, bShare } = shares(p);
  const body = p.status === 'missed'
    ? `<div class="box error"><p>만나지 못한 일로 남겼어요.</p></div>`
    : `<p>내 메뉴: ${esc(isA ? p.a_menu : p.b_menu)} · 내가 낸 돈: ${won(isA ? aShare : bShare)} · 더 담지 않았어요.</p>`;
  return `<h1>같이 시켜 먹기 끝</h1>${body}<button class="main" data-act="home">처음으로</button>`;
}

function LIST() {
  const L = S.openList; const busy = !!S.postId;
  let body;
  if (S.listFail && !L) body = `<div class="box error"><p>같이 시키자는 요청을 보여 드리지 못했어요.</p><button class="sub" data-act="reloadList">다시 보기</button></div>`;
  else if (L === null) body = `<p class="wait">요청을 불러오는 중…</p>`;
  else if (!L.length) body = `<p>지금 근처에 같이 시킬 사람을 찾는 글이 없어요. 먹고 싶은 걸 직접 올려 보세요.</p>${busy ? '' : '<button class="main" data-act="tabHome">먹고 싶은 것 올리기</button>'}`;
  else body = (busy ? `<div class="box error"><p>지금 같이 시키는 중인 건이 있어요. 끝나거나 그만둔 뒤에 응할 수 있어요.</p></div>` : '') +
    `<div class="list">${L.map((p) => `<button class="item" data-act="openPost" data-id="${p.id}" ${busy ? 'disabled' : ''}><span class="item-store">${esc(p.store)}</span><span class="item-menu">${esc(p.a_menu)}</span></button>`).join('')}</div>`;
  return `<h1>실시간</h1>${body}`;
}

// ── 채팅 (S08 목록 · S09 방) ─────────────────────────────────────
const ENDED = ['done', 'missed', 'cancelled'];
const seenKey = () => 'seen:' + me.id;
const getSeen = () => JSON.parse(localStorage.getItem(seenKey()) || '{}');
const unreadOf = (r) => { const t = getSeen()[r.p.id] || ''; return r.msgs.filter((m) => m.sender_id !== me.id && m.created_at > t).length; };
const hhmm = (iso) => { const d = new Date(iso), n = new Date(); const t = d.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
  return d.toDateString() === n.toDateString() ? t : (d.getMonth() + 1) + '/' + d.getDate(); };
const goneDate = (p) => { const d = new Date(new Date(p.ended_at || p.created_at).getTime() + 7 * 864e5); return (d.getMonth() + 1) + '월 ' + d.getDate() + '일'; };

function ROOMS() {
  let body;
  if (S.roomsFail && !S.rooms) body = `<div class="box error"><p>채팅방을 보여 드리지 못했어요.</p><button class="sub" data-act="reloadRooms">다시 보기</button></div>`;
  else if (!S.rooms) body = `<p class="wait">채팅방을 불러오는 중…</p>`;
  else if (!S.rooms.length) body = `<p>아직 들어간 채팅방이 없어요. 먹고 싶은 것을 올리거나, 실시간에서 같이 시키기를 하면 생겨요.</p>`;
  else body = `<div class="list">${S.rooms.map((r) => {
    const last = r.msgs[0]; const n = unreadOf(r); const ended = ENDED.includes(r.p.status);
    return `<button class="item room" data-act="openChat" data-id="${r.p.id}">
      <span class="room-top"><span class="item-store">${esc(r.p.store)}</span>${ended ? '<span class="tag">끝남</span>' : ''}<span class="room-time">${last ? hhmm(last.created_at) : ''}</span></span>
      <span class="room-bottom"><span class="item-menu">${last ? esc((last.sender_id === me.id ? '나' : last.sender_name) + ': ' + last.body) : esc(r.p.a_menu) + ' · 아직 대화가 없어요'}</span>${n ? `<span class="room-unread">${n > 99 ? '99+' : n}</span>` : ''}</span>
    </button>`; }).join('')}</div>`;
  return `<h1>채팅방</h1>${body}`;
}

function CHAT() {
  const r = (S.rooms || []).find((x) => x.p.id === S.chatId); if (!r) return `<p class="wait">채팅방을 불러오는 중…</p>`;
  const p = r.p;
  const members = [p.a_name].concat(p.status === 'open' ? S.joins.map((j) => j.b_name) : (p.b_name ? [p.b_name] : []));
  const joins = (p.status === 'open' ? S.joins : S.joins.filter((j) => j.b_id === p.b_id)).map((j) => ({ kind: 'join', at: j.created_at, name: j.b_name }));
  const items = (S.msgs || []).map((m) => ({ kind: 'msg', at: m.created_at, m })).concat(joins).sort((a, b) => a.at < b.at ? -1 : 1);
  const list = S.msgs === null ? `<p class="wait">대화를 불러오는 중…</p>`
    : !S.msgs.length && !joins.length ? `<p class="chat-empty">아직 대화가 없어요. 만날 곳이나 시간을 이야기해 보세요.</p>`
    : items.map((it) => it.kind === 'join' ? `<div class="join">${esc(it.name)}님이 들어왔어요</div>`
      : `<div class="msg${it.m.sender_id === me.id ? ' mine' : ''}">${it.m.sender_id === me.id ? '' : `<div class="msg-who">${esc(it.m.sender_name)}</div>`}<div class="bubble">${esc(it.m.body)}</div><time>${hhmm(it.m.created_at)}</time></div>`).join('');
  if (S.msgs && S.msgs.length) { const seen = getSeen(); seen[p.id] = S.msgs[S.msgs.length - 1].created_at; localStorage.setItem(seenKey(), JSON.stringify(seen)); }
  return `<div class="chat-head"><button class="back" data-act="tabChat">‹ 채팅방</button>
    <div class="chat-title"><b>${esc(p.store)} · ${esc(p.a_menu)}</b><span>${members.map(esc).join(', ')} (${members.length}명)</span></div></div>
    <div class="msgs">${list}</div>`;
}
const ICON_SEND = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5"/></svg>';
function chatFoot() {
  const r = (S.rooms || []).find((x) => x.p.id === S.chatId);
  if (r && ENDED.includes(r.p.status)) return `<div class="composer ended">끝난 대화예요. 읽기만 할 수 있어요. ${goneDate(r.p)}에 사라져요.</div>`;
  return (S.chatErr ? `<div class="chat-err">보내지 못했어요. 다시 보내 주세요.</div>` : '') +
    `<form class="composer" data-act="sendChat"><input id="f_chat" autocomplete="off" maxlength="500" placeholder="메시지 보내기"><button type="submit" aria-label="보내기">${ICON_SEND}</button></form>`;
}

const TAKEN = () => `<h1>같이 시키자는 요청</h1><div class="box error"><p>${esc(S._taken.a_name)}님은 이미 다른 사람과 같이 시키기로 했어요.</p></div><button class="main" data-act="leaveToS01">먹고 싶은 것 올리기</button>`;
const SCREENS = { MENU, ROOMS, CHAT, LIST, TAKEN, S00, S06, S01, S02, S03, S03E1, S04, S04E1, S04E2, S04P, S05, S05P, B_WAIT, LOADING: () => `<p class="wait">불러오는 중…</p>` };

// 머리띠: 서비스 이름
const topBar = () => `<header class="top"><span class="brand"><span class="auth-mark"><i></i><i></i></span>같이 시켜 먹기</span><span class="who">${esc(me.name)}님</span></header>` +
  (S.switched ? `<div class="box error"><p>다른 창에서 다른 계정으로 로그인해서, 이 창도 <b>${esc(me.name)}</b> 계정으로 바뀌었어요. 두 계정을 같이 쓰려면 한쪽은 시크릿 창에서 열어 주세요.</p><button class="sub" data-act="ackSwitch">알겠어요</button></div>` : '');
// 아래 탭: 홈(지금 하던 화면) · 내 정보(S06)
const ICON_HOME = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 10.5 12 3.5l8.5 7"/><path d="M5.5 9v11h4.5v-6h4v6h4.5V9"/></svg>';
const ICON_ME = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c1.4-3.8 4.2-5.8 7.5-5.8s6.1 2 7.5 5.8"/></svg>';
const ICON_MENU = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12.5h16a8 8 0 0 1-16 0z"/><path d="M9 8.5c0-1.5 1.2-1.8 1.2-3.3M13 8.5c0-1.5 1.2-1.8 1.2-3.3"/></svg>';
const ICON_CHAT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M4.5 5.5h15v10h-8l-4.5 3.5v-3.5h-2.5z"/></svg>';
const ICON_LIVE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><path d="M13.5 2.5 5 13.5h6l-1 8 8.5-11h-6z"/></svg>';
const tabBar = (v) => {
  const cur = v === 'S06' ? 'me' : (v === 'LIST' || v === 'S03' || v === 'TAKEN') ? 'live' : (v === 'ROOMS' || v === 'CHAT') ? 'chat' : v === 'MENU' ? 'menu' : 'home';
  const u = (S.rooms || []).reduce((a, r) => a + unreadOf(r), 0);
  const n = (S.openList || []).length;
  const t = (key, act, icon, label, badge = '') => `<button class="tab${cur === key ? ' on' : ''}" data-act="${act}">${icon}${badge}<span>${label}</span></button>`;
  return `<nav class="tabbar">${t('home', 'tabHome', ICON_HOME, '홈')}${t('live', 'tabLive', ICON_LIVE, '실시간', n ? `<span class="badge">${n > 9 ? '9+' : n}</span>` : '')}${t('menu', 'tabMenu', ICON_MENU, '오늘의 메뉴')}${t('chat', 'tabChat', ICON_CHAT, '채팅방', u ? `<span class="badge">${u > 9 ? '9+' : u}</span>` : '')}${t('me', 'toMe', ICON_ME, '내 정보')}</nav>`;
};

let lastHtml = '', lastView = '', lastInner = '', lastFoot = '';
function render() {
  const v = view();
  const inner = (me && v !== 'CHAT' ? topBar() : '') + SCREENS[v]();
  const foot = v === 'CHAT' ? chatFoot() : (me ? (v === 'MENU' ? recFoot() : '') + tabBar(v) : '');
  const key = v + '|' + inner + '|' + foot;
  if (key === lastHtml) return;
  let sc = app.querySelector('.scroll');
  const full = !sc || v !== lastView || lastHtml === '';
  const nearBottom = sc ? sc.scrollHeight - sc.scrollTop - sc.clientHeight < 90 : true;
  const top = sc && v === lastView ? sc.scrollTop : 0;
  const a = document.activeElement; const fid = a && a.id; let sel = null;
  try { sel = a && a.selectionStart; } catch (_) {}
  document.body.classList.toggle('auth-mode', v === 'S00');
  if (full) {
    app.innerHTML = `<div class="scroll${v !== lastView ? ' enter' : ''}">${inner}</div><div class="foot">${foot}</div>`;
    const s2 = app.querySelector('.scroll'); setTimeout(() => s2.classList.remove('enter'), 800);
  } else {
    if (inner !== lastInner) sc.innerHTML = inner;
    if (foot !== lastFoot) app.querySelector('.foot').innerHTML = foot;
  }
  lastHtml = key; lastView = v; lastInner = inner; lastFoot = foot;
  sc = app.querySelector('.scroll');
  if ((v === 'CHAT' || v === 'MENU') && (full || nearBottom || S.toBottom)) { sc.scrollTop = sc.scrollHeight; S.toBottom = false; }
  else if (full) sc.scrollTop = top;
  const pw = document.getElementById('f_pw'); if (pw) pw.value = S.pw;
  const ci = document.getElementById('f_chat'); if (ci && !ci.value && S.drafts.f_chat) ci.value = S.drafts.f_chat;
  const ri = document.getElementById('f_rec'); if (ri && !ri.value && S.drafts.f_rec) ri.value = S.drafts.f_rec;
  if (fid && (!document.activeElement || document.activeElement.id !== fid)) { const el = document.getElementById(fid); if (el) { el.focus({ preventScroll: true }); try { if (sel != null) el.setSelectionRange(sel, sel); } catch (_) {} } }
}

// ── 서버와 주고받기 ───────────────────────────────────────────────
async function loadPost() {
  if (!S.postId) return;
  const { data, error } = await db.from('posts').select('*').eq('id', S.postId).maybeSingle();
  if (error) return;
  if (!data) { setPostId(null); return; }
  S.post = data;
  // 둘이 거의 동시에 "받았어요"를 눌러 끝 처리가 빠진 경우를 메운다
  if (data.status === 'ordered' && data.a_got && data.b_got) await update({ status: 'done' }).catch(() => {});
  if (data.a_id === me.id && data.status === 'open') {
    const r = await db.from('replies').select('*').eq('post_id', data.id).order('created_at');
    S.repliesFail = !!r.error; if (!r.error) S.replies = r.data;
  }
}

// 내 채팅방: 내가 A이거나, 고른 B이거나, 열린 글에 응한 사람. 끝난(없으면 만든) 때부터 7일 안
async function loadRooms() {
  const since = new Date(Date.now() - 8 * 864e5).toISOString();
  const [mine, reps] = await Promise.all([
    db.from('posts').select('*').or(`a_id.eq.${me.id},b_id.eq.${me.id}`).gt('created_at', since).order('created_at', { ascending: false }).limit(30),
    db.from('replies').select('post_id').eq('b_id', me.id).gt('created_at', since),
  ]);
  if (mine.error || reps.error) return undefined;
  let posts = mine.data || []; const have = new Set(posts.map((p) => p.id));
  const extra = [...new Set((reps.data || []).map((r) => r.post_id))].filter((id) => !have.has(id));
  if (extra.length) { const x = await db.from('posts').select('*').in('id', extra).eq('status', 'open'); if (!x.error) posts = posts.concat(x.data); }
  const cutoff = Date.now() - 7 * 864e5;
  posts = posts.filter((p) => new Date(p.ended_at || p.created_at).getTime() > cutoff);
  const last = {};
  if (posts.length) {
    const m = await db.from('messages').select('post_id,created_at,body,sender_id,sender_name').in('post_id', posts.map((p) => p.id)).order('created_at', { ascending: false }).limit(300);
    if (!m.error) for (const x of m.data) (last[x.post_id] = last[x.post_id] || []).push(x);
  }
  return posts.map((p) => ({ p, msgs: last[p.id] || [] }))
    .sort((a, b) => ((b.msgs[0] && b.msgs[0].created_at) || b.p.created_at) > ((a.msgs[0] && a.msgs[0].created_at) || a.p.created_at) ? 1 : -1);
}
async function loadChat() {
  if (!S.chatId) return;
  if (S.rooms && !S.rooms.find((r) => r.p.id === S.chatId)) { S.local = 'ROOMS'; S.chatId = null; return; } // 나간 방
  const [m, j] = await Promise.all([
    db.from('messages').select('*').eq('post_id', S.chatId).order('created_at').limit(500),
    db.from('replies').select('b_id,b_name,created_at').eq('post_id', S.chatId),
  ]);
  if (!m.error) S.msgs = m.data; if (!j.error) S.joins = j.data;
}

// 열린 글: 12시간 안에 올라왔고, 먹을 시간이 안 지났고, 내가 올린 게 아닌 것 ("근처"는 가상 — PRD 3절)
async function findOpenPosts() {
  const since = new Date(Date.now() - 12 * 3600 * 1000).toISOString();
  const { data, error } = await db.from('posts').select('*').eq('status', 'open').neq('a_id', me.id)
    .gt('created_at', since).order('created_at', { ascending: false }).limit(50);
  if (error) return undefined;
  return (data || []).filter((p) => !isPast(p.eat_time));
}

async function tick() {
  if (!me) return render();
  try {
    if (S.postId) await loadPost();
    else if (S.local === 'S03' && S.s03) {
      const { data } = await db.from('posts').select('*').eq('id', S.s03.id).maybeSingle();
      if (data && data.status !== 'open') { S.post = data; S.local = null; S.postId = null; /* 이미 짝이 됨 */ S._taken = data; }
    }
    const RM = await loadRooms();
    if (RM === undefined) S.roomsFail = true; else { S.rooms = RM; S.roomsFail = false; }
    if (S.local === 'CHAT') await loadChat();
    const L = await findOpenPosts();
    if (L === undefined) S.listFail = true; else { S.openList = L; S.listFail = false; }
  } catch (_) {}
  render();
}

async function update(fields, extra) {
  let q = db.from('posts').update(fields).eq('id', S.postId);
  if (extra) q = extra(q);
  const { data, error } = await q.select();
  if (error) { console.error('[같이 시켜 먹기] 저장 실패', error); if (isAuthError(error)) { await kickToLogin(error); return []; } throw error; }
  if (data && data[0]) S.post = data[0];
  return data;
}

// 로그인이 끊겼으면(계정 삭제·만료) 로그인 화면으로 돌려보낸다
const isAuthError = (e) => !!e && (e.status === 401 || e.code === '42501' || e.code === 'PGRST301' || /JWT|permission denied|row-level security/i.test(e.message || ''));
async function kickToLogin(e) {
  console.error('[같이 시켜 먹기] 로그인이 끊김', e);
  try { await db.auth.signOut(); } catch (_) {}
  setMe(null); S.errors = { auth: '로그인이 끊겼어요. 다시 로그인해 주세요.' }; render();
}

// ── 버튼 ─────────────────────────────────────────────────────────
const actions = {
  async toggleSignup() { S.signup = !S.signup; S.errors = {}; render(); },
  async login() {
    const email = (S.drafts.f_email || '').trim();
    S.errors = {}; S.loading = '들어가는 중…'; render();
    const { data, error } = await db.auth.signInWithPassword({ email, password: S.pw });
    S.loading = null;
    if (error) { S.errors = { auth: /confirm/i.test(error.message) ? '가입 확인 메일의 링크를 먼저 눌러 주세요.' : '이메일이나 비밀번호가 맞지 않아요.' }; return render(); }
    S.pw = ''; setMe(data.user); render(); tick();
  },
  async signup() {
    const email = (S.drafts.f_email || '').trim(); const nick = (S.drafts.f_nick || '').trim(); const e = {};
    if (!email) e.f_email = '이메일을 적어 주세요.';
    if (S.pw.length < 6) e.f_pw = '비밀번호는 6자 이상으로 적어 주세요.';
    if (!nick) e.f_nick = '다른 사람에게 보일 별명을 적어 주세요.';
    S.errors = e; if (Object.keys(e).length) return render();
    S.loading = '가입하는 중…'; render();
    const { data, error } = await db.auth.signUp({ email, password: S.pw, options: { data: { nickname: nick } } });
    S.loading = null;
    if (error) { S.errors = { auth: /already|registered|exists/i.test(error.message) ? '이미 가입한 이메일이에요. 로그인해 주세요.' : /email/i.test(error.message) ? '이메일 주소를 다시 확인해 주세요.' : '가입하지 못했어요. 잠시 뒤 다시 눌러 주세요.' }; return render(); }
    if (!data.session) { S.signup = false; S.errors = { auth: '가입 확인 메일을 보냈어요. 메일의 링크를 누른 뒤 로그인해 주세요.' }; return render(); }
    S.pw = ''; setMe(data.user); render(); tick();
  },
  async ackSwitch() { S.switched = false; render(); },
  async tabHome() { const back = S.homeLocal; S.homeLocal = null; S.local = back || null; S.meMsg = null; render(); },
  async tabMenu() { if (S.local === 'S04E1' || S.local === 'S04P') S.homeLocal = S.local; S.local = 'MENU'; render(); },
  async toggleTheme() {
    const dark = document.documentElement.dataset.theme !== 'dark';
    if (dark) document.documentElement.dataset.theme = 'dark'; else delete document.documentElement.dataset.theme;
    localStorage.setItem('theme', dark ? 'dark' : 'light'); render();
  },
  async saveBirth() {
    const d = (S.drafts.f_bdate || '').trim(), t = (S.drafts.f_btime || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d < '1900-01-01' || d > new Date().toISOString().slice(0, 10)) { S.birthMsg = '생년월일을 골라 주세요.'; return render(); }
    S.loading = '저장하는 중…'; render();
    const { error } = await db.auth.updateUser({ data: { birth_date: d, birth_time: t || null } });
    S.loading = null;
    if (error) { S.birthMsg = '저장하지 못했어요. 다시 눌러 주세요.'; return render(); }
    me.birthDate = d; me.birthTime = t || null; localStorage.removeItem(recKey()); S.rec = null;
    S.birthMsg = '저장했어요. "오늘의 메뉴"에서 추천받을 수 있어요.'; render();
  },
  async clearBirth() {
    S.loading = '지우는 중…'; render();
    const { error } = await db.auth.updateUser({ data: { birth_date: null, birth_time: null } });
    S.loading = null;
    if (error) { S.birthMsg = '지우지 못했어요. 다시 눌러 주세요.'; return render(); }
    me.birthDate = null; me.birthTime = null; S.drafts.f_bdate = ''; S.drafts.f_btime = ''; saveDrafts();
    localStorage.removeItem(recKey()); S.rec = null; S.birthMsg = '지웠어요.'; render();
  },
  async askRec(el, text) {
    const r = recState(); if (r.loading) return;
    r.msgs.push({ role: 'user', text: text || '오늘의 메뉴를 추천해 줘.' }); r.loading = true; r.err = null; S.toBottom = true; render();
    try {
      const { data } = await db.auth.getSession();
      const res = await fetch('/api/recommend', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (data.session ? data.session.access_token : '') }, body: JSON.stringify({ messages: r.msgs }) });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw Object.assign(new Error(j.error || res.status), { code: j.error, detail: j.detail });
      r.msgs.push({ role: 'model', text: j.text });
      localStorage.setItem(recKey(), JSON.stringify(r.msgs.slice(-20)));
    } catch (e) {
      console.error('[같이 시켜 먹기] 메뉴 추천 실패', e);
      r.msgs.pop();
      r.err = e.code === 'no_birth' ? '내 정보에서 생년월일을 먼저 넣어 주세요.' : e.code === 'auth' ? '로그인이 끊겼어요. 다시 로그인해 주세요.'
        : e.detail === 'RESOURCE_EXHAUSTED' ? '오늘 추천을 너무 많이 받았어요. 잠시 뒤 다시 해 주세요.' : '추천을 받지 못했어요. 잠시 뒤 다시 눌러 주세요.';
      if (text && S.drafts) { S.drafts.f_rec = text; }
    }
    r.loading = false; S.toBottom = true; render();
  },
  async sendRec() {
    const el = document.getElementById('f_rec'); const text = (el ? el.value : '').trim(); if (!text) return;
    if (el) el.value = ''; S.drafts.f_rec = ''; saveDrafts(); return actions.askRec(null, text);
  },
  async tabChat() { if (S.local === 'S04E1' || S.local === 'S04P') S.homeLocal = S.local; S.local = 'ROOMS'; S.chatId = null; S.chatErr = false; render(); tick(); },
  async reloadRooms() { S.roomsFail = false; S.rooms = null; render(); tick(); },
  async openChat(el) { if (S.local === 'S04E1' || S.local === 'S04P') S.homeLocal = S.local; S.local = 'CHAT'; S.chatId = el.dataset.id; S.msgs = null; S.joins = []; S.chatErr = false; render(); tick(); },
  async sendChat() {
    const el = document.getElementById('f_chat'); const body = (el ? el.value : '').trim();
    if (!body || S.sending) return;
    S.sending = true;
    const { error } = await db.from('messages').insert({ post_id: S.chatId, sender_id: me.id, sender_name: me.name, body });
    S.sending = false;
    if (error) { console.error('[같이 시켜 먹기] 채팅 보내기 실패', error); if (isAuthError(error) && !(await db.auth.getUser()).data.user) return kickToLogin(error); S.chatErr = true; return render(); }
    S.chatErr = false; S.drafts.f_chat = ''; saveDrafts(); if (el) { el.value = ''; el.focus(); }
    S.toBottom = true; await loadChat(); render();
  },
  async tabLive() { if (S.local === 'S04E1' || S.local === 'S04P') S.homeLocal = S.local; S.local = 'LIST'; render(); tick(); },
  async toMe() { if (S.local === 'S06') return; if (S.local === 'S04E1' || S.local === 'S04P') S.homeLocal = S.local; S.local = 'S06'; S.meMsg = null; S.birthMsg = null; S.drafts.f_newnick = ''; S.drafts.f_bdate = me.birthDate || ''; S.drafts.f_btime = me.birthTime || ''; render(); },
  async meBack() { return actions.tabHome(); },
  async reloadList() { S.listFail = false; S.openList = null; render(); tick(); },
  async openPost(el) { if (S.postId) return; const p = (S.openList || []).find((x) => x.id === el.dataset.id); if (!p) return; S.local = 'S03'; S.s03 = p; S.errors = {}; render(); },
  async saveNick() {
    const nick = (S.drafts.f_newnick || '').trim();
    if (!nick) { S.meMsg = '새 별명을 적어 주세요.'; return render(); }
    S.loading = '바꾸는 중…'; render();
    const { data, error } = await db.auth.updateUser({ data: { nickname: nick } });
    S.loading = null;
    if (error) { S.meMsg = '별명을 바꾸지 못했어요. 다시 눌러 주세요.'; return render(); }
    me.name = nick; S.drafts.f_newnick = ''; S.meMsg = '바꿨어요.'; render();
  },
  async logout() { await db.auth.signOut(); S.drafts = {}; saveDrafts(); setMe(null); render(); },
  async post() {
    const d = S.drafts; const e = {};
    if (!d.f_store) e.f_store = '가게를 적어 주세요.';
    if (num(d.f_min) == null) e.f_min = '가게 최소주문금액을 적어 주세요.';
    if (!d.f_menu) e.f_menu = '내 메뉴를 적어 주세요.';
    if (num(d.f_price) == null) e.f_price = '메뉴 가격을 적어 주세요. 둘이 합쳐 최소주문금액을 넘는지 계산할 때 써요.';
    if (!d.f_time) e.f_time = '먹을 시간을 정해 주세요.';
    if (!d.f_place) e.f_place = '만날 곳을 골라 주세요.';
    S.errors = e; S.flash = null;
    if (Object.keys(e).length) return render();
    S.loading = '근처에 알리는 중…'; render();
    const row = { a_id: me.id, a_name: me.name, store: d.f_store.trim(), min_order: num(d.f_min), a_menu: d.f_menu.trim(), a_price: num(d.f_price), tip: num(d.f_tip) || 0, eat_time: d.f_time, place: d.f_place };
    const { data, error } = await db.from('posts').insert(row).select().single();
    S.loading = null;
    if (error) {
      console.error('[같이 시켜 먹기] 글 올리기 실패', error);
      const { data: u } = await db.auth.getUser();
      if (!u || !u.user || isAuthError(error)) return kickToLogin(error);
      S.flash = 'S01E2'; return render();
    }
    setPostId(data.id); S.post = data; S.replies = null; render(); tick();
  },
  async stopSearch() { await update({ status: 'cancelled', cancelled_by: me.id }); setPostId(null); S.local = null; render(); },
  async reload() { S.repliesFail = false; S.replies = null; render(); tick(); },
  async pick(el) {
    const r = S.replies.find((x) => x.id === el.dataset.id); if (!r) return;
    if (S.post.a_price + r.b_price < S.post.min_order) { S.pick = r; S.local = 'S04E1'; return render(); }
    await update({ status: 'matched', b_id: r.b_id, b_name: r.b_name, b_menu: r.b_menu, b_price: r.b_price, b_sent: false, cancelled_by: null }, (q) => q.eq('status', 'open'));
    S.local = null; render();
  },
  async notTogether() { await update({ status: 'cancelled', cancelled_by: me.id }); setPostId(null); S.local = null; S.pick = null; render(); },
  async reply() {
    const d = S.drafts;
    if (!d.f_bmenu || num(d.f_bprice) == null) { S.errors = { b: true }; return render(); }
    S.errors = {}; S.loading = '요청을 보내는 중…'; render();
    const { data: p } = await db.from('posts').select('*').eq('id', S.s03.id).maybeSingle();
    if (!p || p.status !== 'open') { S.loading = null; S.local = null; S._taken = p || S.s03; return tick(); }
    const { error } = await db.from('replies').insert({ post_id: p.id, b_id: me.id, b_name: me.name, b_menu: d.f_bmenu.trim(), b_price: num(d.f_bprice) });
    S.loading = null;
    if (error) { console.error('[같이 시켜 먹기] 응하기 실패', error); if (isAuthError(error)) return kickToLogin(error); S.errors = {}; alert('보내지 못했어요. 다시 눌러 주세요.'); return render(); }
    S.local = null; setPostId(p.id); S.post = p; render();
  },
  async sent() { await update({ b_sent: true }); render(); },
  async quit() {
    const p = S.post;
    if (p.status === 'open') await db.from('replies').delete().eq('post_id', p.id).eq('b_id', me.id);
    else await update({ status: 'cancelled', cancelled_by: me.id });
    setPostId(null); S.local = null; S.drafts = {}; saveDrafts(); render();
  },
  async reopen() {
    const old = S.post.b_id;
    if (old) await db.from('replies').delete().eq('post_id', S.post.id).eq('b_id', old);
    await update({ status: 'open', b_id: null, b_name: null, b_menu: null, b_price: null, b_sent: false, cancelled_by: null });
    S.replies = null; render(); tick();
  },
  async searchAgain() { setPostId(null); S.local = 'LIST'; render(); tick(); },
  async toS04P() { if (!S.post.b_sent) return; S.local = 'S04P'; S.drafts.f_confirm = ''; S.errors = {}; render(); },
  async backS04() { S.local = null; S.errors = {}; render(); },
  async ordered() {
    if ((S.drafts.f_confirm || '').trim() !== '확인') { S.errors = { confirm: true }; return render(); }
    S.errors = {}; await update({ status: 'ordered' }); S.local = null; render();
  },
  async got() {
    const isA = S.post.a_id === me.id;
    await update(isA ? { a_got: true } : { b_got: true });
    if (S.post.a_got && S.post.b_got) await update({ status: 'done' });
    render();
  },
  async missed() { await update({ status: 'missed' }); render(); },
  async home() { setPostId(null); S.local = null; S.drafts = {}; saveDrafts(); render(); },
  async toS01() { S.local = null; render(); },
  async leaveToS01() { S._taken = null; setPostId(null); S.local = null; lastHtml = ''; render(); },
};

app.addEventListener('click', async (ev) => {
  const el = ev.target.closest('[data-act]'); if (!el || el.disabled || el.tagName === 'FORM') return;
  ev.preventDefault();
  try { await actions[el.dataset.act](el); }
  catch (_) { alert('잠시 연결이 안 됐어요. 다시 눌러 주세요.'); }
});

let clothTimer;
function onInput(ev) {
  const el = ev.target; if (!el.id || !el.id.startsWith('f_')) return;
  if (el.id === 'f_pw') { S.pw = el.value; return; }
  S.drafts[el.id] = el.value; saveDrafts();
  if (S.errors[el.id]) { delete S.errors[el.id]; }
  if (el.id === 'f_confirm') { const b = app.querySelector('[data-act="ordered"]'); if (b) b.disabled = !el.value.trim(); }
  if (el.id === 'f_cloth' && S.post) {
    clearTimeout(clothTimer);
    const isA = S.post.a_id === me.id;
    clothTimer = setTimeout(() => update(isA ? { a_cloth: el.value } : { b_cloth: el.value }).catch(() => {}), 700);
  }
}
app.addEventListener('submit', async (ev) => {
  ev.preventDefault(); const f = ev.target; if (!f.dataset.act || S.loading) return;
  try { await actions[f.dataset.act](f); } catch (_) { alert('잠시 연결이 안 됐어요. 다시 눌러 주세요.'); }
});
app.addEventListener('input', onInput);
app.addEventListener('change', onInput);

(async () => {
  const { data } = await db.auth.getSession();
  setMe(data.session ? data.session.user : null);
  // 같은 브라우저의 다른 창·탭에서 로그아웃하거나 다른 계정으로 로그인하면 이 창도 따라간다
  db.auth.onAuthStateChange((ev, session) => {
    if (ev === 'SIGNED_OUT' && me) { setMe(null); S.errors = { auth: '다른 창에서 로그아웃했어요. 다시 로그인해 주세요.' }; render(); return; }
    if (session && session.user && me && session.user.id !== me.id) {
      setMe(session.user); S.switched = true; lastHtml = ''; render();
    }
  });
  render(); tick();
  setInterval(tick, POLL_MS);
})();
