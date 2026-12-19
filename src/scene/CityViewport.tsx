import { useEffect, useImperativeHandle, useRef, forwardRef } from 'react';
import * as THREE from 'three';
import { MapControls } from 'three/addons/controls/MapControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { findNearestRoad } from '../core/geo';
import type { CameraMode, GamePhase, NearestRoadInfo, ParsedCityData } from '../core/types';
import {
  createVehicleState,
  speedToKmh,
  stepVehicle,
  type VehicleInput,
  type VehicleState,
} from '../core/vehicle';
import { buildCityMeshes, type BuiltCityScene } from './cityGeometry';
import { SoundEngine } from './soundEngine';
import { createTestVehicle } from './testVehicle';

export interface DrivingTelemetry {
  road: NearestRoadInfo;
  speedKmh: number;
  x: number;
  z: number;
  headingDeg: number;
}

export interface CityViewportHandle {
  respawnCar: () => void;
  focusCarInGodView: () => void;
  playUiClick: () => void;
}

interface CityViewportProps {
  cityData: ParsedCityData | null;
  cameraMode: CameraMode;
  phase: GamePhase;
  muted: boolean;
  touchInputRef: React.MutableRefObject<VehicleInput>;
  onTelemetry: (telemetry: DrivingTelemetry) => void;
  onWebGlError?: (message: string) => void;
}

const SKY_FOG_COLOR = 0xe6ecf2;

// Pre-allocated module-level scratch vectors to guarantee zero GC in render loop
const _desiredCamPos = new THREE.Vector3();
const _desiredLookAt = new THREE.Vector3();
const _currentLookAt = new THREE.Vector3();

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

  // Subtle architectural drafting grid (major + minor ticks)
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
  tex.repeat.set(36, 36);
  tex.anisotropy = Math.min(8, maxAnisotropy);
  return tex;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

export const CityViewport = forwardRef<CityViewportHandle, CityViewportProps>(
  function CityViewport(
    { cityData, cameraMode, phase, muted, touchInputRef, onTelemetry, onWebGlError },
    ref,
  ) {
    const mountRef = useRef<HTMLDivElement | null>(null);

    // Keep latest React props in refs so WebGL effect mounts once and never resets
    const cityDataRef = useRef<ParsedCityData | null>(cityData);
    const cameraModeRef = useRef<CameraMode>(cameraMode);
    const phaseRef = useRef<GamePhase>(phase);
    const onTelemetryRef = useRef(onTelemetry);
    const onWebGlErrorRef = useRef(onWebGlError);

    const soundRef = useRef<SoundEngine | null>(null);
    const vehicleStateRef = useRef<VehicleState>(createVehicleState(0, 0, 0));
    const cameraSnapPendingRef = useRef<boolean>(true);
    const sceneApiRef = useRef<{
      swapCity: (data: ParsedCityData) => void;
      applyCameraMode: (mode: CameraMode) => void;
      respawnCar: () => void;
      focusCarInGodView: () => void;
    } | null>(null);

    onTelemetryRef.current = onTelemetry;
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
      cityDataRef.current = cityData;
      if (cityData) {
        sceneApiRef.current?.swapCity(cityData);
      }
    }, [cityData]);

    useImperativeHandle(ref, () => ({
      respawnCar: () => {
        sceneApiRef.current?.respawnCar();
      },
      focusCarInGodView: () => {
        sceneApiRef.current?.focusCarInGodView();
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

      // Scene + Fog + Studio PBR Environment
      const scene = new THREE.Scene();
      scene.background = new THREE.Color(SKY_FOG_COLOR);
      scene.fog = new THREE.Fog(SKY_FOG_COLOR, 480, 1450);

      const pmremGenerator = new THREE.PMREMGenerator(renderer);
      const envRT = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
      scene.environment = envRT.texture;
      pmremGenerator.dispose();

      // Camera
      const width = container.clientWidth || window.innerWidth;
      const height = container.clientHeight || window.innerHeight;
      const camera = new THREE.PerspectiveCamera(54, width / height, 0.5, 2600);
      camera.position.set(160, 145, 210);

      // MapControls for God / Bird's-Eye View (supports drag pan, right-drag orbit, wheel & two-finger pinch zoom)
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

      // Extended architectural base tabletop with subtle procedural coordinate grid
      const groundTex = createArchitecturalGroundTexture(renderer.capabilities.getMaxAnisotropy());
      const groundGeo = new THREE.PlaneGeometry(4600, 4600, 1, 1);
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

      // Test Vehicle Rig
      const vehicleRig = createTestVehicle();
      vehicleRig.group.position.set(0, 0.145, 0);
      scene.add(vehicleRig.group);

      // Sound Engine
      const sound = new SoundEngine();
      sound.setMuted(muted);
      soundRef.current = sound;

      // Active City Mesh Container
      let builtCity: BuiltCityScene | null = null;

      const emitTelemetryNow = () => {
        const v = vehicleStateRef.current;
        const data = cityDataRef.current;
        const road = data
          ? findNearestRoad(v.x, v.z, data.roadSegments)
          : { name: '載入路網中...', tier: 'primary' as const, tierLabelZh: '主幹道', distance: 0 };
        const headingDeg = ((Math.round((v.heading * 180) / Math.PI) % 360) + 360) % 360;
        onTelemetryRef.current({
          road,
          speedKmh: speedToKmh(v.speed),
          x: Math.round(v.x),
          z: Math.round(v.z),
          headingDeg,
        });
      };

      const positionCameraBehindCarImmediate = (v: VehicleState) => {
        const backDist = 17.5;
        const camHeight = 7.8;
        const sinH = Math.sin(v.heading);
        const cosH = Math.cos(v.heading);
        camera.position.set(v.x - sinH * backDist, camHeight, v.z - cosH * backDist);
        _currentLookAt.set(v.x + sinH * 12, 1.8, v.z + cosH * 12);
        camera.lookAt(_currentLookAt);
      };

      const positionCameraGodView = (v: VehicleState) => {
        controls.target.set(v.x, 0, v.z);
        camera.position.set(v.x + 165, 340, v.z + 245);
        camera.fov = 50;
        camera.updateProjectionMatrix();
        controls.update();
      };

      const placeVehicleAtSpawn = (data: ParsedCityData) => {
        const spawn = data.spawn;
        const v = createVehicleState(spawn.x, spawn.z, spawn.heading);
        vehicleStateRef.current = v;
        vehicleRig.group.position.set(v.x, 0.145, v.z);
        vehicleRig.group.rotation.y = v.heading;
        vehicleRig.updateVisuals(0, 0, false);

        if (cameraModeRef.current === 'god' && phaseRef.current === 'playing') {
          positionCameraGodView(v);
        } else if (phaseRef.current === 'playing') {
          positionCameraBehindCarImmediate(v);
        }
        emitTelemetryNow();
      };

      const swapCity = (data: ParsedCityData) => {
        if (builtCity) {
          scene.remove(builtCity.group);
          builtCity.dispose();
          builtCity = null;
        }
        builtCity = buildCityMeshes(data);
        scene.add(builtCity.group);
        placeVehicleAtSpawn(data);
      };

      const applyCameraMode = (mode: CameraMode) => {
        const isPlaying = phaseRef.current === 'playing';
        if (mode === 'god' && isPlaying) {
          controls.enabled = true;
          positionCameraGodView(vehicleStateRef.current);
        } else {
          controls.enabled = false;
          camera.fov = 54;
          camera.updateProjectionMatrix();
          if (isPlaying) {
            positionCameraBehindCarImmediate(vehicleStateRef.current);
          }
        }
      };

      sceneApiRef.current = {
        swapCity,
        applyCameraMode,
        respawnCar: () => {
          if (cityDataRef.current) {
            placeVehicleAtSpawn(cityDataRef.current);
          }
        },
        focusCarInGodView: () => {
          if (cameraModeRef.current === 'god') {
            positionCameraGodView(vehicleStateRef.current);
          }
        },
      };

      if (cityDataRef.current) {
        swapCity(cityDataRef.current);
      }

      if (!isSoftwareGl) {
        renderer.compile(scene, camera);
      }

      // Keyboard input tracking on window (cleared on blur/visibilitychange)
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
          code === 'Space'
        ) {
          if (phaseRef.current === 'playing') {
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

      // Resize observer for exact responsive bounds
      const resizeObserver = new ResizeObserver(() => {
        const w = container.clientWidth || window.innerWidth;
        const h = container.clientHeight || window.innerHeight;
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
      });
      resizeObserver.observe(container);

      // Animation Loop with Software-WebGL afterDraw pacing
      let disposed = false;
      let frameId = 0;
      let lastTime = performance.now();
      let titleAngle = 0.65;
      let lastTelemetryPush = 0;
      let prevTelemetryKey = '';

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

        const activePhase = phaseRef.current;
        const activeCam = cameraModeRef.current;

        if (activePhase === 'title') {
          controls.enabled = false;
          titleAngle += dt * 0.14;
          const radius = 265;
          const v = vehicleStateRef.current;
          camera.position.set(
            v.x + Math.cos(titleAngle) * radius,
            165,
            v.z + Math.sin(titleAngle) * radius,
          );
          _desiredLookAt.set(v.x, 12, v.z);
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

          const nextState = stepVehicle(vehicleStateRef.current, input, dt, 640);
          vehicleStateRef.current = nextState;

          vehicleRig.group.position.set(nextState.x, 0.145, nextState.z);
          vehicleRig.group.rotation.y = nextState.heading;
          vehicleRig.updateVisuals(nextState.steerAngle, nextState.wheelSpin, nextState.braking);

          // Keep directional shadow frustum centered around the test car for crisp shadows everywhere
          if (!isSoftwareGl) {
            sunLight.position.set(nextState.x + 220, 340, nextState.z + 160);
            sunLight.target.position.set(nextState.x, 0, nextState.z);
          }

          sound.updateEngine(nextState.speed, true);

          if (activeCam === 'chase') {
            controls.enabled = false;
            const sinH = Math.sin(nextState.heading);
            const cosH = Math.cos(nextState.heading);
            const speedRatio = Math.min(1, Math.abs(nextState.speed) / 32);
            const backDist = 17 + speedRatio * 3.5;
            const camHeight = 7.6 + speedRatio * 1.1;

            _desiredCamPos.set(
              nextState.x - sinH * backDist,
              camHeight,
              nextState.z - cosH * backDist,
            );
            _desiredLookAt.set(
              nextState.x + sinH * 13,
              1.8,
              nextState.z + cosH * 13,
            );

            if (cameraSnapPendingRef.current) {
              camera.position.copy(_desiredCamPos);
              _currentLookAt.copy(_desiredLookAt);
              cameraSnapPendingRef.current = false;
            } else {
              const posAlpha = 1 - Math.exp(-7.5 * dt);
              const lookAlpha = 1 - Math.exp(-11 * dt);
              camera.position.lerp(_desiredCamPos, posAlpha);
              _currentLookAt.lerp(_desiredLookAt, lookAlpha);
            }
            camera.lookAt(_currentLookAt);

            const targetFov = 54 + speedRatio * 6;
            if (Math.abs(camera.fov - targetFov) > 0.08) {
              camera.fov += (targetFov - camera.fov) * (1 - Math.exp(-6 * dt));
              camera.updateProjectionMatrix();
            }
          } else {
            controls.enabled = true;
            controls.update();
          }

          // Throttled HUD telemetry update (~8Hz max, only when discrete readout changes)
          if (now - lastTelemetryPush >= 125) {
            lastTelemetryPush = now;
            const data = cityDataRef.current;
            const road = data
              ? findNearestRoad(nextState.x, nextState.z, data.roadSegments)
              : { name: '無路網資料', tier: 'service' as const, tierLabelZh: '未知', distance: 0 };
            const speedKmh = speedToKmh(nextState.speed);
            const rx = Math.round(nextState.x);
            const rz = Math.round(nextState.z);
            const headingDeg = ((Math.round((nextState.heading * 180) / Math.PI) % 360) + 360) % 360;
            const key = `${road.name}|${road.distance}|${speedKmh}|${rx}|${rz}`;
            if (key !== prevTelemetryKey) {
              prevTelemetryKey = key;
              onTelemetryRef.current({ road, speedKmh, x: rx, z: rz, headingDeg });
            }
          }
        } else {
          // Paused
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
        sound.dispose();
        vehicleRig.dispose();
        if (builtCity) {
          scene.remove(builtCity.group);
          builtCity.dispose();
        }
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
