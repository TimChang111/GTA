import { useEffect, useImperativeHandle, useRef, forwardRef } from 'react';
import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { sliceParsedCityIntoChunks } from '../core/chunker';
import type { CachedCityMeta } from '../core/chunkTypes';
import { resolveBuildingCollisions } from '../core/collision';
import { findNearestRoad } from '../core/geo';
import { findNearestMainRoadSpawnAt } from '../core/teleport';
import type { CameraMode, GamePhase, NearestRoadInfo, ParsedCityData } from '../core/types';
import {
  createVehicleState,
  speedToKmh,
  stepVehicle,
  type GearLabel,
  type VehicleInput,
  type VehicleState,
} from '../core/vehicle';
import { ChunkManager } from './chunkManager';
import { DriftSmokeSystem } from './driftParticles';
import { SoundEngine } from './soundEngine';
import { createTestVehicle } from './testVehicle';

export interface DrivingTelemetry {
  road: NearestRoadInfo;
  speedKmh: number;
  gear: GearLabel;
  drifting: boolean;
  boosting: boolean;
  x: number;
  z: number;
  headingDeg: number;
  loadedChunks?: number;
  fps?: number;
  renderOriginX?: number;
  renderOriginZ?: number;
}

export interface CityViewportHandle {
  respawnCar: () => void;
  focusCarInGodView: () => void;
  teleportToWorld: (targetX: number, targetZ: number, label: string) => void;
  playUiClick: () => void;
}

interface CityViewportProps {
  cityData: ParsedCityData | null;
  streamedCity: CachedCityMeta | null;
  cameraMode: CameraMode;
  phase: GamePhase;
  muted: boolean;
  touchInputRef: React.MutableRefObject<VehicleInput>;
  onTelemetry: (telemetry: DrivingTelemetry) => void;
  onTeleportSettled?: (label: string, roadName: string, foundRoad: boolean) => void;
  onWebGlError?: (message: string) => void;
}

const SKY_FOG_COLOR = 0xe6ecf2;

// Pre-allocated module-level scratch vectors to guarantee zero GC in render loop
const _desiredCamPos = new THREE.Vector3();
const _desiredLookAt = new THREE.Vector3();
const _currentLookAt = new THREE.Vector3();
const _camLagOffset = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function createArchitecturalGroundTexture(maxAnisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#d3dce6';
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = 'rgba(116, 132, 154, 0.24)';
  ctx.lineWidth = 1;
  const step = size / 8;
  for (let i = 0; i <= 8; i++) {
    const pos = Math.round(i * step) + 0.5;
    ctx.beginPath();
    ctx.moveTo(pos, 0);
    ctx.lineTo(pos, size);
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(0, pos);
    ctx.lineTo(size, pos);
    ctx.stroke();
  }

  ctx.strokeStyle = 'rgba(110, 126, 148, 0.34)';
  ctx.lineWidth = 2;
  ctx.strokeRect(0, 0, size, size);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(48, 48);
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

interface PendingTeleport {
  x: number;
  z: number;
  label: string;
  startedAt: number;
  deadline: number;
}

export const CityViewport = forwardRef<CityViewportHandle, CityViewportProps>(
  function CityViewport(
    {
      cityData,
      streamedCity,
      cameraMode,
      phase,
      muted,
      touchInputRef,
      onTelemetry,
      onTeleportSettled,
      onWebGlError,
    },
    ref,
  ) {
    const mountRef = useRef<HTMLDivElement | null>(null);

    const cityDataRef = useRef<ParsedCityData | null>(cityData);
    const streamedCityRef = useRef<CachedCityMeta | null>(streamedCity);
    const cameraModeRef = useRef<CameraMode>(cameraMode);
    const phaseRef = useRef<GamePhase>(phase);
    const onTelemetryRef = useRef(onTelemetry);
    const onTeleportSettledRef = useRef(onTeleportSettled);
    const onWebGlErrorRef = useRef(onWebGlError);

    const soundRef = useRef<SoundEngine | null>(null);
    const vehicleStateRef = useRef<VehicleState>(createVehicleState(0, 0, 0));
    const cameraSnapPendingRef = useRef<boolean>(true);
    const pendingTeleportRef = useRef<PendingTeleport | null>(null);
    const sceneApiRef = useRef<{
      swapMemoryCity: (data: ParsedCityData) => void;
      swapStreamedCity: (meta: CachedCityMeta) => void;
      applyCameraMode: (mode: CameraMode) => void;
      respawnCar: () => void;
      focusCarInGodView: () => void;
      teleportToWorld: (tx: number, tz: number, label: string) => void;
    } | null>(null);

    onTelemetryRef.current = onTelemetry;
    onTeleportSettledRef.current = onTeleportSettled;
    onWebGlErrorRef.current = onWebGlError;

    useEffect(() => {
      soundRef.current?.setMuted(muted);
    }, [muted]);

    useEffect(() => {
      const prevPhase = phaseRef.current;
      phaseRef.current = phase;
      if (phase === 'playing' && prevPhase === 'title') {
        cameraSnapPendingRef.current = true;
        soundRef.current?.unlock();
      }
      if (phase !== 'playing') {
        soundRef.current?.updateEngine(0, false);
      }
    }, [phase]);

    useEffect(() => {
      cameraModeRef.current = cameraMode;
      sceneApiRef.current?.applyCameraMode(cameraMode);
    }, [cameraMode]);

    useEffect(() => {
      streamedCityRef.current = streamedCity;
      if (streamedCity) {
        sceneApiRef.current?.swapStreamedCity(streamedCity);
      }
    }, [streamedCity]);

    useEffect(() => {
      cityDataRef.current = cityData;
      if (!streamedCityRef.current && cityData) {
        sceneApiRef.current?.swapMemoryCity(cityData);
      }
    }, [cityData]);

    useImperativeHandle(ref, () => ({
      respawnCar: () => {
        sceneApiRef.current?.respawnCar();
      },
      focusCarInGodView: () => {
        sceneApiRef.current?.focusCarInGodView();
      },
      teleportToWorld: (tx: number, tz: number, label: string) => {
        sceneApiRef.current?.teleportToWorld(tx, tz, label);
      },
      playUiClick: () => {
        soundRef.current?.playClick();
      },
    }));

    useEffect(() => {
      const container = mountRef.current;
      if (!container) return;

      const isSoftwareGl = detectSoftwareWebGL();

      let renderer: THREE.WebGLRenderer;
      try {
        renderer = new THREE.WebGLRenderer({
          antialias: !isSoftwareGl,
          powerPreference: 'high-performance',
        });
      } catch {
        onWebGlErrorRef.current?.('瀏覽器無法初始化 WebGL 渲染環境。');
        return;
      }

      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.08;
      renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
      renderer.shadowMap.enabled = !isSoftwareGl;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);

      renderer.domElement.style.display = 'block';
      renderer.domElement.style.width = '100%';
      renderer.domElement.style.height = '100%';
      container.innerHTML = '';
      container.appendChild(renderer.domElement);

      const handleContextLost = (e: Event) => {
        e.preventDefault();
        onWebGlErrorRef.current?.('WebGL 繪圖上下文暫時中斷，正在等待恢復。');
      };
      const handleContextRestored = () => {
        onWebGlErrorRef.current?.('');
      };
      renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
      renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

      // Scene + Fog calibrated slightly inside LOAD_RADIUS=2 (~800m–1000m) to mask chunk edges seamlessly
      const scene = new THREE.Scene();
      scene.background = new THREE.Color(SKY_FOG_COLOR);
      scene.fog = new THREE.Fog(SKY_FOG_COLOR, 420, 720);

      const pmremGenerator = new THREE.PMREMGenerator(renderer);
      const envRT = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
      scene.environment = envRT.texture;
      pmremGenerator.dispose();

      // Camera (60° base FOV in chase view, expanding dynamically to ~74° at 160 km/h)
      const width = container.clientWidth || window.innerWidth;
      const height = container.clientHeight || window.innerHeight;
      const camera = new THREE.PerspectiveCamera(60, width / height, 0.5, 2600);
      camera.position.set(160, 145, 210);

      // MapControls for God / Bird's-Eye View
      const controls = new MapControls(camera, renderer.domElement);
      controls.enableDamping = !isSoftwareGl;
      controls.dampingFactor = 0.08;
      controls.screenSpacePanning = false;
      controls.minDistance = 28;
      controls.maxDistance = 1250;
      controls.maxPolarAngle = Math.PI / 2.12;
      controls.minPolarAngle = 0.08;
      controls.enabled = false;

      // Balanced warm/cool architectural lighting rig
      const hemiLight = new THREE.HemisphereLight(0xd9e9ff, 0x9ba6b4, 0.95);
      hemiLight.position.set(0, 300, 0);
      scene.add(hemiLight);

      const sunLight = new THREE.DirectionalLight(0xfff3de, 1.65);
      sunLight.position.set(220, 340, 160);
      sunLight.castShadow = !isSoftwareGl;
      sunLight.shadow.mapSize.width = 1024;
      sunLight.shadow.mapSize.height = 1024;
      sunLight.shadow.camera.near = 40;
      sunLight.shadow.camera.far = 950;
      const shadowSpan = 260;
      sunLight.shadow.camera.left = -shadowSpan;
      sunLight.shadow.camera.right = shadowSpan;
      sunLight.shadow.camera.top = shadowSpan;
      sunLight.shadow.camera.bottom = -shadowSpan;
      sunLight.shadow.bias = -0.0005;
      sunLight.shadow.normalBias = 0.04;
      scene.add(sunLight);
      scene.add(sunLight.target);

      const rimLight = new THREE.DirectionalLight(0xc7dcf7, 0.45);
      rimLight.position.set(-200, 160, -180);
      scene.add(rimLight);

      // Extended architectural base tabletop with seamless 100m world-locked snapping in render space
      const groundTex = createArchitecturalGroundTexture(renderer.capabilities.getMaxAnisotropy());
      const groundGeo = new THREE.PlaneGeometry(4800, 4800, 1, 1);
      groundGeo.rotateX(-Math.PI / 2);
      const groundMat = new THREE.MeshStandardMaterial({
        color: 0xffffff,
        map: groundTex,
        roughness: 0.94,
        metalness: 0.0,
      });
      const groundMesh = new THREE.Mesh(groundGeo, groundMat);
      groundMesh.position.y = -0.02;
      groundMesh.receiveShadow = true;
      scene.add(groundMesh);

      // Test Vehicle Rig (with suspension pitch/roll bodyPivot)
      const vehicleRig = createTestVehicle();
      vehicleRig.group.position.set(0, 0.145, 0);
      scene.add(vehicleRig.group);

      // Tire smoke particle emitter for handbrake drifts
      const smokeSystem = new DriftSmokeSystem(scene);

      // Sound Engine
      const sound = new SoundEngine();
      sound.setMuted(muted);
      soundRef.current = sound;

      // Dynamic 400m Chunk Streaming Manager with Floating Origin
      const chunkManager = new ChunkManager(scene);

      // Subtle collision shake state
      let shakeTimer = 0;
      let shakeIntensity = 0;
      let smoothedTurnLag = 0;

      const getActiveSpawn = () => {
        if (streamedCityRef.current) return streamedCityRef.current.spawn;
        return cityDataRef.current?.spawn ?? null;
      };

      const snapGroundToVehicle = (worldX: number, worldZ: number) => {
        const ro = chunkManager.renderOrigin;
        const snappedWorldX = Math.floor(worldX / 100) * 100;
        const snappedWorldZ = Math.floor(worldZ / 100) * 100;
        groundMesh.position.set(snappedWorldX - ro.x, -0.02, snappedWorldZ - ro.z);
      };

      const syncVehicleMesh = (v: VehicleState) => {
        const rx = chunkManager.toRenderX(v.x);
        const rz = chunkManager.toRenderZ(v.z);
        vehicleRig.group.position.set(rx, 0.145, rz);
        vehicleRig.group.rotation.y = v.heading;
        vehicleRig.updateVisuals(v.steerAngle, v.wheelSpin, v.braking, v.pitch, v.roll, v.drifting);
        snapGroundToVehicle(v.x, v.z);
      };

      const applyOriginShift = (deltaX: number, deltaZ: number) => {
        camera.position.x -= deltaX;
        camera.position.z -= deltaZ;
        _currentLookAt.x -= deltaX;
        _currentLookAt.z -= deltaZ;
        controls.target.x -= deltaX;
        controls.target.z -= deltaZ;
        smokeSystem.shiftOrigin(deltaX, deltaZ);
      };

      const emitTelemetryNow = (fps?: number) => {
        const v = vehicleStateRef.current;
        const nearbySegments = chunkManager.getNearbyRoadSegments(v.x, v.z, 1);
        const road =
          nearbySegments.length > 0
            ? findNearestRoad(v.x, v.z, nearbySegments)
            : {
                name: getActiveSpawn()?.roadName ?? '載入路網中...',
                tier: 'primary' as const,
                tierLabelZh: getActiveSpawn()?.tierLabelZh ?? '主幹道',
                distance: 0,
              };
        const headingDeg = ((Math.round((v.heading * 180) / Math.PI) % 360) + 360) % 360;
        onTelemetryRef.current({
          road,
          speedKmh: speedToKmh(v.speed),
          gear: v.gear,
          drifting: v.drifting,
          boosting: v.boostTimer > 0,
          x: Math.round(v.x),
          z: Math.round(v.z),
          headingDeg,
          loadedChunks: chunkManager.getLoadedChunkCount(),
          fps,
          renderOriginX: Math.round(chunkManager.renderOrigin.x),
          renderOriginZ: Math.round(chunkManager.renderOrigin.z),
        });
      };

      const positionCameraBehindCarImmediate = (v: VehicleState) => {
        const rx = chunkManager.toRenderX(v.x);
        const rz = chunkManager.toRenderZ(v.z);
        const backDist = 15.5;
        const camHeight = 6.9;
        const sinH = Math.sin(v.heading);
        const cosH = Math.cos(v.heading);
        camera.position.set(rx - sinH * backDist, camHeight, rz - cosH * backDist);
        _currentLookAt.set(rx + sinH * 14, 1.85, rz + cosH * 14);
        camera.lookAt(_currentLookAt);
      };

      const positionCameraHoodImmediate = (v: VehicleState) => {
        const rx = chunkManager.toRenderX(v.x);
        const rz = chunkManager.toRenderZ(v.z);
        const sinH = Math.sin(v.heading);
        const cosH = Math.cos(v.heading);
        camera.position.set(rx + sinH * 1.15, 1.72, rz + cosH * 1.15);
        _currentLookAt.set(rx + sinH * 42, 1.55, rz + cosH * 42);
        camera.lookAt(_currentLookAt);
      };

      const positionCameraGodView = (v: VehicleState) => {
        const rx = chunkManager.toRenderX(v.x);
        const rz = chunkManager.toRenderZ(v.z);
        controls.target.set(rx, 0, rz);
        camera.position.set(rx + 165, 340, rz + 245);
        camera.fov = 50;
        camera.updateProjectionMatrix();
        controls.update();
      };

      const placeVehicleAtPose = (x: number, z: number, heading: number) => {
        pendingTeleportRef.current = null;
        smokeSystem.clear();
        const originRes = chunkManager.resetRenderOrigin(x, z);
        if (originRes.shifted) {
          applyOriginShift(originRes.deltaX, originRes.deltaZ);
        }
        const v = createVehicleState(x, z, heading);
        vehicleStateRef.current = v;
        smoothedTurnLag = 0;
        shakeTimer = 0;
        syncVehicleMesh(v);

        chunkManager.update(v.x, v.z);

        const mode = cameraModeRef.current;
        if (phaseRef.current === 'playing') {
          if (mode === 'god') positionCameraGodView(v);
          else if (mode === 'hood') positionCameraHoodImmediate(v);
          else positionCameraBehindCarImmediate(v);
        }
        emitTelemetryNow();
      };

      const placeVehicleAtSpawn = () => {
        const spawn = getActiveSpawn();
        if (!spawn) return;
        placeVehicleAtPose(spawn.x, spawn.z, spawn.heading);
      };

      const teleportToWorld = (tx: number, tz: number, label: string) => {
        smokeSystem.clear();
        const originRes = chunkManager.resetRenderOrigin(tx, tz);
        if (originRes.shifted) {
          applyOriginShift(originRes.deltaX, originRes.deltaZ);
        }
        const v = createVehicleState(tx, tz, 0);
        vehicleStateRef.current = v;
        smoothedTurnLag = 0;
        shakeTimer = 0;
        syncVehicleMesh(v);
        chunkManager.update(tx, tz);

        const now = performance.now();
        pendingTeleportRef.current = {
          x: tx,
          z: tz,
          label,
          startedAt: now,
          deadline: now + 2600,
        };

        const mode = cameraModeRef.current;
        if (phaseRef.current === 'playing') {
          if (mode === 'god') positionCameraGodView(v);
          else if (mode === 'hood') positionCameraHoodImmediate(v);
          else positionCameraBehindCarImmediate(v);
        }
        emitTelemetryNow();
      };

      const swapMemoryCity = (data: ParsedCityData) => {
        const chunkMap = sliceParsedCityIntoChunks(data);
        chunkManager.setMemoryChunks(chunkMap);
        placeVehicleAtSpawn();
      };

      const swapStreamedCity = (meta: CachedCityMeta) => {
        chunkManager.setIndexedDbCity(meta.id);
        placeVehicleAtSpawn();
      };

      const applyCameraMode = (mode: CameraMode) => {
        const isPlaying = phaseRef.current === 'playing';
        const fog = scene.fog as THREE.Fog;
        vehicleRig.group.visible = mode !== 'hood' || !isPlaying;
        if (mode === 'god' && isPlaying) {
          controls.enabled = true;
          fog.near = 580;
          fog.far = 960;
          positionCameraGodView(vehicleStateRef.current);
        } else if (mode === 'hood' && isPlaying) {
          controls.enabled = false;
          fog.near = 420;
          fog.far = 720;
          camera.fov = 66;
          camera.updateProjectionMatrix();
          positionCameraHoodImmediate(vehicleStateRef.current);
        } else {
          controls.enabled = false;
          fog.near = 420;
          fog.far = 720;
          camera.fov = 60;
          camera.updateProjectionMatrix();
          if (isPlaying) {
            positionCameraBehindCarImmediate(vehicleStateRef.current);
          }
        }
      };

      sceneApiRef.current = {
        swapMemoryCity,
        swapStreamedCity,
        applyCameraMode,
        respawnCar: () => {
          placeVehicleAtSpawn();
        },
        focusCarInGodView: () => {
          if (cameraModeRef.current === 'god') {
            positionCameraGodView(vehicleStateRef.current);
          }
        },
        teleportToWorld,
      };

      if (streamedCityRef.current) {
        swapStreamedCity(streamedCityRef.current);
      } else if (cityDataRef.current) {
        swapMemoryCity(cityDataRef.current);
      }

      if (!isSoftwareGl) {
        renderer.compile(scene, camera);
      }

      // Keyboard input tracking (including hold C for rear look-back!)
      const keysDown = new Set<string>();
      const handleKeyDown = (e: KeyboardEvent) => {
        if (isEditableElement(e.target)) return;
        const code = e.code;
        if (
          code === 'KeyW' ||
          code === 'KeyA' ||
          code === 'KeyS' ||
          code === 'KeyD' ||
          code === 'ArrowUp' ||
          code === 'ArrowDown' ||
          code === 'ArrowLeft' ||
          code === 'ArrowRight' ||
          code === 'Space' ||
          code === 'KeyC'
        ) {
          if (phaseRef.current === 'playing' && code !== 'KeyC') {
            e.preventDefault();
          }
          keysDown.add(code);
          sound.unlock();
        }
      };
      const handleKeyUp = (e: KeyboardEvent) => {
        keysDown.delete(e.code);
      };
      const clearKeys = () => {
        keysDown.clear();
        touchInputRef.current.forward = false;
        touchInputRef.current.backward = false;
        touchInputRef.current.left = false;
        touchInputRef.current.right = false;
        touchInputRef.current.brake = false;
      };
      const handleVisibilityChange = () => {
        if (document.hidden) clearKeys();
      };

      window.addEventListener('keydown', handleKeyDown, { passive: false });
      window.addEventListener('keyup', handleKeyUp);
      window.addEventListener('blur', clearKeys);
      document.addEventListener('visibilitychange', handleVisibilityChange);

      const resizeObserver = new ResizeObserver(() => {
        const w = container.clientWidth || window.innerWidth;
        const h = container.clientHeight || window.innerHeight;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      });
      resizeObserver.observe(container);

      let disposed = false;
      let frameId = 0;
      let lastTime = performance.now();
      let titleAngle = 0.65;
      let lastTelemetryPush = 0;
      let prevTelemetryKey = '';
      let fpsFrames = 0;
      let fpsLastSample = performance.now();
      let currentFps = 60;

      const afterDraw = (cb: () => void) => {
        if (disposed) return;
        const gl = renderer.getContext() as WebGL2RenderingContext;
        if (typeof gl.fenceSync === 'function') {
          const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
          gl.flush();
          const poll = () => {
            if (disposed) {
              if (sync) gl.deleteSync(sync);
              return;
            }
            const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
            if (status === gl.UNSIGNALED) {
              frameId = window.setTimeout(poll, 5);
            } else {
              if (sync) gl.deleteSync(sync);
              frameId = window.setTimeout(cb, 80);
            }
          };
          frameId = window.setTimeout(poll, 5);
        } else {
          frameId = window.setTimeout(cb, 80);
        }
      };

      const tick = () => {
        if (disposed) return;
        const now = performance.now();
        const rawDt = (now - lastTime) / 1000;
        lastTime = now;
        const dt = Math.min(Math.max(rawDt, 0.001), 0.05);

        // Smooth FPS counter
        fpsFrames++;
        if (now - fpsLastSample >= 600) {
          currentFps = Math.max(1, Math.round((fpsFrames * 1000) / (now - fpsLastSample)));
          fpsFrames = 0;
          fpsLastSample = now;
        }

        const activePhase = phaseRef.current;
        const activeCam = cameraModeRef.current;
        const lookBack = activePhase === 'playing' && keysDown.has('KeyC');

        // 1) Update ChunkManager + Floating Origin check (> 2000m)
        const cmResult = chunkManager.update(vehicleStateRef.current.x, vehicleStateRef.current.z);
        if (cmResult.shifted) {
          applyOriginShift(cmResult.deltaX, cmResult.deltaZ);
        }

        // 2) Pending Teleport auto-snap onto nearest main road once chunks arrive
        const tp = pendingTeleportRef.current;
        if (tp) {
          const pending = chunkManager.hasPendingCenterLoads(tp.x, tp.z, 1);
          const timedOut = now >= tp.deadline;
          const elapsed = now - tp.startedAt;
          if ((!pending && elapsed > 60) || timedOut) {
            const segs = chunkManager.getNearbyRoadSegments(tp.x, tp.z, 1);
            const snapPose = findNearestMainRoadSpawnAt(tp.x, tp.z, segs);
            pendingTeleportRef.current = null;
            if (snapPose) {
              const snapped = createVehicleState(snapPose.x, snapPose.z, snapPose.heading);
              vehicleStateRef.current = snapped;
              syncVehicleMesh(snapped);
              if (activePhase === 'playing') {
                if (activeCam === 'god') positionCameraGodView(snapped);
                else if (activeCam === 'hood') positionCameraHoodImmediate(snapped);
                else positionCameraBehindCarImmediate(snapped);
              }
              emitTelemetryNow(currentFps);
              onTeleportSettledRef.current?.(tp.label, snapPose.roadName, true);
            } else {
              onTeleportSettledRef.current?.(tp.label, '', false);
            }
          }
        }

        if (activePhase === 'title') {
          controls.enabled = false;
          vehicleRig.group.visible = true;
          titleAngle += dt * 0.14;
          const radius = 265;
          const rx = chunkManager.toRenderX(vehicleStateRef.current.x);
          const rz = chunkManager.toRenderZ(vehicleStateRef.current.z);
          camera.position.set(
            rx + Math.cos(titleAngle) * radius,
            165,
            rz + Math.sin(titleAngle) * radius,
          );
          _desiredLookAt.set(rx, 12, rz);
          camera.lookAt(_desiredLookAt);
        } else if (activePhase === 'playing') {
          const tIn = touchInputRef.current;
          const input: VehicleInput = {
            forward: keysDown.has('KeyW') || keysDown.has('ArrowUp') || tIn.forward,
            backward: keysDown.has('KeyS') || keysDown.has('ArrowDown') || tIn.backward,
            left: keysDown.has('KeyA') || keysDown.has('ArrowLeft') || tIn.left,
            right: keysDown.has('KeyD') || keysDown.has('ArrowRight') || tIn.right,
            brake: keysDown.has('Space') || tIn.brake,
          };

          const boundaryRadius = streamedCityRef.current ? Infinity : 640;
          let nextState = stepVehicle(vehicleStateRef.current, input, dt, boundaryRadius);

          // 3) Lightweight chunk-local building collision (strictly within 30m!)
          const nearbyBuildings = chunkManager.getNearbyBuildingColliders(
            nextState.x,
            nextState.z,
            30,
          );
          if (nearbyBuildings.length > 0) {
            const col = resolveBuildingCollisions(
              nextState.x,
              nextState.z,
              nextState.vx,
              nextState.vz,
              nearbyBuildings,
            );
            if (col.collided) {
              const sinH = Math.sin(nextState.heading);
              const cosH = Math.cos(nextState.heading);
              const newFwd = col.vx * sinH + col.vz * cosH;
              const newLat = col.vx * cosH - col.vz * sinH;
              nextState = {
                ...nextState,
                x: col.x,
                z: col.z,
                vx: col.vx,
                vz: col.vz,
                speed: newFwd,
                lateralSpeed: newLat,
                driftCharge: 0,
              };
              if (col.impactStrength > 0.08) {
                shakeTimer = 0.24;
                shakeIntensity = Math.max(shakeIntensity, col.impactStrength * 0.55);
              }
            }
          }

          vehicleStateRef.current = nextState;

          const rx = chunkManager.toRenderX(nextState.x);
          const rz = chunkManager.toRenderZ(nextState.z);
          syncVehicleMesh(nextState);

          // Hide vehicle roof in hood first-person view so view stays completely unobstructed
          vehicleRig.group.visible = activeCam !== 'hood' || lookBack;

          // Tire smoke emission during drift or hard braking at speed
          const emitSmoke =
            nextState.drifting || (nextState.braking && Math.abs(nextState.speed) > 9);
          smokeSystem.update(dt, emitSmoke, rx, rz, nextState.heading, nextState.vx, nextState.vz);

          // Keep directional shadow frustum centered around the test car in render space
          if (!isSoftwareGl) {
            sunLight.position.set(rx + 220, 340, rz + 160);
            sunLight.target.position.set(rx, 0, rz);
          }

          sound.updateEngine(nextState.speed, true);

          // Subtle camera shake decay
          let shakeX = 0;
          let shakeY = 0;
          if (shakeTimer > 0) {
            shakeTimer = Math.max(0, shakeTimer - dt);
            const fade = shakeTimer / 0.24;
            shakeX = (Math.random() - 0.5) * shakeIntensity * fade;
            shakeY = (Math.random() - 0.5) * shakeIntensity * fade;
          }

          const sinH = Math.sin(nextState.heading);
          const cosH = Math.cos(nextState.heading);
          const rightX = cosH;
          const rightZ = -sinH;
          const speedRatio = Math.min(1, Math.abs(nextState.speed) / 44.5);

          if (lookBack) {
            // Hold C: Rear-view look-back camera facing behind the vehicle
            controls.enabled = false;
            const frontDist = 11.5;
            camera.position.set(
              rx + sinH * frontDist + shakeX,
              5.0 + shakeY,
              rz + cosH * frontDist,
            );
            _currentLookAt.set(rx - sinH * 28, 1.4, rz - cosH * 28);
            camera.lookAt(_currentLookAt);
            const targetFov = 62 + speedRatio * 8;
            if (Math.abs(camera.fov - targetFov) > 0.1) {
              camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-8 * dt));
              camera.updateProjectionMatrix();
            }
          } else if (activeCam === 'hood') {
            // First-person hood / cockpit view hugging the road surface
            controls.enabled = false;
            camera.position.set(
              rx + sinH * 1.15 + shakeX * 0.45,
              1.68 + nextState.pitch * 1.2 + shakeY * 0.45,
              rz + cosH * 1.15,
            );
            _currentLookAt.set(rx + sinH * 46, 1.55 - nextState.pitch * 4, rz + cosH * 46);
            camera.lookAt(_currentLookAt);
            const targetFov = 66 + speedRatio * 12;
            if (Math.abs(camera.fov - targetFov) > 0.1) {
              camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-7 * dt));
              camera.updateProjectionMatrix();
            }
          } else if (activeCam === 'chase') {
            // Third-person Taipei Rush damped spring chase camera with turn swing & dynamic FOV 60°→74°
            controls.enabled = false;
            const targetLag = Math.max(-2.6, Math.min(2.6, nextState.yawRate * 0.95));
            smoothedTurnLag += (targetLag - smoothedTurnLag) * (1 - Math.exp(-6.5 * dt));

            const boostPull = nextState.boostTimer > 0 ? 1.6 : 0;
            const backDist = 14.5 + speedRatio * 4.5 + boostPull;
            const camHeight = 6.6 + speedRatio * 1.1;

            _camLagOffset.set(rightX * smoothedTurnLag, 0, rightZ * smoothedTurnLag);
            _desiredCamPos.set(
              rx - sinH * backDist + _camLagOffset.x,
              camHeight,
              rz - cosH * backDist + _camLagOffset.z,
            );
            _desiredLookAt.set(rx + sinH * 15, 1.9, rz + cosH * 15);

            if (cameraSnapPendingRef.current) {
              camera.position.copy(_desiredCamPos);
              _currentLookAt.copy(_desiredLookAt);
              cameraSnapPendingRef.current = false;
            } else {
              const posAlpha = 1 - Math.exp(-8.0 * dt);
              const lookAlpha = 1 - Math.exp(-12.0 * dt);
              camera.position.lerp(_desiredCamPos, posAlpha);
              _currentLookAt.lerp(_desiredLookAt, lookAlpha);
            }
            camera.position.x += shakeX;
            camera.position.y += shakeY;
            camera.lookAt(_currentLookAt);

            const targetFov = 60 + speedRatio * 14 + (nextState.boostTimer > 0 ? 4 : 0);
            if (Math.abs(camera.fov - targetFov) > 0.08) {
              camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-6 * dt));
              camera.updateProjectionMatrix();
            }
          } else {
            controls.enabled = true;
            controls.update();
          }

          // Throttled HUD telemetry update (~8Hz max)
          if (now - lastTelemetryPush >= 125) {
            lastTelemetryPush = now;
            const nearbySegments = chunkManager.getNearbyRoadSegments(nextState.x, nextState.z, 1);
            const road =
              nearbySegments.length > 0
                ? findNearestRoad(nextState.x, nextState.z, nearbySegments)
                : { name: '區塊載入中...', tier: 'service' as const, tierLabelZh: '未知', distance: 0 };
            const speedKmh = speedToKmh(nextState.speed);
            const wx = Math.round(nextState.x);
            const wz = Math.round(nextState.z);
            const loadedChunks = chunkManager.getLoadedChunkCount();
            const headingDeg = ((Math.round((nextState.heading * 180) / Math.PI) % 360) + 360) % 360;
            const key = `${road.name}|${road.distance}|${speedKmh}|${nextState.gear}|${nextState.drifting}|${wx}|${wz}|${loadedChunks}|${currentFps}`;
            if (key !== prevTelemetryKey) {
              prevTelemetryKey = key;
              onTelemetryRef.current({
                road,
                speedKmh,
                gear: nextState.gear,
                drifting: nextState.drifting,
                boosting: nextState.boostTimer > 0,
                x: wx,
                z: wz,
                headingDeg,
                loadedChunks,
                fps: currentFps,
                renderOriginX: Math.round(chunkManager.renderOrigin.x),
                renderOriginZ: Math.round(chunkManager.renderOrigin.z),
              });
            }
          }
        } else {
          controls.enabled = false;
        }

        renderer.render(scene, camera);

        if (isSoftwareGl) {
          afterDraw(tick);
        } else {
          frameId = window.requestAnimationFrame(tick);
        }
      };

      if (isSoftwareGl) {
        frameId = window.setTimeout(tick, 16);
      } else {
        frameId = window.requestAnimationFrame(tick);
      }

      return () => {
        disposed = true;
        window.cancelAnimationFrame(frameId);
        window.clearTimeout(frameId);
        window.removeEventListener('keydown', handleKeyDown);
        window.removeEventListener('keyup', handleKeyUp);
        window.removeEventListener('blur', clearKeys);
        document.removeEventListener('visibilitychange', handleVisibilityChange);
        resizeObserver.disconnect();
        renderer.domElement.removeEventListener('webglcontextlost', handleContextLost);
        renderer.domElement.removeEventListener('webglcontextrestored', handleContextRestored);

        controls.dispose();
        smokeSystem.dispose();
        sound.dispose();
        vehicleRig.dispose();
        chunkManager.dispose();
        groundGeo.dispose();
        groundMat.dispose();
        groundTex.dispose();
        envRT.dispose();
        renderer.dispose();
        sceneApiRef.current = null;
      };
    }, []);

    return (
      <div
        ref={mountRef}
        data-testid="city-webgl-viewport"
        className="fixed inset-0 z-0 w-full h-full overflow-hidden"
      />
    );
  },
);
