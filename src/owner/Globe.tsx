/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// The real Earth, lit by the real Sun (React Three Fiber). NASA imagery: the Blue Marble by day,
// Earth at Night city lights on the night side, relief from NASA topography, sunlight glinting on
// the oceans only, real clouds that drift and cast shadows, and a thin atmosphere that turns
// orange along the twilight line. The Sun is where it is right now, so the day side matches the
// clock. Drag to turn it in any direction, scroll or pinch to zoom.
//
// People: a precise mark on the ground (rings and ticks, sized by how many), a column of light
// rising from it, and a pulse when someone is online or hit an error. Live sessions fly as arcs
// along great circles with a travelling light, an arrowhead and a landing ripple.
import React, { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useLoader, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { C, useRichEffects } from './ui';

export type GlobePoint = { lat: number; lon: number; n: number; online?: number; errors?: number; label?: string };

const R = 1;
const TEX = '/earth/';

/** A place on the sphere (three's sphere UVs: longitude −180° at u = 0). */
function toXYZ(lat: number, lon: number, r = R) {
  const phi = (90 - lat) * (Math.PI / 180), th = (lon + 180) * (Math.PI / 180);
  return new THREE.Vector3(-r * Math.sin(phi) * Math.cos(th), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(th));
}

/** Where the Sun is overhead at a moment (declination and the hour angle; accurate to about a degree). */
export function subsolarPoint(date: Date): { lat: number; lon: number } {
  const start = Date.UTC(date.getUTCFullYear(), 0, 1);
  const day = (date.getTime() - start) / 864e5;
  const g = (2 * Math.PI / 365.25) * day;
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g);
  const eot = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g));
  const minutes = date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60;
  const lon = -((minutes + eot) / 4 - 180);
  return { lat: decl * (180 / Math.PI), lon: ((lon + 540) % 360) - 180 };
}

const colorOf = (p: GlobePoint) => (p.errors ? C.red : p.online ? C.green : C.teal);

// ------------------------------------------------------------------ shaders
const EARTH_VS = /* glsl */`
  varying vec2 vUv; varying vec3 vN; varying vec3 vPos;
  void main() {
    vUv = uv; vN = normalize(mat3(modelMatrix) * normal); vPos = (modelMatrix * vec4(position, 1.0)).xyz;
    gl_Position = projectionMatrix * viewMatrix * vec4(vPos, 1.0);
  }`;

const EARTH_FS = /* glsl */`
  uniform sampler2D dayMap, lightsMap, bumpMap, waterMap, cloudsMap;
  uniform vec3 sunDir; uniform float cloudShift;
  varying vec2 vUv; varying vec3 vN; varying vec3 vPos;
  void main() {
    vec3 g = normalize(vN);
    // Relief: tilt the normal along the slope of NASA's topography.
    vec3 east = normalize(cross(vec3(0.0, 1.0, 0.0), g + vec3(0.0, 0.0, 1e-4)));
    vec3 north = cross(g, east);
    float h = texture2D(bumpMap, vUv).r;
    float hx = texture2D(bumpMap, vUv + vec2(1.0 / 2048.0, 0.0)).r;
    float hy = texture2D(bumpMap, vUv + vec2(0.0, 1.0 / 1024.0)).r;
    vec3 n = normalize(g - (east * (hx - h) + north * (hy - h)) * 2.2);

    float cosG = dot(g, sunDir);
    float cosS = dot(n, sunDir);
    float day = smoothstep(-0.10, 0.24, cosG);
    vec3 V = normalize(cameraPosition - vPos);

    vec3 albedo = texture2D(dayMap, vUv).rgb;
    // Cloud shadows: the clouds above, offset a little away from the Sun.
    float shadow = texture2D(cloudsMap, vUv + vec2(cloudShift, 0.0) - sunDir.xz * 0.0015).r;
    vec3 lit = albedo * (0.035 + 1.18 * max(cosS, 0.0)) * (1.0 - 0.38 * shadow * day);

    // Sunlight glinting on the oceans only (NASA's water mask), sharp core and a wide sheen.
    float water = texture2D(waterMap, vUv).r;
    vec3 H = normalize(sunDir + V);
    float nh = max(dot(g, H), 0.0);
    lit += vec3(1.0, 0.93, 0.82) * (pow(nh, 600.0) * 0.75 + pow(nh, 50.0) * 0.045) * water * smoothstep(0.0, 0.3, cosG);

    // The night side: city lights (NASA Earth at Night), dimmed under clouds.
    float L = texture2D(lightsMap, vUv).r;
    vec3 city = vec3(1.0, 0.70, 0.36) * L * 1.35 + vec3(1.0, 0.92, 0.75) * pow(L, 3.0) * 0.55;
    float cloudHere = texture2D(cloudsMap, vUv + vec2(cloudShift, 0.0)).r;
    vec3 night = albedo * vec3(0.010, 0.016, 0.030) + city * (1.0 - 0.65 * cloudHere);

    vec3 col = mix(night, lit, day);
    // Twilight: a warm band where day meets night.
    col += vec3(1.0, 0.36, 0.10) * exp(-pow(cosG * 7.0, 2.0)) * 0.05;
    // Air at the edge of the disc: blue on the day side.
    float fres = pow(1.0 - max(dot(g, V), 0.0), 3.5);
    col += vec3(0.32, 0.58, 1.0) * fres * smoothstep(-0.25, 0.35, cosG) * 0.38;
    gl_FragColor = vec4(col, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

const CLOUDS_FS = /* glsl */`
  uniform sampler2D cloudsMap; uniform vec3 sunDir;
  varying vec2 vUv; varying vec3 vN; varying vec3 vPos;
  void main() {
    vec3 g = normalize(vN);
    float c = texture2D(cloudsMap, vUv).r;
    float cosG = dot(g, sunDir);
    float lightAmt = smoothstep(-0.15, 0.30, cosG);
    vec3 col = mix(vec3(0.05, 0.06, 0.09), vec3(1.0), lightAmt * (0.35 + 0.65 * max(cosG, 0.0)));
    col = mix(col, vec3(1.0, 0.55, 0.35), exp(-pow(cosG * 6.0, 2.0)) * 0.35);   // sunset-coloured edges
    gl_FragColor = vec4(col, c * (0.25 + 0.7 * lightAmt));
    #include <colorspace_fragment>
  }`;

const ATMO_VS = /* glsl */`
  varying vec3 vN; varying vec3 vNView;
  void main() { vN = normalize(mat3(modelMatrix) * normal); vNView = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const ATMO_FS = /* glsl */`
  uniform vec3 sunDir; varying vec3 vN; varying vec3 vNView;
  void main() {
    float rim = pow(max(0.0, 0.70 - dot(vNView, vec3(0.0, 0.0, 1.0))), 3.0) * 2.4;
    float s = dot(normalize(vN), sunDir);
    vec3 col = mix(vec3(0.95, 0.45, 0.22), vec3(0.34, 0.60, 1.0), smoothstep(-0.10, 0.30, s));
    gl_FragColor = vec4(col, 1.0) * rim * (0.03 + 0.97 * smoothstep(-0.35, 0.25, s)) * 0.85;
  }`;

const COLUMN_VS = /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const COLUMN_FS = /* glsl */`
  uniform vec3 color; uniform float boost; varying vec2 vUv;
  void main(){ float a = pow(1.0 - vUv.y, 1.6) * (0.55 + 0.45 * boost); gl_FragColor = vec4(color * (1.0 + boost), a); }`;

const ARC_FS = /* glsl */`
  uniform vec3 colorA; uniform vec3 colorB; uniform float head; varying vec2 vUv;
  void main(){
    float d = vUv.x - head;
    float tail = d < 0.0 ? exp(d * 14.0) : exp(-d * 260.0);
    vec3 col = mix(colorA, colorB, vUv.x);
    float a = 0.20 + 0.95 * tail;
    gl_FragColor = vec4(col * (1.0 + 1.6 * tail), a);
  }`;

// ------------------------------------------------------------------ the mark on the ground
/** Drawn once: a fine target mark (core glow, rings, 24 ticks, a dashed inner ring), white for tinting. */
const markTexture = (() => {
  let t: THREE.CanvasTexture | null = null;
  return () => {
    if (t) return t;
    const S = 512, cv = document.createElement('canvas'); cv.width = cv.height = S;
    const g = cv.getContext('2d')!; const c = S / 2;
    const core = g.createRadialGradient(c, c, 0, c, c, S * 0.2);
    core.addColorStop(0, 'rgba(255,255,255,1)'); core.addColorStop(0.35, 'rgba(255,255,255,0.75)'); core.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = core; g.beginPath(); g.arc(c, c, S * 0.2, 0, Math.PI * 2); g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.95)'; g.lineWidth = 5; g.beginPath(); g.arc(c, c, S * 0.44, 0, Math.PI * 2); g.stroke();
    g.lineWidth = 2.5; g.strokeStyle = 'rgba(255,255,255,0.7)';
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2, r1 = S * (i % 6 === 0 ? 0.36 : 0.40), r2 = S * 0.47;
      g.beginPath(); g.moveTo(c + Math.cos(a) * r1, c + Math.sin(a) * r1); g.lineTo(c + Math.cos(a) * r2, c + Math.sin(a) * r2); g.stroke();
    }
    g.setLineDash([10, 9]); g.lineWidth = 3; g.strokeStyle = 'rgba(255,255,255,0.6)';
    g.beginPath(); g.arc(c, c, S * 0.29, 0, Math.PI * 2); g.stroke();
    t = new THREE.CanvasTexture(cv); t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace;
    return t;
  };
})();

const glowTexture = (() => {
  let t: THREE.CanvasTexture | null = null;
  return () => {
    if (t) return t;
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const g = cv.getContext('2d')!;
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.18, 'rgba(255,255,255,0.7)'); r.addColorStop(0.5, 'rgba(255,255,255,0.12)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, 128, 128);
    return (t = new THREE.CanvasTexture(cv));
  };
})();

function Marker({ p, max, hovered, onHover }: {
  p: GlobePoint; max: number; hovered: boolean; key?: string;
  onHover: (p: GlobePoint | null, e?: { clientX: number; clientY: number }) => void;
}) {
  const pulse = useRef<THREE.Mesh>(null);
  const spin = useRef<THREE.Mesh>(null);
  const normal = useMemo(() => toXYZ(p.lat, p.lon).normalize(), [p.lat, p.lon]);
  const look = useMemo(() => new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal), [normal]);
  const color = useMemo(() => new THREE.Color(colorOf(p)), [p]);
  const share = Math.sqrt(p.n / max);
  const size = 0.022 + 0.05 * share;
  const height = 0.025 + 0.11 * share;
  const columnUniforms = useMemo(() => ({ color: { value: color }, boost: { value: 0 } }), [color]);
  useFrame(({ clock }, dt) => {
    const t = (clock.getElapsedTime() * 0.55 + (p.lat * 7 + p.lon) * 0.01) % 1;
    if (pulse.current) {
      pulse.current.scale.setScalar(0.7 + t * 1.6);
      (pulse.current.material as THREE.MeshBasicMaterial).opacity = 0.55 * (1 - t) * (1 - t);
    }
    if (spin.current) spin.current.rotation.z += dt * 0.25;
    columnUniforms.boost.value += ((hovered ? 1 : 0) - columnUniforms.boost.value) * Math.min(1, dt * 8);
  });
  const grow = hovered ? 1.35 : 1;
  return (
    <group position={normal.clone().multiplyScalar(R * 1.0015)} quaternion={look}>
      {/* The mark on the ground. */}
      <mesh ref={spin} scale={grow} renderOrder={2}>
        <planeGeometry args={[size * 2, size * 2]} />
        <meshBasicMaterial map={markTexture()} color={color} transparent depthWrite={false} blending={THREE.AdditiveBlending} polygonOffset polygonOffsetFactor={-2} />
      </mesh>
      {(p.online || p.errors) ? (
        <mesh ref={pulse} renderOrder={2}>
          <ringGeometry args={[size * 0.92, size, 64]} />
          <meshBasicMaterial color={color} transparent depthWrite={false} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} />
        </mesh>
      ) : null}
      {/* A column of light rising from it, brighter on hover. */}
      <mesh position={[0, 0, height / 2]} rotation={[Math.PI / 2, 0, 0]} renderOrder={3}>
        <cylinderGeometry args={[size * 0.05, size * 0.12, height, 16, 1, true]} />
        <shaderMaterial vertexShader={COLUMN_VS} fragmentShader={COLUMN_FS} uniforms={columnUniforms} transparent depthWrite={false} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} />
      </mesh>
      <sprite position={[0, 0, height]} scale={[size * 1.4 * grow, size * 1.4 * grow, 1]} renderOrder={4}>
        <spriteMaterial map={glowTexture()} color={color} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
      </sprite>
      {/* An invisible, generous target for the pointer. */}
      <mesh position={[0, 0, height / 2]} onPointerOver={e => { e.stopPropagation(); onHover(p, e.nativeEvent); }} onPointerMove={e => onHover(p, e.nativeEvent)} onPointerOut={() => onHover(null)}>
        <sphereGeometry args={[Math.max(size, height / 2), 12, 12]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
    </group>
  );
}

// ------------------------------------------------------------------ arcs between places
function Arc({ a, b, delay }: { a: GlobePoint; b: GlobePoint; delay: number; key?: string }) {
  const arrow = useRef<THREE.Mesh>(null);
  const land = useRef<THREE.Mesh>(null);
  const { geo, end, endQ, tip } = useMemo(() => {
    const s = toXYZ(a.lat, a.lon).normalize(), e = toXYZ(b.lat, b.lon).normalize();
    const angle = s.angleTo(e);
    const lift = 0.03 + 0.16 * Math.min(1, angle / 2.2);
    const pts: THREE.Vector3[] = [];
    const qa = new THREE.Quaternion(), qb = new THREE.Quaternion().setFromUnitVectors(s, e);
    for (let i = 0; i <= 96; i++) {
      const t = i / 96;
      const q = qa.clone().slerp(qb, t);
      pts.push(s.clone().applyQuaternion(q).multiplyScalar(R * (1.004 + lift * Math.sin(Math.PI * t))));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const tipPos = curve.getPointAt(0.975), tangent = curve.getTangentAt(0.975);
    return {
      geo: new THREE.TubeGeometry(curve, 160, 0.0034, 8, false),
      end: e.clone().multiplyScalar(R * 1.002), endQ: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), e),
      tip: { pos: tipPos, q: new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), tangent) },
    };
  }, [a, b]);
  const uniforms = useMemo(() => ({ colorA: { value: new THREE.Color(colorOf(a)) }, colorB: { value: new THREE.Color(colorOf(b)) }, head: { value: 0 } }), [a, b]);
  useFrame(({ clock }) => {
    const t = ((clock.getElapsedTime() + delay) % 3.4) / 3.4;
    const head = t * 1.25 - 0.1;
    uniforms.head.value = head;
    const arrived = Math.max(0, Math.min(1, (head - 0.96) / 0.3));
    if (arrow.current) (arrow.current.material as THREE.MeshBasicMaterial).opacity = head > 0.9 ? Math.min(1, (head - 0.9) * 10) * (1 - arrived * 0.7) : 0.12;
    if (land.current) {
      land.current.scale.setScalar(0.4 + arrived * 2.2);
      (land.current.material as THREE.MeshBasicMaterial).opacity = arrived > 0 && arrived < 1 ? 0.8 * (1 - arrived) : 0;
    }
  });
  return (
    <group>
      <mesh geometry={geo} renderOrder={5}>
        <shaderMaterial vertexShader={COLUMN_VS} fragmentShader={ARC_FS} uniforms={uniforms} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
      </mesh>
      <mesh ref={arrow} position={tip.pos} quaternion={tip.q} renderOrder={6}>
        <coneGeometry args={[0.0095, 0.03, 16]} />
        <meshBasicMaterial color={colorOf(b)} transparent depthWrite={false} blending={THREE.AdditiveBlending} />
      </mesh>
      <mesh ref={land} position={end} quaternion={endQ} renderOrder={6}>
        <ringGeometry args={[0.02, 0.024, 48]} />
        <meshBasicMaterial color={colorOf(b)} transparent depthWrite={false} blending={THREE.AdditiveBlending} side={THREE.DoubleSide} />
      </mesh>
    </group>
  );
}

// ------------------------------------------------------------------ sky, earth, controls
function Stars() {
  const { geo, mat } = useMemo(() => {
    const n = 3200, pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n);
    const tints = [[0.75, 0.85, 1], [1, 1, 1], [1, 0.95, 0.85], [1, 0.82, 0.62]];
    for (let i = 0; i < n; i++) {
      new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(30 + Math.random() * 20).toArray(pos, i * 3);
      const t = tints[Math.floor(Math.random() ** 1.8 * tints.length)];
      const b = 0.35 + Math.random() ** 3 * 0.65;
      col.set([t[0] * b, t[1] * b, t[2] * b], i * 3);
      size[i] = 0.6 + Math.random() ** 6 * 3.2;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('size', new THREE.BufferAttribute(size, 1));
    const m = new THREE.ShaderMaterial({
      vertexShader: 'attribute float size; varying vec3 vC; void main(){ vC = color; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * (300.0 / -mv.z) * 0.12; gl_Position = projectionMatrix * mv; }',
      fragmentShader: 'varying vec3 vC; void main(){ float d = length(gl_PointCoord - 0.5); float a = smoothstep(0.5, 0.0, d); gl_FragColor = vec4(vC, a); }',
      vertexColors: true, transparent: true, depthWrite: false,
    });
    return { geo: g, mat: m };
  }, []);
  return <points geometry={geo} material={mat} />;
}

function Controls({ start }: { start: THREE.Vector3 }) {
  const { camera, gl } = useThree();
  const ref = useRef<OrbitControls | null>(null);
  const { size } = useThree();
  useEffect(() => {
    // Far enough that the whole Earth (and its air) fits the narrower side, with a margin.
    const persp = camera as THREE.PerspectiveCamera;
    const half = Math.min(persp.fov / 2, THREE.MathUtils.radToDeg(Math.atan(Math.tan(THREE.MathUtils.degToRad(persp.fov / 2)) * (size.width / size.height)))) * Math.PI / 180;
    camera.position.copy(start).setLength(Math.max(2.6, 1.17 / Math.sin(half)));
    const c = new OrbitControls(camera, gl.domElement);
    c.enableDamping = true; c.dampingFactor = 0.06; c.enablePan = false;
    c.minDistance = 1.35; c.maxDistance = 5.5; c.rotateSpeed = 0.5; c.zoomSpeed = 0.7;
    c.autoRotate = true; c.autoRotateSpeed = 0.25;
    c.minPolarAngle = 0.05; c.maxPolarAngle = Math.PI - 0.05;
    let idle: ReturnType<typeof setTimeout>;
    c.addEventListener('start', () => { c.autoRotate = false; clearTimeout(idle); });
    c.addEventListener('end', () => { idle = setTimeout(() => { c.autoRotate = true; }, 6000); });
    ref.current = c;
    return () => { clearTimeout(idle); c.dispose(); };
  }, [camera, gl, start, size.width, size.height]);
  // Slower turning when close in, so the detail stays readable.
  useFrame(() => { const c = ref.current; if (!c) return; c.rotateSpeed = 0.15 + 0.35 * Math.min(1, (camera.position.length() - 1.3) / 2); c.update(); });
  return null;
}

function Earth({ points, hub, hovered, onHover }: {
  points: GlobePoint[]; hub?: GlobePoint; hovered: GlobePoint | null;
  onHover: (p: GlobePoint | null, e?: { clientX: number; clientY: number }) => void;
}) {
  const [day, lights, bump, water, clouds] = useLoader(THREE.TextureLoader, ['day.jpg', 'lights.jpg', 'topography.png', 'water.png', 'clouds.jpg'].map(f => TEX + f));
  const { gl } = useThree();
  useMemo(() => {
    day.colorSpace = THREE.SRGBColorSpace;
    for (const t of [day, lights, bump, water, clouds]) { t.anisotropy = gl.capabilities.getMaxAnisotropy(); t.wrapS = THREE.RepeatWrapping; }
  }, [day, lights, bump, water, clouds, gl]);
  const sun = useMemo(() => ({ value: new THREE.Vector3() }), []);
  const setSun = () => { const s = subsolarPoint(new Date()); sun.value.copy(toXYZ(s.lat, s.lon).normalize()); };
  useMemo(setSun, []);   // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const t = setInterval(setSun, 60_000); return () => clearInterval(t); });   // the Sun moves on
  const cloudShift = useMemo(() => ({ value: 0 }), []);
  const earthU = useMemo(() => ({ dayMap: { value: day }, lightsMap: { value: lights }, bumpMap: { value: bump }, waterMap: { value: water }, cloudsMap: { value: clouds }, sunDir: sun, cloudShift }), [day, lights, bump, water, clouds, sun, cloudShift]);
  const cloudU = useMemo(() => ({ cloudsMap: { value: clouds }, sunDir: sun }), [clouds, sun]);
  const atmoU = useMemo(() => ({ sunDir: sun }), [sun]);
  const cloudMesh = useRef<THREE.Mesh>(null);
  useFrame((_, dt) => {
    if (!cloudMesh.current) return;
    cloudMesh.current.rotation.y += dt * 0.004;
    cloudShift.value = -cloudMesh.current.rotation.y / (Math.PI * 2);
  });
  const max = Math.max(1, ...points.map(p => p.n));
  const key = (p: GlobePoint) => `${p.lat},${p.lon}`;
  return (
    <group>
      <mesh>
        <sphereGeometry args={[R, 192, 192]} />
        <shaderMaterial vertexShader={EARTH_VS} fragmentShader={EARTH_FS} uniforms={earthU} />
      </mesh>
      <mesh ref={cloudMesh} scale={1.006} renderOrder={1}>
        <sphereGeometry args={[R, 160, 160]} />
        <shaderMaterial vertexShader={EARTH_VS} fragmentShader={CLOUDS_FS} uniforms={cloudU} transparent depthWrite={false} />
      </mesh>
      <mesh scale={1.035}>
        <sphereGeometry args={[R, 96, 96]} />
        <shaderMaterial vertexShader={ATMO_VS} fragmentShader={ATMO_FS} uniforms={atmoU} blending={THREE.AdditiveBlending} side={THREE.BackSide} transparent depthWrite={false} />
      </mesh>
      {points.map(p => <Marker key={key(p)} p={p} max={max} hovered={!!hovered && key(hovered) === key(p)} onHover={onHover} />)}
      {hub && points.filter(p => p.online && key(p) !== key(hub)).slice(0, 14).map((p, i) => <Arc key={`arc${key(p)}`} a={hub} b={p} delay={i * 0.5} />)}
    </group>
  );
}

/** The globe. Without WebGL (or with reduce motion) a flat NASA map stands in. */
export default function Globe({ points, hub, height = 360 }: { points: GlobePoint[]; hub?: GlobePoint; height?: number }) {
  const rich = useRichEffects();
  const box = useRef<HTMLDivElement | null>(null);
  const [tip, setTip] = useState<{ p: GlobePoint; x: number; y: number } | null>(null);
  const hover = (p: GlobePoint | null, e?: { clientX: number; clientY: number }) => {
    const r = box.current?.getBoundingClientRect();
    setTip(p && e && r ? { p, x: e.clientX - r.left, y: e.clientY - r.top } : null);
    if (box.current) box.current.style.cursor = p ? 'pointer' : '';
  };
  // Start facing the busiest place, from a little above.
  const start = useMemo(() => {
    const focus = hub ?? [...points].sort((x, y) => y.n - x.n)[0] ?? { lat: 20, lon: 10 };
    return toXYZ(focus.lat + 12, focus.lon, 3.2);
  }, [hub, points]);
  const sunNow = subsolarPoint(new Date());
  const max = Math.max(1, ...points.map(q => q.n));
  if (!rich) {
    return (
      <div style={{ height }} className="relative w-full overflow-hidden rounded-[24px]">
        <div className="absolute inset-0 bg-center bg-cover" style={{ backgroundImage: `url(${TEX}day.jpg)`, filter: 'brightness(0.75) saturate(1.1)' }} />
        <svg viewBox="-180 -90 360 180" className="absolute inset-0 w-full h-full" preserveAspectRatio="none">
          {points.map(p => <circle key={`${p.lat},${p.lon}`} cx={p.lon} cy={-p.lat} r={1.4 + 3 * Math.sqrt(p.n / max)} fill={colorOf(p)} stroke="white" strokeWidth={0.3} opacity={0.95} />)}
        </svg>
        <p className="absolute bottom-2 right-3 text-[10px]" style={{ color: C.text3 }}>NASA Blue Marble</p>
      </div>
    );
  }
  return (
    <div ref={box} style={{ height, touchAction: 'none' }} className="relative w-full cursor-grab active:cursor-grabbing select-none" data-owner-globe>
      <Canvas camera={{ position: start.toArray(), fov: 40, near: 0.05, far: 200 }} dpr={[1, 2]} gl={{ antialias: true, alpha: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.05 }}>
        <Stars />
        <Suspense fallback={null}>
          <Earth points={points} hub={hub} hovered={tip?.p ?? null} onHover={hover} />
        </Suspense>
        <Controls start={start} />
      </Canvas>
      {tip && (
        <div className={`pointer-events-none absolute z-10 -translate-x-1/2 rounded-2xl ${tip.y < 110 ? 'translate-y-4' : '-translate-y-[calc(100%+16px)]'} px-3.5 py-2.5 text-[12px] whitespace-nowrap`}
          style={{ left: tip.x, top: tip.y, background: 'rgba(18,18,22,0.82)', backdropFilter: 'blur(22px) saturate(1.6)', boxShadow: 'inset 0 0 0 0.5px rgba(255,255,255,0.22), 0 12px 40px rgba(0,0,0,0.5)', color: C.text }}>
          <span className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full" style={{ background: colorOf(tip.p), boxShadow: `0 0 10px ${colorOf(tip.p)}` }} />
            <b className="text-[13px]">{tip.p.label ?? `${tip.p.lat.toFixed(1)}°, ${tip.p.lon.toFixed(1)}°`}</b>
          </span>
          <span className="block mt-0.5" style={{ color: C.text2 }}>
            {tip.p.n.toLocaleString()} {tip.p.n === 1 ? 'person' : 'people'}{tip.p.online ? ` · ${tip.p.online} online now` : ''}{tip.p.errors ? ` · ${tip.p.errors} errors` : ''}
          </span>
          <span className="block text-[10.5px]" style={{ color: C.text3 }}>{Math.abs(tip.p.lat).toFixed(2)}° {tip.p.lat >= 0 ? 'N' : 'S'}, {Math.abs(tip.p.lon).toFixed(2)}° {tip.p.lon >= 0 ? 'E' : 'W'}</span>
        </div>
      )}
      <p className="pointer-events-none absolute bottom-2 left-3 text-[10.5px]" style={{ color: C.text3 }}>
        Sunlight as it is now (sun over {Math.abs(sunNow.lat).toFixed(0)}°{sunNow.lat >= 0 ? 'N' : 'S'}, {Math.abs(sunNow.lon).toFixed(0)}°{sunNow.lon >= 0 ? 'E' : 'W'}) · NASA Blue Marble & Earth at Night
      </p>
      <p className="pointer-events-none absolute bottom-2 right-3 text-[11px]" style={{ color: C.text3 }}>Drag to turn · scroll or pinch to zoom</p>
    </div>
  );
}
