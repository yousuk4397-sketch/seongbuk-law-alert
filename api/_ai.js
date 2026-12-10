// AI 호출: CLAUDE_API_KEY → GROQ_API_KEY → GEMINI_API_KEY 순서. 앞이 실패하면 다음으로 넘어간다.
import { scrub } from './_util.js';

// 모델 이름은 각 키로 모델 목록을 조회해 정했다 (2026-11-19)
const PROVIDERS = [
  { name: 'Claude', keyName: 'CLAUDE_API_KEY', model: 'claude-sonnet-5-5', call: callClaude },
  { name: 'Groq', keyName: 'GROQ_API_KEY', model: 'openai/gpt-oss-120b', call: callGroq },
  { name: 'Gemini', keyName: 'GEMINI_API_KEY', model: 'gemini-3.1-flash-lite', call: callGemini },
];

const TIMEOUT_MS = 45000; // AI 한 곳에 기다리는 최대 시간
// Vercel 은 60초가 지나면 함수를 끊는다(vercel.json maxDuration). 세 곳을 합쳐 50초 안에 끝내고, 남은 시간에 시연 값을 보낸다.
const TOTAL_BUDGET_MS = 50000;
const MIN_TRY_MS = 5000; // 남은 시간이 이보다 짧으면 다음 AI는 부르지 않는다

// Claude는 도구 호출 형식으로 받아 JSON 깨짐을 막는다(문안 속 따옴표 때문에 글 형식 JSON이 자주 깨졌다)
const S = { type: 'string' };
const IDS = { type: 'array', items: S };
const ANSWER_SCHEMA = {
  type: 'object',
  properties: {
    conclusion: {
      type: 'object',
      properties: { verdict: S, headline: S, target: S, delegationArticle: S, delegation: S, sources: IDS },
      required: ['verdict', 'headline', 'target'],
    },
    summary: S,
    comparisons: { type: 'array', items: { type: 'object', properties: { article: S, status: S, reason: S, sources: IDS }, required: ['article', 'status', 'reason'] } },
    drafts: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          title: S, reason: S, position: S, amendment: S,
          table: { type: 'array', items: { type: 'object', properties: { current: S, proposed: S }, required: ['current', 'proposed'] } },
          tradeoff: S, sources: IDS,
        },
        required: ['title', 'reason', 'position', 'amendment', 'table', 'tradeoff'],
      },
    },
    cautions: IDS,
  },
  required: ['conclusion', 'summary', 'comparisons', 'drafts', 'cautions'],
};

// JSON 글자 안의 문자열에 줄바꿈·탭이 그대로 들어 있으면 JSON.parse 가 실패한다 → 문자열 안에서만 \\n 등으로 바꾼다
export function repairJson(text) {
  let out = '', inStr = false, esc = false;
  for (const ch of String(text)) {
    if (inStr) {
      if (esc) { esc = false; out += ch; continue; }
      if (ch === '\\') { esc = true; out += ch; continue; }
      if (ch === '"') { inStr = false; out += ch; continue; }
      if (ch === '\n') { out += '\\n'; continue; }
      if (ch === '\r') { out += '\\r'; continue; }
      if (ch === '\t') { out += '\\t'; continue; }
      out += ch;
    } else {
      if (ch === '"') inStr = true;
      out += ch;
    }
  }
  return out;
}
// 목록 안의 목록이 따옴표 처리 없이 글자로 한 번 더 감싸여 온 경우: "table":"[{"current":…}]" → "table":[{…}]
// (다른 방법이 모두 실패했을 때만 쓴다)
const unquoteNested = (t) => t.replace(/("[\w가-힣]+"\s*:\s*)"(\[\s*\{)/g, '$1$2').replace(/(\}\s*\])"(?=\s*[,}\]])/g, '$1');
export function parseLoose(text) {
  try { return JSON.parse(text); } catch { /* 아래에서 고쳐 본다 */ }
  try { return JSON.parse(repairJson(text)); } catch { /* 아래에서 고쳐 본다 */ }
  return JSON.parse(repairJson(unquoteNested(text)));
}

// 도구 답에서 목록·묶음이 글자(JSON 문자열)로 오는 경우가 있다 → 다시 목록·묶음으로 읽는다
export function unwrapStrings(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  const out = Array.isArray(obj) ? [] : {};
  for (const [k, v] of Object.entries(obj)) {
    let val = v;
    if (typeof v === 'string' && /^\s*[[{]/.test(v)) { try { val = parseLoose(v); } catch { /* 그냥 글자로 둔다 */ } }
    out[k] = typeof val === 'object' ? unwrapStrings(val) : val;
  }
  return out;
}

async function callClaude(key, model, system, user, timeoutMs, schema = ANSWER_SCHEMA) {
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' },
    body: JSON.stringify({
      model, max_tokens: 8000,
      system: `${system}\n결과는 반드시 report 도구로 보고합니다.`,
      tools: [{ name: 'report', description: '검토 결과를 보고한다', input_schema: schema }],
      tool_choice: { type: 'auto' }, // 이 모델은 도구 강제 지정(type: tool)을 지원하지 않는다
      messages: [{ role: 'user', content: user }],
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`HTTP ${r.status} ${j?.error?.message || ''}`);
  // 답이 길어 중간에 잘리면 초안이 빠진다 → 이유를 남겨 다음 AI로 넘긴다
  if (j.stop_reason === 'max_tokens') throw new Error('답이 길어 잘림');
  const tool = (j.content || []).find((p) => p.type === 'tool_use');
  if (tool) return JSON.stringify(unwrapStrings(tool.input));
  return (j.content || []).map((p) => p.text || '').join(''); // 도구를 안 썼으면 글에서 JSON을 찾는다
}

async function callGroq(key, model, system, user, timeoutMs) {
  const r = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      max_tokens: 4000,
      response_format: { type: 'json_object' },
      messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`HTTP ${r.status} ${j?.error?.message || ''}`);
  return j.choices?.[0]?.message?.content || '';
}

async function callGemini(key, model, system, user, timeoutMs) {
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'x-goog-api-key': key, 'content-type': 'application/json' },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: 'user', parts: [{ text: user }] }],
      generationConfig: { responseMimeType: 'application/json', maxOutputTokens: 8000 },
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const j = await r.json();
  if (!r.ok) throw new Error(`HTTP ${r.status} ${j?.error?.message || ''}`);
  return (j.candidates?.[0]?.content?.parts || []).map((p) => p.text || '').join('');
}

export function parseJson(text) {
  const t = String(text).replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('JSON 형식이 아님');
  return parseLoose(t.slice(start, end + 1)); // 글 형식 답(Groq·Gemini)도 줄바꿈이 섞이면 고쳐 읽는다
}

// 반환: { ok, provider, model, data, attempts:[{provider, ok, reason, ms}] }
// opts.schema: Claude 도구 답 형식(기본은 검토 답 형식). opts.skip: 부르지 않을 AI 이름(교차 검토에서 초안을 쓴 AI).
// opts.slots: AI마다 쓸 시간(ms). 주면 앞 AI가 늦어도 정해진 시간 뒤 다음 AI로 넘어가 셋 다 기회를 얻는다(장면 2).
//             주지 않으면 지금까지처럼 한 곳 45초, 세 곳 합쳐 50초 안에서 쓴다(장면 1).
export async function askAI(system, user, validate, opts = {}) {
  const attempts = [];
  const deadline = Date.now() + TOTAL_BUDGET_MS;
  const slots = opts.slots || null;
  for (const p of PROVIDERS) {
    if ((opts.skip || []).includes(p.name)) continue;
    const key = process.env[p.keyName];
    if (!key) { attempts.push({ provider: p.name, ok: false, reason: '키 비어 있음' }); continue; }
    const left = slots ? slots[p.name] : deadline - Date.now();
    if (!slots && left < MIN_TRY_MS) { attempts.push({ provider: p.name, ok: false, reason: '시간이 모자라 건너뜀' }); continue; }
    const t0 = Date.now();
    try {
      let text;
      try {
        text = await p.call(key, p.model, system, user, slots ? left : Math.min(TIMEOUT_MS, left), opts.schema);
      } catch (e) {
        // opts.retry: 잠깐 몰림(429 사용량 · 503 혼잡)이면 몇 초 쉬고 한 번 더 부른다(남은 시간이 넉넉할 때만)
        const busy = /^HTTP (429|503)/.test(e?.message || '');
        const wait = Math.min(8000, Math.max(2000, Number(String(e?.message).match(/try again in ([\d.]+)s/)?.[1] || 3) * 1000 + 500));
        const rest = (slots ? left : deadline - Date.now()) - (Date.now() - t0) - wait;
        if (!opts.retry || !busy || rest < 8000) throw e;
        await new Promise((ok) => setTimeout(ok, wait));
        text = await p.call(key, p.model, system, user, rest, opts.schema);
      }
      const data = parseJson(text);
      const bad = validate ? validate(data) : '';
      if (bad) throw new Error(bad);
      attempts.push({ provider: p.name, ok: true, ms: Date.now() - t0 });
      return { ok: true, provider: p.name, model: p.model, data, attempts };
    } catch (e) {
      const msg = scrub(e?.message || String(e));
      const reason = e?.name === 'TimeoutError' || e?.name === 'AbortError' ? '시간 초과' : `오류: ${msg.slice(0, 120)}`;
      attempts.push({ provider: p.name, ok: false, reason, ms: Date.now() - t0 });
    }
  }
  return { ok: false, attempts };
}

export function aiKeyStates() {
  return PROVIDERS.map((p) => ({ name: p.keyName, provider: p.name, model: p.model, state: process.env[p.keyName] ? '있음' : '비어 있음' }));
}
