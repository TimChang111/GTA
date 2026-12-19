export type GearLabel = 'R' | 'N' | '1' | '2' | '3' | '4' | '5' | '6';

export interface VehicleState {
  x: number;
  z: number;
  vx: number; // World-space X velocity (m/s)
  vz: number; // World-space Z velocity (m/s)
  heading: number; // Radians around +Y; forward is (sin(heading), 0, cos(heading))
  speed: number; // Signed longitudinal speed along heading (m/s)
  lateralSpeed: number; // Signed lateral slip velocity along right vector (m/s)
  yawRate: number; // Current angular velocity (rad/s)
  steerAngle: number; // Visual front wheel angle in radians
  wheelSpin: number; // Cumulative wheel rotation in radians
  braking: boolean; // True when brake/reverse-stop or handbrake active
  drifting: boolean; // True when sliding with reduced rear grip
  driftCharge: number; // Seconds spent in active drift for exit mini-boost
  boostTimer: number; // Remaining seconds of post-drift exit boost
  slipAngle: number; // Radians between heading and velocity
  pitch: number; // Visual chassis pitch (negative = squat back on accel, positive = dive on brake)
  roll: number; // Visual chassis roll (lateral lean on cornering/drifting)
  gear: GearLabel;
}

export interface VehicleInput {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  brake: boolean; // Space / DRIFT handbrake button
}

// Taipei Rush-inspired arcade tuning (~160 km/h top speed)
const MAX_FORWARD_SPEED = 44.5; // ~160 km/h
const MAX_BOOST_SPEED = 49.0; // ~176 km/h briefly after drift exit
const MAX_REVERSE_SPEED = 12.5; // ~45 km/h
const LAUNCH_ACCEL = 24.0; // Snappy off-the-line launch (m/s^2)
const BRAKE_DECEL = 36.0; // Strong reassuring brake deceleration (m/s^2)
const HANDBRAKE_DECEL = 11.5; // Mild speed scrub during drift to maintain slide momentum
const REVERSE_ACCEL = 13.5;
const COAST_DRAG = 4.2;
const AERO_DRAG = 0.0009;
const BOOST_ACCEL = 15.5;

const NORMAL_LATERAL_GRIP = 9.8; // Crisp arcade cornering grip
const DRIFT_LATERAL_GRIP = 2.05; // Tail swings out smoothly during handbrake drift
const DRIFT_RECOVER_GRIP = 4.8;

const BASE_TURN_RATE = 2.45; // rad/s peak steering yaw rate
const DRIFT_TURN_MULT = 1.32; // Easier to kick & hold drift angle
const MAX_VISUAL_STEER = 0.48; // rad
const WHEEL_RADIUS = 0.36; // meters

export function computeGear(speedMetersPerSec: number): GearLabel {
  if (speedMetersPerSec < -0.6) return 'R';
  const kmh = Math.abs(speedMetersPerSec) * 3.6;
  if (kmh < 1.2) return 'N';
  if (kmh < 28) return '1';
  if (kmh < 56) return '2';
  if (kmh < 84) return '3';
  if (kmh < 112) return '4';
  if (kmh < 138) return '5';
  return '6';
}

export function createVehicleState(x: number, z: number, heading: number): VehicleState {
  return {
    x,
    z,
    vx: 0,
    vz: 0,
    heading,
    speed: 0,
    lateralSpeed: 0,
    yawRate: 0,
    steerAngle: 0,
    wheelSpin: 0,
    braking: false,
    drifting: false,
    driftCharge: 0,
    boostTimer: 0,
    slipAngle: 0,
    pitch: 0,
    roll: 0,
    gear: 'N',
  };
}

export function stepVehicle(
  state: VehicleState,
  input: VehicleInput,
  rawDt: number,
  boundaryRadius = Infinity,
): VehicleState {
  const dt = Math.min(Math.max(rawDt, 0), 0.05);
  let {
    x,
    z,
    vx,
    vz,
    heading,
    yawRate,
    steerAngle,
    wheelSpin,
    driftCharge,
    boostTimer,
    pitch,
    roll,
  } = state;

  const sinH = Math.sin(heading);
  const cosH = Math.cos(heading);
  // Right vector in XZ for forward = (sinH, cosH) -> right = (cosH, -sinH)
  const rightX = cosH;
  const rightZ = -sinH;

  // Decompose current world velocity into vehicle-local longitudinal & lateral components
  let fwdSpeed = vx * sinH + vz * cosH;
  let latSpeed = vx * rightX + vz * rightZ;

  // Detect active drift recovery & release mini-boost
  const wasDrifting = state.drifting;
  const handbrake = input.brake;
  const steerDir = (input.left ? 1 : 0) - (input.right ? 1 : 0);

  if (boostTimer > 0) {
    boostTimer = Math.max(0, boostTimer - dt);
  }

  let braking = false;
  let longitudinalAccel = 0;

  // Longitudinal dynamics (snappy launch tapering smoothly up to ~160 km/h)
  if (input.forward && !input.backward) {
    if (fwdSpeed < -0.6) {
      braking = true;
      longitudinalAccel = BRAKE_DECEL;
    } else {
      const cap = boostTimer > 0 ? MAX_BOOST_SPEED : MAX_FORWARD_SPEED;
      const speedRatio = Math.min(1, Math.max(0, fwdSpeed / cap));
      // Strong low-end torque tapering gently near top speed
      const curve = Math.max(0.16, 1 - Math.pow(speedRatio, 1.45));
      longitudinalAccel = LAUNCH_ACCEL * curve;
    }
  } else if (input.backward && !input.forward) {
    if (fwdSpeed > 0.6) {
      braking = true;
      longitudinalAccel = -BRAKE_DECEL;
    } else {
      const revRatio = Math.min(1, Math.abs(fwdSpeed) / MAX_REVERSE_SPEED);
      longitudinalAccel = -REVERSE_ACCEL * Math.max(0.1, 1 - revRatio);
    }
  } else {
    // Natural rolling resistance
    const drag = COAST_DRAG * dt;
    if (Math.abs(fwdSpeed) <= drag) fwdSpeed = 0;
    else fwdSpeed -= Math.sign(fwdSpeed) * drag;
  }

  if (handbrake) {
    braking = true;
    const scrub = (input.forward ? HANDBRAKE_DECEL * 0.65 : HANDBRAKE_DECEL) * dt;
    if (Math.abs(fwdSpeed) <= scrub) fwdSpeed = 0;
    else fwdSpeed -= Math.sign(fwdSpeed) * scrub;
  }

  if (boostTimer > 0 && input.forward) {
    longitudinalAccel += BOOST_ACCEL;
  }

  // Apply longitudinal acceleration + light aerodynamic drag
  fwdSpeed += longitudinalAccel * dt;
  if (Math.abs(fwdSpeed) > 0.1) {
    fwdSpeed -= Math.sign(fwdSpeed) * AERO_DRAG * fwdSpeed * fwdSpeed * dt;
  }

  const maxSpeed = boostTimer > 0 ? MAX_BOOST_SPEED : MAX_FORWARD_SPEED;
  if (fwdSpeed > maxSpeed) {
    fwdSpeed += (maxSpeed - fwdSpeed) * (1 - Math.exp(-3.5 * dt));
  } else if (fwdSpeed < -MAX_REVERSE_SPEED) {
    fwdSpeed = -MAX_REVERSE_SPEED;
  }

  // Speed-sensitive smooth steering (no spinning in place when stopped)
  const absSpeed = Math.abs(fwdSpeed);
  const targetVisualSteer = steerDir * MAX_VISUAL_STEER;
  steerAngle += (targetVisualSteer - steerAngle) * (1 - Math.exp(-13 * dt));

  const speedEnable = Math.min(1, absSpeed / 3.8);
  const highSpeedFactor = 1 / (1 + absSpeed * 0.0175);
  const dirSign = fwdSpeed >= -0.05 ? 1 : -1;

  // Handbrake drift state: engaged when holding Space while moving fast enough (> 14 km/h)
  const wantsDrift = handbrake && absSpeed > 4.0 && (steerDir !== 0 || Math.abs(latSpeed) > 1.2);
  const isDrifting = wantsDrift || (wasDrifting && Math.abs(latSpeed) > 3.2 && absSpeed > 4.0);

  const targetYawRate =
    absSpeed > 0.2
      ? steerDir *
        dirSign *
        BASE_TURN_RATE *
        speedEnable *
        highSpeedFactor *
        (wantsDrift ? DRIFT_TURN_MULT : 1.0)
      : 0;

  const yawResponse = wantsDrift ? 9.5 : 12.0;
  yawRate += (targetYawRate - yawRate) * (1 - Math.exp(-yawResponse * dt));
  heading += yawRate * dt;

  // Kick rear slightly outward when initiating a handbrake drift turn
  if (wantsDrift && steerDir !== 0 && fwdSpeed > 6) {
    const kick = -steerDir * 11.5 * Math.min(1, fwdSpeed / 18) * dt;
    latSpeed += kick;
  }

  // Drift charge & smooth release mini-boost
  if (isDrifting) {
    driftCharge = Math.min(1.5, driftCharge + dt);
  } else {
    if (wasDrifting && driftCharge >= 0.28 && input.forward && fwdSpeed > 6) {
      boostTimer = Math.max(boostTimer, 0.65);
    }
    driftCharge = Math.max(0, driftCharge - dt * 2.5);
  }

  // Lateral grip damping (drastically reduced rear grip while handbrake drifting)
  const grip = wantsDrift
    ? DRIFT_LATERAL_GRIP
    : isDrifting
      ? DRIFT_RECOVER_GRIP
      : NORMAL_LATERAL_GRIP;
  latSpeed *= Math.exp(-grip * dt);

  // Recombine velocity into world-space XZ using updated heading
  const newSinH = Math.sin(heading);
  const newCosH = Math.cos(heading);
  const newRightX = newCosH;
  const newRightZ = -newSinH;

  vx = newSinH * fwdSpeed + newRightX * latSpeed;
  vz = newCosH * fwdSpeed + newRightZ * latSpeed;

  // Advance double-precision world position
  x += vx * dt;
  z += vz * dt;

  // Optional soft boundary clamp (used only for small API presets; Infinity for streamed cities)
  if (Number.isFinite(boundaryRadius)) {
    if (x > boundaryRadius) {
      x = boundaryRadius;
      if (vx > 0) vx = 0;
    } else if (x < -boundaryRadius) {
      x = -boundaryRadius;
      if (vx < 0) vx = 0;
    }
    if (z > boundaryRadius) {
      z = boundaryRadius;
      if (vz > 0) vz = 0;
    } else if (z < -boundaryRadius) {
      z = -boundaryRadius;
      if (vz < 0) vz = 0;
    }
  }

  // Wheel rotation & slip angle
  wheelSpin += (fwdSpeed * dt) / WHEEL_RADIUS;
  const slipAngle = absSpeed > 0.8 ? Math.atan2(latSpeed, Math.max(0.8, Math.abs(fwdSpeed))) : 0;

  // Expressive body pitch (squat back on accel, dive forward on brake) & lateral roll
  const targetPitch = Math.max(-0.045, Math.min(0.055, -longitudinalAccel * 0.0018));
  const latG = yawRate * Math.min(fwdSpeed, 30) * 0.0032 + (isDrifting ? Math.sign(latSpeed) * 0.032 : 0);
  const targetRoll = Math.max(-0.11, Math.min(0.11, latG));
  const suspBlend = 1 - Math.exp(-10 * dt);
  pitch += (targetPitch - pitch) * suspBlend;
  roll += (targetRoll - roll) * suspBlend;

  return {
    x,
    z,
    vx,
    vz,
    heading,
    speed: fwdSpeed,
    lateralSpeed: latSpeed,
    yawRate,
    steerAngle,
    wheelSpin,
    braking,
    drifting: isDrifting,
    driftCharge,
    boostTimer,
    slipAngle,
    pitch,
    roll,
    gear: computeGear(fwdSpeed),
  };
}

export function speedToKmh(speedMetersPerSec: number): number {
  return Math.round(Math.abs(speedMetersPerSec) * 3.6);
}
