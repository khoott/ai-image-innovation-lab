const { test } = require('node:test');
const assert = require('node:assert/strict');
const { cell, edit, diff } = require('./pixels.js');

test('odd dimensions partition into four columns and three rows', () => {
  assert.equal(cell(0, 0, 7, 5), 0);
  assert.equal(cell(6, 4, 7, 5), 11);
  assert.equal(new Set(Array.from({length: 35}, (_, i) => cell(i % 7, Math.floor(i / 7), 7, 5))).size, 12);
});

test('fill and erase preserve unmasked RGBA and keep the source intact', () => {
  const original = Uint8ClampedArray.of(20, 30, 40, 128, 50, 60, 70, 255);
  const mask = Uint8Array.of(0, 1);
  const filled = edit(original, mask, [255, 0, 0, 255]);
  assert.deepEqual([...filled], [20, 30, 40, 128, 255, 0, 0, 255]);
  assert.deepEqual(diff(original, filled, mask), { inside: 1, outside: 0 });
  assert.deepEqual([...edit(filled, mask, [0, 0, 0, 0])], [20, 30, 40, 128, 0, 0, 0, 0]);
  assert.deepEqual([...original], [20, 30, 40, 128, 50, 60, 70, 255]);
  filled[3] = 255;
  assert.equal(diff(original, filled, mask).outside, 1);
});
