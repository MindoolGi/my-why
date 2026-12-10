// POST /api/recommend — 오늘의 메뉴 추천 (Vercel 서버 함수)
// 1) 로그인한 사람인지 Supabase로 확인한다 (아무나 불러 Gemini 사용량을 쓰지 못하게)
// 2) 생년월일·태어난 시는 브라우저가 보낸 값이 아니라 그 사람의 계정 정보에서 읽는다
// 3) 사주와 오늘의 일진을 계산하고, 자료(_kb.js)에서 관련 글을 골라(RAG) Gemini에 함께 보낸다
// 환경 변수: GEMINI_API_KEY (필수, Vercel 설정에서 넣는다 — 코드에 쓰지 않는다), GEMINI_MODEL (선택)
'use strict';

const { readSaju } = require('./_saju');
const { retrieve } = require('./_kb');

const SUPABASE_URL = process.env.SUPABASE_URL || 'https://inkhbqfgxjvsyhnpzirv.supabase.co';
const SUPABASE_KEY = process.env.SUPABASE_ANON_KEY || 'sb_publishable_oh_3wYQT6hMxfkQaCGWMEw_JTWswxie';
const GEMINI = 'https://generativelanguage.googleapis.com/v1beta';
let pickedModel = null; // 한 번 찾은 모델 이름을 기억한다

// 일반 대화용 flash 모델만 고른다. Omni·Deep Research 같은 특수 모델은 generateContent로 못 부른다(Interactions API 전용).
const CHAT_MODEL = /^gemini-(\d+(\.\d+)?-)?flash(-lite)?(-latest|-preview(-[0-9-]+)?|-\d{3})?$/;
async function listChatModels(key) {
  const r = await fetch(`${GEMINI}/models?pageSize=200`, { headers: { 'x-goog-api-key': key } });
  if (!r.ok) return [];
  const j = await r.json();
  const names = (j.models || []).filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map((m) => m.name.replace(/^models\//, '')).filter((n) => CHAT_MODEL.test(n) && !/lite/.test(n));
  const ver = (n) => parseFloat((/gemini-(\d+(\.\d+)?)/.exec(n) || [0, 0])[1]);
  // 안정판(이름에 preview 없음)을 먼저, 그다음 버전이 높은 순
  return names.sort((x, y) => (/preview/.test(x) - /preview/.test(y)) || (ver(y) - ver(x)));
}

async function generate(key, model, body) {
  const r = await fetch(`${GEMINI}/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key }, body: JSON.stringify(body),
  });
  const j = await r.json().catch(() => ({}));
  return { status: r.status, j };
}

module.exports = async (req, res) => {
  if (req.method !== 'POST') return res.status(405).json({ error: 'method' });
  const key = String(process.env.GEMINI_API_KEY || '').trim().replace(/^["']|["']$/g, '');
  if (!key) return res.status(500).json({ error: 'no_key' });

  // 1) 로그인 확인
  const auth = req.headers.authorization || '';
  if (!auth.startsWith('Bearer ')) return res.status(401).json({ error: 'auth' });
  const ur = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: SUPABASE_KEY, Authorization: auth } });
  if (!ur.ok) return res.status(401).json({ error: 'auth' });
  const user = await ur.json();
  const md = user.user_metadata || {};

  // 2) 사주
  const saju = readSaju(md.birth_date, md.birth_time);
  if (!saju) return res.status(400).json({ error: 'no_birth' });

  // 3) 대화와 자료 고르기
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (_) { body = {}; } }
  const history = (Array.isArray(body && body.messages) ? body.messages : [])
    .filter((m) => m && (m.role === 'user' || m.role === 'model') && typeof m.text === 'string')
    .slice(-12).map((m) => ({ role: m.role, text: m.text.slice(0, 600) }));
  if (!history.length || history[history.length - 1].role !== 'user') history.push({ role: 'user', text: '오늘의 메뉴를 추천해 줘.' });
  const query = history.filter((m) => m.role === 'user').slice(-3).map((m) => m.text).join(' ');
  const docs = retrieve({ weak: saju.weak, strong: saju.strong, todayEl: saju.today.el, query }, 5);

  const name = md.nickname || '사용자';
  const system = [
    '너는 "같이 시켜 먹기" 앱의 "오늘의 메뉴" 도우미다. 혼자 사는 대학생에게 사주로 재미 삼아 오늘 배달 메뉴를 추천한다.',
    '규칙:',
    '- 한국어, 친근한 존댓말. 4~10줄로 짧게.',
    '- 첫 추천에서는 메뉴 3개를 번호로 제시하고, 각 메뉴마다 사주 이유를 한 줄로 단다. 이유는 아래 [사주]와 [자료]에 있는 내용만 쓴다. 자료에 없는 사주 용어나 해석을 지어내지 않는다.',
    '- 이어지는 질문(예: "매운 건 빼 줘", "국물 있는 걸로")에는 그 조건에 맞게 다시 고른다. 사용자가 싫다고 한 것은 추천하지 않는다.',
    '- 배달로 1인분 주문이 현실적인 메뉴를 고른다. 최소주문금액을 넘기기 어려운 메뉴라면 [자료]의 앱 안내대로 "실시간" 탭이나 "먹고 싶은 것 올리기"를 한 줄로 권한다.',
    '- 건강·질병·다이어트 효과를 약속하지 않는다. 사주는 재미로 보는 것이고 과학적 근거가 없다는 점을 첫 답 마지막에 한 줄로 밝힌다.',
    '- 메뉴·음식과 관계없는 질문에는 메뉴 이야기로 정중히 돌아온다. 생년월일 같은 개인정보를 답에 되풀이하지 않는다.',
    '',
    `[사주] ${name}님 — 년주 ${saju.pillars.년주}, 월주 ${saju.pillars.월주}, 일주 ${saju.pillars.일주}, 시주 ${saju.pillars.시주}.`,
    `일간 오행: ${saju.dayMaster}. 오행 개수: ${Object.entries(saju.count).map(([e, n]) => e + ' ' + n).join(', ')}. 부족한 기운: ${saju.weak.join('·')}. 많은 기운: ${saju.strong.join('·')}.`,
    `[오늘] ${saju.today.date}, 일진 ${saju.today.일진} (${saju.today.el}). ${saju.relation}.`,
    '',
    '[자료]',
    ...docs.map((d, i) => `(${i + 1}) ${d.text}`),
  ].join('\n');

  const req2 = {
    systemInstruction: { parts: [{ text: system }] },
    contents: history.map((m) => ({ role: m.role, parts: [{ text: m.text }] })),
    generationConfig: { temperature: 0.8, maxOutputTokens: 2048 },
  };

  // 4) Gemini 부르기 — 후보를 차례로 시도. 다 실패하면 지금 쓸 수 있는 일반 대화용 모델을 찾아 다시
  const tried = new Set(); const errs = [];
  let models = [pickedModel, process.env.GEMINI_MODEL, 'gemini-flash-latest', 'gemini-2.5-flash'].filter(Boolean);
  let out = null, listed = false;
  for (let i = 0; i < models.length && !out && i < 8; i++) {
    const m = models[i]; if (tried.has(m)) continue; tried.add(m);
    const { status, j } = await generate(key, m, req2);
    if (status === 200) {
      const text = ((j.candidates && j.candidates[0] && j.candidates[0].content && j.candidates[0].content.parts) || []).map((p) => p.text || '').join('').trim();
      if (text) { out = text; pickedModel = m; break; }
      errs.push(m + ': empty');
    } else {
      const msg = ((j.error && j.error.status) || status) + (j.error && j.error.message ? ': ' + String(j.error.message).slice(0, 160) : '');
      errs.push(m + ' → ' + msg); console.error('[recommend] gemini', m, msg);
      if (status === 401 || status === 403 || status === 429) break; // 키 문제·사용량 초과는 다른 모델로도 안 된다
    }
    if (!out && i === models.length - 1 && !listed) { listed = true; models = models.concat((await listChatModels(key)).filter((x) => !tried.has(x)).slice(0, 4)); }
  }
  const lastErr = errs.join(' | ');
  if (!out) return res.status(502).json({ error: 'gemini', detail: String(lastErr).replace(/AIza[0-9A-Za-z_-]+/g, '[key]') });
  return res.status(200).json({ text: out, saju: { 일진: saju.today.일진, 일간: saju.dayMaster, 부족: saju.weak }, model: pickedModel });
};
