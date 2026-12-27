'use strict';
// The crop rectangle stays inside the picture however it is dragged.
const test = require('node:test');
const assert = require('node:assert');
const { drag, between, whole } = require('../src/renderer/crop.js');

test('moving and sizing stop at the picture’s edges', () => {
  const r = { x: 10, y: 10, width: 50, height: 40 };
  assert.deepStrictEqual(drag(r, 'move', 1000, -1000, 100, 80), { x: 50, y: 0, width: 50, height: 40 });
  assert.deepStrictEqual(drag(r, 'se', 1000, 1000, 100, 80), { x: 10, y: 10, width: 90, height: 70 });
  assert.deepStrictEqual(drag(r, 'w', 1000, 0, 100, 80), { x: 59, y: 10, width: 1, height: 40 });
});

test('a rectangle can be drawn from any corner, and is at least one pixel', () => {
  assert.deepStrictEqual(between({ x: 60, y: 70 }, { x: -5, y: 20 }, 100, 80), { x: 0, y: 20, width: 60, height: 50 });
  assert.deepStrictEqual(whole(between({ x: 100, y: 80 }, { x: 100, y: 80 }, 100, 80)), { x: 99, y: 79, width: 1, height: 1 });
});
