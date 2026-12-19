import test from 'node:test';
import assert from 'node:assert/strict';
import { axes } from '../src/config/input.ts';

const read = (...held) => axes(new Set(held), 0, 0);

test('W/S control height and D/A control trim', () => {
  assert.deepEqual(read('KeyW'), [1, 0]);
  assert.deepEqual(read('KeyS'), [-1, 0]);
  assert.deepEqual(read('KeyW', 'KeyD'), [1, 1]);
  assert.deepEqual(read('KeyA', 'KeyW'), [1, -1]);
  assert.deepEqual(read('KeyW', 'KeyS', 'KeyD', 'KeyA'), [0, 0]);
});

test('arrows and stick follow the same directions', () => {
  assert.deepEqual(read('ArrowUp', 'ArrowLeft'), [1, -1]);
  assert.deepEqual(read('ArrowDown', 'ArrowRight'), [-1, 1]);
  assert.deepEqual(axes(new Set(), -0.6, 0.8), [0.8, -0.6]);
});

test('Shift feathers the rail without reducing drive or touch pressure', () => {
  assert.deepEqual(read('ShiftLeft', 'KeyW', 'KeyD'), [0.45, 1]);
  assert.deepEqual(read('ShiftRight', 'ArrowDown'), [-0.45, 0]);
  assert.deepEqual(axes(new Set(['ShiftLeft']), 0.2, 0.7), [0.7, 0.2]);
});
