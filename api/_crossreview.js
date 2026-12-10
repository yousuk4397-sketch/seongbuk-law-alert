// 교차 검토: 초안을 쓴 AI와 다른 회사 AI가, 초안을 만들 때와 같은 근거(검색된 조문·서버 판정)로 초안을 다시 검토한다.
// 초안을 새로 쓰지 않고 문제만 찾는다. 검토 AI도 틀릴 수 있으므로 화면에는 「참고 의견」으로 보여 준다.
import { askAI } from './_ai.js';
import { prepareReview } from './_alertreview.js';
import { getDemo } from './_demos.js';

const KINDS = ['근거 없음', '인용 오류', '위임 누락', '실무 표현', '기타'];
const OVERALL = ['문제 없음', '고칠 점 있음', '다시 검토 필요'];
// 근거를 다시 모으는 데 5~15초가 든다 → AI 시간 합계를 70초 안으로(vercel.json maxDuration 90초)
const SLOTS = { Claude: 40000, Groq: 30000, Gemini: 25000 };

export const CROSS_SYSTEM = `당신은 지방자치단체 법무 담당 검토자입니다. 다른 AI가 쓴 성북구 조례 개정 초안을 [검색된 조문]과 [인용 항 점검 결과]만 근거로 검토합니다.
초안을 새로 쓰지 않고, 문제가 있는 곳만 찾습니다. 읽는 사람은 공무원이므로 쉬운 말로 짧게 씁니다.
검토 항목:
1. 근거 없음: [검색된 조문]에 없는 내용·숫자·조문을 지어냈는지
2. 인용 오류: 법령 이름, 법령·조례 조문 번호, 금액·기간이 원문과 다른지
3. 위임 누락: 법령이 조례에 맡긴(「조례로 정한다」) 사항을 초안이 빠뜨렸는지
4. 실무 표현: 개정문 형식(「제○조 중 「…」을 「…」으로 한다.」), 이미 쓰인 조 번호로 신설, 신구조문대비표와 개정 문안이 서로 다름 등 실무에서 그대로 쓰기 어려운 점
규칙:
- [조례 작성 규칙]은 이 서비스가 초안에 요구한 규칙입니다. 조례가 세부 사항을 하위 규정에 맡길 때 「규칙으로 정한다」는 올바른 표현이므로 지적하지 않습니다.
- 초안마다 일부러 범위를 달리한 것(예: 1안은 필수만, 2안은 재량 사항까지)은 누락으로 보지 않고, 재량 사항을 뺀 안이면 「기타」로 한 번만 알립니다.
- 확실하지 않은 것은 지적하지 않습니다. 원문으로 확인이 필요하면 kind 를 「기타」로 두고 「확인 필요」라고 씁니다.
- 문제가 없으면 issues 를 빈 목록으로 두고 overall 을 「문제 없음」으로 씁니다.
- overall: 「문제 없음」(그대로 써도 됨) · 「고칠 점 있음」(일부 고치면 됨) · 「다시 검토 필요」(근거가 틀려 초안을 다시 만들어야 함) 중 하나
- draft 에는 「1안」「2안」처럼 어느 초안인지, 모든 초안에 해당하면 「공통」을 씁니다.
- 근거로 쓴 조문의 id를 sources 에 넣습니다. 주어진 id만 씁니다.
- 반드시 JSON 하나만 출력합니다. 문자열 안에서는 큰따옴표(") 대신 「」를 씁니다. 형식:
{"overall":"","summary":"검토 결과 한두 문장","issues":[{"draft":"1안","kind":"근거 없음|인용 오류|위임 누락|실무 표현|기타","detail":"무엇이 왜 문제인지","suggestion":"어떻게 고치면 되는지","sources":[]}],"good":"초안에서 잘된 점 한 문장"}`;

const S = { type: 'string' };
export const CROSS_SCHEMA = {
  type: 'object',
  properties: {
    overall: S, summary: S, good: S,
    issues: { type: 'array', items: { type: 'object', properties: { draft: S, kind: S, detail: S, suggestion: S, sources: { type: 'array', items: S } }, required: ['draft', 'kind', 'detail'] } },
  },
  required: ['overall', 'summary', 'issues'],
};

export function crossProblem(d) {
  if (!d || typeof d !== 'object') return '형식 아님';
  if (!OVERALL.some((x) => String(d.overall || '').includes(x))) return '종합 의견 없음';
  if (!String(d.summary || '').trim()) return '요약 없음';
  if (!Array.isArray(d.issues)) return '지적 목록 없음';
  if (d.issues.some((x) => !String(x?.detail || '').trim())) return '빈 지적';
  if (String(d.overall).includes('문제 없음') && d.issues.length) return '종합 의견과 지적 수가 맞지 않음';
  return '';
}

const t = (v, n) => String(v ?? '').slice(0, n);
// 화면에서 받은 초안을 검토할 글로 바꾼다(지나치게 길면 자른다)
export function draftsText(result) {
  const c = result?.conclusion || {};
  const drafts = (Array.isArray(result?.drafts) ? result.drafts : []).slice(0, 3);
  const one = (d, i) => [
    `### ${t(d.title, 80) || `${i + 1}안`}`,
    `개정 위치: ${t(d.position, 400)}`,
    `개정 문안:\n${t(d.amendment, 900)}`,
    `신구조문대비표:\n${(Array.isArray(d.table) ? d.table : []).slice(0, 6).map((r) => `- 현행: ${t(r.current, 400)}\n  개정안: ${t(r.proposed, 400)}`).join('\n')}`,
    `개정 이유: ${t(d.reason, 300)}`,
  ].join('\n');
  return `[검토할 초안]\n결론: ${t(c.verdict, 30)} · ${t(c.headline, 200)}\n고칠 곳: ${t(c.target, 200)}\n\n${drafts.map(one).join('\n\n')}`;
}

export async function crossReview(mst, ordMst, { name = '', demoId = '', drafter = '', result } = {}) {
  if (!(result?.drafts || []).length) return { error: '검토할 초안이 없습니다.' };
  const demo = demoId ? getDemo(demoId) : null;
  const mentioned = JSON.stringify((result.drafts || []).map((d) => [d.position, (d.table || []).map((r) => r.current)])).match(/제\d+조(?:의\d+)?/g) || [];
  const ctx = await prepareReview(mst, ordMst, { name, demo, wide: { ordArts: [...new Set(mentioned)] } });
  if (ctx.error) return { error: ctx.error };
  const user = `${ctx.user}\n\n${draftsText(result)}`;
  const skip = ['Claude', 'Groq', 'Gemini'].includes(drafter) ? [drafter] : [];
  let r = await askAI(CROSS_SYSTEM, user, crossProblem, { slots: SLOTS, skip, schema: CROSS_SCHEMA, retry: true });
  let self = false;
  // 다른 회사 AI가 모두 응답하지 못하면, 초안을 쓴 AI에게 초안 만들 때와 따로(새 요청으로) 검토를 맡기고 그 사실을 밝힌다
  if (!r.ok && skip.length) {
    const left = { Claude: 30000, Groq: 20000, Gemini: 20000 };
    const again = await askAI(CROSS_SYSTEM, user, crossProblem, { slots: left, skip: ['Claude', 'Groq', 'Gemini'].filter((x) => x !== drafter), schema: CROSS_SCHEMA });
    r = { ...again, attempts: [...r.attempts, ...again.attempts] };
    self = again.ok;
  }
  if (!r.ok) return { source: 'none', drafter, attempts: r.attempts, reason: '검토할 AI가 응답하지 못했습니다. 잠시 뒤 다시 눌러 보세요.' };
  const ids = new Map(ctx.chunks.map((c) => [c.id, c.source]));
  const d = r.data;
  const review = {
    overall: OVERALL.find((x) => String(d.overall).includes(x)),
    summary: t(d.summary, 400),
    good: t(d.good, 300),
    issues: d.issues.slice(0, 8).map((x) => ({
      draft: t(x.draft, 20) || '공통',
      kind: KINDS.find((k) => String(x.kind || '').includes(k)) || '기타',
      detail: t(x.detail, 500),
      suggestion: t(x.suggestion, 400),
      sources: (Array.isArray(x.sources) ? x.sources : []).map((id) => ids.get(id)).filter(Boolean),
    })),
  };
  return { source: 'live', drafter, self, provider: r.provider, model: r.model, attempts: r.attempts, review, at: new Date().toISOString() };
}
