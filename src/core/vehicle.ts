export interface VehicleState {
  x: number;
  z: number;
  heading: number; // Radians around +Y; forward is (sin(heading), 0, cos(heading))
  speed: number; // m/s (positive = forward, negative = reverse)
  steerAngle: number; // Visual front wheel angle in radians
  wheelSpin: number; // Cumulative wheel rotation in radians
  braking: boolean;
}

export interface VehicleInput {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  brake: boolean;
}

const MAX_FORWARD_SPEED = 32; // ~115 km/h
const MAX_REVERSE_SPEED = 11; // ~40 km/h
const ACCELERATION = 19; // m/s^2
const REVERSE_ACCEL = 12; // m/s^2
const BRAKE_DECEL = 32; // m/s^2
const COAST_DRAG = 5.5; // m/s^2
const MAX_STEER_RATE = 2.25; // rad/s
const MAX_VISUAL_STEER = 0.45; // rad
const WHEEL_RADIUS = 0.36; // meters

export function createVehicleState(x: number, z: number, heading: number): VehicleState {
  return {
    x,
    z,
    heading,
    speed: 0,
    steerAngle: 0,
    wheelSpin: 0,
    braking: false,
  };
}

export function stepVehicle(
  state: VehicleState,
  input: VehicleInput,
  rawDt: number,
  boundaryRadius = 640,
): VehicleState {
  const dt = Math.min(Math.max(rawDt, 0), 0.05);
  let { x, z, heading, speed, steerAngle, wheelSpin } = state;

  let braking = false;

  // Longitudinal speed dynamics
  if (input.brake) {
    braking = true;
    const decel = BRAKE_DECEL * dt;
    if (Math.abs(speed) <= decel) speed = 0;
    else speed -= Math.sign(speed) * decel;
  } else if (input.forward && !input.backward) {
    if (speed < -0.5) {
      braking = true;
      speed = Math.min(0, speed + BRAKE_DECEL * dt);
    } else {
      speed = Math.min(MAX_FORWARD_SPEED, speed + ACCELERATION * dt);
    }
  } else if (input.backward && !input.forward) {
    if (speed > 0.5) {
      braking = true;
      speed = Math.max(0, speed - BRAKE_DECEL * dt);
    } else {
      speed = Math.max(-MAX_REVERSE_SPEED, speed - REVERSE_ACCEL * dt);
    }
  } else {
    // Natural rolling drag
    const drag = COAST_DRAG * dt;
    if (Math.abs(speed) <= drag) speed = 0;
    else speed -= Math.sign(speed) * drag;
  }

  // Steering input: +1 = left (counter-clockwise around +Y), -1 = right (clockwise around +Y)
  const steerDir = (input.left ? 1 : 0) - (input.right ? 1 : 0);
  const targetVisualSteer = steerDir * MAX_VISUAL_STEER;
  const steerBlend = 1 - Math.exp(-14 * dt);
  steerAngle += (targetVisualSteer - steerAngle) * steerBlend;

  if (Math.abs(speed) > 0.15 && steerDir !== 0) {
    const speedFactor = Math.min(1, Math.abs(speed) / 4.5);
    const highSpeedDamp = 1 / (1 + Math.abs(speed) * 0.025);
    const directionSign = speed >= 0 ? 1 : -1;
    heading += steerDir * directionSign * MAX_STEER_RATE * speedFactor * highSpeedDamp * dt;
  }

  // Advance position along heading vector
  x += Math.sin(heading) * speed * dt;
  z += Math.cos(heading) * speed * dt;

  // Softly clamp to extended loaded map area so user doesn't get lost in outer fog
  x = Math.max(-boundaryRadius, Math.min(boundaryRadius, x));
  z = Math.max(-boundaryRadius, Math.min(boundaryRadius, z));

  wheelSpin += (speed * dt) / WHEEL_RADIUS;

  return {
    x,
    z,
    heading,
    speed,
    steerAngle,
    wheelSpin,
    braking,
  };
}

export function speedToKmh(speedMetersPerSec: number): number {
  return Math.round(Math.abs(speedMetersPerSec) * 3.6);
}
