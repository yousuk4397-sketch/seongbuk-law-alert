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
