import test from 'node:test';
import assert from 'node:assert/strict';
import { computeGear, createVehicleState, speedToKmh, stepVehicle } from './vehicle';

const IDLE_INPUT = {
  forward: false,
  backward: false,
  left: false,
  right: false,
  brake: false,
};

test('vehicle accelerates briskly toward ~160 km/h and shifts gears up to 6', () => {
  let state = createVehicleState(0, 0, Math.PI / 2); // Heading +X
  for (let i = 0; i < 220; i++) {
    state = stepVehicle(state, { ...IDLE_INPUT, forward: true }, 0.05);
  }
  const kmh = speedToKmh(state.speed);
  assert.ok(kmh >= 148 && kmh <= 165, `Expected top speed near 160 km/h, got ${kmh}`);
  assert.equal(state.gear, '6');
  assert.ok(state.x > 250, `Expected long forward travel along +X, got x=${state.x}`);
  assert.ok(Math.abs(state.z) < 0.05);
});

test('vehicle does not rotate in place when stationary', () => {
  let state = createVehicleState(0, 0, 0);
  for (let i = 0; i < 20; i++) {
    state = stepVehicle(state, { ...IDLE_INPUT, left: true }, 0.05);
  }
  assert.equal(state.heading, 0);
  assert.equal(state.gear, 'N');
});

test('vehicle steers left when moving forward and inverts steer when reversing', () => {
  let forwardCar = createVehicleState(0, 0, 0);
  for (let i = 0; i < 12; i++) {
    forwardCar = stepVehicle(forwardCar, { ...IDLE_INPUT, forward: true, left: true }, 0.05);
  }
  assert.ok(forwardCar.heading > 0, 'Left steer while moving forward should increase heading');

  let reverseCar = createVehicleState(0, 0, 0);
  for (let i = 0; i < 12; i++) {
    reverseCar = stepVehicle(reverseCar, { ...IDLE_INPUT, backward: true, left: true }, 0.05);
  }
  assert.ok(reverseCar.heading < 0, 'Left steer while reversing should decrease heading');
  assert.equal(reverseCar.gear, 'R');
});

test('Space handbrake triggers drift lateral slip and exit mini-boost on release', () => {
  let state = createVehicleState(0, 0, 0);
  // Build speed
  for (let i = 0; i < 35; i++) {
    state = stepVehicle(state, { ...IDLE_INPUT, forward: true }, 0.05);
  }
  // Hold handbrake + left steer
  for (let i = 0; i < 12; i++) {
    state = stepVehicle(
      state,
      { ...IDLE_INPUT, forward: true, left: true, brake: true },
      0.05,
    );
  }
  assert.equal(state.drifting, true);
  assert.ok(Math.abs(state.lateralSpeed) > 1.5, `Expected lateral slip, got ${state.lateralSpeed}`);
  assert.ok(state.driftCharge >= 0.28);

  // Release handbrake while holding throttle -> triggers exit boost
  for (let i = 0; i < 8; i++) {
    state = stepVehicle(state, { ...IDLE_INPUT, forward: true }, 0.05);
  }
  assert.ok(state.boostTimer > 0, 'Expected post-drift exit boost after releasing Space');
});

test('computeGear maps speeds cleanly to R/N/1-6', () => {
  assert.equal(computeGear(-5), 'R');
  assert.equal(computeGear(0), 'N');
  assert.equal(computeGear(5), '1');
  assert.equal(computeGear(14), '2');
  assert.equal(computeGear(42), '6');
});
