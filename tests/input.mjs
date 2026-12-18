import test from 'node:test';
import assert from 'node:assert/strict';
import { axes } from '../src/config/input.ts';
for (const [layout, keys] of [
  ['directional', 'WSDA'],
  ['classic', 'DAWS'],
]) {
  test(layout + ' maps face height and trim independently', () => {
    const [up, down, drive, stall] = keys.split('').map((k) => 'Key' + k);
    const read = (...held) => axes(layout, new Set(held), 0, 0);
    assert.deepEqual(read(up), [1, 0]);
    assert.deepEqual(read(down), [-1, 0]);
    assert.deepEqual(read(up, drive), [1, 1]);
    assert.deepEqual(read(stall, up), [1, -1]);
    assert.deepEqual(read(up, down, drive, stall), [0, 0]);
    const classic = layout === 'classic';
    assert.deepEqual(read('ArrowUp', 'ArrowLeft'), classic ? [-1, 1] : [1, -1]);
    assert.deepEqual(
      axes(layout, new Set(), -0.6, 0.8),
      classic ? [-0.6, 0.8] : [0.8, -0.6],
    );
  });
}
