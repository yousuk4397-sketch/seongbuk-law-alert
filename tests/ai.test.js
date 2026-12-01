// AI 답 읽기: Claude 가 초안 목록을 줄바꿈이 섞인 JSON 글자로 보내도 목록으로 읽는다
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unwrapStrings, parseJson, repairJson } from '../api/_ai.js';

test('문자열 안의 줄바꿈이 섞인 초안 목록을 목록으로 되돌린다', () => {
  const drafts = '[{"title":"1안","amendment":"제8조(납기)\n1. 토지\n2. 주택"},{"title":"2안","amendment":"제8조\t단서"}]';
  const r = unwrapStrings({ drafts, cautions: ['그대로'] });
  assert.equal(Array.isArray(r.drafts), true);
  assert.equal(r.drafts.length, 2);
  assert.equal(r.drafts[0].amendment, '제8조(납기)\n1. 토지\n2. 주택');
  assert.deepEqual(r.cautions, ['그대로']);
});

test('문자열 밖의 줄바꿈은 그대로 둔다', () => {
  assert.equal(repairJson('{\n "a": "x\ny"\n}'), '{\n "a": "x\\ny"\n}');
  assert.deepEqual(parseJson('```json\n{"a": "첫줄\n둘째줄"}\n```'), { a: '첫줄\n둘째줄' });
});

test('신구조문대비표가 따옴표 처리 없이 한 번 더 글자로 감싸인 경우도 읽는다', () => {
  const drafts = '[{"title":"1안","table":"[{"current":"(신설)","proposed":"제10조의4(지원) 규칙으로 정한다."}]","tradeoff":"장점"},{"title":"2안","table":"[{"current":"현행","proposed":"개정\n(신설)"}]"}]';
  const r = unwrapStrings({ drafts });
  assert.equal(r.drafts.length, 2);
  assert.equal(r.drafts[0].table[0].proposed, '제10조의4(지원) 규칙으로 정한다.');
  assert.equal(r.drafts[0].tradeoff, '장점');
  assert.equal(r.drafts[1].table[0].proposed, '개정\n(신설)');
});

test('「[본조신설」처럼 [로 시작하는 보통 글자는 건드리지 않는다', () => {
  assert.deepEqual(parseJson('{"a":"[본조신설 2019. 12. 31.]","b":[1]}'), { a: '[본조신설 2019. 12. 31.]', b: [1] });
});
