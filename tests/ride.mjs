// Run with node --test tests/ride.mjs on Node 24+.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Reef, Ride } from '../src/engine/reef.ts';

for (const size of ['fun', 'overhead', 'heavy']) {
  for (const tahiti of [true, false]) {
    test(`${size} ${tahiti ? 'Teahupoo' : 'Uluwatu'} neutral trim`, () => {
      const reef = Object.assign(new Reef(), {
        size,
        tahiti,
        distance: tahiti ? -10 : -54,
      });
      const board = new Ride();
      board.reset(reef);
      let covered = 0;
      for (let frame = 0; frame < 1800; frame++) {
        board.step(reef, 1 / 90, 0, 0, false, false);
        assert.ok(Number.isFinite(board.position.length()));
        assert.ok(board.normal.y > 0);
        if (board.tube) covered++;
      }
      assert.ok(covered < 1800);
      if (tahiti && size === 'heavy') assert.ok(covered > 90);
      if (!tahiti && size === 'fun') assert.equal(covered, 0);
    });
  }
  for (const pump of [true, false]) {
    test(`${size} ${pump ? 'launch' : 'lip snap'}`, () => {
      const reef = Object.assign(new Reef(), { size, distance: -54 });
      const board = new Ride();
      board.reset(reef);
      const actions = new Set();
      for (let i = 0; i < 450; i++) {
        board.step(
          reef,
          1 / 90,
          i > 120 && i < 280 ? 1 : 0,
          0,
          pump,
          i === 122,
        );
        actions.add(board.action);
      }
      assert.ok(actions.has(pump ? 'Launch' : 'Lip snap'));
      assert.equal(board.air, 0);
    });
  }
}

for (const size of ['fun', 'overhead', 'heavy']) {
  for (const tahiti of [true, false]) {
    test(`${size} ${tahiti ? 'Tahiti' : 'Bali'} hard rails, stalls and recovery`, () => {
      const reef = Object.assign(new Reef(), { size, tahiti });
      const ride = new Ride();
      ride.reset(reef);
      const point = ride.position.clone();
      for (let i = 0; i < 7200; i++) {
        const steer = [1, -1, 0, 1, 0, -1][Math.floor(i / 150) % 6];
        ride.step(
          reef,
          1 / 90,
          steer,
          i % 1800 < 900 ? -1 : 1,
          i % 700 < 320,
          i % 88 === 0,
        );
        const { low, high } = reef.limits(ride.x);
        assert.ok(ride.x >= 2.15 && ride.x <= 27);
        assert.ok(ride.u >= low && ride.u <= high);
        reef.point(reef.profile(ride.x), ride.u, point);
        assert.ok(ride.position.clone().sub(point).dot(ride.normal) > 0.055);
        assert.ok(ride.normal.y > 0 && ride.normal.z > 0);
      }
    });
  }
}

test('POV pinch gives time to drive clear and resets a caught rider', () => {
  let caught = 0,
    open = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const run = (drive) => {
      const r = Object.assign(new Reef(), {
        seed,
        tahiti: true,
        size: 'heavy',
        distance: -10,
      });
      const b = new Ride();
      b.reset(r);
      let warningAt = 0;
      for (let frame = 0; frame < 700 && !b.wipe; frame++) {
        b.step(
          r,
          1 / 90,
          0,
          drive && warningAt && frame - warningAt > 20 ? 1 : 0,
          false,
          false,
          true,
        );
        if (b.warning && !warningAt) warningAt = frame;
        if (frame < 180) assert.equal(b.wipe, 0);
      }
      return { b, r, warningAt };
    };
    const { b, r, warningAt } = run(false);
    if (!b.wipe) {
      open++;
      continue;
    }
    caught++;
    assert.ok(warningAt > 0);
    assert.equal(run(true).b.wipe, 0);
    for (let i = 0; i < 130; i++) b.step(r, 1 / 90, 0, 0, false, false, true);
    assert.equal(b.wipe, 0);
    assert.ok(b.age < 0.2);
  }
  assert.ok(caught > 0 && open > 0);
});

test('POV stall moves back under the lip and drive exits', () => {
  const r = Object.assign(new Reef(), {
    seed: 1,
    tahiti: true,
    size: 'heavy',
    distance: -10,
  });
  const b = new Ride();
  b.reset(r);
  b.x = 12;
  const run = (trim, n) => {
    for (let i = 0; i < n; i++) b.step(r, 1 / 90, 0, trim, false, false, true);
  };
  run(-1, 135);
  assert.ok(b.x < 10 && b.tube > 0);
  run(1, 210);
  assert.ok(!b.wipe && b.x > 13 && !b.tube);
});
