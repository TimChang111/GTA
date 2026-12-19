import test from 'node:test';
import assert from 'node:assert/strict';
import { createVehicleState, speedToKmh, stepVehicle } from './vehicle';

const IDLE_INPUT = {
  forward: false,
  backward: false,
  left: false,
  right: false,
  brake: false,
};

test('vehicle accelerates forward along heading direction', () => {
  let state = createVehicleState(0, 0, Math.PI / 2); // Heading +X
  for (let i = 0; i < 20; i++) {
    state = stepVehicle(state, { ...IDLE_INPUT, forward: true }, 0.05);
  }
  assert.ok(state.speed > 10);
  assert.ok(state.x > 5, `Expected movement along +X, got x=${state.x}`);
  assert.ok(Math.abs(state.z) < 0.01);
  assert.ok(speedToKmh(state.speed) > 35);
});

test('vehicle steers left when moving forward and inverts steer when reversing', () => {
  let forwardCar = createVehicleState(0, 0, 0);
  for (let i = 0; i < 10; i++) {
    forwardCar = stepVehicle(forwardCar, { ...IDLE_INPUT, forward: true, left: true }, 0.05);
  }
  assert.ok(forwardCar.heading > 0, 'Left steer while moving forward should increase heading');

  let reverseCar = createVehicleState(0, 0, 0);
  for (let i = 0; i < 10; i++) {
    reverseCar = stepVehicle(reverseCar, { ...IDLE_INPUT, backward: true, left: true }, 0.05);
  }
  assert.ok(reverseCar.heading < 0, 'Left steer while reversing should turn tail left (decrease heading)');
});

test('stepVehicle clamps abnormally large dt values safely', () => {
  const start = createVehicleState(0, 0, 0);
  const next = stepVehicle(start, { ...IDLE_INPUT, forward: true }, 10.0);
  // Clamped to 0.05s -> speed <= 19 * 0.05 = 0.95 m/s
  assert.ok(next.speed <= 1.0);
});
