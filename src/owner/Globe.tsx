/**
 * @license
 * SPDX-License-Identifier: BUSL-1.1
 */

// A real, interactive night Earth (React Three Fiber): drag to turn it in any direction, scroll
// or pinch to zoom. Coastlines and countries come from Natural Earth (world-atlas); the oceans
// shine, clouds drift, the atmosphere glows. Users are glowing points (green: online now,
// red: errors), arcs fly between live sessions, and hovering a point says what is there.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { geoEquirectangular, geoGraticule10, geoPath } from 'd3-geo';
import { feature, mesh } from 'topojson-client';
import countries110 from 'world-atlas/countries-110m.json';
import { LAND_DOTS } from './landDots';
import { C, useRichEffects } from './ui';

export type GlobePoint = { lat: number; lon: number; n: number; online?: number; errors?: number; label?: string };

const R = 1;
function toXYZ(lat: number, lon: number, r = R) {
  const phi = (90 - lat) * (Math.PI / 180), th = (lon + 180) * (Math.PI / 180);
  return new THREE.Vector3(-r * Math.sin(phi) * Math.cos(th), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(th));
}

// ------------------------------------------------------------------ textures, drawn once
function earthTextures() {
  const W = 4096, H = 2048;
  const proj = geoEquirectangular().translate([W / 2, H / 2]).scale(W / (2 * Math.PI));
  const topo = countries110 as any;
  const land = feature(topo, topo.objects.land ?? topo.objects.countries) as any;
  const borders = mesh(topo, topo.objects.countries, (a: unknown, b: unknown) => a !== b) as any;

  // Colour: deep ocean, dark land with a lit edge, faint borders and grid, city-light stipple.
  const map = document.createElement('canvas');
  map.width = W; map.height = H;
  const g = map.getContext('2d')!;
  const ocean = g.createLinearGradient(0, 0, 0, H);
  ocean.addColorStop(0, '#02050f'); ocean.addColorStop(0.5, '#041232'); ocean.addColorStop(1, '#02050f');
  g.fillStyle = ocean; g.fillRect(0, 0, W, H);
  const path = geoPath(proj, g);
  g.beginPath(); path(geoGraticule10()); g.strokeStyle = 'rgba(100,150,255,0.07)'; g.lineWidth = 1.2; g.stroke();
  g.save();
  g.shadowColor = 'rgba(80,160,255,0.9)'; g.shadowBlur = 18;
  g.beginPath(); path(land); g.fillStyle = '#0d1a33'; g.fill();
  g.restore();
  g.beginPath(); path(land); g.strokeStyle = 'rgba(120,190,255,0.75)'; g.lineWidth = 2.2; g.stroke();
  g.beginPath(); path(borders); g.strokeStyle = 'rgba(120,170,255,0.22)'; g.lineWidth = 1.2; g.stroke();
  // City-light stipple on land (deterministic).
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < LAND_DOTS.length; i += 2) {
    const [x, y] = proj([LAND_DOTS[i + 1], LAND_DOTS[i]])!;
    for (let k = 0; k < 3; k++) {
      const a = 0.15 + rnd() * 0.5;
      g.fillStyle = `rgba(255,${190 + Math.round(rnd() * 50)},120,${a})`;
      g.fillRect(x + (rnd() - 0.5) * 18, y + (rnd() - 0.5) * 18, 1.6, 1.6);
    }
  }

  // Shine: oceans are glossy, land is matte.
  const spec = document.createElement('canvas');
  spec.width = W / 2; spec.height = H / 2;
  const s = spec.getContext('2d')!;
  s.fillStyle = '#fff'; s.fillRect(0, 0, spec.width, spec.height);
  const p2 = geoPath(geoEquirectangular().translate([spec.width / 2, spec.height / 2]).scale(spec.width / (2 * Math.PI)), s);
  s.beginPath(); p2(land); s.fillStyle = '#111'; s.fill();

  // Clouds: soft value-noise, a little transparent.
  const cl = document.createElement('canvas');
  cl.width = 1024; cl.height = 512;
  const c = cl.getContext('2d')!;
  const img = c.createImageData(cl.width, cl.height);
  const grid = Array.from({ length: 65 * 33 }, () => rnd());
  const v = (x: number, y: number) => grid[(y % 33) * 65 + (x % 65)];
  const smooth = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < cl.height; y++) for (let x = 0; x < cl.width; x++) {
    let n = 0, amp = 0.55, f = 1;
    for (let o = 0; o < 4; o++) {
      const fx = (x / cl.width) * 32 * f, fy = (y / cl.height) * 16 * f;
      const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = smooth(fx - x0), ty = smooth(fy - y0);
      const a = v(x0, y0), b = v(x0 + 1, y0), cc = v(x0, y0 + 1), d = v(x0 + 1, y0 + 1);
      n += amp * ((a * (1 - tx) + b * tx) * (1 - ty) + (cc * (1 - tx) + d * tx) * ty);
      amp *= 0.5; f *= 2;
    }
    const alpha = Math.max(0, n - 0.55) * 2.2;
    const i = (y * cl.width + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 230; img.data[i + 3] = Math.min(255, alpha * 255);
  }
  c.putImageData(img, 0, 0);

  const tex = (cv: HTMLCanvasElement) => { const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  return { map: tex(map), spec: new THREE.CanvasTexture(spec), clouds: tex(cl) };
}

let cache: ReturnType<typeof earthTextures> | null = null;

// ------------------------------------------------------------------ parts
const atmosphereShader = {
  vertexShader: 'varying vec3 vN; void main(){ vN = normalize(normalMatrix * normal); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: 'varying vec3 vN; void main(){ float i = pow(max(0.0, 0.62 - dot(vN, vec3(0.0,0.0,1.0))), 3.0); gl_FragColor = vec4(0.30,0.58,1.0,1.0) * i * 1.4; }',
};

function Stars() {
  const geo = useMemo(() => {
    const n = 2500, pos = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const v = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(14 + Math.random() * 10);
      v.toArray(pos, i * 3);
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); return g;
  }, []);
  return <points geometry={geo}><pointsMaterial color="#ffffff" size={0.035} sizeAttenuation transparent opacity={0.7} /></points>;
}

const glowTexture = (() => {
  let t: THREE.Texture | null = null;
  return () => {
    if (t) return t;
    const cv = document.createElement('canvas'); cv.width = cv.height = 128;
    const g = cv.getContext('2d')!;
    const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    r.addColorStop(0, 'rgba(255,255,255,1)'); r.addColorStop(0.2, 'rgba(255,255,255,0.8)'); r.addColorStop(0.5, 'rgba(255,255,255,0.15)'); r.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = r; g.fillRect(0, 0, 128, 128);
    return (t = new THREE.CanvasTexture(cv));
  };
})();

function Marker({ p, max, onHover }: { p: GlobePoint; max: number; onHover: (p: GlobePoint | null, e?: { clientX: number; clientY: number }) => void; key?: string }) {
  const ring = useRef<THREE.Mesh>(null);
  const pos = useMemo(() => toXYZ(p.lat, p.lon, R * 1.012), [p.lat, p.lon]);
  const color = p.errors ? C.red : p.online ? C.green : C.teal;
  const size = 0.014 + 0.035 * Math.sqrt(p.n / max);
  const look = useMemo(() => new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), pos.clone().normalize()), [pos]);
  const beam = 0.03 + 0.1 * Math.sqrt(p.n / max);
  useFrame(({ clock }) => {
    if (!ring.current) return;
    const t = (clock.getElapsedTime() * 0.7 + (p.lat + p.lon) * 0.013) % 1;
    ring.current.scale.setScalar(1 + t * 3);
    (ring.current.material as THREE.MeshBasicMaterial).opacity = 0.75 * (1 - t);
  });
  return (
    <group position={pos} quaternion={look}>
      <sprite scale={[size * 5, size * 5, 1]}><spriteMaterial map={glowTexture()} color={color} transparent blending={THREE.AdditiveBlending} depthWrite={false} /></sprite>
      <mesh onPointerOver={e => { e.stopPropagation(); onHover(p, e.nativeEvent); }} onPointerOut={() => onHover(null)}>
        <circleGeometry args={[size, 24]} /><meshBasicMaterial color={color} />
      </mesh>
      {/* A light beam rising from busy places. */}
      <mesh position={[0, 0, beam / 2]} rotation={[Math.PI / 2, 0, 0]}><cylinderGeometry args={[size * 0.18, size * 0.05, beam, 8, 1, true]} /><meshBasicMaterial color={color} transparent opacity={0.35} blending={THREE.AdditiveBlending} depthWrite={false} /></mesh>
      {(p.online || p.errors) ? <mesh ref={ring}><ringGeometry args={[size * 1.1, size * 1.45, 40]} /><meshBasicMaterial color={color} transparent opacity={0.6} side={THREE.DoubleSide} depthWrite={false} /></mesh> : null}
    </group>
  );
}

/** An arc that draws itself from one place to another, again and again. */
function Arc({ a, b, delay }: { a: GlobePoint; b: GlobePoint; delay: number; key?: string }) {
  const { line, count } = useMemo(() => {
    const s = toXYZ(a.lat, a.lon, R * 1.012), e = toXYZ(b.lat, b.lon, R * 1.012);
    const mid = s.clone().add(e).multiplyScalar(0.5);
    mid.normalize().multiplyScalar(R + s.distanceTo(e) * 0.5);
    const pts = new THREE.QuadraticBezierCurve3(s, mid, e).getPoints(80);
    const geo = new THREE.BufferGeometry().setFromPoints(pts);
    const ln = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: C.teal, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending }));
    return { line: ln, count: pts.length };
  }, [a, b]);
  useFrame(({ clock }) => {
    const t = ((clock.getElapsedTime() + delay) % 3.2) / 3.2;
    const head = Math.min(1, t * 1.6), tail = Math.max(0, t * 1.6 - 0.6);
    line.geometry.setDrawRange(Math.floor(tail * count), Math.max(2, Math.floor((head - tail) * count)));
  });
  return <primitive object={line} />;
}

function Controls() {
  const { camera, gl } = useThree();
  const ref = useRef<OrbitControls | null>(null);
  useEffect(() => {
    const c = new OrbitControls(camera, gl.domElement);
    c.enableDamping = true; c.dampingFactor = 0.06; c.enablePan = false;
    c.minDistance = 1.45; c.maxDistance = 5.5; c.rotateSpeed = 0.55; c.zoomSpeed = 0.7;
    c.autoRotate = true; c.autoRotateSpeed = 0.35;
    c.minPolarAngle = 0.05; c.maxPolarAngle = Math.PI - 0.05;   // over the poles, but never upside down
    let idle: ReturnType<typeof setTimeout>;
    c.addEventListener('start', () => { c.autoRotate = false; clearTimeout(idle); });
    c.addEventListener('end', () => { idle = setTimeout(() => { c.autoRotate = true; }, 6000); });
    ref.current = c;
    return () => { clearTimeout(idle); c.dispose(); };
  }, [camera, gl]);
  useFrame(() => ref.current?.update());
  return null;
}

function Earth({ points, hub, onHover }: { points: GlobePoint[]; hub?: GlobePoint; onHover: (p: GlobePoint | null, e?: { clientX: number; clientY: number }) => void }) {
  const tex = useMemo(() => (cache ??= earthTextures()), []);
  const clouds = useRef<THREE.Mesh>(null);
  useFrame((_, dt) => { if (clouds.current) clouds.current.rotation.y += dt * 0.012; });
  const max = Math.max(1, ...points.map(p => p.n));
  return (
    <group rotation={[0.3, -1.9, 0]}>
      <mesh>
        <sphereGeometry args={[R, 128, 128]} />
        <meshPhongMaterial map={tex.map} specularMap={tex.spec} specular={new THREE.Color('#3a6fd8')} shininess={22} emissive={new THREE.Color('#0a1a40')} emissiveIntensity={0.35} />
      </mesh>
      <mesh ref={clouds} scale={1.012}><sphereGeometry args={[R, 96, 96]} /><meshLambertMaterial map={tex.clouds} transparent opacity={0.22} depthWrite={false} /></mesh>
      <mesh scale={1.13}><sphereGeometry args={[R, 64, 64]} /><shaderMaterial {...atmosphereShader} blending={THREE.AdditiveBlending} side={THREE.BackSide} transparent depthWrite={false} /></mesh>
      {points.map(p => <Marker key={`${p.lat},${p.lon}`} p={p} max={max} onHover={onHover} />)}
      {hub && points.filter(p => p.online && (p.lat !== hub.lat || p.lon !== hub.lon)).slice(0, 14).map((p, i) => <Arc key={`arc${p.lat},${p.lon}`} a={hub} b={p} delay={i * 0.45} />)}
    </group>
  );
}

/** The globe. Without WebGL (or with reduce motion) a flat night map stands in. */
export default function Globe({ points, hub, height = 360 }: { points: GlobePoint[]; hub?: GlobePoint; height?: number }) {
  const rich = useRichEffects();
  const box = useRef<HTMLDivElement | null>(null);
  const [tip, setTip] = useState<{ p: GlobePoint; x: number; y: number } | null>(null);
  const hover = (p: GlobePoint | null, e?: { clientX: number; clientY: number }) => {
    const r = box.current?.getBoundingClientRect();
    setTip(p && e && r ? { p, x: e.clientX - r.left, y: e.clientY - r.top } : null);
    if (box.current) box.current.style.cursor = p ? 'pointer' : '';
  };
  if (!rich) {
    const max = Math.max(1, ...points.map(q => q.n));
    return (
      <div style={{ height }} className="relative w-full overflow-hidden rounded-[24px]">
        <svg viewBox="-180 -90 360 180" className="w-full h-full" preserveAspectRatio="xMidYMid meet">
          {Array.from({ length: LAND_DOTS.length / 2 }, (_, i) => <circle key={i} cx={LAND_DOTS[i * 2 + 1]} cy={-LAND_DOTS[i * 2]} r={0.55} fill="#4a6aa0" />)}
          {points.map(p => <circle key={`${p.lat},${p.lon}`} cx={p.lon} cy={-p.lat} r={1.6 + 3 * Math.sqrt(p.n / max)} fill={p.errors ? C.red : p.online ? C.green : C.teal} opacity={0.9} />)}
        </svg>
      </div>
    );
  }
  return (
    <div ref={box} style={{ height, touchAction: 'none' }} className="relative w-full cursor-grab active:cursor-grabbing" data-owner-globe>
      <Canvas camera={{ position: [0, 0.3, 3.35], fov: 42 }} dpr={[1, 2]} gl={{ antialias: true, alpha: true }}>
        <ambientLight intensity={0.55} />
        <directionalLight position={[4, 2.5, 3]} intensity={1.6} color="#cfe0ff" />
        <pointLight position={[-4, -2, -3]} intensity={0.6} color="#5e5ce6" />
        <Stars />
        <Earth points={points} hub={hub} onHover={hover} />
        <Controls />
      </Canvas>
      {tip && (
        <div className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-[calc(100%+14px)] rounded-2xl px-3 py-2 text-[12px] whitespace-nowrap"
          style={{ left: tip.x, top: tip.y, background: 'rgba(20,20,24,0.85)', backdropFilter: 'blur(20px)', boxShadow: 'inset 0 0 0 0.5px rgba(255,255,255,0.18)', color: C.text }}>
          <b className="text-[13px]">{tip.p.label ?? `${tip.p.lat.toFixed(1)}°, ${tip.p.lon.toFixed(1)}°`}</b>
          <span className="block" style={{ color: C.text2 }}>{tip.p.n.toLocaleString()} people{tip.p.online ? ` · ${tip.p.online} online` : ''}{tip.p.errors ? ` · ${tip.p.errors} errors` : ''}</span>
        </div>
      )}
      <p className="pointer-events-none absolute bottom-2 right-3 text-[11px]" style={{ color: C.text3 }}>Drag to turn · scroll or pinch to zoom</p>
    </div>
  );
}
