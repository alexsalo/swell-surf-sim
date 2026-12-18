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
