/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

// A slowly turning galaxy of data points (React Three Fiber) behind the Import drop area.
// Dragging a file over pulls the points into the centre; reading it sends a pulse through them.
// The pointer tilts the field a little. Light and dark appearance each get their own colours.
import React, { useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';

const VS = /* glsl */`
  attribute vec3 seed; attribute vec3 tint;
  uniform float uTime, uPull, uPulse, uScale;
  varying vec3 vTint; varying float vAlpha;
  void main() {
    float r = seed.x, a = seed.y, h = seed.z;
    // Inner points turn faster (like a galaxy); the pull draws everything towards the centre.
    float ang = a + uTime * (0.05 + 0.22 / (0.6 + r));
    // Pulled: into a bright ring round the drop panel.
    float rr = mix(r, 1.5 + 0.08 * sin(a * 9.0 + uTime * 2.0) + 0.05 * fract(a * 13.7), uPull);
    vec3 p = vec3(cos(ang) * rr * 1.9, h * (1.0 - 0.8 * uPull) + sin(uTime * 0.7 + a * 3.0) * 0.04, sin(ang) * rr * 0.75);
    float wave = exp(-pow((r - uPulse * 3.2), 2.0) * 6.0) * step(0.001, uPulse);
    p.y += wave * 0.18;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = min((0.8 + 2.6 * pow(fract(a * 7.31), 6.0) + wave * 2.0 + uPull * 0.6) * uScale * 6.5 / -mv.z, uScale * 2.4);
    vTint = tint + wave * 0.6;
    vAlpha = (0.35 + 0.65 * fract(a * 3.17)) * smoothstep(3.6, 1.4, r);
  }`;
const FS = /* glsl */`
  varying vec3 vTint; varying float vAlpha; uniform float uDark;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float core = smoothstep(0.5, 0.32, d) + 0.35 * smoothstep(0.5, 0.0, d) * (1.0 - smoothstep(0.5, 0.32, d));
    gl_FragColor = vec4(vTint * mix(1.0, 1.35, uDark), vAlpha * core * mix(0.85, 1.0, uDark));
  }`;

function Field({ dark, pull, pulse }: { dark: boolean; pull: boolean; pulse: number }) {
  const group = useRef<THREE.Points>(null);
  const geo = useMemo(() => {
    const n = 2600;
    const seed = new Float32Array(n * 3), tint = new Float32Array(n * 3), pos = new Float32Array(n * 3);
    const palette = (dark ? ['#0A84FF', '#5E5CE6', '#64D2FF', '#BF5AF2', '#ffffff'] : ['#0A64D6', '#5856D6', '#0E8FB8', '#8E44C9', '#1D1D1F']).map(c => new THREE.Color(c));
    for (let i = 0; i < n; i++) {
      // Two spiral arms plus a soft halo.
      const arm = i % 2, t = Math.random();
      const r = Math.pow(t, 0.7) * 3.2;
      const halo = Math.random() < 0.35;   // a third scattered freely, the rest along two loose arms
      const a = halo ? Math.random() * Math.PI * 2 : arm * Math.PI + r * 1.1 + (Math.random() - 0.5) * 1.6;
      seed.set([halo ? 0.3 + Math.random() * 3.1 : r, a, (Math.random() - 0.5) * (halo ? 0.9 : 0.35)], i * 3);
      const c = palette[Math.floor(Math.random() * Math.random() * palette.length)];
      tint.set([c.r, c.g, c.b], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('seed', new THREE.BufferAttribute(seed, 3));
    g.setAttribute('tint', new THREE.BufferAttribute(tint, 3));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 10);
    return g;
  }, [dark]);
  const uniforms = useMemo(() => ({ uTime: { value: 0 }, uPull: { value: 0 }, uPulse: { value: 0 }, uScale: { value: 60 }, uDark: { value: dark ? 1 : 0 } }), [dark]);
  const mat = useRef<THREE.ShaderMaterial>(null);
  const pulseStart = useRef(-10);
  const lastPulse = useRef(pulse);
  useFrame(({ clock, pointer, size }, dt) => {
    const t = clock.getElapsedTime();
    const u = (mat.current?.uniforms ?? uniforms) as typeof uniforms;
    u.uTime.value = t;
    u.uScale.value = 4.4 * Math.min(window.devicePixelRatio || 1, 2) * (0.85 + Math.min(size.width, 1200) / 4000);
    u.uPull.value += ((pull ? 1 : 0) - u.uPull.value) * Math.min(1, dt * 4);
    if (pulse !== lastPulse.current) { lastPulse.current = pulse; pulseStart.current = t; }
    const k = (t - pulseStart.current) / 1.6;
    u.uPulse.value = k >= 0 && k <= 1 ? k : 0;
    if (group.current) {
      group.current.rotation.x += ((1.02 + pointer.y * 0.12) - group.current.rotation.x) * Math.min(1, dt * 2);
      group.current.rotation.z += ((pointer.x * -0.1) - group.current.rotation.z) * Math.min(1, dt * 2);
    }
  });
  return (
    <points ref={group} geometry={geo} rotation={[1.02, 0, 0]}>
      <shaderMaterial ref={mat} vertexShader={VS} fragmentShader={FS} uniforms={uniforms} transparent depthWrite={false}
        blending={dark ? THREE.AdditiveBlending : THREE.NormalBlending} />
    </points>
  );
}

export default function DataField({ dark, pull, pulse }: { dark: boolean; pull: boolean; pulse: number }) {
  return (
    <Canvas className="!absolute inset-0" camera={{ position: [0, 0, 6.5], fov: 34 }} dpr={[1, 2]} gl={{ antialias: true, alpha: true }} style={{ pointerEvents: 'none' }}>
      <Field dark={dark} pull={pull} pulse={pulse} />
    </Canvas>
  );
}
