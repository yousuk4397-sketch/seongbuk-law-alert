// 성북 법령개정 알리미 화면. 서버(api)만 부르고, 키는 다루지 않는다.
// 화면 구성: 검토 목록(첫 화면) → 검토 화면 한 장(① 무엇이 바뀌었나 ② 어느 조례가 영향받나 ③ 어떻게 고치나) / 현황판 / 사용 방법
const view = document.getElementById('view');

/* ---------- 공통 도구 ---------- */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const api = async (path, opts) => {
  const r = await fetch(path, opts);
  if (!r.ok) throw new Error(`요청 실패 (${r.status})`);
  return r.json();
};
const post = (path, body, ms = 120000) => api(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) });
const skeleton = (n = 4) => Array.from({ length: n }, (_, i) => `<div class="skeleton" style="width:${95 - i * 12}%"></div>`).join('');
const tag = (t) => `<span class="tag">${esc(t)}</span>`;
const fmtAt = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toLocaleString('ko-KR', { hour12: false }); };
const short = (t) => String(t || '').replace(/^서울특별시 성북구 /, '');
// 신구조문대비표 칸: 「1. … 2. … 3. …」「가. … 나. …」처럼 한 줄로 이어 붙은 호·목을 줄을 나눠 보여 준다(날짜 「2026. 12.」는 그대로).
const itemLines = (t) => String(t ?? '').replace(/(?<!\d\.)[ \t]+(?=(?:\d{1,2}|[가-하])\.\s)/g, '\n');
// 긴 글 줄이기: 낱말(띄어쓰기) 중간을 자르지 않고, 가능하면 「…하고,」「…하며,」 같은 구절 끝에서 끊는다(서버 _util.js clip 과 같음).
function clip(text, k) {
  const s = String(text ?? '');
  if (s.length <= k) return s;
  let t = s.slice(0, k + 1);
  const clause = [...t.matchAll(/[가-힣](?:고|며|여|서|면|나|데),\s/g)].pop();
  if (clause && clause.index > k * 0.6) t = t.slice(0, clause.index + 2);
  else { const i = t.lastIndexOf(' '); t = i > k * 0.6 ? t.slice(0, i) : s.slice(0, k); }
  return `${t.replace(/[\s,·ㆍ(「『[‘“]+$/u, '')}…`;
}
const here = (prefix) => location.hash.startsWith(prefix);

/* ---------- 판정 표시: 세 가지 색으로만 ---------- */
// 고칠지 검토(주황) / 확인 필요(회색) / 영향 없음·고칠 필요 낮음(초록). 법이 「할 수 있다」로 정한 것은 「· 재량」을 붙인다.
// 중요도: 개정 필요(빨강) / 개정 검토(주황) / 단순 변경(회색) / 영향 없음(초록)
const STATUS = {
  must: ['개정 필요', 's-must'],
  review: ['개정 검토', 's-review'],
  minor: ['단순 변경', 's-check'],
  check: ['확인 필요', 's-check'],
  none: ['영향 없음', 's-none'],
  low: ['고칠 필요 낮음', 's-none'],
  same: ['그대로', 's-none'],
};
const badge = (kind, extra = '') => { const [t, c] = STATUS[kind] || STATUS.check; return `<span class="status ${c}">${esc(t)}${extra ? ` · ${esc(extra)}` : ''}</span>`; };
// 사례·AI가 쓰는 말 → 세 가지
function verdictKind(v) {
  const t = String(v || '').trim();
  if (/^개정 필요/.test(t)) return 'must';
  if (/개정 검토 필요|검토 필요|조례 미정비|반영 검토/.test(t)) return 'review';
  if (/불필요/.test(t)) return 'low';
  return 'check';
}
const isDiscretion = (v) => /재량/.test(String(v || ''));
const levelKind = (level) => (level === 'warn' ? 'review' : level === 'check' ? 'check' : 'same');
const gradeKind = (x) => (x.grade ? (x.grade === 'none' ? 'same' : x.grade) : levelKind(x.level)); // 서버가 정한 중요도

/* ---------- 신구조문대비표 복사·Word 내려받기 ---------- */
const KEEP = /^(?:\((?:생\s*략|현행과\s*같음|신\s*설)\)|<\s*신\s*설\s*>)$/;
const tokens = (s) => String(s || '').match(/\((?:생\s*략|현행과\s*같음|신\s*설)\)|<\s*신\s*설\s*>|\S+|\s+/g) || [];
// 두 칸의 낱말을 비교해 바뀐 낱말에 밑줄(서버 api/_diff.js 와 같은 방식)
function markChanges(cur, pro) {
  const a = tokens(cur), b = tokens(pro);
  const ma = a.map(() => true), mb = b.map(() => true);
  if (a.length * b.length <= 1_000_000) {
    const n = a.length, m = b.length, w = m + 1, dp = new Uint16Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) dp[i * w + j] = a[i] === b[j] ? dp[(i + 1) * w + j + 1] + 1 : Math.max(dp[(i + 1) * w + j], dp[i * w + j + 1]);
    let i = 0, j = 0;
    while (i < n && j < m) {
      if (a[i] === b[j]) { ma[i] = mb[j] = false; i++; j++; } else if (dp[(i + 1) * w + j] >= dp[i * w + j + 1]) i++; else j++;
    }
  }
  const html = (toks, marks) => toks.map((t, k) => {
    const e = esc(t).replace(/\n/g, '<br>');
    return marks[k] && /\S/.test(t) && !KEEP.test(t) ? `<u>${e}</u>` : e;
  }).join('').replace(/<\/u>(\s+)<u>/g, '$1');
  return { cur: html(a, ma), pro: html(b, mb) };
}
function compareTable(d) {
  const cell = 'border:1px solid #000;padding:6px 8px;vertical-align:top;width:50%';
  const head = `<tr><th style="${cell};text-align:center;background:#F2F2F2">현행</th><th style="${cell};text-align:center;background:#F2F2F2">개정안</th></tr>`;
  const rows = (d.table || []).map((t) => { const x = markChanges(itemLines(t.current), itemLines(t.proposed)); return `<tr><td style="${cell}">${x.cur.replace(/\n/g, '<br>')}</td><td style="${cell}">${x.pro.replace(/\n/g, '<br>')}</td></tr>`; }).join('');
  const html = `<table style="border-collapse:collapse;width:100%;font-family:'Malgun Gothic',sans-serif;font-size:11pt">${head}${rows}</table>`;
  const q = (v) => { const t = String(v ?? ''); return /[\t\n"]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const text = ['현행\t개정안', ...(d.table || []).map((t) => `${q(itemLines(t.current))}\t${q(itemLines(t.proposed))}`)].join('\r\n');
  return { html, text };
}
async function copyRich(html, text) {
  try {
    if (!window.ClipboardItem || !navigator.clipboard?.write) throw new Error('지원 안 함');
    await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) })]);
    return true;
  } catch {
    let ok = false;
    const on = (e) => { e.clipboardData.setData('text/html', html); e.clipboardData.setData('text/plain', text); e.preventDefault(); ok = true; };
    document.addEventListener('copy', on);
    try { document.execCommand('copy'); } catch { ok = false; }
    document.removeEventListener('copy', on);
    return ok;
  }
}
function toast(msg, kind = 'ok') {
  let el = document.getElementById('toast');
  if (!el) { el = document.createElement('div'); el.id = 'toast'; el.setAttribute('role', 'status'); el.setAttribute('aria-live', 'polite'); document.body.appendChild(el); }
  el.className = `toast ${kind} show`;
  el.textContent = msg;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { el.className = `toast ${kind}`; }, 3000);
}
function download(name, html) {
  const doc = `<html><head><meta charset="utf-8"><title>${esc(name)}</title></head><body style="font-family:'Malgun Gothic',sans-serif">${html}</body></html>`;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿', doc], { type: 'application/msword' }));
  a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function draftHtml(r, d) {
  const p = (t) => `<p>${esc(t).replace(/\n/g, '<br>')}</p>`;
  return `<h2>조례 개정 초안 ${esc(d.title)}</h2>
    <p>검토 대상: ${esc(r.basis.item)}<br>대조 조례: ${esc(r.basis.ordinance)}${r.basis.ordinanceNote ? ` (${esc(r.basis.ordinanceNote)})` : ''}</p>
    <h3>개정이유</h3>${p(d.reason)}<h3>개정 위치</h3>${p(d.position)}<h3>개정 문안</h3>${p(d.amendment)}
    <h3>신구조문대비표</h3>${compareTable(d).html}
    <h3>장단점</h3>${p(d.tradeoff)}<p><i>※ AI가 만든 참고용 초안입니다. 문안과 개정 여부는 담당자가 확인해 결정합니다.</i></p>`;
}

/* ---------- 상태 ---------- */
const state = {
  scenes: null, // 예전 예시 사례(/api/cases?all=1) — 주소로 들어올 때만 씀
  demos: null, // 시연 사례(/api/alert?demos=1)
  compare: {}, // 예시 사례 신구 비교 결과
  analysis: {}, // 예시 사례 AI 검토 결과
  alerts: null, alertsDays: 0, // 최근 개정 목록
  detail: {}, // 최근 개정 상세(판정)
  loading: new Set(),
  review: {}, // 최근 개정 × 조례 AI 검토 결과
  reviewing: new Set(),
  pick: {}, // 최근 개정 화면에서 고른 조례
  home: { days: 7, q: '', grade: 'important' }, // grade: important(개정 필요·검토) / must / review / minor / none / all
  changes: new Map(), // 판 번호 → 날짜별 변경 목록에서 온 개정(성북구 조례와 연결된 법령만)
  days: {}, // 날짜(YYYYMMDD) → { changed, linked, error } 받아 둔 날짜
  lawName: {}, // 판 번호 → 법령 이름(판정·AI 검토에 함께 보낸다)
};
const SEEN = 'seongbuk-inbox-seen';
const loadSeen = () => { try { return new Set(JSON.parse(localStorage.getItem(SEEN)) || []); } catch { return new Set(); } };
const saveSeen = (set) => { try { localStorage.setItem(SEEN, JSON.stringify([...set].slice(-500))); } catch { /* 저장이 막혀 있으면 넘어간다 */ } };

async function loadDemos() {
  if (!state.demos) state.demos = (await api('/api/alert?demos=1')).demos;
  return state.demos;
}
const DEMO_OPEN = 'seongbuk-demo-open';
async function loadScenes() {
  if (!state.scenes) state.scenes = (await api('/api/cases?all=1')).scenes;
  return state.scenes;
}
const findCase = (sceneId) => state.scenes?.find((s) => s.baseDate === sceneId);

/* ---------- AI 검토 결과(예시 사례·최근 개정 공통) ---------- */
// r: /api/analyze 또는 /api/alert-review 응답, key: 복사·내려받기 버튼이 찾을 열쇠, again: 「다시 검토」 버튼 html
function aiResultHtml(r, key, again) {
  if (r.error) return `<div class="notice danger"><strong>검토하지 못했습니다.</strong>${esc(r.error)}</div>${again}`;
  if (!r.result) return `<div class="notice warn"><strong>AI 검토 결과가 없습니다.</strong>${esc(r.reason || '')}</div>${again}`;
  const a = r.result, c = a.conclusion;
  const demo = r.source !== 'live';
  const rows = (a.comparisons || []).map((x) => `<tr><td><strong>${esc(x.article)}</strong><br><span class="t3">${esc(x.status)}</span></td><td>${esc(x.reason)}</td></tr>`).join('');
  // 화면이 길어지지 않게: 초안은 1안만 펼치고 나머지는 접는다
  const drafts = (a.drafts || []).map((d, n) => `<details class="draft fold"${n === 0 ? ' open' : ''}>
      <summary class="draft-head"><h4>${esc(d.title)}</h4></summary>
      <p class="pos">${esc(d.position)}</p>
      <div class="table-wrap"><table class="cmp"><thead><tr><th>현행</th><th>개정안</th></tr></thead><tbody>${(d.table || []).map((t) => { const x = markChanges(itemLines(t.current), itemLines(t.proposed)); return `<tr><td class="pre">${x.cur}</td><td class="pre">${x.pro}</td></tr>`; }).join('')}</tbody></table></div>
      <div class="actions tight"><button class="btn small" data-act="copy-table" data-key="${esc(key)}" data-n="${n}">신구조문대비표 복사</button><button class="btn small" data-act="word" data-key="${esc(key)}" data-n="${n}">Word로 내려받기</button></div>
      <dl class="short"><dt>개정 이유</dt><dd>${esc(d.reason)}</dd><dt>장단점</dt><dd>${esc(d.tradeoff)}</dd></dl>
      <details class="more"><summary>개정 문안 전체</summary><div class="law-text">${esc(d.amendment)}</div></details>
    </details>`).join('');
  return `<div class="answer">
      <div class="answer-top">${badge(verdictKind(c.verdictLabel || c.verdict), isDiscretion(c.verdictLabel) ? '재량' : '')}<span class="t3">${demo ? '예시 답(AI가 응답하지 않아 미리 만든 답을 보여 줍니다)' : `${esc(r.provider)}가 답함`} · 참고 의견</span></div>
      <p class="answer-target">${esc(c.target)}</p>
      <p class="t2">${esc(c.headline)}</p>
      ${c.delegation ? `<blockquote class="quote"><span class="q-k">법령이 조례에 맡긴 문장 · ${esc(c.delegationArticle || '')}</span>${esc(c.delegation)}</blockquote>` : ''}
    </div>
    ${rows ? `<details class="more"><summary>조례 조문별로 보면 (${(a.comparisons || []).length})</summary><div class="table-wrap"><table class="plain2"><tbody>${rows}</tbody></table></div></details>` : ''}
    <h4 class="sub">개정 초안 ${(a.drafts || []).length}안 <span class="t3">참고용 · 최종 결정은 담당자</span></h4>
    ${drafts}
    ${(a.cautions || []).length ? `<details class="more"><summary>담당자가 확인할 점 (${a.cautions.length})</summary><ul class="plain">${a.cautions.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></details>` : ''}
    <div class="row-end">${r.saved ? `<span class="t3">${r.saved.storage === 'bundled' ? '시연용으로 미리 받아 둔 답' : r.saved.fromSaved ? '저장된 답' : '새로 받은 답'} · ${esc(fmtAt(r.saved.at))}</span>` : ''}${again}</div>`;
}
const waitHtml = (text) => `<div class="notice"><strong>AI가 검토하는 중입니다 (보통 30~60초)</strong>${esc(text)}${skeleton(3)}</div>`;

// 출처·AI 기록 등 기술 정보: 화면 맨 아래 한곳에 모은다
function techHtml(parts) {
  const body = parts.filter(Boolean).join('');
  return body ? `<details class="more tech"><summary>근거와 기술 정보</summary>${body}</details>` : '';
}
const sourcesHtml = (list, title = '참고한 조문') => ((list || []).length
  ? `<p class="kv"><b>${esc(title)}</b></p><ul class="plain src">${list.map((s) => `<li>${String(s.docType || '').startsWith('해설') ? `${tag('해설(비공식)')} ` : ''}${esc(s.source)}${s.afterBase ? ` ${tag('기준일보다 뒤 판')}` : ''}${/^https?:\/\//.test(s.link || '') ? ` · <a href="${esc(s.link)}" target="_blank" rel="noopener">원문</a>` : ''}</li>`).join('')}</ul>` : '');
const attemptsHtml = (r) => ((r?.attempts || []).length
  ? `<p class="kv"><b>AI 시도</b> ${r.attempts.map((a) => `${esc(a.provider)} ${a.ok ? '답함' : `(${esc(a.reason)})`}`).join(' → ')}</p>` : '');

/* ---------- 검토 화면 뼈대 ---------- */
const stepBlock = (n, title, body, id = '') => `<section class="step"${id ? ` id="${id}"` : ''}><h3 class="step-h"><span class="step-n" aria-hidden="true">${n}</span>${esc(title)}</h3><div class="step-body">${body}</div></section>`;
const back = '<a class="back" href="#/">← 검토 목록</a>';

/* ========== 첫 화면: 검토 목록 ========== */
async function renderHome() {
  view.innerHTML = `
    <h2>법령이 바뀌면, 고칠 성북구 조례를 찾아 드립니다</h2>
    <p class="lede">법령 개정을 고르면 ① 무엇이 바뀌었는지 ② 어느 조례 조문이 영향을 받는지 ③ 어떻게 고치면 되는지(개정 초안)를 한 화면에서 봅니다.</p>
    <details class="demo-box" id="demo-box"${(() => { try { return localStorage.getItem(DEMO_OPEN) === '0' ? '' : ' open'; } catch { return ' open'; } })()}>
      <summary><span class="sec-h-in">시연 사례</span> <span class="t3">최근 실제로 바뀐 법령과 현행 성북구 조례</span></summary>
      <div class="case-grid" id="case-grid">${skeleton(2)}</div>
    </details>
    <h3 class="sec-h" id="recent">최근 법령 개정 <span class="t3">법제처에서 매일 확인</span></h3>
    <p class="t2 tight">성북구 조례가 인용하는 법령 550여 개와 그 시행령 · 시행규칙이 바뀌면 여기에 나타납니다.</p>
    <div class="filters">
      <label class="inline">기간 <select id="h-days">${[[3, '최근 3일'], [7, '최근 7일'], [14, '최근 14일'], [30, '최근 30일']].map(([d, t]) => `<option value="${d}"${d === state.home.days ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
      <label class="inline">찾기 <input type="search" id="h-q" value="${esc(state.home.q)}" placeholder="법령 · 조례 이름" class="small-input"></label>
    </div>
    <div class="chips grade-chips" id="grade-chips" role="group" aria-label="중요도"></div>
    <p class="t3" id="recent-status" aria-live="polite"></p>
    <div id="recent-list">${skeleton(4)}</div>`;
  document.getElementById('demo-box')?.addEventListener('toggle', (e) => { try { localStorage.setItem(DEMO_OPEN, e.target.open ? '1' : '0'); } catch { /* 저장이 막혀 있으면 넘어간다 */ } });
  try {
    const demos = await loadDemos();
    const grid = document.getElementById('case-grid');
    if (grid) grid.innerHTML = demos.map(demoCard).join('');
  } catch (e) { const g = document.getElementById('case-grid'); if (g) g.innerHTML = `<div class="notice danger"><strong>시연 사례를 불러오지 못했습니다.</strong>${esc(e.message)}</div>`; }
  loadRecent();
}

function demoCard(d) {
  return `<a class="case-card" href="#demo/${esc(d.id)}">
    <div class="case-top">${badge(d.grade || 'must')}<span class="t3">시연 · ${esc(d.year)}</span></div>
    <span class="case-title">${esc(d.title)}</span>
    <span class="case-line">${esc(d.line)}</span>
    <span class="case-meta">${esc(d.laws)} → ${esc(d.ord)}</span>
  </a>`;
}
function caseCard(s) {
  const c = s.card || {};
  const v = s.items[0]?.verdictBadge;
  return `<a class="case-card" href="#case/${esc(s.baseDate)}">
    <div class="case-top">${badge(verdictKind(v), isDiscretion(v) ? '재량' : '')}<span class="t3">예시 · ${esc(c.year || s.label)}</span></div>
    <span class="case-title">${esc(c.title || s.name)}</span>
    <span class="case-line">${esc(c.line || '')}</span>
    <span class="case-meta">${esc(c.laws || '')} → ${esc(c.ord || s.ordinance.name)}</span>
  </a>`;
}

/* ---------- 최근 개정 목록: 날짜별 법령 변경 중 성북구 조례와 연결된 것 ---------- */
const kstYmd = (ms = Date.now()) => new Date(ms + 9 * 3600e3).toISOString().slice(0, 10).replace(/-/g, '');
const dayList = (n) => Array.from({ length: n }, (_, i) => kstYmd(Date.now() - i * 86400e3)); // 오늘부터 거꾸로
const ymdDot = (d) => `${d.slice(0, 4)}. ${Number(d.slice(4, 6))}. ${Number(d.slice(6, 8))}.`;

// 날짜마다 따로 받는다(지난 날짜는 서버가 30일 동안 저장해 두어 두 번째부터 빠르다). 동시에 3일씩.
async function loadRecent() {
  const want = dayList(state.home.days).filter((d) => !state.days[d]);
  drawRecent();
  let i = 0;
  const worker = async () => {
    while (i < want.length) {
      const d = want[i++];
      state.days[d] = { loading: true };
      try {
        const r = await api(`/api/changes?date=${d}`, { signal: AbortSignal.timeout(90000) });
        state.days[d] = { changed: r.changed || 0, linked: r.linked || 0, error: r.error || '' };
        for (const it of r.items || []) if (!state.changes.has(it.mst)) state.changes.set(it.mst, { ...it, day: d });
      } catch (e) { state.days[d] = { error: e.message }; }
      if (!location.hash || here('#/')) drawRecent();
    }
  };
  await Promise.all([worker(), worker(), worker()]);
}
// 개정 하나의 중요도(판정 전이면 'wait')
const gradeOfDetail = (d) => (!d ? 'wait' : d.error ? 'wait' : d.summary.grade || (d.summary.warn ? 'review' : d.summary.check || d.summary.delegations ? 'minor' : 'none'));
const GRADE_ORDER = { must: 0, review: 1, wait: 2, minor: 3, none: 4 };
const GRADE_FILTER = {
  important: (g) => g === 'must' || g === 'review' || g === 'wait',
  must: (g) => g === 'must', review: (g) => g === 'review', minor: (g) => g === 'minor', none: (g) => g === 'none', all: () => true,
};
function recentInWindow() {
  const days = new Set(dayList(state.home.days));
  const q = state.home.q.trim().replace(/\s+/g, '');
  return [...state.changes.values()]
    .filter((a) => days.has(a.day))
    .filter((a) => !q || a.name.replace(/\s+/g, '').includes(q) || (state.detail[a.mst]?.impacts || []).some((x) => x.ordinance.name.replace(/\s+/g, '').includes(q)));
}
function recentVisible() {
  const f = GRADE_FILTER[state.home.grade] || GRADE_FILTER.important;
  return recentInWindow()
    .map((a) => ({ a, g: gradeOfDetail(state.detail[a.mst]) }))
    .filter((x) => f(x.g))
    .sort((x, y) => GRADE_ORDER[x.g] - GRADE_ORDER[y.g] || y.a.day.localeCompare(x.a.day) || (x.a.relation === y.a.relation ? y.a.ords - x.a.ords : x.a.relation === 'direct' ? -1 : 1))
    .map((x) => x.a);
}
// 개정 한 줄 결론(판정이 오면 채운다)
function recentLine(d) {
  if (!d) return { kind: null, text: '성북구 조례 영향을 확인하는 중…' };
  if (d.error) return { kind: 'check', text: '자세한 내용을 가져오지 못했습니다. 눌러서 다시 확인하세요.' };
  const g = gradeOfDetail(d);
  const first = (grade) => d.impacts.find((x) => (x.grade || '') === grade);
  if (g === 'must') { const x = first('must'); return { kind: 'must', text: `${short(x.ordinance.name)} ${x.at.article}: ${x.suggestion}` }; }
  if (g === 'review') {
    const x = first('review');
    if (x) return { kind: 'review', text: `${short(x.ordinance.name)} ${x.at.article}: ${x.suggestion}` };
    const dl = d.delegations.find((y) => y.grade === 'review');
    return { kind: 'review', text: `법령이 조례에 맡긴 조문(${dl?.article || ''})이 ${dl?.kind === '신설' ? '새로 생겼습니다' : '바뀌었습니다'}. 성북구 조례에 정할 사항이 있는지 검토하세요.` };
  }
  if (g === 'minor') return { kind: 'minor', text: `조례가 인용한 조문의 표현만 조금 바뀌었습니다${d.summary.ordinances ? `(${d.summary.ordinances}개 조례)` : ''}. 내용 변화는 크지 않아 보입니다.` };
  return { kind: 'none', text: '바뀐 조문을 인용한 성북구 조례가 없습니다.' };
}
const lawHref = (a) => `#law/${encodeURIComponent(a.mst)}/${encodeURIComponent(a.name)}`;
function recentCard(a, seen) {
  const d = state.detail[a.mst];
  const l = recentLine(d);
  const rel = a.relation === 'direct' ? `관련 성북구 조례 ${a.ords}개` : `같은 법의 시행령 · 시행규칙을 인용한 조례 ${a.ords}개`;
  return `<a class="recent-card" href="${lawHref(a)}" data-mst="${esc(a.mst)}">
    <div class="recent-top">${l.kind ? badge(l.kind) : '<span class="status s-wait">확인 중</span>'}${seen.has(a.mst) ? '' : '<span class="new-dot">새 개정</span>'}${a.upcoming ? tag('시행 예정') : ''}</div>
    <span class="recent-title">${esc(a.name)} <span class="t3">${esc(a.kind)} 제${esc(String(a.promulgationNo).replace(/^0+/, ''))}호 · ${esc(a.changeType)}</span></span>
    <span class="recent-line">${esc(l.text)}</span>
    <span class="case-meta">공포 ${esc(a.promulgated)} · 시행 ${esc(a.enforced)} · ${esc(rel)}</span>
  </a>`;
}
function drawRecent() {
  const box = document.getElementById('recent-list');
  if (!box) return;
  const days = dayList(state.home.days);
  const got = days.filter((d) => state.days[d] && !state.days[d].loading);
  const errs = got.filter((d) => state.days[d].error);
  const list = recentVisible();
  const seen = state.seenAtOpen || (state.seenAtOpen = loadSeen());
  const inWindow = [...state.changes.values()].filter((a) => days.includes(a.day));
  const judged = inWindow.filter((a) => state.detail[a.mst]).length;
  // 한 쪽에 PAGE개씩. 판정이 끝날 때마다 순서가 바뀌므로 쪽 번호만 기억한다.
  const pages = Math.max(1, Math.ceil(list.length / PAGE));
  state.home.page = Math.min(state.home.page || 0, pages - 1);
  const shown = list.slice(state.home.page * PAGE, (state.home.page + 1) * PAGE);
  box.innerHTML = list.length ? `<div class="recent-list">${shown.map((a) => recentCard(a, seen)).join('')}</div>${pagerHtml(state.home.page, pages, list.length)}`
    : got.length < days.length ? skeleton(4)
      : `<div class="notice"><strong>이 기간에 해당하는 법령 개정이 없습니다.</strong>기간을 늘리거나 위의 단계 버튼에서 「전체」를 눌러 보세요.</div>`;
  drawGradeChips();
  const st = document.getElementById('recent-status');
  const changed = got.reduce((n, d) => n + (state.days[d].changed || 0), 0);
  if (st) st.textContent = [
    got.length < days.length ? `날짜별 변경 목록 받는 중 (${got.length}/${days.length}일)` : `${ymdDot(days[days.length - 1])} 이후 법령 변경 ${changed}건 중 성북구 조례와 연결된 ${inWindow.length}건`,
    inWindow.length ? `영향 판정 ${judged}/${inWindow.length}` : '',
    errs.length ? `받지 못한 날 ${errs.length}일(${errs.map(ymdDot).join(', ')})` : '',
  ].filter(Boolean).join(' · ');
  const s2 = loadSeen(); shown.forEach((a) => s2.add(a.mst)); saveSeen(s2);
  watchCards();
}
const PAGE = 20;
// 쪽 넘기기: 이전 · 1 2 3 … · 다음 (쪽이 많으면 처음·끝과 현재 쪽 근처만)
function pagerHtml(cur, pages, total) {
  if (pages <= 1) return '';
  const nums = [...new Set([0, pages - 1, cur - 1, cur, cur + 1].filter((i) => i >= 0 && i < pages))].sort((a, b) => a - b);
  const btn = (i, label, extra = '') => `<button class="btn small" data-act="page" data-v="${i}" ${extra}>${label}</button>`;
  let html = '', last = -1;
  for (const i of nums) { if (i - last > 1) html += '<span class="t3">…</span>'; html += btn(i, i + 1, i === cur ? 'aria-current="page" disabled' : ''); last = i; }
  return `<nav class="pager" aria-label="쪽 넘기기">${btn(cur - 1, '이전', cur === 0 ? 'disabled' : '')}${html}${btn(cur + 1, '다음', cur === pages - 1 ? 'disabled' : '')}<span class="t3">${total}건 중 ${cur * PAGE + 1}~${Math.min(total, (cur + 1) * PAGE)}</span></nav>`;
}
// 단계 버튼: 판정이 끝난 개정 수를 단계별로 센다
function drawGradeChips() {
  const el = document.getElementById('grade-chips');
  if (!el) return;
  const n = { must: 0, review: 0, minor: 0, none: 0, wait: 0 };
  for (const a of recentInWindow()) n[gradeOfDetail(state.detail[a.mst])]++;
  const all = Object.values(n).reduce((x, y) => x + y, 0);
  const chip = (v, label, count, cls = '') => `<button class="chip ${cls}" data-act="grade" data-v="${v}" aria-pressed="${state.home.grade === v}">${label} <b>${count}</b></button>`;
  el.innerHTML = [
    chip('important', '중요한 것(개정 필요·검토)', n.must + n.review),
    chip('must', '개정 필요', n.must, 'c-must'), chip('review', '개정 검토', n.review, 'c-review'),
    chip('minor', '단순 변경', n.minor), chip('none', '영향 없음', n.none), chip('all', '전체', all),
  ].join('') + (n.wait ? `<span class="t3">판정 중 ${n.wait}건 · 끝나는 대로 숫자가 바뀝니다</span>` : '');
}

// 판정은 화면에 보이는 카드부터, 나머지는 뒤이어 3개씩 차례로(한꺼번에 부르지 않는다).
// 중요도 칩 숫자가 맞으려면 기간 안의 모든 법령이 판정돼야 하므로 보이지 않는 것도 뒤에 줄 세운다.
const detailQueue = [];
let detailRunning = 0;
let cardObserver = null;
function watchCards() {
  if (!('IntersectionObserver' in window)) { document.querySelectorAll('.recent-card').forEach((el) => queueDetail(el.dataset.mst)); return; }
  if (!cardObserver) cardObserver = new IntersectionObserver((ents) => ents.forEach((e) => { if (e.isIntersecting) queueDetail(e.target.dataset.mst, true); }), { rootMargin: '300px' });
  cardObserver.disconnect();
  document.querySelectorAll('.recent-card').forEach((el) => { if (!state.detail[el.dataset.mst]) cardObserver.observe(el); });
  for (const a of recentInWindow()) queueDetail(a.mst);
}
function queueDetail(mst, front = false) {
  if (!mst || state.detail[mst] || state.loading.has(mst)) return;
  const i = detailQueue.indexOf(mst);
  if (i >= 0) { if (!front) return; detailQueue.splice(i, 1); }
  if (front) detailQueue.unshift(mst); else detailQueue.push(mst);
  pumpDetails();
}
function pumpDetails() {
  while (detailRunning < 3 && detailQueue.length) {
    const mst = detailQueue.shift();
    const a = state.changes.get(mst);
    if (!a || state.detail[mst]) continue;
    detailRunning++; state.loading.add(mst);
    api(`/api/alert?mst=${encodeURIComponent(mst)}&name=${encodeURIComponent(a.name)}`, { signal: AbortSignal.timeout(90000) })
      .then((r) => { state.detail[mst] = r; }, (e) => { state.detail[mst] = { error: e.message }; })
      .finally(() => { detailRunning--; state.loading.delete(mst); if (!location.hash || here('#/')) drawRecent(); pumpDetails(); });
  }
}

/* ========== 검토 화면: 예시 사례 ========== */
async function renderCase(sceneId, itemId) {
  view.innerHTML = `${back}${skeleton(6)}`;
  let s;
  try { await loadScenes(); s = findCase(sceneId); } catch (e) { view.innerHTML = `${back}<div class="notice danger"><strong>불러오지 못했습니다.</strong>${esc(e.message)}</div>`; return; }
  if (!s) { view.innerHTML = `${back}<div class="notice danger"><strong>없는 사례입니다.</strong></div>`; return; }
  const it = s.items.find((x) => x.id === itemId) || s.items[0];
  const key = `${s.baseDate}/${it.id}`;
  const c = s.card || {};
  const switcher = s.items.length > 1 ? `<div class="chips item-chips" role="group" aria-label="검토 항목">${s.items.map((x) => `<a class="chip" href="#case/${esc(s.baseDate)}/${esc(x.id)}" aria-pressed="${x.id === it.id}">${esc(x.lawName.replace(/^폐기물관리법/, '법').replace(/^법 /, ''))} ${esc(x.article)}</a>`).join('')}</div>` : '';
  view.innerHTML = `${back}
    <div class="page-head">
      <div class="case-top">${badge(verdictKind(it.verdictBadge), isDiscretion(it.verdictBadge) ? '재량' : '')}<span class="t3">예시 사례 · 기준일 ${esc(s.label)}</span></div>
      <h2>${esc(c.title || s.name)}</h2>
      <p class="lede">${esc(it.reviewLine || c.line || '')}</p>
      ${switcher}
    </div>
    ${s.items.length > 1 ? `<p class="t3">이 사례는 검토 항목이 ${s.items.length}개입니다. 위에서 항목을 고르세요.</p>` : ''}
    ${stepBlock(1, '무엇이 바뀌었나', `
      <p class="law-name"><strong>${esc(it.lawName)} ${esc(it.article)}</strong> ${tag(it.change)} <span class="t3">공포 ${esc(it.promulgated)} · 시행 ${esc(it.enforced)}</span></p>
      <p>${esc(it.summary)}</p>
      <div id="cmp-box">${skeleton(2)}</div>`)}
    ${stepBlock(2, '어느 조례가 영향받나', `<div id="impact-box">${skeleton(2)}</div>`)}
    ${stepBlock(3, '어떻게 고치나', `<div id="ai-box"></div>`, 'step3')}
    <div id="tech-box"></div>
    <p class="actions"><a class="btn" href="#board">현황판에서 진행 상황 기록하기</a>${it.alertMst ? `<a class="btn" href="#law/${esc(it.alertMst)}">최근 개정 화면에서 같은 개정 보기</a>` : ''}</p>`;
  drawCaseAI(s, it, key);
  try {
    const cmp = state.compare[key] || (state.compare[key] = await api(`/api/compare?item=${encodeURIComponent(it.id)}&scene=${encodeURIComponent(s.baseDate)}`));
    if (!here(`#case/${sceneId}`)) return;
    drawCaseCompare(s, it, cmp);
  } catch (e) { document.getElementById('cmp-box').innerHTML = `<div class="notice danger"><strong>조문을 불러오지 못했습니다.</strong>${esc(e.message)}</div>`; }
}

const segHtml = (segs) => (segs || []).map((x) => (x.t === 'same' ? esc(x.s) : `<mark class="${x.t}">${esc(x.s)}</mark>`)).join('');
const legend = '<p class="legend"><mark class="add">초록 밑줄</mark> 새로 생긴 내용 · <mark class="del">빨간 취소선</mark> 없어진 내용</p>';

function drawCaseCompare(s, it, c) {
  // ① 바뀐 곳 요약 + 전후 조문(접음)
  const sum = c.changeSummary ? `<ul class="plain bullets">${c.changeSummary.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>` : '';
  const box = (t, x) => `<div><p class="col-h">${t}</p><div class="law-text">${segHtml(x.segments)}</div></div>`;
  let compare = '';
  if (c.compare) compare = `${legend}${c.baseNote ? `<p class="t3">${esc(c.baseNote)}</p>` : ''}<div class="cols">${box('바뀌기 전', c.compare.before)}${box('바뀐 후', c.compare.after)}</div>`;
  else if (c.newArticle) compare = `<p class="t3">새로 생긴 조문입니다.</p><div class="law-text">${esc(c.newArticle.body)}</div>${c.moved ? `<p class="t3">이 조문이 들어오면서 종전 ${esc(c.moved.fromArticle)}는 ${esc(c.moved.toArticle)}로 옮겨졌습니다.</p>` : ''}`;
  document.getElementById('cmp-box').innerHTML = `${sum}<details class="more"><summary>개정 전후 조문 보기</summary>${compare}<p class="t3">${esc(c.dates?.note || '')}</p></details>`;
  // ② 영향 조례: 서버 인용 점검이 있으면 그 표, 없으면 사례에서 정한 검토 방향
  const rows = (c.citations || []).map((x) => `<tr><td><strong>${esc(x.article)}${x.paragraph ? ` ${esc(x.paragraph)}` : ''}</strong><br><span class="t3">「${esc(x.cited)}」를 가리킴</span></td><td>${badge(gradeKind(x))}</td><td>${esc(x.suggestion)}
      <details class="more slim"><summary>개정 전후 내용</summary><p class="kv"><b>${esc(x.before.label)}</b> ${esc(x.before.text)}</p><p class="kv"><b>${esc(x.after.label)}</b> ${esc(x.after.text)}</p>${x.moved ? `<p class="kv"><b>${esc(x.moved.label)}</b> ${esc(x.moved.text)} ${tag('같은 내용이 옮겨 간 곳')}</p>` : ''}</details></td></tr>`).join('');
  const ord = s.ordinance;
  document.getElementById('impact-box').innerHTML = `
    <p class="law-name"><strong>${esc(ord.label)}</strong></p>
    ${ord.note ? `<div class="notice warn"><strong>대조한 조례 판 확인 필요</strong>${esc(ord.note)}</div>` : ''}
    ${rows ? `<p class="t2 tight">조례가 가리키는 법령 조문을 개정 전후로 맞춰 보았습니다(서버가 규칙으로 비교, AI 아님).</p><div class="table-wrap"><table class="plain2"><thead><tr><th>조례 조문</th><th>판정</th><th>검토 방향</th></tr></thead><tbody>${rows}</tbody></table></div>`
      : `<div class="callout"><span class="q-k">검토할 곳</span>${esc(it.reviewLine || '')}</div>`}
    ${(s.pending || []).length && (it.pending || !s.items.some((x) => x.pending)) ? `<div class="notice warn"><strong>아직 확인되지 않은 것</strong>${s.pending.map(esc).join('<br>')}</div>` : ''}`;
}

function drawCaseAI(s, it, key) {
  const box = document.getElementById('ai-box');
  if (!box) return;
  const r = state.analysis[key];
  const again = `<button class="btn small" data-act="case-ai" data-scene="${esc(s.baseDate)}" data-item="${esc(it.id)}" data-refresh="1">다시 검토</button>`;
  if (state.loading.has(key)) box.innerHTML = waitHtml('법령과 조례 조문을 대조하고 개정 초안을 만듭니다.');
  else if (!r) box.innerHTML = `<p class="t2">AI가 법령과 성북구 조례를 대조해 고칠 조문과 개정 초안(신구조문대비표)을 만듭니다. 한 번 받은 답은 저장되어 다음부터 바로 나옵니다.</p>
      <button class="btn primary" data-act="case-ai" data-scene="${esc(s.baseDate)}" data-item="${esc(it.id)}">AI로 조문 대조 · 초안 만들기</button>`;
  else box.innerHTML = aiResultHtml(r, `case:${key}`, again);
  const tech = document.getElementById('tech-box');
  if (tech) tech.innerHTML = techHtml([r?.reason ? `<p class="kv"><b>예시 답을 보여 준 이유</b> ${esc(r.reason)}</p>` : '', r ? `<p class="kv"><b>검토 기준</b> ${esc(r.basis?.item || '')} ↔ ${esc(r.basis?.ordinance || '')}</p>` : '', attemptsHtml(r), sourcesHtml(r?.sources),
    `<p class="kv"><b>법제처 실시간 조회</b> <button class="btn small" data-act="live" data-kind="history" data-scene="${esc(s.baseDate)}">변경 이력</button> <button class="btn small" data-act="live" data-kind="ordin" data-scene="${esc(s.baseDate)}">조례 시행일</button></p><div id="live-out" class="t3"></div>`]);
}
async function runCaseAI(sceneId, itemId, refresh) {
  const key = `${sceneId}/${itemId}`;
  if (state.loading.has(key)) return;
  state.loading.add(key); if (refresh) delete state.analysis[key];
  const s = findCase(sceneId), it = s.items.find((x) => x.id === itemId);
  if (here(`#case/${sceneId}`)) drawCaseAI(s, it, key);
  try { state.analysis[key] = await post('/api/analyze', { item: itemId, scene: sceneId, refresh }); } catch (e) { state.analysis[key] = { error: e.message }; }
  state.loading.delete(key);
  if (here(`#case/${sceneId}`)) drawCaseAI(s, it, key);
}
async function runLive(btn) {
  const out = document.getElementById('live-out');
  out.innerHTML = '법제처에 조회하는 중…';
  try {
    const r = await api(`/api/live?kind=${btn.dataset.kind}&scene=${encodeURIComponent(btn.dataset.scene)}`, { signal: AbortSignal.timeout(30000) });
    out.innerHTML = `${r.source === 'live' ? tag('실시간') : tag('예시 값')} ${esc(r.label)}${r.reason ? ` · 실시간으로 가져오지 못한 이유: ${esc(r.reason)}` : ''}${(r.rows || []).map((row) => `<p class="kv">${Object.entries(row).map(([k, v]) => `<b>${esc(k)}</b> ${esc(v)}`).join(' · ')}</p>`).join('')}`;
  } catch (e) { out.textContent = `조회하지 못했습니다: ${e.message}`; }
}

/* ========== 검토 화면: 최근 개정(법제처 실시간) ========== */
// demoId: 시연 사례(같은 법령 판이라도 조례를 고치기 전 판으로 본다 → 따로 기억)
async function renderLaw(mst, name = '', demoId = '') {
  if (name) state.lawName[mst] = name;
  name = name || state.lawName[mst] || '';
  const key = demoId ? `${mst}@${demoId}` : mst;
  const where = demoId ? `#demo/${demoId}` : `#law/${mst}`;
  view.innerHTML = `${back}${skeleton(6)}`;
  let d;
  try { d = state.detail[key] || (state.detail[key] = await api(`/api/alert?mst=${encodeURIComponent(mst)}${name ? `&name=${encodeURIComponent(name)}` : ''}${demoId ? `&demo=${encodeURIComponent(demoId)}` : ''}`, { signal: AbortSignal.timeout(90000) })); } catch (e) { d = { error: e.message }; }
  if (!here(where)) return;
  if (d.error) { delete state.detail[key]; view.innerHTML = `${back}<div class="notice danger"><strong>불러오지 못했습니다.</strong>${esc(d.error)}</div>`; return; }
  d.key = key; d.where = where; d.demoId = demoId;
  const demo = d.demo;
  const l = recentLine(d);
  const changed = d.changed.length
    ? `${legend}${d.changed.map((c) => `<details class="more slim"><summary>${esc(c.article)}${c.title ? `(${esc(c.title)})` : ''} ${tag(c.kind)}${c.movedFrom ? ` ${tag(`${c.movedFrom}에서 옮겨 옴`)}` : ''}</summary>${c.diff ? `<div class="cols"><div><p class="col-h">바뀌기 전</p><div class="law-text">${segHtml(c.diff.before) || '(없음)'}</div></div><div><p class="col-h">바뀐 후</p><div class="law-text">${segHtml(c.diff.after)}</div></div></div>` : '<p class="t3">조문이 많아 비교는 법제처 원문에서 보세요.</p>'}</details>`).join('')}`
    : '<p class="t3">법제처가 이번 판에서 바뀐 것으로 표시한 조문이 없습니다(제목·부칙만 바뀐 개정일 수 있습니다).</p>';
  const impRow = (x) => `<tr><td><strong>${esc(short(x.ordinance.name))}</strong><br>${esc(x.at.article)}${x.at.title ? `(${esc(x.at.title)})` : ''}${x.at.paragraph ? ` ${esc(x.at.paragraph)}` : ''}<br><span class="t3">「${esc(x.cited)}」를 가리킴</span></td><td>${badge(gradeKind(x))}</td><td>${esc(x.suggestion)}
      <details class="more slim"><summary>조례 문장과 개정 전후</summary><p class="kv"><b>조례</b> ${esc(x.snippet)} · <a href="${esc(x.ordinance.link)}" target="_blank" rel="noopener">조례 원문</a></p>${x.before ? `<p class="kv"><b>${esc(x.before.label)}</b> ${esc(x.before.text)}</p>` : ''}${x.after ? `<p class="kv"><b>${esc(x.after.label)}</b> ${esc(x.after.text)}</p>` : ''}${x.moved ? `<p class="kv"><b>${esc(x.moved.label)}</b> ${esc(x.moved.text)}</p>` : ''}</details></td></tr>`;
  // 화면이 길어지지 않게: 중요한 것부터 5곳만 보이고 나머지는 접는다(서버가 중요도 순으로 보낸다)
  const SHOW = 5;
  const tableOf = (list) => `<div class="table-wrap"><table class="plain2"><thead><tr><th>성북구 조례</th><th>판정</th><th>검토 방향</th></tr></thead><tbody>${list.map(impRow).join('')}</tbody></table></div>`;
  const rows = d.impacts.length ? tableOf(d.impacts.slice(0, SHOW)) + (d.impacts.length > SHOW ? `<details class="more"><summary>나머지 ${d.impacts.length - SHOW}곳 더 보기</summary>${tableOf(d.impacts.slice(SHOW))}</details>` : '') : '';
  const deleg = d.delegations.length ? `<div class="callout"><span class="q-k">법령이 조례에 맡긴 조문이 바뀌었습니다</span>조례가 직접 가리키지 않아도 새로 정할 사항이 생겼을 수 있습니다.${(() => { const li = (x) => `<li>${x.grade ? `${badge(x.grade)} ` : ''}<b class="nobr">${esc(x.article)}${x.title ? `(${esc(x.title)})` : ''}</b><span class="deleg-s">${esc(x.sentence)}</span></li>`; return `<ul class="plain">${d.delegations.slice(0, 3).map(li).join('')}</ul>${d.delegations.length > 3 ? `<details class="more slim"><summary>${d.delegations.length - 3}개 더 보기</summary><ul class="plain">${d.delegations.slice(3).map(li).join('')}</ul></details>` : ''}`; })()}</div>` : '';
  // 법제처 개정 이유: 「◇ 개정이유 … 것임. ◇ 주요내용 …」 → 개정이유 첫 문장만(길면 줄임). 전문은 맨 아래 기술 정보에.
  // 「개정이유 및 주요내용」「제정이유」「제·개정이유」 모두 한 덩어리 제목으로 보고 뗀다.
  const why = String(d.reason || '').replace(/^\[[^\]]*\]\s*/, '').split(/◇\s*주요\s*내용/)[0].replace(/◇?\s*(?:제정|개정|제\s*[·ㆍ]\s*개정|제정\s*[·ㆍ]\s*개정)\s*이유\s*(?:및\s*주요\s*내용\s*)?/, '').replace(/\s*<\s*법제처\s*제공\s*>/g, '').replace(/\s+/g, ' ').trim();
  const first = (why.match(/^.*?(?:다|임|함|음)\.(?=\s|$)/) || [why])[0];
  // 첫 문장은 이음말마다 줄을 바꿔 끝까지 보여 준다. 아주 길 때만(600자 넘게) 구절 끝에서 줄이고 「전체 보기」로 펼친다.
  const reason = clip(first, 600);
  const reasonMore = reason !== why ? `<details class="more slim"><summary>개정 이유 전체 보기</summary><p>${esc(why)}</p></details>` : '';
  view.innerHTML = `${back}
    <div class="page-head">
      <div class="case-top">${badge(l.kind)}${d.upcoming ? tag('시행 예정') : ''}<span class="t3">${demo ? `시연 사례 · ${esc(demo.state)}` : '최근 법령 개정 · 법제처 실시간'}</span></div>
      <h2>${esc(d.name)} <span class="h-sub">${esc(d.kind)} 제${esc(String(d.promulgationNo).replace(/^0+/, ''))}호</span></h2>
      <p class="lede">${esc(demo ? demo.line : l.text)}</p>
    </div>
    ${demo ? `<div class="notice"><strong>시연 사례입니다</strong>법제처의 실제 법령 판과 성북구 조례(${esc(demo.state)})로, 최근 개정 알림과 똑같은 방식으로 검토합니다. 결과는 아래 ①~③에서 보고, 조례의 현재 상태는 맨 아래에 있습니다.</div>` : ''}
    ${stepBlock(1, '무엇이 바뀌었나', `
      <p class="law-name">${tag(d.changeType)} <span class="t3">공포 ${esc(d.promulgated)} · 시행 ${esc(d.enforced)} · 바뀐 조문 ${d.changed.length}개</span></p>
      ${reason ? `<p class="reason"><span class="q-k">개정 이유</span>${esc(reason)}</p>${reasonMore}` : ''}
      <details class="more"><summary>바뀐 조문 ${d.changed.length}개 보기</summary>${changed}</details>`)}
    ${stepBlock(2, '어느 조례가 영향받나', `
      ${rows ? `<p class="t2 tight">조례가 가리키는 법령 조문이 이번에 바뀌었는지 맞춰 보았습니다(서버가 규칙으로 비교, AI 아님).</p>${rows}` : '<p class="t2">이번에 바뀐 조문을 직접 가리키는 성북구 조례 조문은 없습니다.</p>'}
      ${deleg}`)}
    ${stepBlock(3, '어떻게 고치나', '<div id="ai-box"></div>', 'step3')}
    ${demo ? `<div class="callout"><span class="q-k">현재 상태</span>${esc(demo.actual)} <a href="${esc(demo.actualLink)}" target="_blank" rel="noopener">조례 원문</a></div>` : ''}
    ${techHtml([`<p class="kv"><b>법제처 원문</b> <a href="${esc(d.link)}" target="_blank" rel="noopener">이번 판</a> · <a href="${esc(d.prevLink)}" target="_blank" rel="noopener">앞 판(${esc(d.prevLabel)})</a></p>`,
      d.reason ? `<details class="more slim"><summary>개정 이유 전문</summary><p class="pre">${esc(d.reason)}</p></details>` : '',
      d.related.length ? `<p class="kv"><b>이 법령을 인용하는 성북구 조례</b> ${d.related.map((r) => `<a href="${esc(r.link)}" target="_blank" rel="noopener">${esc(short(r.name))}</a>`).join(', ')}</p>` : '',
      d.index.pending ? `<p class="kv">색인 뒤에 바뀐 성북구 조례 ${d.index.pending}개는 아직 다시 확인하지 못했습니다.</p>` : '',
      '<div id="ai-tech"></div>'])}`;
  drawLawAI(d);
}
function drawLawAI(d) {
  const box = document.getElementById('ai-box');
  if (!box) return;
  const targets = d.targets || [];
  if (!targets.length) { box.innerHTML = '<p class="t2">성북구 조례에 영향이 없어 고칠 초안을 만들지 않습니다.</p>'; return; }
  const pick = state.pick[d.key] || targets[0].mst;
  const key = `${d.key}|${pick}`;
  const r = state.review[key];
  const tag = (t) => (STATUS[t.grade] ? ` · ${STATUS[t.grade][0]}` : '');
  const chooser = targets.length > 1 ? `<div class="chips" role="group" aria-label="조례 고르기">${targets.map((t) => `<button class="chip" data-act="pick-ord" data-mst="${esc(d.key)}" data-ord="${esc(t.mst)}" aria-pressed="${t.mst === pick}">${esc(short(t.name))}${esc(tag(t))}</button>`).join('')}</div>` : `<p class="law-name"><strong>${esc(short(targets[0].name))}</strong></p>`;
  const light = ['minor', 'none'].includes((targets.find((t) => t.mst === pick) || {}).grade);
  const again = `<button class="btn small" data-act="law-ai" data-mst="${esc(d.mst)}" data-demo="${esc(d.demoId || '')}" data-ord="${esc(pick)}" data-refresh="1">다시 검토</button>`;
  let body;
  if (state.reviewing.has(key)) body = waitHtml('법제처에서 개정 전후 조문과 현행 조례를 받아 대조하고 개정 초안을 만듭니다.');
  else if (!r && light) body = `<p class="t2"><b>초안이 필요 없어 보입니다.</b> 이 조례가 인용한 조문은 문구만 바뀌었거나 그대로여서, 조례를 고칠 일은 없을 것으로 판정했습니다.</p><button class="btn small" data-act="law-ai" data-mst="${esc(d.mst)}" data-demo="${esc(d.demoId || '')}" data-ord="${esc(pick)}">그래도 AI로 확인하기</button>`;
  else if (!r) body = `<p class="t2">조례를 고르고 버튼을 누르면 AI가 고칠 조문과 개정 초안(신구조문대비표)을 만듭니다. 서버의 판정 결과를 함께 넘기고, AI 초안은 서버가 다시 검사합니다.</p><button class="btn primary" data-act="law-ai" data-mst="${esc(d.mst)}" data-demo="${esc(d.demoId || '')}" data-ord="${esc(pick)}">AI로 조문 대조 · 초안 만들기</button>`;
  else body = aiResultHtml(r, `law:${key}`, again);
  // 현황판: 시연 사례는 늘 들어 있고, 그 밖의 개정 × 조례는 담기 버튼으로 추가한다
  const bid = d.demoId ? `demo:${d.demoId}` : `${d.mst}|${pick}`;
  const boardBtn = onBoard(bid) ? `<a class="btn small" href="#board">현황판에서 진행 상황 보기</a> ${progChip(entry(loadBoard(), bid).status)}` : `<button class="btn small" data-act="board-add" data-key="${esc(d.key)}" data-ord="${esc(pick)}" data-id="${esc(bid)}">현황판에 담기</button>`;
  box.innerHTML = `${targets.length > 1 ? '<p class="t2 tight">검토할 조례를 고르세요.</p>' : ''}${chooser}${body}<p class="actions">${boardBtn}</p>`;
  const tech = document.getElementById('ai-tech');
  if (tech) tech.innerHTML = r ? `${attemptsHtml(r)}${sourcesHtml(r.sources, 'AI에게 넘긴 조문')}` : '';
}
async function runLawAI(mst, ord, refresh, demoId = '') {
  const dk = demoId ? `${mst}@${demoId}` : mst;
  const key = `${dk}|${ord}`;
  if (state.reviewing.has(key)) return;
  state.reviewing.add(key); if (refresh) delete state.review[key];
  const redraw = () => { const d = state.detail[dk]; if (d && here(d.where || `#law/${mst}`)) drawLawAI(d); };
  redraw();
  try { state.review[key] = await post('/api/alert-review', { mst, ordinance: ord, refresh, name: state.lawName[mst] || state.detail[dk]?.name || '', ...(demoId ? { demo: demoId } : {}) }); } catch (e) { state.review[key] = { error: e.message }; }
  state.reviewing.delete(key);
  redraw();
}

/* ========== 현황판 ========== */
const STORE = 'seongbuk-board-v2';
const STATUSES = ['확인 전', '검토 중', '부서 협의 중', '개정안 작성 중', '검토 완료'];
const FIELD_LABEL = { status: '진행 상태', owner: '담당자', due: '기한', dept: '협의 부서', memo: '메모' };
const blank = () => ({ status: STATUSES[0], owner: '', due: '', dept: '', memo: '', history: [] });
const loadBoard = () => { try { return JSON.parse(localStorage.getItem(STORE)) || {}; } catch { return {}; } };
const saveBoard = (b) => { try { localStorage.setItem(STORE, JSON.stringify(b)); } catch { toast('이 브라우저에 저장하지 못했습니다.', 'danger'); } };
const entry = (board, id) => ({ ...blank(), ...(board[id] || {}) });
const fmtNow = () => new Date().toLocaleString('ko-KR', { hour12: false });
// 현황판 항목: 시연 사례(늘 있음) + 최근 개정 화면에서 「현황판에 담기」로 담은 것(이 브라우저에 저장)
const ITEMS = 'seongbuk-board-items';
const loadItems = () => { try { return JSON.parse(localStorage.getItem(ITEMS)) || []; } catch { return []; } };
const saveItems = (list) => { try { localStorage.setItem(ITEMS, JSON.stringify(list)); } catch { toast('이 브라우저에 저장하지 못했습니다.', 'danger'); } };
const demoItem = (d) => ({ id: `demo:${d.id}`, href: `#demo/${d.id}`, lawName: d.lawName, ordinance: d.ord, grade: d.grade, title: d.title, demo: true });
const boardItems = () => [...(state.demos || []).map(demoItem), ...loadItems()];
const onBoard = (id) => boardItems().some((i) => i.id === id);
// 진행 상태 표시: 카드 제목 옆 칩과 현황판 맨 위 요약. 진행 상태를 바꾸면 바로 다시 그린다.
const progKind = (st) => ({ '확인 전': 'p0', '검토 중': 'p1', '부서 협의 중': 'p1', '개정안 작성 중': 'p2', '검토 완료': 'p3' }[st] || 'p0');
const progChip = (st) => `<span class="prog ${progKind(st)}">${esc(st)}</span>`;
function progSummary() {
  const board = loadBoard(); const n = Object.fromEntries(STATUSES.map((x) => [x, 0]));
  for (const i of boardItems()) n[entry(board, i.id).status]++;
  return `<div class="prog-sum" id="prog-sum" aria-live="polite">${STATUSES.map((x) => `<span>${progChip(x)} <b>${n[x]}</b></span>`).join('')}</div>`;
}
const histHtml = (b) => (b.history.length ? b.history.slice().reverse().map((h) => `<li>${esc(h.at)} · ${esc(h.text)}</li>`).join('') : '<li class="muted">아직 변경 이력이 없습니다.</li>');

async function renderBoard() {
  view.innerHTML = `<h2>현황판</h2>${skeleton(4)}`;
  try { await loadDemos(); } catch (e) { view.innerHTML = `<h2>현황판</h2><div class="notice danger"><strong>불러오지 못했습니다.</strong>${esc(e.message)}</div>`; return; }
  const board = loadBoard();
  const f = (id, name, label, input) => `<div class="field"><label for="${name}-${id}">${label}</label>${input}</div>`;
  const inp = (id, b, name, type = 'text', ph = '') => `<input id="${name}-${id}" type="${type}" value="${esc(b[name])}" placeholder="${ph}" data-board="${esc(id)}" data-field="${name}">`;
  view.innerHTML = `
    <h2>현황판</h2>
    <p class="lede">검토 항목마다 진행 상태 · 담당자 · 기한을 적어 둡니다.</p>
    ${progSummary()}
    <p class="t2">시연 사례 3건은 늘 들어 있습니다. 다른 개정은 검토 화면 ③ 아래 「현황판에 담기」를 누르면 여기에 추가됩니다.</p>
    <div class="notice warn"><strong>이 브라우저에만 저장됩니다</strong>다른 담당자와 나누려면 「파일로 내보내기」로 전달하고, 받는 쪽은 「파일 불러오기」를 쓰세요.</div>
    ${boardItems().map((i) => { const b = entry(board, i.id); const id = esc(i.id); return `<div class="card board-card">
      <div class="item-head"><h3><a href="${esc(i.href)}">${esc(i.lawName)}</a></h3><span class="row-chips">${badge(i.grade || 'review')}<span id="prog-${id}">${progChip(b.status)}</span></span></div>
      <p class="t3">${i.demo ? `${tag('시연 사례')} ` : ''}${esc(i.title || '')}${i.title ? ' · ' : ''}${esc(short(i.ordinance))}${i.addedAt ? ` · ${esc((String(i.addedAt).match(/^\d{4}\. \d{1,2}\. \d{1,2}\./) || [i.addedAt])[0])} 담음` : ''}</p>
      <div class="grid-form">
        ${f(id, 'status', '진행 상태', `<select id="status-${id}" data-board="${id}" data-field="status">${STATUSES.map((s) => `<option${s === b.status ? ' selected' : ''}>${s}</option>`).join('')}</select>`)}
        ${f(id, 'owner', '담당자', inp(i.id, b, 'owner', 'text', '이름 또는 부서'))}
        ${f(id, 'due', '기한', inp(i.id, b, 'due', 'date'))}
        ${f(id, 'dept', '협의 부서', inp(i.id, b, 'dept', 'text', '예: 세무1과'))}
      </div>
      ${f(id, 'memo', '메모', `<textarea id="memo-${id}" data-board="${id}" data-field="memo" placeholder="협의 내용, 확인할 사항">${esc(b.memo)}</textarea>`)}
      <details class="more slim"><summary>변경 이력 (<span id="hc-${id}">${b.history.length}</span>건)</summary><ul class="plain" id="hist-${id}">${histHtml(b)}</ul></details>
      ${i.demo ? '' : `<p class="actions tight"><button class="btn small" data-act="unboard" data-id="${id}">현황판에서 빼기</button></p>`}
    </div>`; }).join('')}
    <div class="actions">
      <button class="btn" data-act="csv">표(CSV)로 내보내기</button>
      <button class="btn" data-act="export">파일로 내보내기</button>
      <label class="btn file-btn">파일 불러오기<input type="file" id="import-file" accept="application/json,.json" hidden></label>
    </div>`;
}
function exportBoard() {
  const blob = new Blob([JSON.stringify({ version: 3, savedAt: fmtNow(), board: loadBoard(), items: loadItems() }, null, 2)], { type: 'application/json' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = '현황판_내보내기.json';
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function exportCsv() {
  const board = loadBoard();
  const q = (s) => `"${String(s ?? '').replace(/"/g, '""')}"`;
  const rows = [['법령', '연결 조례', '중요도', '내용', '진행 상태', '담당자', '기한', '협의 부서', '메모'],
    ...boardItems().map((i) => { const b = entry(board, i.id); return [i.lawName, i.ordinance, STATUS[i.grade]?.[0] || '', i.title || '', b.status, b.owner, b.due, b.dept, b.memo]; })];
  const blob = new Blob(['﻿' + rows.map((r) => r.map(q).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = '현황판.csv';
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ========== 사용 방법 ========== */
function renderHelp() {
  view.innerHTML = `
    <h2>사용 방법</h2>
    <p class="lede">법령이 바뀌면, 고쳐야 할 수 있는 성북구 조례 조문과 개정 초안을 알려 줍니다.</p>
    <ol class="how">
      <li><span class="step-n" aria-hidden="true">1</span><div><b>검토 목록에서 개정을 고릅니다.</b><br>처음이면 「시연 사례」, 실제로 쓸 때는 「최근 법령 개정」(법제처에서 바로 확인)을 고릅니다.</div></li>
      <li><span class="step-n" aria-hidden="true">2</span><div><b>검토 화면을 위에서 아래로 읽습니다.</b><br>① 무엇이 바뀌었나 → ② 어느 조례 조문이 영향받나 → ③ 어떻게 고치나</div></li>
      <li><span class="step-n" aria-hidden="true">3</span><div><b>「AI로 조문 대조 · 초안 만들기」를 누릅니다.</b><br>30~60초 뒤 고칠 조문과 개정 초안이 나옵니다. 신구조문대비표를 복사해 한글 문서에 붙여 넣거나 Word로 내려받습니다.</div></li>
      <li><span class="step-n" aria-hidden="true">4</span><div><b>「현황판에 담기」를 누르고 현황판에 진행 상황을 적습니다.</b><br>진행 상태 · 담당자 · 기한 · 메모</div></li>
    </ol>
    <h3 class="sec-h">중요도 표시</h3>
    <ul class="plain legend-list">
      <li>${badge('must')} 조례가 가리키는 법령 조문·항이 다른 번호로 옮겨지거나 삭제되어 인용이 틀어졌습니다. 고쳐야 할 가능성이 큽니다.</li>
      <li>${badge('review')} 인용한 조문 내용이나 금액·기간 기준이 바뀌었거나, 법령이 조례에 맡긴 조문이 생기거나 바뀌었습니다. 해석해서 고칠지 정합니다. AI 답에 「재량」이 함께 붙으면, 법이 「할 수 있다」로 정해 고칠지를 구가 판단하는 경우입니다.</li>
      <li>${badge('minor')} 인용한 조문의 표현만 조금 바뀌었습니다(용어·부처 이름 등).</li>
      <li>${badge('none')} 바뀐 조문을 가리키는 성북구 조례가 없거나, 조례가 이미 맞습니다.</li>
    </ul>
    <p class="t2">AI 개정 초안은 「개정 필요」·「개정 검토」인 조례에서 만듭니다. 「단순 변경」·「영향 없음」은 초안이 필요 없다고 안내하고, 필요하면 「그래도 AI로 확인하기」로 확인할 수 있습니다.</p>
    <div class="notice warn"><strong>꼭 알아 둘 점</strong>AI 판단은 참고 의견입니다. 고칠지와 문안은 담당자가 법령과 조례 원문으로 확인해 결정합니다. 화면마다 맨 아래 「근거와 기술 정보」에 원문 링크와 AI 기록이 있습니다.</div>
    <p class="actions"><a class="btn primary" href="#/">검토 목록으로</a></p>`;
}

/* ========== 길 찾기 ========== */
async function route() {
  const h = location.hash || '#/';
  // 예전 주소(#s1~#s5, #inbox, #inbox/판번호)도 새 화면으로 보낸다
  const old = h.match(/^#inbox\/(\d+)/);
  if (old) { location.replace(`#law/${old[1]}`); return; }
  if (/^#(s[1-4]|inbox)$/.test(h)) { location.replace('#/'); return; }
  if (h === '#s5') { location.replace('#board'); return; }
  const nav = h.startsWith('#board') ? 'board' : h.startsWith('#help') ? 'help' : 'home';
  document.querySelectorAll('[data-nav]').forEach((a) => (a.dataset.nav === nav ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  let m;
  if ((m = h.match(/^#case\/([^/]+)(?:\/(.+))?/))) await renderCase(decodeURIComponent(m[1]), m[2] && decodeURIComponent(m[2]));
  else if ((m = h.match(/^#law\/(\d+)(?:\/(.+))?/))) await renderLaw(m[1], m[2] ? decodeURIComponent(m[2]) : '');
  else if ((m = h.match(/^#demo\/([\w-]+)/))) {
    try { const d = (await loadDemos()).find((x) => x.id === m[1]); if (d) await renderLaw(d.lawMst, d.lawName, d.id); else location.replace('#/'); } catch (e) { view.innerHTML = `${back}<div class="notice danger"><strong>불러오지 못했습니다.</strong>${esc(e.message)}</div>`; }
  }
  else if (h.startsWith('#board')) await renderBoard();
  else if (h.startsWith('#help')) renderHelp();
  else await renderHome();
}
let lastHash = '';
window.addEventListener('hashchange', () => {
  // 같은 사례 안에서 항목만 바꾸면 화면 위치를 유지하지 않고 맨 위로
  if (location.hash !== lastHash) window.scrollTo(0, 0);
  lastHash = location.hash;
  route();
});

/* ---------- 누르기 ---------- */
document.addEventListener('click', async (e) => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const act = b.dataset.act;
  if (act === 'grade') { state.home.grade = b.dataset.v; state.home.page = 0; drawRecent(); }
  if (act === 'page') { state.home.page = Number(b.dataset.v); drawRecent(); document.getElementById('recent-list')?.scrollIntoView({ block: 'start' }); }
  if (act === 'case-ai') runCaseAI(b.dataset.scene, b.dataset.item, !!b.dataset.refresh);
  if (act === 'law-ai') runLawAI(b.dataset.mst, b.dataset.ord, !!b.dataset.refresh, b.dataset.demo || '');
  if (act === 'pick-ord') { state.pick[b.dataset.mst] = b.dataset.ord; drawLawAI(state.detail[b.dataset.mst]); }
  if (act === 'live') runLive(b);
  if (act === 'copy-table' || act === 'word') {
    const [kind, ...rest] = b.dataset.key.split(':'); const k = rest.join(':');
    const r = kind === 'case' ? state.analysis[k] : state.review[k];
    const d = r?.result?.drafts?.[Number(b.dataset.n)];
    if (!d) return;
    if (act === 'word') download(`조례개정초안_${String(d.title).split('.')[0]}.doc`, draftHtml(r, d));
    else { const { html, text } = compareTable(d); const ok = await copyRich(html, text); toast(ok ? '복사했습니다. 한글 문서에 붙여 넣으세요' : '복사하지 못했습니다. 브라우저의 클립보드 권한을 확인하세요.', ok ? 'ok' : 'danger'); }
  }
  if (act === 'csv') exportCsv();
  if (act === 'board-add') {
    const d = state.detail[b.dataset.key]; const t = (d?.targets || []).find((x) => x.mst === b.dataset.ord);
    if (d && t && !onBoard(b.dataset.id)) {
      saveItems([...loadItems(), { id: b.dataset.id, href: d.where || `#law/${d.mst}`, lawName: `${d.name} ${d.kind} 제${String(d.promulgationNo).replace(/^0+/, '')}호`, ordinance: t.name, grade: t.grade, title: `시행 ${d.enforced}`, addedAt: fmtNow() }]);
      toast('현황판에 담았습니다.'); drawLawAI(d);
    }
  }
  if (act === 'unboard') { saveItems(loadItems().filter((i) => i.id !== b.dataset.id)); renderBoard(); toast('현황판에서 뺐습니다.'); }
  if (act === 'export') exportBoard();
});
document.addEventListener('input', (e) => {
  if (e.target.id === 'h-q') { state.home.q = e.target.value; state.home.page = 0; drawRecent(); }
});
document.addEventListener('change', async (e) => {
  const t = e.target;
  if (t.id === 'h-days') { state.home.days = Number(t.value); state.home.page = 0; loadRecent(); return; }
  if (t.id === 'import-file') {
    try {
      const j = JSON.parse(await t.files[0].text());
      if (!j.board || typeof j.board !== 'object') throw new Error('형식이 맞지 않습니다');
      saveBoard(j.board); if (Array.isArray(j.items)) saveItems(j.items); renderBoard(); toast('불러왔습니다.');
    } catch (err) { toast(`불러오지 못했습니다: ${err.message}`, 'danger'); }
    return;
  }
  const bt = t.closest('[data-board]');
  if (!bt) return;
  const id = bt.dataset.board, field = bt.dataset.field;
  const board = loadBoard(); const cur = entry(board, id);
  if (cur[field] === bt.value) return;
  const show = (v) => (v === '' ? '(비어 있음)' : clip(v, 40));
  cur.history = [...cur.history, { at: fmtNow(), text: `${FIELD_LABEL[field]}: ${show(cur[field])} → ${show(bt.value)}` }];
  cur[field] = bt.value;
  board[id] = cur; saveBoard(board);
  const hist = document.getElementById(`hist-${id}`); if (hist) hist.innerHTML = histHtml(cur);
  const hc = document.getElementById(`hc-${id}`); if (hc) hc.textContent = cur.history.length;
  if (field === 'status') {
    const pc = document.getElementById(`prog-${id}`); if (pc) pc.innerHTML = progChip(cur.status);
    const ps = document.getElementById('prog-sum'); if (ps) ps.outerHTML = progSummary();
    toast(`진행 상태: ${cur.status}`);
  }
});

// 화면에 보이는 글에서 「…」 바로 뒤 조사(를·로·은 등)가 다음 줄 맨 앞에 홀로 남지 않게 붙여 둔다(보이지 않는 글자 U+2060).
// 복사·Word 내려받기 글은 화면이 아니라 원래 문자열로 만들므로 영향이 없다.
const GLUE = /([」』)\]”])(?=[가-힣])/g;
const NEST = /「(「[^「」]+」[^「」]*)」/g;
function glue(root) {
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    // AI 글의 「「산림보호법」 제45조의9」처럼 겹친 낫표는 개정문 관례대로 “「산림보호법」 제45조의9”로 보여 준다
    if (NEST.test(n.data)) { NEST.lastIndex = 0; n.data = n.data.replace(NEST, '“$1”'); }
    if (GLUE.test(n.data)) { GLUE.lastIndex = 0; n.data = n.data.replace(GLUE, '$1\u2060'); }
  }
}
// 긴 설명 글 줄바꿈: 「…하고,」「…하며,」「…하는 한편,」 같은 이음말 뒤, 문장이 끝난 뒤, 「단점:」 앞에서 새 줄을 시작한다(글자는 그대로).
// 덩어리 안에서는 화면 너비에 맞춰 어절 단위로 넘긴다. 앞 덩어리가 25자 미만이거나 뒤가 12자 미만이면 나누지 않는다.
// 조문 원문·신구조문대비표·입력칸·버튼·제목은 건드리지 않는다.
const CLAUSE = /(?<=[가-힣](?:고|며|편)),[ \t]+|(?<=[가-힣]\.)[ \t]+(?=[^\s\d])|[ \t]+(?=단점\s*:)/g; // 이음말 뒤 · 문장 끝(「…습니다.」) 뒤 · 「단점:」 앞
const NO_BREAK = '.cl,summary,h1,h2,h3,h4,button,label,select,textarea,input,.law-text,.pre,.cmp,.chip,.status,.prog,.tag,.badge,a,code,pre,.diff';
function breakClauses(root) {
  const base = root.nodeType === 1 ? root : root.parentNode;
  if (!base || base.closest?.(NO_BREAK)) return;
  const w = document.createTreeWalker(base, NodeFilter.SHOW_TEXT);
  const nodes = [];
  for (let n = w.nextNode(); n; n = w.nextNode()) if (n.data.length >= 60 && CLAUSE.test(n.data)) { CLAUSE.lastIndex = 0; nodes.push(n); }
  for (const n of nodes) {
    if (n.parentElement?.closest(NO_BREAK)) continue;
    const t = n.data; const cuts = []; let last = 0;
    for (const m of t.matchAll(CLAUSE)) {
      const at = m.index + (m[0].startsWith(',') ? 1 : 0); // 쉼표는 앞줄 끝에 남긴다
      if (at - last >= 25 && t.length - (m.index + m[0].length) >= 12) { cuts.push([at, m.index + m[0].length]); last = m.index + m[0].length; }
    }
    if (!cuts.length) continue;
    // 덩어리마다 블록으로 감싸서, 덩어리 안에서 줄 길이를 고르게(마지막 줄에 「있도록 하고,」만 남지 않게) 한다
    const frag = document.createDocumentFragment(); let pos = 0;
    const prev = n.previousSibling;
    const lead = prev && (prev.nodeType === 3 ? prev.data.trim() : prev.nodeType === 1 && /^inline/.test(getComputedStyle(prev).display));
    const chunk = (x) => { const sp = document.createElement('span'); sp.className = !frag.childNodes.length && lead ? 'cl lead' : 'cl'; sp.textContent = x; frag.append(sp); };
    for (const [a, b] of cuts) { chunk(t.slice(pos, a)); pos = b; }
    chunk(t.slice(pos));
    n.replaceWith(frag);
  }
}
new MutationObserver((list) => { for (const m of list) m.addedNodes.forEach((n) => { const r = n.nodeType === 1 ? n : n.parentNode; if (!r) return; glue(r); breakClauses(r); }); })
  .observe(view, { childList: true, subtree: true });

lastHash = location.hash;
route();
