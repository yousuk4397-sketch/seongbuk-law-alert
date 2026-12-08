// 인용 항 점검(서버 규칙): 실제 사례 조각으로 판정이 맞는지 확인한다.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkCitations, judge, amountShift, hoText, splitParagraphs } from '../api/_citecheck.js';

test('지방세기본법 시행령 제62조의2: 조례가 인용한 제5항은 제6항으로 옮겨졌다', () => {
  const r = checkCitations({
    ordinanceNumber: '성북구 조례 제1595호', aliases: ['영', '지방세기본법 시행령'], article: '제62조의2',
    before: { number: '대통령령 제34351호', article: '제62조의2' }, after: { number: '대통령령 제35175호', article: '제62조의2' },
    beforeLabel: '개정 전', afterLabel: '개정 후',
  });
  const by = Object.fromEntries(r.map((x) => [`${x.article.match(/^제\d+조/)[0]}${x.paragraph}:${x.cited}`, x]));
  const p5 = by['제7조②:영 제62조의2제5항'];
  assert.equal(p5.status, '항 번호 이동');
  assert.equal(p5.movedTo, 6);
  assert.equal(p5.level, 'warn');
  assert.equal(by['제7조①:영 제62조의2제1항'].status, '그대로');
  assert.equal(by['제6조:영 제62조의2제2항제2호'].level, 'check'); // 배우자 합산 삭제: 문구 일부 바뀜
});

test('지방세법 제115조: 조례의 「10만원」은 개정 전 기준이고 개정 후는 「20만원」', () => {
  const r = checkCitations({
    ordinanceNumber: '성북구 조례 제1115호', aliases: ['법', '지방세법'], article: '제115조',
    before: { number: '법률 제14475호', article: '제115조' }, after: { number: '법률 제15292호', article: '제115조' },
    beforeLabel: '개정 전', afterLabel: '개정 후',
  });
  assert.equal(r.length, 1);
  assert.equal(r[0].article, '제8조(납기)');
  assert.equal(r[0].status, '인용한 기준 금액·기간 바뀜');
  assert.equal(r[0].level, 'warn');
  assert.match(r[0].suggestion, /10만원.*20만원/);
  assert.match(r[0].before.text, /^3\. 주택/); // 인용한 제3호만 보여 준다
});

test('judge: 같은 내용이 다른 항으로 옮겨지면 항 번호 이동', () => {
  const before = { 1: '① 신청서를 낸다.', 2: '② 구청장은 위촉한 사람 중에서 대리인을 선정한다.' };
  const after = { 1: '① 신청서를 낸다.', 2: '② 법인은 매출액 3억원 이하여야 한다.', 3: '③ 구청장은 위촉한 사람 중에서 대리인을 선정한다. <개정 2024.12.31>' };
  assert.deepEqual([judge(2, before, after).status, judge(2, before, after).movedTo], ['항 번호 이동', 3]);
  assert.equal(judge(1, before, after).status, '그대로');
});

test('amountShift: 조례에 개정 전 숫자가 없으면 경고하지 않는다', () => {
  assert.equal(amountShift('세액이 10만원 이하', '세액이 20만원 이하', '법에서 정한 금액 이하'), null);
  assert.deepEqual(amountShift('기한은 30일', '기한은 60일', '30일 안에 신고'), { old: ['30일'], new: ['60일'] });
});

test('hoText: 항 안에서 인용한 호만 꺼낸다', () => {
  const p = splitParagraphs('① 납기는 다음과 같다.\n1. 토지: 9월\n2. 건축물: 7월\n3. 주택: 7월과 9월')[1];
  assert.equal(hoText(p, '제2호'), '2. 건축물: 7월');
  assert.equal(hoText(p, ''), p);
});

test('개정 뒤 공포된 조례: 조례 문장이 개정 후 항과 맞으면 그대로, 개정 전 항과 맞으면 옛 번호로 판정', async () => {
  const { afterModeJudge } = await import('../api/_alerts.js');
  const bp = { 6: '⑥ 제1항부터 제5항까지에서 규정한 사항 외에 소유 재산의 평가 방법 등은 조례로 정한다.', 5: '⑤ 시장ㆍ군수ㆍ구청장은 특별시장이 위촉한 사람 중에서 대리인을 선정할 수 있다.' };
  const ap = { 6: '⑥ 시장ㆍ군수ㆍ구청장은 특별시장이 위촉한 사람 중에서 대리인을 선정할 수 있다. <개정 2024.12.31>', 7: '⑦ 제1항부터 제6항까지에서 규정한 사항 외에 소유 재산의 평가 방법 등은 조례로 정한다.' };
  // 2025년 정비된 납세자보호 조례 제38조②: 개정 후 제6항(선정 주체)을 맞게 인용
  assert.equal(afterModeJudge({ para: 6, snippet: '② 구청장은 영 제62조의2제6항에 따라 서울특별시장이 미리 위촉한 사람 중에서 선정대리인을 선정하고' }, bp, ap), null);
  // 옛 번호 그대로인 경우
  const r = afterModeJudge({ para: 6, snippet: '영 제62조의2제6항에 따라 소유 재산의 평가 방법은 다음과 같이 조례로 정한다' }, bp, ap);
  assert.equal(r.level, 'warn');
  assert.equal(r.movedTo, 7);
});

test('중요도 네 단계: 항 번호 이동은 개정 필요, 금액 바뀜은 개정 검토, 문구 조금은 단순 변경', async () => {
  const { gradeOf } = await import('../api/_citecheck.js');
  assert.equal(gradeOf({ status: '항 번호 이동', movedTo: 6 }), 'must');
  assert.equal(gradeOf({ status: '조 번호 이동 (제8조 → 제9조)' }), 'must');
  assert.equal(gradeOf({ status: '인용한 조가 삭제됨' }), 'must');
  assert.equal(gradeOf({ status: '인용한 기준 금액·기간 바뀜', shift: true }), 'review');
  assert.equal(gradeOf({ status: '항 내용 바뀜', level: 'warn' }), 'review');
  assert.equal(gradeOf({ status: '같은 항, 문구 일부 바뀜', same: 0.93 }), 'minor');
  assert.equal(gradeOf({ status: '인용한 조 문구 일부 바뀜', same: 0.7 }), 'review');
  assert.equal(gradeOf({ status: '그대로', level: 'ok' }), 'none');
});

test('중요도: 조례 위임이 빠지거나 법과 다른 기준이 남으면 개정 필요, 나이 기준도 숫자로 본다', async () => {
  const { gradeOf, amountShift } = await import('../api/_citecheck.js');
  assert.equal(gradeOf({ status: '조례 위임 없어짐', level: 'warn' }), 'must');
  assert.equal(gradeOf({ status: '법과 다른 기준이 조례에 남음', level: 'warn', shift: true }), 'must');
  assert.equal(gradeOf({ status: '인용하지 않은 조문에 개정 전 기준', level: 'warn', shift: true }), 'review');
  const s = amountShift('19세 이상 주민 중', '18세 이상 주민 중', '19세 이상의 외국인으로서');
  assert.deepEqual(s, { old: ['19세이상'], new: ['18세이상'] });
});
