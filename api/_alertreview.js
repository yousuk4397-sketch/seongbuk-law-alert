// 알림함의 개정 → 성북구 조례 AI 검토: 사례를 미리 만들어 두지 않아도, 법제처에서 개정 전후 조문과 현행 조례를 바로 받아
// 사례 화면과 같은 지시문·서버 검사로 조문 대조와 개정 초안을 만든다.
import fs from 'node:fs';
import path from 'node:path';
import { askAI } from './_ai.js';
import { SYSTEM, VERDICTS, shapeProblem, cleanDrafts } from './_review.js';
import { checkDraft, CHECK_LABELS } from './_draftcheck.js';
import { alertDetail } from './_alerts.js';
import { currentIndex, indexOne } from './_ordindex.js';
import { GRADE_RANK } from './_citecheck.js';
import { DEMOS } from './_demos.js';

const GRADE_LABEL = { must: '개정 필요', review: '개정 검토', minor: '단순 변경', none: '영향 없음' };
import { getLaw, getOrdinance, dotDate, lawLink, ordinLink } from './_lawapi.js';
import { loadAnswer, saveAnswer, storageKind } from './_store.js';

// 알림 검토는 법제처 조회 시간이 더 들어, AI 시간 합계를 75초로 둔다(vercel.json maxDuration 90초)
const SLOTS = { Claude: 50000, Groq: 15000, Gemini: 10000 };
// 시연 사례는 한 조례에 고칠 곳이 여러 곳이라 Claude 답이 길다 → Claude 에 시간을 더 준다(Groq·Gemini 는 보통 5초 안에 답한다)
const DEMO_SLOTS = { Claude: 70000, Groq: 7000, Gemini: 7000 };
const MAX_LAW_ARTS = 5; // AI에게 넘길 법령 조문 수(많으면 시간 안에 답하지 못한다)
const MAX_ORD_ARTS = 6;
const CUT = 1800;
const BUDGET = 4500; // [검색된 조문] 글자 수 합계 상한(넘으면 조문마다 줄인다. Groq 무료 한도·Claude 시간 안에 들도록)

export const WRITING_RULES = [
  '[조례 조문 목록]에 있는 번호는 이미 쓰인 번호입니다. 이 번호로 조문을 신설하지 않습니다. 신설하면 목록에 없는 번호를 씁니다.',
  '[인용 항 점검 결과]는 서버가 개정 전후 조문을 비교한 결과입니다. 이 결과와 다르게 쓰지 않습니다. 금액·기간 기준이 바뀌었으면 개정 후 숫자를 정확히 씁니다.',
  '이번 개정과 관련 없는 조례 조문은 고치지 않습니다. 조례가 이미 개정 후 법령에 맞으면 verdict 를 「개정 불필요 가능성」으로 씁니다.',
  '법이 「조례로 정하는 바에 따라 … 할 수 있다」처럼 재량으로 정한 사항은 「반드시」, 「개정해야 한다」, 「반영 필요」처럼 단정하지 않고 「반영 검토」, 「확인 필요」로 씁니다.',
  '조례가 세부 사항을 하위 규정에 맡길 때는 「규칙으로 정한다」로 씁니다. 「대통령령」, 「시행령」, 「시행규칙」으로 정한다고 쓰지 않습니다. 조례 문안 안에 「조례로 정하는 바에 따라」를 쓰지 않습니다.',
  '답은 짧게 씁니다. comparisons 에는 고칠 조문만 4개까지 넣고, 초안의 신구조문대비표와 개정 문안에는 바뀌는 항 · 호만 씁니다. 바뀌지 않는 부분은 「(생략)」으로 줄입니다.',
  '초안은 서로 다른 접근으로 2안을 씁니다. 개정 위치는 「제○조 중 「…」을 「…」으로 한다.」처럼 분명히 씁니다.',
];

const norm = (t) => String(t || '').replace(/\s+/g, '');
const sq = norm;
const head = (no, title) => `${no}${title ? `(${title})` : ''}`;

// 이 개정에서 이 조례가 볼 법령 조문: 조례가 인용한 바뀐 조문 → 조례에 맡긴 바뀐 조문 → 그 밖의 바뀐 조문 순
// 근거가 많으면 AI가 시간 안에 답하지 못하거나 요청이 너무 커진다 → 이 조례가 실제로 인용하는 조문만 넘긴다
function pickLawArticles(detail, impacts, entry) {
  const want = [];
  const add = (no) => { if (no && !want.includes(no)) want.push(no); };
  for (const x of [...impacts].sort((a, b) => GRADE_RANK[a.grade] - GRADE_RANK[b.grade])) add(String(x.cited).match(/제\d+조(?:의\d+)?/)?.[0]);
  const changed = new Set(detail.changed.map((c) => c.article));
  const citedHere = new Set(entry.cites.filter((c) => sq(c.law) === sq(detail.name)).map((c) => c.article));
  for (const no of citedHere) if (changed.has(no)) add(no); // 이 조례가 인용한 조문 중 바뀐 것
  if (!want.length) for (const d of detail.delegations.slice(0, 3)) add(d.article); // 인용이 없으면 조례에 맡긴 바뀐 조문
  if (!want.length) for (const c of detail.changed.slice(0, 3)) add(c.article);
  return want.slice(0, MAX_LAW_ARTS);
}

// AI에게 넘길 근거(개정 전후 법령 조문·조례 조문·서버 판정)를 모은다. 초안 만들기와 교차 검토가 같은 근거를 쓴다.
// wide: 교차 검토용. 초안이 다룬 조례 조문만 넘기는 대신 법령 조문은 길게 넘긴다(검토 AI가 잘린 원문을 보고 「근거 없음」이라 하지 않게).
//       { ordArts: [초안에 나온 조문 번호] }
export async function prepareReview(mst, ordMst, { name = '', demo = null, wide = null } = {}) {
  const detail = await alertDetail(mst, name, demo);
  if (detail.error) return { error: detail.error };
  // 시연 사례는 고치기 전 판의 조례를 본다
  const entry = demo ? await indexOne({ mst: demo.ordMst, name: demo.ord }) : (await currentIndex(12)).ordinances.find((o) => o.mst === String(ordMst));
  if (!entry) return { error: '감시 법령을 인용하는 성북구 조례가 아닙니다.' };

  const impacts = detail.impacts.filter((x) => x.ordinance.mst === String(ordMst));
  // 이 조례의 중요도: 인용한 조문이 삭제·이동됐으면(개정 필요) 정비가 필요하다고 써도 되고, 고칠 방향이 하나뿐일 수 있어 초안 1안도 받는다
  const must = impacts.some((x) => x.grade === 'must');
  const [nw, old, ord] = await Promise.all([getLaw(detail.mst), getLaw(detail.prevMst), getOrdinance(ordMst)]);
  const newBy = new Map(nw.articles.map((a) => [a.no, a]));
  const oldBy = new Map(old.articles.map((a) => [a.no, a]));
  const lawArts = pickLawArticles(detail, impacts, entry);
  const changedKind = new Map(detail.changed.map((c) => [c.article, c.kind]));

  // 조례에서 볼 조문: 이 법령을 인용한 조문 + 제1조·제2조(목적·정의: 약칭 「법」「영」의 뜻)
  const family = detail.name.replace(/ 시행령$| 시행규칙$/, '');
  const ordWant = [];
  const addOrd = (no) => { if (no && !ordWant.includes(no)) ordWant.push(no); };
  // 우선순위: 영향 판정이 나온 조문 → 이번에 본 법령 조문을 인용한 조문 → 같은 법령 계열을 인용한 조문 → 제1조·제2조(약칭 정의)
  for (const x of [...impacts].sort((a, b) => GRADE_RANK[a.grade] - GRADE_RANK[b.grade])) addOrd(x.at.article);
  for (const c of entry.cites) if (sq(c.law) === sq(detail.name) && lawArts.includes(c.article)) addOrd(c.at.article);
  for (const c of entry.cites) if (sq(c.law).replace(/시행령$|시행규칙$/, '') === sq(family)) addOrd(c.at.article);
  const picked = ordWant.slice(0, MAX_ORD_ARTS);
  ['제1조', '제2조'].forEach((no) => { if (!picked.includes(no)) picked.push(no); });
  let ordArts = ord.articles.filter((a) => picked.includes(a.no)); // 조문 순서대로 넘긴다
  if (wide) {
    const focus = new Set([...(wide.ordArts || []), ...impacts.map((x) => x.at.article)]);
    const few = ordArts.filter((a) => focus.has(a.no));
    ordArts = few.length ? few.slice(0, 4) : ordArts.slice(0, 2);
  }
  const WIDE = { '법령(개정 후)': 2600, '법령(개정 전)': 1600, '조례(현행)': 900, 제개정이유: 600 };

  const lawLabel = (law) => `${law.name} (${law.kind} 제${String(law.promulgationNo).replace(/^0+/, '')}호, 시행 ${dotDate(law.enforced)})`;
  const chunks = [];
  for (const no of lawArts) {
    const a = newBy.get(no);
    const b = oldBy.get(no);
    if (a) chunks.push({ id: `new-${no}`, type: '법령(개정 후)', source: `${lawLabel(nw)} ${head(a.no, a.title)}`, link: lawLink(detail.mst), body: a.text });
    if (b && (!a || norm(a.text) !== norm(b.text))) chunks.push({ id: `old-${no}`, type: '법령(개정 전)', source: `${lawLabel(old)} ${head(b.no, b.title)}`, link: lawLink(detail.prevMst), body: b.text });
  }
  for (const a of ordArts) chunks.push({ id: `ord-${a.no}`, type: '조례(현행)', source: `${ord.name} (성북구 조례 제${ord.promulgationNo}호, 시행 ${dotDate(ord.enforced)}) ${head(a.no, a.title)}`, link: ordinLink(ord.mst), body: a.text });
  if (nw.reason) chunks.push({ id: 'reason', type: '제개정이유', source: `${lawLabel(nw)} 제개정이유`, link: lawLink(detail.mst), body: nw.reason.slice(0, 800) });
  const cut = Math.max(250, Math.min(CUT, Math.floor(BUDGET / Math.max(1, chunks.length))));

  const item = `${detail.name} ${detail.kind} 제${String(detail.promulgationNo).replace(/^0+/, '')}호 (${detail.changeType}, 공포 ${detail.promulgated}, 시행 ${detail.enforced})`;
  const changedLine = lawArts.map((no) => `${no}(${changedKind.get(no) || '관련'})`).join(', ');
  const ordList = ord.articles.map((a) => head(a.no, a.title)).join(' / ');
  // 판정이 많으면(한 조례에 10곳 이상) AI가 시간 안에 답하지 못한다 → 중요한 것부터 8곳, 개정 전후 문장은 앞의 4곳만
  const top = [...impacts].sort((a, b) => GRADE_RANK[a.grade] - GRADE_RANK[b.grade]).slice(0, 8);
  const more = impacts.length - top.length;
  const citeText = impacts.length
    ? `[인용 항 점검 결과] (서버가 개정 전후 조문을 비교한 결과입니다. 이 결과와 다르게 쓰지 않습니다. 「개정 필요」를 먼저 봅니다)\n${top.map((x, i) => `- [${GRADE_LABEL[x.grade] || ''}] ${x.at.article}${x.at.paragraph ? ` ${x.at.paragraph}` : ''}: 「${x.cited}」 → ${x.status}. ${x.suggestion}${x.before && i < 4 ? ` / ${x.before.label}: ${x.before.text.slice(0, 300)} / ${x.after.label}: ${x.after.text.slice(0, 300)}` : ''}`).join('\n')}${more > 0 ? `\n- 그 밖에 문구만 조금 바뀐 인용 ${more}곳(이번 검토에서는 다루지 않아도 됩니다)` : ''}\n\n`
    : '[인용 항 점검 결과]\n- 이 조례가 이번에 바뀐 조문을 직접 인용한 곳은 없습니다. 법령이 조례에 맡긴(위임한) 조문이 바뀌었는지 중심으로 봅니다.\n\n';
  const deleg = detail.delegations.length ? `[조례에 맡긴 바뀐 조문]\n${detail.delegations.map((d) => `- ${d.article}(${d.title}) ${d.kind}: ${d.sentence}`).join('\n')}\n\n` : '';
  const mustNote = must ? '[서버 판정: 개정 필요]\n이 조례가 인용한 법령 조문이 삭제되었거나 다른 번호로 옮겨져, 조례의 인용이 틀어졌습니다. 이 경우는 verdict 를 「개정 필요」로 쓰고 「정비가 필요합니다」처럼 분명하게 써도 됩니다. 삭제된 내용이 다른 조문이나 새 법률로 옮겨졌는지 제개정이유와 검색된 조문에서 찾아 새 근거로 고치는 초안을 씁니다. 고칠 방향이 하나뿐이면 초안은 1안이어도 됩니다.\n\n' : '';
  const user = `${mustNote}[검토할 법령 변경]\n${item}\n이번에 볼 바뀐 조문: ${changedLine}\n\n[연결 조례] ${ord.name} (성북구 조례 제${ord.promulgationNo}호, 현행, 공포 ${dotDate(ord.promulgated)})\n\n[조례 조문 목록]\n${ordList}\n\n[조례 작성 규칙]\n${WRITING_RULES.map((x) => `- ${x}`).join('\n')}\n\n${citeText}${deleg}[검색된 조문]\n` +
    chunks.map((c) => `id: ${c.id}\n문서 종류: ${c.type}\n출처: ${c.source}\n${c.body.slice(0, wide ? WIDE[c.type] || cut : cut)}`).join('\n\n---\n\n');

  return { detail, ord, impacts, must, chunks, cut, user, lawArts, item };
}

export async function reviewAlert(mst, ordMst, { refresh = false, name = '', demo = null } = {}) {
  const saveKey = `alert/${mst}/${ordMst}/v4${demo ? `/demo-${demo.id}` : ''}`; // v2: 근거 고르는 방식을 바꾼 뒤의 답
  if (!refresh) {
    // 시연 사례: 미리 받아 둔 답(docs/서비스데이터/시연답변/<id>.json)이 있으면 바로 보여 준다. 「다시 검토」는 새로 묻는다.
    // 최근 개정 목록에서 들어와도 같은 법령 판 · 조례 짝이면 같은 답을 쓴다
    const bundle = demo || DEMOS.find((x) => x.lawMst === String(mst) && x.ordMst === String(ordMst));
    if (bundle) {
      try {
        const b = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'docs', '서비스데이터', '시연답변', `${bundle.id}.json`), 'utf8'));
        return { ...b.response, saved: { at: b.savedAt, storage: 'bundled', fromSaved: true } };
      } catch { /* 없으면 새로 묻는다 */ }
    }
    const kept = await loadAnswer(saveKey);
    if (kept) return { ...kept.response, saved: { at: kept.savedAt, storage: kept.storage, fromSaved: true } };
  }

  const ctx = await prepareReview(mst, ordMst, { name, demo });
  if (ctx.error) return { error: ctx.error };
  const { detail, ord, impacts, must, chunks, user, lawArts, item } = ctx;
  const usedNumbers = ord.articles.map((a) => a.no);
  const check = (d) => shapeProblem(d, { minDrafts: must ? 1 : 2 }) || checkDraft(d, usedNumbers, { assert: !must });
  const r = await askAI(SYSTEM, user, check, { slots: demo ? DEMO_SLOTS : SLOTS });

  const pub = (c) => ({ source: c.source, link: c.link, docType: c.type });
  const allowed = new Map(chunks.map((c) => [c.id, pub(c)]));
  const mapSources = (ids) => (Array.isArray(ids) ? ids : []).map((id) => allowed.get(id)).filter(Boolean);
  const basis = { item, ordinance: `${ord.name} (성북구 조례 제${ord.promulgationNo}호, 현행)`, ordinanceNote: '' };
  const base = { basis, citations: impacts, delegations: detail.delegations, sources: chunks.map(pub), attempts: r.attempts };

  if (!r.ok) {
    const caught = CHECK_LABELS.filter((l) => r.attempts.some((a) => String(a.reason || '').includes('검사:') && String(a.reason).includes(l)));
    return {
      ...base, source: 'none',
      reason: caught.length ? `AI 초안에 ${caught.join('·')}이 있어 쓰지 않았습니다. 「다시 검토」를 눌러 보세요.` : 'AI 세 곳 모두 응답하지 못했습니다. 잠시 뒤 「다시 검토」를 눌러 보세요.',
    };
  }

  const d = r.data;
  const conclusion = { ...d.conclusion, sources: mapSources(d.conclusion.sources) };
  if (must && /개정\s*필요|정비\s*필요/.test(String(conclusion.verdict || ''))) conclusion.verdict = '개정 필요';
  else if (!VERDICTS.includes(String(conclusion.verdict || '').trim())) conclusion.verdict = '확인 필요';
  // 위임 문구: 서버가 찾은 「조례로 정하는」 문장이 있으면 그대로 쓰고, AI가 인용한 문구는 검색된 조문에 실제로 있을 때만 남긴다
  // 정비 검토(warn)로 판정된 인용 조문의 위임 문장을 먼저, 없으면 이번에 본 조문 중 첫 위임 문장
  const citedArts = [...impacts].sort((x, y) => (x.level === 'warn' ? 0 : 1) - (y.level === 'warn' ? 0 : 1)).map((x) => String(x.cited).match(/제\d+조(?:의\d+)?/)?.[0]);
  const dl = citedArts.map((no) => detail.delegations.find((x) => x.article === no)).find(Boolean)
    || detail.delegations.find((x) => lawArts.includes(x.article));
  if (dl) {
    conclusion.delegation = dl.sentence;
    conclusion.delegationArticle = `${detail.name} ${dl.article}`;
  } else if (conclusion.delegation && !chunks.some((c) => norm(c.body).includes(norm(conclusion.delegation).slice(0, 30)))) {
    conclusion.delegation = '';
    conclusion.delegationArticle = '';
  }
  if (conclusion.verdict === '개정 검토 필요' && /할\s*수\s*있다/.test(conclusion.delegation || '')) conclusion.verdictLabel = '반영 검토 (재량)';

  const result = {
    conclusion,
    summary: d.summary || '',
    comparisons: (d.comparisons || []).filter((c) => !/관련 없|해당 없/.test(`${c.status}${c.reason}`.slice(0, 40))).map((c) => ({ ...c, sources: mapSources(c.sources) })),
    drafts: cleanDrafts(d.drafts).map((x) => ({ ...x, sources: mapSources(x.sources) })),
    cautions: [
      '알림에서 바로 만든 검토입니다. 법제처 원문과 조례 원문으로 확인한 뒤 결정합니다.',
      ...(d.cautions || []),
    ],
  };
  const response = { ...base, source: 'live', provider: r.provider, model: r.model, result };
  const savedAt = new Date().toISOString();
  const storage = await saveAnswer(saveKey, { savedAt, storage: storageKind(), response });
  response.saved = { at: savedAt, storage, fromSaved: false };
  return response;
}
