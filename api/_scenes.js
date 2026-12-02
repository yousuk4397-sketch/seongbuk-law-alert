// 시연 장면 모음: 화면 위쪽 「시연 기준일」에서 고른다. 기본값은 장면 1(2019. 12. 31.).
import * as s1 from './_case.js';
import * as s2 from './_scene2.js';
import * as s3 from './_scene3.js';
import * as s4 from './_scene4.js';

// 법제처 실시간 조회 검색어(폐기물 사례 공통). 지방세 사례는 _scene3.js 의 LIVE 를 쓴다.
const WASTE_LIVE = {
  history: { query: '폐기물관리법', test: (v) => v.startsWith('폐기물관리법') },
  compare: { query: '폐기물관리법 시행규칙', test: (v) => v === '폐기물관리법 시행규칙' || v === '폐기물관리법' },
  law: { query: '폐기물관리법 시행규칙', test: (v) => v === '폐기물관리법 시행규칙' || v === '폐기물관리법' },
  ordin: { query: '성북구 폐기물 관리 조례', test: (v) => v === '서울특별시 성북구 폐기물 관리 조례' },
};
const WASTE_LIVE_TEXT = { history: '폐기물관리법과 하위 법령', compare: '폐기물관리법 시행규칙', ordin: '성북구 폐기물 관리 조례' };

export const SCENES = [
  {
    id: '2019-12-31',
    card: { title: '생활폐기물 수거 안전기준 신설', year: '2019', line: '폐기물 관리 조례 제8조 다음에 안전기준과 예외 사유를 정하는 조문을 새로 둘지 검토', laws: '폐기물관리법 · 시행규칙', ord: '성북구 폐기물 관리 조례' },
    label: '2019. 12. 31.',
    name: '폐기물 · 과거 사례',
    regDt: '20191231',
    intro: '이 날짜로 돌아간 상태입니다. 법령은 개정되었지만 성북구 조례는 아직 고쳐지지 않았습니다. 고쳐야 할 조문과 개정 초안을 이 서비스로 찾아봅니다.',
    s3Lede: '법률 → 시행규칙 → 조례로 이어지는 위임 관계를 보고, 조례의 어느 조문을 고쳐야 하는지 찾습니다.',
    badges: ['검토 필요', '조례 미정비'],
    pending: [],
    items: s1.ITEMS,
    ordinance: { ...s1.ORDINANCE, state: '정비 전 모습' },
    demoLive: s1.DEMO_LIVE,
    demoAnalysis: s1.demoAnalysis,
    checkDrafts: true, // AI 초안을 서버가 검사(번호 충돌·위임 문장·개정 위치·단정 표현)
    // AI마다 쓸 시간(합계 85초). 없으면 Claude 가 늦을 때 다른 AI가 시간이 모자라 건너뛴다
    aiSlots: { Claude: 55000, Groq: 18000, Gemini: 12000 },
    live: WASTE_LIVE,
    liveText: WASTE_LIVE_TEXT,
    help: '조례 반영까지 645일 걸린 폐기물관리법 사례',
    waitText: '보통 35~50초 걸립니다. 앞 AI가 응답하지 못하면 다음 AI로 넘어갑니다.',
  },
  {
    id: '2026-11-12',
    card: { title: '수거 비용 지원 · 공동주택 안전기준', year: '2026', line: '폐기물 관리 조례 제8조·제8조의2·제10조의3에 지원 근거와 강화된 기준을 반영할지 검토', laws: '폐기물관리법 · 시행령', ord: '성북구 폐기물 관리 조례' },
    label: '2026. 11. 12.',
    name: '폐기물 · 최근 사례',
    regDt: '20261112',
    intro: '오늘 시행된 폐기물관리법(법률 제21129호)과 시행령(대통령령 제36811호) 개정을 바로 살펴봅니다. 현행 성북구 조례에서 검토할 곳을 찾고, 필요하면 개정 초안을 참고로 봅니다. 개정이 꼭 필요한지는 담당자가 판단합니다.',
    s3Lede: '오늘 시행된 법률·시행령과 현행 성북구 조례(제1628호)를 대조해, 검토할 조문과 그 이유를 찾습니다.',
    badges: ['검토 필요'],
    pending: s2.PENDING,
    items: s2.ITEMS,
    ordinance: s2.ORDINANCE,
    demoLive: s2.DEMO_LIVE,
    demoAnalysis: s2.demoAnalysis,
    live: WASTE_LIVE,
    liveText: WASTE_LIVE_TEXT,
    pendingTitle: '법 제14조의8 세부 기준(부령)',
    help: '오늘 시행된 폐기물관리법 개정',
    context: s2.CONTEXT,
    articleIndex: s2.ARTICLE_INDEX, // AI에게 넘기는 현행 조례 전체 조문 번호 목록
    writingRules: s2.WRITING_RULES, // 조례 작성 규칙(AI 답변 규칙 지시문과 별도)
    checkDrafts: true, // AI 초안을 서버가 검사(번호 충돌·상위 법령 위임 문장·단정 표현)
    // AI마다 쓸 시간: 앞 AI가 늦어도 정해진 시간 뒤 다음 AI로 넘어간다(합계 85초, vercel.json maxDuration 90초)
    // Claude 가 40초 안에 답하지 못하는 일이 잦아 Claude 에 시간을 더 준다
    aiSlots: { Claude: 55000, Groq: 18000, Gemini: 12000 },
    compareColumn: '현행 조례 반영 여부', // 조문 대조 표의 둘째 열 이름(장면 1은 「위임 사항」)
    saveAnswers: true, // 같은 항목의 AI 답을 저장해 두고 다시 누르면 바로 보여 준다
    waitText: '보통 40~50초 걸립니다. 앞 AI가 늦으면 다음 AI로 넘어가 최대 약 90초 걸릴 수 있습니다. 한 번 받은 답은 저장되어 다음부터 바로 나옵니다.',
  },
  {
    id: '2025-01-01',
    card: { title: '선정 대리인 조문의 항 번호 이동', year: '2025', line: '구세 기본 조례 제7조 제2항이 가리키는 「영 제62조의2제5항」을 「제6항」으로 고칠지 검토', laws: '지방세기본법 시행령', ord: '성북구 구세 기본 조례' },
    label: '2025. 1. 1.',
    name: '지방세 · 과거 사례',
    regDt: '20241231',
    intro: '지방세기본법 시행령 개정이 시행된 날로 돌아간 상태입니다. 선정 대리인 조문에 법인 기준(제3항)이 새로 들어오면서 뒤의 항 번호가 하나씩 밀렸지만, 성북구 구세 기본 조례는 아직 옛 항 번호를 인용하고 있습니다. 조례가 인용한 항이 엉뚱한 내용을 가리키게 된 곳을 찾아봅니다.',
    s3Lede: '시행령의 항 번호가 바뀌어 조례가 인용한 항이 다른 내용을 가리키게 된 곳을 찾고, 정비 방향을 봅니다.',
    badges: ['검토 필요', '조례 미정비'],
    pending: s3.PENDING,
    pendingTitle: s3.PENDING_TITLE,
    items: s3.ITEMS,
    ordinance: s3.ORDINANCE,
    demoLive: s3.DEMO_LIVE,
    demoAnalysis: s3.demoAnalysis,
    context: s3.CONTEXT,
    writingRules: s3.WRITING_RULES,
    citeCheck: s3.CITE_CHECK, // 조례가 인용한 시행령 항 번호를 개정 전후로 대조(서버 규칙, AI 아님)
    delegation: s3.DELEGATION,
    checkDrafts: true,
    // Claude 가 40초 안에 답하지 못한 적이 있어 Claude 에 시간을 더 준다(합계 85초)
    aiSlots: { Claude: 55000, Groq: 18000, Gemini: 12000 },
    compareColumn: '현행 조례 반영 여부',
    saveAnswers: true,
    live: s3.LIVE,
    liveText: s3.LIVE_TEXT,
    help: '시행령 항 번호가 밀려 조례 인용이 어긋난 지방세기본법 사례',
    waitText: '보통 40~50초 걸립니다. 앞 AI가 늦으면 다음 AI로 넘어가 최대 약 90초 걸릴 수 있습니다. 한 번 받은 답은 저장되어 다음부터 바로 나옵니다.',
  },
  {
    id: '2018-01-01',
    card: { title: '재산세 한꺼번에 걷는 기준 10만원 → 20만원', year: '2018', line: '구세 조례 제8조의 「10만원 이하」를 「20만원 이하」로 고칠지 검토 (지금도 고쳐지지 않음)', laws: '지방세법', ord: '성북구 구세 조례' },
    label: '2018. 1. 1.',
    name: '지방세법 · 미정비 사례',
    regDt: '20171226',
    intro: '지방세법 개정이 시행된 날로 돌아간 상태입니다. 주택 재산세를 7월에 한꺼번에 걷을 수 있는 기준이 「10만원 이하」에서 「20만원 이하」로 올랐지만, 성북구 구세 조례 제8조는 「10만원 이하」 그대로입니다. 이 조례는 2016. 5. 19. 이후 한 번도 고쳐지지 않아, 오늘(2026. 12. 1. 법제처 조회)도 같은 문구입니다.',
    s3Lede: '법령이 조례에 맡긴 금액 기준이 바뀌었는데 조례에 개정 전 금액이 남아 있는지 찾고, 반영 방향을 봅니다.',
    badges: ['검토 필요', '조례 미정비'],
    pending: s4.PENDING,
    items: s4.ITEMS,
    ordinance: s4.ORDINANCE,
    demoLive: s4.DEMO_LIVE,
    demoAnalysis: s4.demoAnalysis,
    context: s4.CONTEXT,
    writingRules: s4.WRITING_RULES,
    citeCheck: s4.CITE_CHECK, // 조례가 인용한 법 제115조제1항제3호의 금액 기준을 개정 전후로 대조(서버 규칙, AI 아님)
    delegation: s4.DELEGATION,
    checkDrafts: true,
    aiSlots: { Claude: 55000, Groq: 18000, Gemini: 12000 },
    compareColumn: '현행 조례 반영 여부',
    saveAnswers: true,
    live: s4.LIVE,
    liveText: s4.LIVE_TEXT,
    help: '법이 올린 재산세 한꺼번에 징수 기준(20만원)이 조례에 아직 10만원으로 남은 지방세법 사례',
    waitText: '보통 30~50초 걸립니다. 앞 AI가 늦으면 다음 AI로 넘어가 최대 약 90초 걸릴 수 있습니다. 한 번 받은 답은 저장되어 다음부터 바로 나옵니다.',
  },
];

export const getScene = (id) => SCENES.find((s) => s.id === id) || SCENES[0];

// 화면에 보낼 장면 정보(목록·안내 문구)
export function publicScene(s) {
  return {
    id: s.id,
    label: s.label,
    name: s.name,
    intro: s.intro,
    s3Lede: s.s3Lede,
    compareColumn: s.compareColumn || '위임 사항',
    waitText: s.waitText,
    saveAnswers: !!s.saveAnswers,
    pending: s.pending,
    pendingTitle: s.pendingTitle || '',
    card: s.card || null, // 첫 화면 사례 카드(제목·한 줄 결론)
    liveText: s.liveText || {},
    hasCiteCheck: !!s.citeCheck,
    scenes: SCENES.map((x) => ({ id: x.id, label: x.label, name: x.name, help: x.help || '' })),
    ordinance: {
      name: s.ordinance.name,
      label: s.ordinance.label,
      enforced: s.ordinance.enforced,
      note: s.ordinance.note,
      shortNote: s.ordinance.shortNote,
    },
    items: s.items.map((it) => ({
      id: it.id,
      kind: it.kind,
      lawName: it.lawName,
      article: it.article,
      title: it.title,
      change: it.change,
      promulgated: it.promulgated,
      enforced: it.enforced,
      summary: it.summary,
      status: '검토 필요',
      badges: it.pending ? [...s.badges, '확인 필요'] : s.badges,
      verdictBadge: it.verdictBadge || '검토 필요',
      reviewLine: it.reviewLine || '',
      pending: !!it.pending,
      ordinance: s.ordinance.name,
      alertMst: it.alertMst || '', // 알림함에서 같은 개정을 여는 판 번호(법령일련번호)
    })),
  };
}
