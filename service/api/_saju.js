// 사주 네 기둥(년·월·일·시)과 오늘의 일진을 계산한다. 재미용 근사 계산이다.
// - 일주: 1900-01-01 = 甲戌일(60갑자 10번)을 기준으로 날짜 차이를 센다.
// - 연주: 입춘을 2월 4일로 고정한다 (실제 입춘은 해마다 3~5일 사이로 바뀐다 — 근사).
// - 월주: 절기 시작일을 날짜로 고정한다 (근사).
// - 시주: 23시부터 子시로 본다 (야자시·조자시 구분 안 함).
// 파일 이름이 _로 시작하면 Vercel이 주소로 열지 않는다.
'use strict';

const STEMS = ['갑', '을', '병', '정', '무', '기', '경', '신', '임', '계'];
const BRANCHES = ['자', '축', '인', '묘', '진', '사', '오', '미', '신', '유', '술', '해'];
const STEM_EL = ['목', '목', '화', '화', '토', '토', '금', '금', '수', '수'];
const BRANCH_EL = ['수', '토', '목', '목', '토', '화', '화', '토', '금', '금', '토', '수'];
const ELEMENTS = ['목', '화', '토', '금', '수'];
const GENERATES = { 목: '화', 화: '토', 토: '금', 금: '수', 수: '목' };
const CONTROLS = { 목: '토', 토: '수', 수: '화', 화: '금', 금: '목' };

// 절기 시작(근사): [월, 일, 지지 번호]
const TERMS = [[1, 6, 1], [2, 4, 2], [3, 6, 3], [4, 5, 4], [5, 6, 5], [6, 6, 6], [7, 7, 7], [8, 8, 8], [9, 8, 9], [10, 8, 10], [11, 7, 11], [12, 7, 0]];

const pillar = (stem, branch) => ({ stem, branch, name: STEMS[stem] + BRANCHES[branch], stemEl: STEM_EL[stem], branchEl: BRANCH_EL[branch] });

function parseDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3];
  if (y < 1900 || y > 2100 || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  return { y, mo, d };
}

function dayPillar({ y, mo, d }) {
  const days = Math.round((Date.UTC(y, mo - 1, d) - Date.UTC(1900, 0, 1)) / 864e5);
  const idx = (((10 + days) % 60) + 60) % 60;
  return pillar(idx % 10, idx % 12);
}

function yearPillar({ y, mo, d }) {
  const yy = (mo < 2 || (mo === 2 && d < 4)) ? y - 1 : y;
  const idx = (((yy - 4) % 60) + 60) % 60;
  return pillar(idx % 10, idx % 12);
}

function monthPillar(date, yearStem) {
  const { mo, d } = date;
  let branch = 0; // 1월 6일 전이면 전해 12월 7일부터의 子월
  for (const [tm, td, b] of TERMS) if (mo > tm || (mo === tm && d >= td)) branch = b;
  const start = ((yearStem % 5) * 2 + 2) % 10; // 寅월의 천간
  const k = (branch - 2 + 12) % 12;
  return pillar((start + k) % 10, branch);
}

function hourPillar(time, dayStem) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(time || ''));
  if (!m) return null;
  const mins = (+m[1]) * 60 + (+m[2]);
  const branch = Math.floor((mins + 60) / 120) % 12;
  const start = ((dayStem % 5) * 2) % 10;
  return pillar((start + branch) % 10, branch);
}

function relation(todayEl, me) {
  if (todayEl === me) return '오늘의 기운이 나와 같은 오행이다 (비화)';
  if (GENERATES[todayEl] === me) return `오늘의 ${todayEl} 기운이 나(${me})를 생해 준다 (도움을 받는 날)`;
  if (GENERATES[me] === todayEl) return `내(${me})가 오늘의 ${todayEl} 기운을 생한다 (기운이 빠져나가는 날)`;
  if (CONTROLS[todayEl] === me) return `오늘의 ${todayEl} 기운이 나(${me})를 누른다 (부담이 있는 날)`;
  return `내(${me})가 오늘의 ${todayEl} 기운을 누른다 (내가 주도하는 날)`;
}

// KST 기준 오늘 날짜
function todayKST() {
  const k = new Date(Date.now() + 9 * 3600e3);
  return { y: k.getUTCFullYear(), mo: k.getUTCMonth() + 1, d: k.getUTCDate() };
}

function readSaju(birthDate, birthTime) {
  const date = parseDate(birthDate);
  if (!date) return null;
  const year = yearPillar(date);
  const month = monthPillar(date, year.stem);
  const day = dayPillar(date);
  const hour = hourPillar(birthTime, day.stem);
  const pillars = [year, month, day].concat(hour ? [hour] : []);
  const count = Object.fromEntries(ELEMENTS.map((e) => [e, 0]));
  for (const p of pillars) { count[p.stemEl]++; count[p.branchEl]++; }
  const min = Math.min(...Object.values(count)), max = Math.max(...Object.values(count));
  const t = todayKST();
  const today = dayPillar(t);
  return {
    pillars: { 년주: year.name, 월주: month.name, 일주: day.name, 시주: hour ? hour.name : '모름' },
    dayMaster: day.stemEl,
    count,
    weak: ELEMENTS.filter((e) => count[e] === min),
    strong: ELEMENTS.filter((e) => count[e] === max),
    today: { date: `${t.y}-${String(t.mo).padStart(2, '0')}-${String(t.d).padStart(2, '0')}`, 일진: today.name, el: today.stemEl },
    relation: relation(today.stemEl, day.stemEl),
  };
}

module.exports = { readSaju, dayPillar, parseDate, GENERATES, CONTROLS };
