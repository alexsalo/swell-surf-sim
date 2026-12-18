import test from 'node:test';
import assert from 'node:assert/strict';
import { Ride, Reef } from '../src/engine/reef.ts';

function run(height = 6.5, hz = 120) {
  const r = new Reef(),
    b = new Ride();
  r.swell = [height, 7.25];
  b.reset(r);
  r.seed = 2;
  const step = (steer = 0, trim = 0, air = false, tap = false) => {
    b.step(r, 1 / hz, steer, trim, air, tap);
    assert.ok(Number.isFinite(b.position.length()));
  };
  function until(done, controls = [], seconds = 4) {
    for (let i = 0; i < hz * seconds; i++) {
      if (done()) return;
      step(...controls);
    }
    assert.fail(
      'Timeout ' + JSON.stringify([b.action, b.u, b.x, b.age, b.wipe]),
    );
  }
  function catchWave() {
    until(() => b.ready);
    for (let i = 0; i < 3; i++) {
      step(0, 0, false, true);
      until(() => b.stroke === 0);
    }
    until(() => !b.paddling);
    assert.equal(b.action, 'Takeoff');
  }
  return { b, r, step, until, catchWave };
}
test('early strokes miss the wave and bring in the next swell', () => {
  const { b, r, step, until } = run();
  for (let i = 0; i < 400; i++) step(0, 0, false, i % 50 === 0);
  until(() => b.miss);
  until(() => !b.wipe);
  assert.ok(b.paddling);
  assert.equal(r.height, 7.25);
});
for (const height of [5.1, 6.6, 8.2]) {
  for (const [name, trim, launch] of [
    ['Snap', 0, false],
    ['Floater', 1, false],
    ['Air 360', 1, true],
    ['Air', 1, true],
  ]) {
    test(height + 'm ' + name, () => {
      const { b, until, catchWave } = run(height);
      catchWave();
      until(() => b.age > 1.2);
      if (launch) {
        until(() => b.flight > 0, [1, trim, true]);
        until(() => !b.flight, [name === 'Air' ? 0 : 1]);
      } else until(() => b.action === name, [1, trim]);
      assert.equal(b.action, name);
      assert.equal(b.wipe, 0);
    });
  }
  test(height + 'm bottom turn and shoulder cutback', () => {
    const { b, until, catchWave } = run(height);
    catchWave();
    until(() => b.u < 0.24, [-1, 1]);
    until(() => b.action === 'Bottom turn', [1, 1]);
    until(() => b.x > 12 && b.timer <= 0.4, [0, 1]);
    until(() => b.turn > 0, [1, -1]);
    until(() => !b.turn);
    assert.equal(b.action, 'Cutback');
    assert.equal(b.wipe, 0);
  });
}
test('oversteer down the face, fall and return to lineup', () => {
  const { b, until, catchWave } = run();
  catchWave();
  until(() => b.wipe > 0, [-1]);
  assert.equal(b.action, 'Wipeout');
  until(() => b.paddling);
  assert.equal(b.paddles, 0);
});
test('a half rotation on landing causes a fall', () => {
  const { b, until, catchWave } = run();
  catchWave();
  until(() => b.age > 1.2);
  until(() => b.flight > 0, [1, 1, true]);
  until(() => b.rotation > 0.45, [1]);
  until(() => !b.flight);
  assert.ok(b.wipe);
});

test('respawn and first frame keep the board at the same lineup position', () => {
  const { b, step } = run();
  const before = b.position.clone();
  step();
  assert.ok(before.distanceTo(b.position) < 0.06);
});
test('board travel is continuous during paddle, drop and neutral trim', () => {
  const { b, step } = run(8.2);
  const prev = b.position.clone();
  for (let i = 0; i < 1200; i++) {
    step(0, 0, false, b.ready && i % 42 === 0);
    assert.ok(prev.distanceTo(b.position) < 0.36);
    prev.copy(b.position);
  }
  assert.ok(!b.wipe && !b.paddling);
});

for (const spot of ['uluwatu', 'teahupoo', 'jaws']) {
  test(spot + ' practice, recovery on the flats, snap and respawn', () => {
    const { r, b, step, until } = run();
    r.select(spot);
    r.skip = true;
    r.swell = [r.config.min + r.config.range, r.config.min];
    b.reset(r);
    r.seed = 2;
    assert.ok(!b.paddling && b.speed > 0);
    until(() => b.danger > 1.2, [-1]);
    assert.equal(b.action, 'Turn up the face');
    until(() => b.action === 'Snap', [1]);
    assert.equal(b.wipe, 0);
    b.fall();
    until(() => !b.wipe);
    assert.equal(r.height, r.config.min);
    assert.ok(!b.paddling && b.speed > 0);
    r.skip = false;
    b.reset(r);
    step();
    assert.ok(b.paddling);
  });
}
test('a wider Bali wall, hollow Tahiti lip and bigger, faster Maui peak', () => {
  const [bali, tahiti, maui] = ['uluwatu', 'teahupoo', 'jaws'].map((s) => {
    const r = new Reef();
    r.select(s);
    return r;
  });
  assert.ok(bali.profile(5).width > tahiti.profile(5).width);
  assert.ok(tahiti.profile(5).curl > maui.profile(5).curl);
  assert.ok(maui.height > tahiti.height && maui.peel > tahiti.peel);
});
