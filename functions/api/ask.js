// Cloudflare Pages Function: GET /api/ask
// 화면의 "지금 다시 묻기" 버튼이 이 주소를 부릅니다.
// Gemini 키는 Cloudflare 대시보드의 환경 변수 GEMINI_API_KEY(Secret)에만 둡니다. 화면 파일에는 키가 없습니다.

const DEFAULT_MODELS = ['gemini-3.5-flash-lite', 'gemini-2.5-flash-lite'];
const CACHE_SECONDS = 60; // 1분 안에 여러 번 눌러도 Gemini는 한 번만 부릅니다 (비용 절약)

function json(body, status = 200, extra = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra },
  });
}

function nowKST() {
  const k = new Date(Date.now() + 9 * 3600e3);
  const p = (n) => String(n).padStart(2, '0');
  return `${k.getUTCFullYear()}-${p(k.getUTCMonth() + 1)}-${p(k.getUTCDate())} ${p(k.getUTCHours())}:${p(k.getUTCMinutes())}`;
}

function buildPrompt() {
  return [
    `지금은 한국 시간 ${nowKST()}이다.`,
    '질문은 이것 하나다. "지금 나스닥 100 선물(NQ), 상방이냐 하방이냐?"',
    'Google 검색으로 나스닥 100 선물의 가장 최근 가격, 전일 종가(정산가), 최근 몇 시간 안의 주요 뉴스와 시장 흐름을 찾아라.',
    '찾은 정보로만 판단하고, 찾지 못한 숫자는 지어내지 말고 null로 둬라.',
    '체결강도(매수 체결량/매도 체결량×100)는 찾을 수 있을 때만 숫자로 넣고, 못 찾으면 null로 둬라.',
    '상방(up)과 하방(down) 확률은 정수이고 합은 100이다. 어느 쪽도 90을 넘기지 마라. 보합이면 둘 다 40~60 사이다.',
    '하방 요인(downs)과 상방 요인(ups)은 각각 2~3개, 짧은 한국어 문장으로 써라.',
    '근거(why)는 쉬운 한국어로 두세 문장이다. 숫자는 출처에서 찾은 것만 써라.',
    '다른 말 없이 아래 모양의 JSON 하나만 출력하라:',
    '{"name":"상방 우세|하방 우세|보합","up":0,"down":0,"price":null,"prevClose":null,"ts":null,"asOf":"가격 기준 시각(한국 시간)","ups":[],"downs":[],"why":""}',
  ].join('\n');
}

function parseJSON(text) {
  const a = text.indexOf('{');
  const b = text.lastIndexOf('}');
  if (a < 0 || b <= a) throw new Error('형식');
  return JSON.parse(text.slice(a, b + 1));
}

const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).replace(/,/g, ''));
  return Number.isFinite(n) ? n : null;
};

async function askGemini(env) {
  const models = (env.GEMINI_MODELS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const list = models.length ? models : DEFAULT_MODELS;
  const body = {
    contents: [{ role: 'user', parts: [{ text: buildPrompt() }] }],
    tools: [{ google_search: {} }],
    generationConfig: { temperature: 0.3 },
  };
  let lastErr = '쓸 수 있는 Gemini 모델을 찾지 못했어요';
  let lastStatus = 502;
  for (const model of list) {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
      body: JSON.stringify(body),
    });
    if (res.status === 404) continue;
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      if (res.status === 429) {
        lastErr = 'Gemini 무료 한도에 닿았어요. 잠시 뒤 다시 눌러 주세요';
        lastStatus = 429;
      } else if (res.status === 400 || res.status === 403) {
        lastErr = '서버의 Gemini 키를 확인해 주세요';
        lastStatus = 502;
      } else {
        lastErr = 'Gemini 응답을 받지 못했어요';
        lastStatus = 502;
      }
      continue;
    }
    const cand = (data.candidates || [])[0] || {};
    const text = ((cand.content && cand.content.parts) || []).map((p) => p.text || '').join('');
    let raw;
    try { raw = parseJSON(text); } catch { lastErr = 'Gemini 응답 형식이 맞지 않아요'; lastStatus = 502; continue; }
    const chunks = (cand.groundingMetadata && cand.groundingMetadata.groundingChunks) || [];
    const sources = chunks
      .map((c) => c.web)
      .filter((w) => w && w.uri)
      .slice(0, 3)
      .map((w) => ({ title: String(w.title || '출처'), uri: String(w.uri) }));
    return {
      name: raw.name,
      up: raw.up,
      down: raw.down,
      price: num(raw.price),
      prevClose: num(raw.prevClose),
      ts: num(raw.ts),
      asOf: String(raw.asOf || ''),
      ups: raw.ups,
      downs: raw.downs,
      why: raw.why,
      sources,
      model,
      askedAt: nowKST(),
    };
  }
  throw Object.assign(new Error(lastErr), { status: lastStatus });
}

export async function onRequestGet({ request, env, waitUntil }) {
  const url = new URL(request.url);
  const origin = request.headers.get('origin');
  if (origin && new URL(origin).host !== url.host) return json({ error: '허용되지 않은 주소예요' }, 403);
  if (!env.GEMINI_API_KEY) return json({ error: '서버에 GEMINI_API_KEY가 아직 설정되지 않았어요' }, 500);

  const cache = caches.default;
  const key = new Request(`${url.origin}/api/ask?cache=nq`);
  const hit = await cache.match(key);
  if (hit) return new Response(hit.body, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-cache': 'HIT' } });

  try {
    const result = await askGemini(env);
    const body = JSON.stringify(result);
    waitUntil(cache.put(key, new Response(body, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': `public, max-age=${CACHE_SECONDS}` } })));
    return new Response(body, { headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-cache': 'MISS' } });
  } catch (err) {
    return json({ error: err.message || 'AI 응답을 받지 못했어요' }, err.status || 502);
  }
}
