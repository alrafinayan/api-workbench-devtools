'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../logic.js');

const sample = {
  status: 'ok',
  data: {
    users: [
      { id: 1, name: 'Ayesha', email: 'ayesha@example.com', roles: ['admin'] },
      { id: 2, name: 'Rahim', email: 'rahim@example.com', roles: ['editor', 'viewer'] }
    ],
    total: 2
  },
  meta: { page: 1, 'trace-id': 'abc-123' }
};

test('parseJson parses valid JSON', () => {
  const r = L.parseJson('{"a": [1, 2, true, null]}');
  assert.equal(r.ok, true);
  assert.deepEqual(r.value, { a: [1, 2, true, null] });
});

test('parseJson reports a friendly error with line and column', () => {
  const r = L.parseJson('{\n  "a": 1,\n  "b": }\n}');
  assert.equal(r.ok, false);
  assert.ok(r.error.length > 0);
  assert.ok(r.line >= 1);
  assert.ok(r.column >= 1);
  assert.equal(typeof r.context, 'string');
});

test('parseJson rejects empty input', () => {
  assert.equal(L.parseJson('   ').ok, false);
  assert.equal(L.parseJson('').ok, false);
});

test('sortKeysDeep sorts keys at every depth without touching arrays order', () => {
  const sorted = L.sortKeysDeep({ b: 1, a: { d: 4, c: 3 }, list: [{ z: 1, y: 2 }] });
  assert.deepEqual(Object.keys(sorted), ['a', 'b', 'list']);
  assert.deepEqual(Object.keys(sorted.a), ['c', 'd']);
  assert.deepEqual(Object.keys(sorted.list[0]), ['y', 'z']);
  assert.equal(L.minifyJson(sorted), '{"a":{"c":3,"d":4},"b":1,"list":[{"y":2,"z":1}]}');
  assert.match(L.formatJson({ a: 1 }), /"a": 1/);
});

test('queryPath resolves dotted and indexed paths', () => {
  assert.deepEqual(L.queryPath(sample, '$.data.total'), [{ path: '$.data.total', value: 2 }]);
  assert.deepEqual(L.queryPath(sample, '$.data.users[1].name'),
    [{ path: '$.data.users[1].name', value: 'Rahim' }]);
  assert.deepEqual(L.queryPath(sample, '$'), [{ path: '$', value: sample }]);
  assert.deepEqual(L.queryPath(sample, '$.data.users[-1].id'),
    [{ path: '$.data.users[1].id', value: 2 }]);
});

test('queryPath supports wildcards and quoted keys', () => {
  const ids = L.queryPath(sample, '$.data.users[*].id');
  assert.deepEqual(ids.map((r) => r.value), [1, 2]);
  assert.deepEqual(ids.map((r) => r.path), ['$.data.users[0].id', '$.data.users[1].id']);
  assert.deepEqual(L.queryPath(sample, "$.meta['trace-id']"),
    [{ path: '$.meta["trace-id"]', value: 'abc-123' }]);
  assert.deepEqual(L.queryPath(sample, '$.data.users[0,1].id').map((r) => r.value), [1, 2]);
});

test('queryPath supports recursive descent ..key', () => {
  const names = L.queryPath(sample, '$..name');
  assert.deepEqual(names.map((r) => r.value), ['Ayesha', 'Rahim']);
  assert.deepEqual(L.queryPath(sample, '$..missing'), []);
  assert.deepEqual(L.queryPath(sample, '$.nope.deeper'), []);
});

test('queryPath throws a readable error for malformed queries', () => {
  assert.throws(() => L.queryPath(sample, 'data.users'), /start with \$/);
  assert.throws(() => L.queryPath(sample, '$.data['), /Unclosed/);
  assert.throws(() => L.queryPath(sample, ''), /empty/);
});

test('searchPaths finds keys and values case-insensitively', () => {
  const byKey = L.searchPaths(sample, 'EMAIL');
  assert.equal(byKey.length, 2);
  assert.ok(byKey.every((r) => r.matchType === 'key'));
  const byValue = L.searchPaths(sample, 'rahim');
  assert.ok(byValue.some((r) => r.path === '$.data.users[1].name' && r.matchType === 'value'));
  assert.deepEqual(L.searchPaths(sample, ''), []);
  assert.deepEqual(L.searchPaths(sample, 'zzz-no-match'), []);
});

test('diffJson reports added, removed and changed paths', () => {
  const before = { a: 1, b: { c: 2, gone: true }, list: [1, 2] };
  const after = { a: 9, b: { c: 2, fresh: 'x' }, list: [1, 3, 4] };
  const diff = L.diffJson(before, after);
  const byPath = Object.fromEntries(diff.map((d) => [d.path, d]));
  assert.deepEqual(byPath['$.a'], { path: '$.a', type: 'changed', oldValue: 1, newValue: 9 });
  assert.equal(byPath['$.b.gone'].type, 'removed');
  assert.equal(byPath['$.b.fresh'].type, 'added');
  assert.equal(byPath['$.b.fresh'].newValue, 'x');
  assert.equal(byPath['$.list[1]'].type, 'changed');
  assert.equal(byPath['$.list[2]'].type, 'added');
  assert.deepEqual(L.diffJson(before, JSON.parse(JSON.stringify(before))), []);
});

test('diffJson handles type changes at the root', () => {
  assert.deepEqual(L.diffJson({ a: 1 }, [1]),
    [{ path: '$', type: 'changed', oldValue: { a: 1 }, newValue: [1] }]);
});

test('generateTypeScript builds nested interfaces', () => {
  const ts = L.generateTypeScript(sample, 'UsersResponse');
  assert.match(ts, /export interface UsersResponse \{/);
  assert.match(ts, /status: string;/);
  assert.match(ts, /data: Data;/);
  assert.match(ts, /export interface Data \{/);
  assert.match(ts, /users: User\[\];/);
  assert.match(ts, /export interface User \{/);
  assert.match(ts, /id: number;/);
  assert.match(ts, /roles: string\[\];/);
  assert.match(ts, /"trace-id": string;/);
});

test('generateTypeScript marks merged optional keys and unions', () => {
  const ts = L.generateTypeScript(
    { items: [{ id: 1, note: 'x' }, { id: 2 }], score: null, mixed: [1, 'two'] },
    'Payload'
  );
  assert.match(ts, /note\?: string;/);
  assert.match(ts, /score: null;/);
  assert.match(ts, /mixed: \(number \| string\)\[\];/);
  assert.match(L.generateTypeScript([1, 2], 'Ids'), /export type Ids = number\[\];/);
  assert.match(L.generateTypeScript('hi', 'Greeting'), /export type Greeting = string;/);
});

test('jsonStats counts depth, keys, types and arrays', () => {
  const stats = L.jsonStats(sample);
  assert.equal(stats.typeCounts.array, 3); // users + 2 roles arrays
  assert.equal(stats.typeCounts.string, 9); // status, 2 names, 2 emails, 3 roles, trace-id
  assert.equal(stats.maxArrayLength, 2);
  assert.ok(stats.depth >= 4);
  assert.ok(stats.keyCount >= 10);
  assert.ok(stats.arrayLengths.some((a) => a.path === '$.data.users' && a.length === 2));
  assert.equal(L.jsonStats(42).depth, 0);
  assert.equal(L.jsonStats({}).depth, 1);
  assert.equal(L.jsonStats({ a: { b: 1 } }).depth, 2);
});
