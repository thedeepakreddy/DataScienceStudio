/**
 * @license
 * SPDX-License-Identifier: BUSL-1.1
 */

// A dark Earth made of dots (React Three Fiber): where users are, who is online now (pulsing),
// live sessions as arcs, and errors as red pulses. Drag to turn it.
import React, { useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { LAND_DOTS } from './landDots';
import { C, useRichEffects } from './ui';

export type GlobePoint = { lat: number; lon: number; n: number; online?: number; errors?: number; label?: string };

const R = 1;
function toXYZ(lat: number, lon: number, r = R) {
  const phi = (90 - lat) * (Math.PI / 180), th = (lon + 180) * (Math.PI / 180);
  return new THREE.Vector3(-r * Math.sin(phi) * Math.cos(th), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(th));
}

function Land() {
  const geo = useMemo(() => {
    const pos = new Float32Array((LAND_DOTS.length / 2) * 3);
    for (let i = 0; i < LAND_DOTS.length; i += 2) toXYZ(LAND_DOTS[i], LAND_DOTS[i + 1], R * 1.001).toArray(pos, (i / 2) * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return g;
  }, []);
  return <points geometry={geo}><pointsMaterial color="#8a9cc4" size={0.013} sizeAttenuation transparent opacity={0.85} /></points>;
}

function Marker({ p, max }: { p: GlobePoint; max: number; key?: string }) {
  const ref = useRef<THREE.Mesh>(null);
  const ring = useRef<THREE.Mesh>(null);
  const pos = useMemo(() => toXYZ(p.lat, p.lon, R * 1.01), [p.lat, p.lon]);
  const color = p.errors ? C.red : p.online ? C.green : C.blue;
  const size = 0.012 + 0.03 * Math.sqrt(p.n / max);
  useFrame(({ clock }) => {
    if (!ring.current || !(p.online || p.errors)) return;
    const t = (clock.getElapsedTime() * 0.8 + (p.lat + p.lon) * 0.01) % 1;
    ring.current.scale.setScalar(1 + t * 2.6);
    (ring.current.material as THREE.MeshBasicMaterial).opacity = 0.7 * (1 - t);
  });
  const look = useMemo(() => new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), pos.clone().normalize()), [pos]);
  return (
    <group position={pos} quaternion={look}>
      <mesh ref={ref}><circleGeometry args={[size, 24]} /><meshBasicMaterial color={color} transparent opacity={0.95} /></mesh>
      {(p.online || p.errors) ? <mesh ref={ring}><ringGeometry args={[size * 1.1, size * 1.45, 32]} /><meshBasicMaterial color={color} transparent opacity={0.6} side={THREE.DoubleSide} /></mesh> : null}
    </group>
  );
}

function Arc({ a, b }: { a: GlobePoint; b: GlobePoint; key?: string }) {
  const line = useMemo(() => {
    const s = toXYZ(a.lat, a.lon, R * 1.01), e = toXYZ(b.lat, b.lon, R * 1.01);
    const mid = s.clone().add(e).multiplyScalar(0.5);
    mid.normalize().multiplyScalar(R + s.distanceTo(e) * 0.45);
    const pts = new THREE.QuadraticBezierCurve3(s, mid, e).getPoints(48);
    const g = new THREE.BufferGeometry().setFromPoints(pts);
    return new THREE.Line(g, new THREE.LineBasicMaterial({ color: C.teal, transparent: true, opacity: 0.55 }));
  }, [a, b]);
  return <primitive object={line} />;
}

function Earth({ points, hub }: { points: GlobePoint[]; hub?: GlobePoint }) {
  const group = useRef<THREE.Group>(null);
  const drag = useRef<{ x: number; y: number; vx: number; vy: number; down: boolean }>({ x: 0, y: 0, vx: 0.0016, vy: 0, down: false });
  const max = Math.max(1, ...points.map(p => p.n));
  useFrame(() => {
    const g = group.current;
    if (!g) return;
    const d = drag.current;
    if (!d.down) { d.vx += (0.0016 - d.vx) * 0.02; d.vy *= 0.94; }
    g.rotation.y += d.vx;
    g.rotation.x = THREE.MathUtils.clamp(g.rotation.x + d.vy, -0.6, 0.6);
  });
  return (
    <group ref={group} rotation={[0.35, -1.2, 0]}
      onPointerDown={e => { drag.current.down = true; drag.current.x = e.clientX; drag.current.y = e.clientY; (e.target as any)?.setPointerCapture?.(e.pointerId); }}
      onPointerUp={() => { drag.current.down = false; }}
      onPointerMove={e => { const d = drag.current; if (!d.down) return; d.vx = (e.clientX - d.x) * 0.0009; d.vy = (e.clientY - d.y) * 0.0006; d.x = e.clientX; d.y = e.clientY; }}>
      <mesh><sphereGeometry args={[R * 0.995, 64, 64]} /><meshBasicMaterial color="#03060f" /></mesh>
      <mesh scale={1.08}><sphereGeometry args={[R, 48, 48]} /><meshBasicMaterial color={C.blue} transparent opacity={0.05} side={THREE.BackSide} /></mesh>
      <Land />
      {points.map(p => <Marker key={`${p.lat},${p.lon}`} p={p} max={max} />)}
      {hub && points.filter(p => p.online).slice(0, 12).map(p => <Arc key={`arc${p.lat},${p.lon}`} a={hub} b={p} />)}
    </group>
  );
}

/** The globe; a still dotted map stands in when WebGL or motion is off. */
export default function Globe({ points, hub, height = 360 }: { points: GlobePoint[]; hub?: GlobePoint; height?: number }) {
  const rich = useRichEffects();
  if (!rich) {
    return (
      <div style={{ height }} className="relative w-full overflow-hidden rounded-[24px]">
        <svg viewBox="-180 -90 360 180" className="w-full h-full" preserveAspectRatio="xMidYMid meet">
          {Array.from({ length: LAND_DOTS.length / 2 }, (_, i) => <circle key={i} cx={LAND_DOTS[i * 2 + 1]} cy={-LAND_DOTS[i * 2]} r={0.55} fill="#3a4660" />)}
          {points.map(p => <circle key={`${p.lat},${p.lon}`} cx={p.lon} cy={-p.lat} r={1.6 + 3 * Math.sqrt(p.n / Math.max(1, ...points.map(q => q.n)))} fill={p.errors ? C.red : p.online ? C.green : C.blue} opacity={0.9} />)}
        </svg>
      </div>
    );
  }
  return (
    <div style={{ height }} className="relative w-full cursor-grab active:cursor-grabbing">
      <Canvas camera={{ position: [0, 0, 2.9], fov: 38 }} dpr={[1, 2]} gl={{ antialias: true, alpha: true }}>
        <Earth points={points} hub={hub} />
      </Canvas>
    </div>
  );
}
