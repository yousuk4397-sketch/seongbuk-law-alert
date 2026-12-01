// 조문 대조·결론·개정 초안: 검색된 조문으로만 답하게 하고, 어느 AI가 답했는지 남긴다.
import { send, readBody, getQuery } from './_util.js';
import { askAI } from './_ai.js';
import { SYSTEM, VERDICTS, shapeProblem, cleanDrafts } from './_review.js';
import { ORDINANCE } from './_case.js';
import { getScene } from './_scenes.js';
import { loadAnswer, saveAnswer, storageKind } from './_store.js';
import { checkDraft, CHECK_LABELS } from './_draftcheck.js';
import { loadData, findChunk, findChunkById, searchChunks, publicChunk, articleList } from './_docs.js';
import { checkCitations, citationLines, splitParagraphs, hoText } from './_citecheck.js';

const LAW = { number: '법률 제16318호', article: '제14조의5' };
const RULE = { number: '환경부령 제843호', article: '제16조의3' };
function context(item, scene) {
  const picked = [];
  const add = (c) => { if (c && !picked.some((p) => p.id === c.id)) picked.push(c); };
  // 장면 2처럼 근거 조각 목록을 항목마다 정해 둔 장면은 그 항목의 목록만 쓴다
  if (scene.context) {
    const ctx = scene.context[item.id];
    for (const spec of ctx.specs) add(findChunk(spec));
    for (const id of ctx.idPrefixes) add(findChunkById(id));
    return picked;
  }
  // 법률과 시행규칙(위임 조문)은 어느 항목을 골라도 함께 본다
  add(findChunk(RULE));
  add(findChunk(LAW));
  add(findChunk({ number: ORDINANCE.number, article: '제8조' }));
  add(findChunk({ number: ORDINANCE.number, article: '제8조의2' }));
  for (const c of searchChunks('안전기준 주간작업 3명1조 야간작업 수집 운반 예외', { ordinanceNumber: ORDINANCE.number, limit: 3 })) add(c);
  return picked;
}

const cut = ({ source, link, docType, afterBase }) => ({ source, link, docType, afterBase });

export default async function handler(req, res) {
  if (req.method !== 'POST') return send(res, 405, { error: 'POST 요청만 받습니다.' });
  const { item: itemId, scene: sceneId, refresh } = await readBody(req);
  const scene = getScene(sceneId || getQuery(req).scene);
  const ord = scene.ordinance;
  const item = scene.items.find((x) => x.id === itemId);
  if (!item) return send(res, 404, { error: '알 수 없는 항목입니다.' });

  // 저장된 답이 있으면 AI를 부르지 않고 바로 보여 준다(「다시 분석」이면 새로 묻는다)
  const saveKey = `${scene.id}/${item.id}/v2`; // v2: 초안 검사를 넣은 뒤의 답(그 전에 저장된 답은 쓰지 않는다)
  if (scene.saveAnswers && !refresh) {
    const kept = await loadAnswer(saveKey);
    if (kept) return send(res, 200, { ...kept.response, saved: { at: kept.savedAt, storage: kept.storage, fromSaved: true } });
  }

  const chunks = context(item, scene);
  const allowed = new Map(chunks.map((c) => [c.id, publicChunk(c, 0, scene.id)]));
  const basis = {
    item: `${item.lawName} ${item.article} (${item.change}, 시행 ${item.enforced})`,
    ordinance: ord.label,
    ordinanceAfterBase: !!ord.shortNote,
    ordinanceNote: ord.shortNote,
  };
  // 장면 2: 현행 조례 전체 조문 번호 목록(삭제된 번호 포함)과 조례 작성 규칙을 함께 넘긴다
  const index = scene.articleIndex ? loadData(scene.articleIndex) : null;
  // 번호 충돌 검사에 쓸 이미 쓰인 조문 번호: 조문 목록 파일이 없으면 조례 조각에서 뽑는다
  const usedNumbers = index ? index.조문.map((a) => a.번호)
    : articleList(ord.number).map((a) => a.match(/^제\d+조(?:의\d+)?/)?.[0]).filter(Boolean);
  // 인용 항 번호 검사(장면 3): AI와 상관없이 서버 규칙으로 먼저 찾고, AI에게도 결과를 넘긴다
  const citations = scene.citeCheck ? checkCitations(scene.citeCheck) : [];
  const citeText = citations.length ? `[인용 항 점검 결과] (서버가 개정 전후 조문을 비교한 결과입니다. 이 결과와 다르게 쓰지 않습니다)\n${citationLines(citations)}\n\n` : '';
  const ordList = index
    ? `${index.조문.map((a) => (a.삭제 ? `${a.번호}(삭제)` : a.번호)).join(' / ')}\n(${index.번호}, 시행 ${index.시행일}, 조문 ${index.조문수}개. 「삭제」도 이미 쓰인 번호)` // 번호만 넘긴다(글자 수를 줄여 시간 안에 답하게)
    : articleList(ord.number).join(' / ');
  const rules = scene.writingRules ? `[조례 작성 규칙]\n${scene.writingRules.map((x) => `- ${x}`).join('\n')}\n\n` : '';
  const user = `[검토할 법령 변경]\n${basis.item}\n\n[연결 조례] ${ord.name} (${ord.label}, ${ord.state})\n\n[조례 조문 목록]\n${ordList}\n\n${rules}${citeText}[검색된 조문]\n` +
    chunks.map((c) => `id: ${c.id}\n문서 종류: ${c.meta['문서 종류']}\n출처: ${c.meta['화면용 출처']}\n${c.body.slice(0, 2000)}`).join('\n\n---\n\n');

  const check = (d) => {
    const bad = shapeProblem(d);
    if (bad) return bad;
    // 장면 2: 번호 충돌·상위 법령 위임 문장·단정 표현이 있으면 이 AI 답은 쓰지 않고 다음 AI로 넘긴다
    if (scene.checkDrafts) return checkDraft(d, usedNumbers);
    return '';
  };
  const r = await askAI(SYSTEM, user, check, { slots: scene.aiSlots });
  // 위임 문구를 원문 항에서 그대로 가져오는 장면(장면 3)
  const withDelegation = (res) => {
    if (!scene.delegation) return res;
    const dl = scene.delegation;
    let p = splitParagraphs(findChunk(dl.spec)?.body || '')[dl.paragraph] || '';
    if (dl.ho) p = hoText(p, `제${dl.ho}호`); // 호까지 가리키면 그 호만
    if (dl.fromText && p.includes(dl.fromText)) p = p.slice(p.indexOf(dl.fromText) + dl.fromText.length); // 「다만,」 뒤 단서만
    const text = p.replace(/^[①-⑳]\s*/, '').replace(/\s*<[^>]*>/g, '').trim();
    return text ? { ...res, conclusion: { ...res.conclusion, delegation: text, delegationArticle: scene.delegation.label } } : res;
  };
  const mapSources = (ids) => (Array.isArray(ids) ? ids : []).map((id) => allowed.get(id)).filter(Boolean).map(cut);
  const allSources = chunks.map((c) => cut(publicChunk(c, 0, scene.id)));

  if (!r.ok) {
    // 검사에 걸려 탈락한 AI가 있으면 그 이유를 알린다
    const caught = CHECK_LABELS.filter((l) => r.attempts.some((a) => String(a.reason || '').includes(`검사:`) && String(a.reason).includes(l)));
    return send(res, 200, {
      source: 'demo',
      checkFailed: caught.length > 0,
      reason: caught.length
        ? `AI 초안에 ${caught.join('·')}이 있어 검증된 초안을 보여 줍니다.`
        : 'AI 세 곳 모두 응답하지 못했습니다. 시연 값(예시)을 보여 줍니다.',
      attempts: r.attempts,
      basis,
      result: withDelegation(scene.demoAnalysis(item.id)),
      citations,
      sources: allSources,
    });
  }

  const d = r.data;
  // 위임 문구는 AI가 고르게 두지 않고 시행규칙 원문에서 그대로 가져온다(AI마다 엉뚱한 조문을 인용한 적이 있다)
  const ruleBody = findChunk(RULE)?.body || '';
  const quote = scene.context ? '' : (ruleBody.match(/다만,[^\n]*?그렇지 않다\./) || [''])[0];
  const conclusion = { ...d.conclusion, sources: mapSources(d.conclusion.sources) };
  // 판정은 정해진 세 가지 참고 의견 중 하나만 내보낸다. AI가 「개정해야 함」처럼 단정하면 「확인 필요」로 바꾼다.
  if (!VERDICTS.includes(String(conclusion.verdict || '').trim())) conclusion.verdict = '확인 필요';
  // 재량 항목(법이 「할 수 있다」로 정한 것)은 판정 배지를 「반영 검토 (재량)」으로 보여 준다(AI 글은 고치지 않는다)
  if (item.discretionary && conclusion.verdict === '개정 검토 필요') conclusion.verdictLabel = '반영 검토 (재량)';
  if (quote) {
    conclusion.delegation = quote.replace(/^다만,\s*/, '');
    conclusion.delegationArticle = '폐기물관리법 시행규칙 제16조의3 제2항 제3호 단서';
  }
  const result = withDelegation({
    conclusion,
    summary: d.summary || '',
    comparisons: (d.comparisons || [])
      .filter((c) => !/관련 없|해당 없/.test(`${c.status}${c.reason}`.slice(0, 40)))
      .map((c) => ({ ...c, sources: mapSources(c.sources) })),
    drafts: cleanDrafts(d.drafts).map((x) => ({ ...x, sources: mapSources(x.sources) })),
    // 자료에서 아직 확인되지 않은 것은 AI 답과 별도로 「확인할 점」 맨 앞에 붙인다
    cautions: [...scene.pending, ...(d.cautions || [])],
  });
  const response = { source: 'live', provider: r.provider, model: r.model, attempts: r.attempts, basis, result, citations, sources: allSources };
  if (scene.saveAnswers) {
    // AI가 실제로 답한 것만 저장한다(시연 값은 저장하지 않는다)
    const savedAt = new Date().toISOString();
    const storage = await saveAnswer(saveKey, { savedAt, storage: storageKind(), response });
    response.saved = { at: savedAt, storage, fromSaved: false };
  }
  send(res, 200, response);
}
