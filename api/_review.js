// AI 법령 검토 공용 부분: 지시문, 답 형식 검사, 초안 다듬기.
// 사례 화면(analyze.js)과 알림함의 개정→조례 검토(alert-review.js)가 함께 쓴다.
import { repairJson } from './_ai.js';

export const VERDICTS = ['개정 검토 필요', '개정 불필요 가능성', '확인 필요'];

export const SYSTEM = `당신은 성북구 조례 담당 공무원을 돕는 법령 검토 보조 AI입니다. 읽는 사람은 공무원이므로 쉬운 말로 짧게 씁니다.
규칙:
- 아래 [검색된 조문]에 있는 내용으로만 답합니다. 거기에 없으면 "검색된 조문에서는 확인되지 않습니다"라고 쓰고 담당자가 원문을 확인하도록 안내합니다. 「근거 조각」, 「조각」 같은 내부 용어는 쓰지 않고 「검색된 조문」이라고 씁니다.
- 법률 → 시행규칙 → 조례로 이어지는 위임 관계를 봅니다. 시행규칙이 조례로 정하도록 맡긴 문구(위임 문구)를 conclusion.delegation에 그대로 인용하고, 어느 조문인지 delegationArticle에 씁니다. 항목이 법률이어도 [검색된 조문]에 시행규칙이 있으면 반드시 함께 봅니다.
- 개정이 필요한지 단정하지 않고 verdict에 「개정 검토 필요」 「개정 불필요 가능성」 「확인 필요」 중 하나로 참고 의견만 씁니다. 최종 판단은 담당자가 합니다.
- comparisons에는 이번 위임과 직접 관련 있는 조례 조문만 넣습니다. 관련 없는 조문은 넣지 않습니다. 상태는 「없음」 「일부 있음」 「있음」 「확인 필요」 중 하나입니다.
- 개정 초안(drafts)은 서로 다른 접근으로 2안 또는 3안입니다. 안마다 다음을 모두 씁니다.
  · reason: 개정이유서에 쓸 수 있는 문장 1~2개
  · position: 개정 위치를 하나로 분명히 적습니다. 예) 「제8조 다음에 제8조의2를 신설하고, 종전 제8조의2는 제8조의3으로 한다.」 번호가 밀리면 밀리는 조문을 모두 적습니다. 호 번호가 모순되지 않게(예: 1호 신설인데 11.로 쓰지 않기) 씁니다.
  · amendment: 신설하거나 고치는 조문 전체. 줄바꿈은 \\n 으로 씁니다.
  · table: 신구조문대비표 줄들. current는 현행 조문(없으면 「(신설)」), proposed는 개정안 조문.
  · tradeoff: 장점과 단점 한 줄씩
- 조례 조문 번호와 제목은 [조례 조문 목록]에 있는 것만 씁니다. 지어내지 않습니다.
- 근거로 쓴 조문의 id를 sources에 넣습니다. 주어진 id만 씁니다.
- 반드시 JSON 하나만 출력합니다. 문자열 안에서는 큰따옴표(") 대신 「」를 씁니다. 형식:
{"conclusion":{"verdict":"","headline":"결론 한 줄","target":"고칠 조례 조문과 방향","delegationArticle":"","delegation":"","sources":[]},
 "summary":"법령이 바꾼 것 2문장","comparisons":[{"article":"","status":"","reason":"","sources":[]}],
 "drafts":[{"title":"1안. ...","reason":"","position":"","amendment":"","table":[{"current":"","proposed":""}],"tradeoff":"","sources":[]}],
 "cautions":["담당자가 확인할 점"]}`;


// 답의 모양이 맞는지(결론·조문 대조·초안 2안 이상·초안마다 위치·문안·대비표). 문제가 없으면 ''
export function shapeProblem(d, { minDrafts = 2 } = {}) {
  if (!d.conclusion?.headline || !d.conclusion?.verdict) return '결론 없음';
  if (!Array.isArray(d.comparisons) || !d.comparisons.length) return '조문 대조 없음';
  if (!Array.isArray(d.drafts)) {
    // 글자로 온 초안 목록이 어디서 깨졌는지 남긴다(원인 찾기용)
    let where = '';
    if (typeof d.drafts === 'string') { try { JSON.parse(repairJson(d.drafts)); } catch (e) { const pos = Number((String(e.message).match(/position (\d+)/) || [])[1]); where = Number.isFinite(pos) ? ` @${pos}/${d.drafts.length}: …${d.drafts.slice(Math.max(0, pos - 25), pos + 15)}…` : ` ${String(e.message).slice(0, 40)}`; } }
    return `초안 형식 오류(${typeof d.drafts}${where})`;
  }
  if (d.drafts.length < minDrafts) return `초안이 ${minDrafts}안 미만(${d.drafts.length}안)`;
  if (d.drafts.some((x) => !x.amendment || !Array.isArray(x.table) || !x.table.length || !x.position)) return '초안 형식 부족';
  return '';
}

// AI가 줄바꿈을 글자 「\\n」으로 보낸 경우 실제 줄바꿈으로. 초안은 3안까지.
export function cleanDrafts(drafts) {
  const nl = (t) => String(t ?? '').replace(/\\n/g, '\n');
  return (drafts || []).slice(0, 3).map((x) => ({ ...x, amendment: nl(x.amendment), table: (x.table || []).map((r) => ({ current: nl(r.current), proposed: nl(r.proposed) })) }));
}
