// AI 초안 검사: 실제로 받은 허술한 답은 걸러 내고, 좋은 답은 통과시킨다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkDraft, numberConflicts, upperDelegation, vaguePosition, selfDelegation, assertive } from '../api/_draftcheck.js';

const art = (x) => `제8조(납기) 법 제115조제1항제3호 단서에 따라 주택에 대한 해당 연도에 부과할 재산세 세액이 ${x}인 경우에는 납기를 7월 16일부터 7월 31일까지로 하여 한꺼번에 부과·징수할 수 있다.`;
const good = {
  conclusion: { verdict: '개정 검토 필요', headline: '조례 제8조의 금액 반영을 검토할 필요가 있습니다.', target: '제8조: 10만원을 20만원으로 고치는 방향' },
  summary: '기준이 20만원으로 올랐습니다.',
  comparisons: [{ article: '제8조', status: '일부 있음', reason: '금액이 개정 전 기준입니다. 반영할지 검토가 필요합니다.' }],
  drafts: [
    { position: '제8조 중 「10만원」을 「20만원」으로 한다.', amendment: art('20만원 이하'), table: [{ current: art('10만원 이하'), proposed: art('20만원 이하') }] },
    { position: '제8조 중 「10만원 이하」를 「같은 단서에서 정한 금액 이하」로 한다.', amendment: art('같은 단서에서 정한 금액 이하'), table: [{ current: art('10만원 이하'), proposed: art('같은 단서에서 정한 금액 이하') }] },
  ],
};
// 2026. 12. 1. 미리보기에서 Groq가 실제로 낸 답(요약)
const bad = {
  conclusion: { verdict: '개정 검토 필요', headline: '주택 재산세 일시 부과 기준액을 법 개정에 맞춰 조정 필요', target: '제8조(납기) 조문 내용 수정' },
  summary: '', comparisons: [{ article: '제8조(납기)', status: '있음', reason: '기준액이 바뀌었으나 조례는 10만원' }],
  drafts: [
    { position: '제8조(납기)', amendment: art('20만원 이하'), table: [{ current: art('10만원 이하'), proposed: art('20만원 이하') }] },
    { position: '제8조(납기)', amendment: '제8조(납기) 법 제115조제1항제3호 단서에 따라 조례로 정하는 바에 따라 납기를 7월 16일부터 7월 31일까지로 하여 한꺼번에 부과·징수할 수 있다.', table: [{ current: '', proposed: '' }] },
  ],
};

test('좋은 답은 통과', () => assert.equal(checkDraft(good, ['제1조', '제8조', '제9조']), ''));

test('허술한 답은 개정 위치 불분명·자기 위임·단정 표현으로 탈락', () => {
  const r = checkDraft(bad, ['제1조', '제8조']);
  assert.match(r, /개정 위치 불분명/);
  assert.match(r, /조례 안의 자기 위임/);
  assert.match(r, /단정 표현\(조정 필요\)/);
});

test('번호 충돌: 이미 쓰인 번호(삭제 포함)로 신설·이동하면 걸린다', () => {
  const used = ['제8조', '제8조의2', '제8조의3'];
  assert.deepEqual(numberConflicts({ position: '제8조 다음에 제8조의3을 신설한다.' }, used), ['제8조의3 신설']);
  assert.deepEqual(numberConflicts({ position: '제8조 다음에 제8조의2를 신설하고, 종전 제8조의2와 제8조의3은 각각 제8조의3과 제8조의4로 한다.' }, used), []);
});

test('상위 법령 위임 문장은 문장 끝만 잡는다', () => {
  assert.deepEqual(upperDelegation({ amendment: '세부 기준은 시행규칙으로 정한다.' }), ['시행규칙으로 정한다']);
  assert.deepEqual(upperDelegation({ amendment: '대통령령으로 정하는 장소에서 수집한다.' }), []);
});

test('부정·물음의 「반드시」는 단정이 아니다', () => {
  assert.deepEqual(assertive({ conclusion: { headline: '반드시 고쳐야 하는 것은 아닙니다.' } }), []);
  assert.equal(vaguePosition({ position: '제7조제2항 중 「제5항」을 「제6항」으로 한다.' }), '');
  assert.deepEqual(selfDelegation({ amendment: '세부 사항은 규칙으로 정한다.' }), []);
});
