// 인용 항 번호 검사: 조례가 상위 법령의 「제○조제○항」을 인용하고 있을 때, 상위 법령 개정으로 그 항의 내용이 바뀌거나 다른 항으로 옮겨졌는지 서버가 규칙으로 찾는다(AI를 쓰지 않는다).
// 예) 지방세기본법 시행령 제62조의2: 법인 기준 제3항이 신설되면서 뒤 항이 하나씩 밀렸다.
//     구세 기본 조례 제7조 제2항의 「영 제62조의2제5항」(선정 주체)은 개정 후 제5항(청구금액 2천만원)을 가리키게 된다.
import { clip } from './_util.js';
import { findChunk, articleChunks, cleanBody } from './_docs.js';

const CIRCLED = '①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳';
const circled = (n) => CIRCLED[n - 1] || `제${n}항`;

// 조문 본문을 항(①, ②, …)으로 나눈다. 반환: { 1: '…', 2: '…' }
export function splitParagraphs(body) {
  const out = {};
  let cur = 0;
  for (const line of cleanBody(body).split('\n')) {
    if (/^\s*\[[^\]]*\]\s*$/.test(line)) continue; // 「[본조신설 2019. 12. 31.]」 같은 조문 끝 표시는 항에 넣지 않는다
    const i = CIRCLED.indexOf(line.trim()[0]);
    if (i >= 0) cur = i + 1;
    if (cur) out[cur] = `${out[cur] ? `${out[cur]}\n` : ''}${line.trim()}`.trim();
  }
  return out;
}

// 비교용으로 다듬기: 항 번호·개정 표시·띄어쓰기·따옴표 차이는 무시한다
const norm = (t) => String(t || '')
  .replace(/<\s*(?:개정|신설|전문개정|본조신설)[^>]*>/g, '')
  .replace(/\[[^\]]*(?:신설|개정)[^\]]*\]/g, '')
  .replace(new RegExp(`[${CIRCLED}]`, 'g'), '')
  .replace(/제\d+항/g, '제○항')
  .replace(/[“”"‘’']/g, '')
  .replace(/\s+/g, '');

// 글자 두 개씩 묶어 얼마나 겹치는지(0~1)
export function similarity(a, b) {
  const x = norm(a), y = norm(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const grams = (s) => { const m = new Map(); for (let i = 0; i < s.length - 1; i++) { const g = s.slice(i, i + 2); m.set(g, (m.get(g) || 0) + 1); } return m; };
  const gx = grams(x), gy = grams(y);
  let both = 0;
  for (const [g, n] of gx) both += Math.min(n, gy.get(g) || 0);
  return (2 * both) / (x.length - 1 + y.length - 1);
}

const MOVED_MIN = 0.85; // 다른 항과 이만큼 같으면 「옮겨졌다」고 본다
const SAME_MIN = 0.97; // 같은 번호 항과 이만큼 같으면 「그대로」
const PART_MIN = 0.6; // 이만큼이면 「문구 일부 바뀜」

// 인용된 항 하나를 개정 전·후 본문으로 판정한다
export function judge(n, beforeParas, afterParas) {
  const before = beforeParas[n] || '';
  const after = afterParas[n] || '';
  if (!before) return { status: '확인 필요', level: 'check', note: `개정 전 조문에서 제${n}항을 찾지 못했습니다.` };
  const same = after ? similarity(before, after) : 0;
  let best = { n: 0, sim: 0 };
  for (const [k, text] of Object.entries(afterParas)) {
    const s = similarity(before, text);
    if (s > best.sim) best = { n: Number(k), sim: s };
  }
  if (best.n && best.n !== n && best.sim >= MOVED_MIN && best.sim - same > 0.15) {
    return { status: '항 번호 이동', level: 'warn', movedTo: best.n, same, best: best.sim };
  }
  if (!after) return { status: '항 없어짐', level: 'warn', same };
  if (same >= SAME_MIN) return { status: '그대로', level: 'ok', same };
  if (same >= PART_MIN) return { status: '같은 항, 문구 일부 바뀜', level: 'check', same };
  return { status: '항 내용 바뀜', level: 'warn', same };
}

// 항 안에서 「제3호」 줄만 꺼낸다(인용이 호까지 가리키면 그 호로 비교한다)
export function hoText(paraText, ho) {
  const n = String(ho || '').match(/\d+/)?.[0];
  if (!n) return paraText || '';
  const lines = String(paraText || '').split('\n').map((l) => l.trim());
  const i = lines.findIndex((l) => new RegExp(`^${n}\\.\\s`).test(l));
  if (i < 0) return paraText || '';
  const end = lines.findIndex((l, k) => k > i && /^\d+\.\s/.test(l));
  return lines.slice(i, end < 0 ? undefined : end).join('\n');
}

// 금액·기간·비율 기준이 바뀌었는데 조례에는 개정 전 숫자가 그대로 적혀 있는지
// 예) 법 제115조제1항제3호 단서 「10만원 이하」 → 「20만원 이하」, 조례 제8조 「10만원 이하」
// 나이 기준(「19세 이상」)도 기준 숫자로 본다
const AMOUNT = /\d+\s*세\s*(?:이상|이하|미만|초과)|\d[\d,]*(?:\.\d+)?\s*(?:억\s*\d*\s*천?만원|천만원|백만원|만원|억원|천원|원|개월|일|년|퍼센트|%)|\d+분의\s*\d+/g;
export const amounts = (t) => [...new Set((String(t || '').match(AMOUNT) || []).map((x) => x.replace(/[\s,]/g, '')))];
export function amountShift(beforeText, afterText, ordinanceText) {
  const b = amounts(beforeText), a = amounts(afterText), o = new Set(amounts(ordinanceText));
  const gone = b.filter((x) => !a.includes(x) && o.has(x));
  if (!gone.length) return null;
  return { old: gone, new: a.filter((x) => !b.includes(x)) };
}
const pretty = (x) => x.replace(/세(이상|이하|미만|초과)$/, '세 $1');
export const shiftText = (s) => `조례에 적힌 「${s.old.map(pretty).join('」, 「')}」은 개정 전 기준입니다.${s.new.length ? ` 개정 후 기준은 「${s.new.map(pretty).join('」, 「')}」입니다.` : ''} 조례 반영 검토`;

// 중요도 네 단계: must(개정 필요: 인용이 명백히 틀어짐) / review(개정 검토: 해석 필요) / minor(단순 변경: 문구만 조금) / none(영향 없음)
export const GRADE_RANK = { must: 0, review: 1, minor: 2, none: 3 };
export function gradeOf({ status = '', level = '', same, movedTo, shift } = {}) {
  if (movedTo || /번호 이동|항 없어짐|삭제됨|옛 항 번호|조례 위임 없어짐|법과 다른 기준/.test(status)) return 'must';
  if (shift || /금액|항 내용 바뀜|크게 바뀜|개정 뒤 공포 · 인용한 항 확인/.test(status)) return 'review';
  if (/일부 바뀜/.test(status)) return typeof same === 'number' && same < 0.85 ? 'review' : 'minor';
  if (/개정 뒤 조례가 고쳐짐/.test(status)) return 'minor';
  if (level === 'ok' || /그대로/.test(status)) return 'none';
  return level === 'warn' ? 'review' : 'minor';
}

const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const short = (t, k = 140) => { const s = String(t || '').replace(/\s*<\s*(?:개정|신설)[^>]*>/g, '').replace(/\s+/g, ' ').trim(); return clip(s, k); };

// cfg: { ordinanceNumber, aliases:['영', …], article:'제62조의2', lawLabel:'지방세기본법 시행령', before:{number,article}, after:{number,article}, beforeLabel, afterLabel }
// 반환: 조례에서 찾은 인용마다 { article, paragraph, cited, status, level, movedTo?, suggestion, before:{label,text}, after:{label,text}, moved?:{label,text} }
export function checkCitations(cfg) {
  const b = findChunk(cfg.before), a = findChunk(cfg.after);
  if (!b || !a) return [];
  const bp = splitParagraphs(b.body), ap = splitParagraphs(a.body);
  const re = new RegExp(`(?:${cfg.aliases.map(escRe).join('|')})\\s*${escRe(cfg.article)}\\s*제(\\d+)항((?:\\s*제\\d+호)?)`, 'g');
  const out = [];
  for (const c of articleChunks(cfg.ordinanceNumber)) {
    const paras = splitParagraphs(c.body);
    const units = Object.keys(paras).length ? Object.entries(paras) : [['', cleanBody(c.body)]];
    for (const [pn, text] of units) {
      for (const m of text.matchAll(re)) {
        const n = Number(m[1]);
        const j = judge(n, bp, ap);
        const ho = m[2].replace(/\s+/g, '');
        // 호까지 인용했으면 그 호의 글로 금액·기간 기준 변화를 본다
        const bScope = hoText(bp[n], ho), aScope = hoText(ap[n], ho);
        const shift = !j.movedTo ? amountShift(bScope, aScope, text) : null;
        if (shift) Object.assign(j, { status: '인용한 기준 금액·기간 바뀜', level: 'warn' });
        const fixed = j.movedTo ? m[0].replace(`제${n}항`, `제${j.movedTo}항`) : '';
        out.push({
          article: c.meta['조문'],
          paragraph: pn ? circled(Number(pn)) : '',
          cited: m[0].replace(/\s+/g, ' '),
          ho,
          status: j.status,
          level: j.level,
          grade: gradeOf({ status: j.status, level: j.level, same: j.same, movedTo: j.movedTo, shift: !!shift }),
          movedTo: j.movedTo || null,
          suggestion: shift ? shiftText(shift) : j.movedTo
            ? `「${m[0]}」을 「${fixed}」으로 정비 검토 (개정 후 제${n}항은 다른 내용입니다)`
            : j.level === 'warn' ? `인용한 제${n}항의 내용이 바뀌었습니다. 조례 문맥과 맞는지 검토`
              : j.level === 'check' ? `제${n}항 문구가 일부 바뀌었습니다. 인용 취지가 그대로인지 확인` : '정비할 것 없음',
          ordinanceText: short(text, 220),
          before: { label: `${cfg.beforeLabel} 제${n}항${ho}`, text: short(bScope, 1500) },
          after: { label: `${cfg.afterLabel} 제${n}항${ho}`, text: short(aScope, 1500) || '(없음)' },
          moved: j.movedTo ? { label: `${cfg.afterLabel} 제${j.movedTo}항`, text: short(ap[j.movedTo], 1500) } : null,
          source: c.meta['화면용 출처'],
          link: c.meta['원문 링크'] || '',
        });
      }
    }
  }
  return out;
}

// AI에게 넘길 요약 줄
export function citationLines(list) {
  return list.map((x) => `- ${x.article} ${x.paragraph}: 「${x.cited}」 → ${x.status}${x.level === 'warn' && !x.movedTo ? ` (${x.suggestion})` : ''}${x.movedTo ? ` (같은 내용이 개정 후 제${x.movedTo}항으로 옮겨짐)` : ''}. 개정 전: ${x.before.text} / 개정 후 같은 번호: ${x.after.text}`).join('\n');
}
