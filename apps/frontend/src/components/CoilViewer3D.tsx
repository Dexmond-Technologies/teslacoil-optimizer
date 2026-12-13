import { useEffect, useMemo, useRef } from 'react';
import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import * as THREE from 'three';

interface CoilViewer3DProps {
  priTurns: number;
  secTurns: number;
  secRadiusMm: number;
  secHeightMm: number;
  secWireDiameterMm: number;
  priInnerRadiusMm: number;
  priOuterRadiusMm: number;
  priWireDiameterMm: number;
  topMajorMm: number;
  topMinorMm: number;
}

const SCALE = 0.008;

function spiralTube(turns: number, r0: number, r1: number, y: number, tubeR: number) {
  const safeTurns = Math.max(turns, 0.25);
  const tubular = Math.max(64, Math.ceil(safeTurns * 48));
  const radial = 16;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const up = new THREE.Vector3(0, 1, 0);
  const tangent = new THREE.Vector3();
  const side = new THREE.Vector3();
  const binormal = new THREE.Vector3();
  const normal = new THREE.Vector3();

  for (let i = 0; i <= tubular; i++) {
    const t = i / tubular;
    const angle = t * safeTurns * Math.PI * 2;
    const radius = THREE.MathUtils.lerp(r0, r1, t);
    const cx = Math.cos(angle) * radius;
    const cz = Math.sin(angle) * radius;
    const dAngle = safeTurns * Math.PI * 2;
    const dr = r1 - r0;
    tangent.set(
      -Math.sin(angle) * radius * dAngle + Math.cos(angle) * dr,
      0,
      Math.cos(angle) * radius * dAngle + Math.sin(angle) * dr,
    ).normalize();
    side.crossVectors(up, tangent).normalize();
    binormal.crossVectors(tangent, side).normalize();
    for (let j = 0; j <= radial; j++) {
      const a = (j / radial) * Math.PI * 2;
      normal.copy(side).multiplyScalar(Math.cos(a)).addScaledVector(binormal, Math.sin(a)).normalize();
      positions.push(cx + normal.x * tubeR, y + normal.y * tubeR, cz + normal.z * tubeR);
      normals.push(normal.x, normal.y, normal.z);
      uvs.push(t, j / radial);
    }
  }

  const stride = radial + 1;
  for (let i = 0; i < tubular; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * stride + j;
      const b = a + stride;
      indices.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return geo;
}

function groundShadow() {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (!ctx) return new THREE.CanvasTexture(canvas);
  const fade = ctx.createRadialGradient(128, 128, 16, 128, 128, 128);
  fade.addColorStop(0, 'rgba(0,0,0,0.55)');
  fade.addColorStop(0.5, 'rgba(0,0,0,0.18)');
  fade.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function windingMaterial() {
  const uniforms = {
    uTurns: { value: 1 },
    uWire: { value: 1 },
    uRibs: { value: 80 },
  };
  const material = new THREE.MeshPhysicalMaterial({
    color: '#8d4d34',
    roughness: 0.46,
    metalness: 0.12,
    clearcoat: 0.55,
    clearcoatRoughness: 0.28,
    anisotropy: 0.9,
    envMapIntensity: 0.85,
  });
  material.customProgramCacheKey = () => 'secondary-winding-v2';
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTurns = uniforms.uTurns;
    shader.uniforms.uWire = uniforms.uWire;
    shader.uniforms.uRibs = uniforms.uRibs;
    shader.vertexShader = shader.vertexShader.replace(
      'void main() {',
      'uniform float uRibs;\nvoid main() {',
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `float ridge = cos(uv.y * uRibs * 6.2831853);
       vec3 windingOffset = objectNormal * ridge * 0.0065;
       #include <begin_vertex>
       transformed += windingOffset;`,
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      'void main() {',
      'uniform float uTurns;\nuniform float uWire;\nuniform float uRibs;\nvoid main() {',
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      float phase = fract(vUv.y * uRibs);
      float gap = (1.0 - uWire) * 0.5;
      float wireMask = smoothstep(gap, gap + 0.08, phase) * (1.0 - smoothstep(1.0 - gap - 0.08, 1.0 - gap, phase));
      diffuseColor.rgb *= mix(0.42, 1.0, wireMask);`,
    );

  };
  return { material, uniforms };
}

const COPPER = new THREE.MeshPhysicalMaterial({
  color: '#c17a45',
  metalness: 1,
  roughness: 0.24,
  clearcoat: 0.12,
  clearcoatRoughness: 0.35,
  envMapIntensity: 1.15,
});

const ALUMINUM = new THREE.MeshPhysicalMaterial({
  color: '#d5d9dd',
  metalness: 1,
  roughness: 0.34,
  envMapIntensity: 1,
});

const FORMER = new THREE.MeshStandardMaterial({
  color: '#241910',
  roughness: 0.86,
  metalness: 0.02,
});

const FLOOR = new THREE.MeshStandardMaterial({
  color: '#070707',
  roughness: 0.95,
  metalness: 0,
});

function CoilModel({
  priTurns,
  secTurns,
  secRadiusMm,
  secHeightMm,
  secWireDiameterMm,
  priInnerRadiusMm,
  priOuterRadiusMm,
  priWireDiameterMm,
  topMajorMm,
  topMinorMm,
}: CoilViewer3DProps) {
  const secRadius = Math.max(secRadiusMm * SCALE, 0.02);
  const secHeight = Math.max(secHeightMm * SCALE, 0.05);
  const pitchMm = secHeightMm / Math.max(secTurns, 1);
  const wireFraction = THREE.MathUtils.clamp(secWireDiameterMm / Math.max(pitchMm, 1e-6), 0.2, 1);
  const priTube = Math.max(priWireDiameterMm * 0.5 * SCALE, 0.004);
  const ringRadius = Math.max((topMajorMm - topMinorMm) / 2, 1) * SCALE;
  const toroidTube = Math.max(topMinorMm / 2, 1) * SCALE;
  const span = Math.max(secHeight + toroidTube * 2, priOuterRadiusMm * SCALE * 2, topMajorMm * SCALE, 2);
  const shadow = useMemo(() => groundShadow(), []);
  const winding = useMemo(() => windingMaterial(), []);

  const ribs = Math.min(Math.max(Math.round(secTurns), 24), 120);

  useEffect(() => {
    winding.uniforms.uTurns.value = Math.max(secTurns, 1);
    winding.uniforms.uWire.value = wireFraction;
    winding.uniforms.uRibs.value = ribs;
  }, [winding, secTurns, wireFraction, ribs]);

  const primary = useMemo(() => {
    const r0 = Math.max(priInnerRadiusMm * SCALE, priTube * 2);
    const r1 = Math.max(priOuterRadiusMm * SCALE, r0 + priTube * 2);
    return spiralTube(priTurns, r0, r1, priTube, priTube);
  }, [priTurns, priInnerRadiusMm, priOuterRadiusMm, priTube]);

  useEffect(() => () => primary.dispose(), [primary]);

  const floorRadius = Math.max(priOuterRadiusMm * SCALE + priTube * 3, ringRadius + toroidTube, secRadius * 3);

  return (
    <group position={[0, -secHeight / 2, 0]}>
      <Fit span={span} />
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.008, 0]}>
        <circleGeometry args={[floorRadius, 72]} />
        <primitive object={FLOOR} attach="material" />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.004, 0]}>
        <circleGeometry args={[floorRadius * 0.92, 48]} />
        <meshBasicMaterial map={shadow} transparent depthWrite={false} />
      </mesh>

      <mesh position={[0, secHeight / 2, 0]}>
        <cylinderGeometry args={[Math.max(secRadius - 0.02, secRadius * 0.9), Math.max(secRadius - 0.02, secRadius * 0.9), secHeight + 0.028, 40]} />
        <primitive object={FORMER} attach="material" />
      </mesh>
      <mesh position={[0, secHeight / 2, 0]} material={winding.material}>
        <cylinderGeometry args={[secRadius, secRadius, secHeight, 72, ribs * 2, true]} />
      </mesh>

      <mesh geometry={primary} material={COPPER} />

      <mesh position={[0, secHeight + 0.008, 0]}>
        <cylinderGeometry args={[secRadius * 0.72, secRadius * 0.72, 0.016, 32]} />
        <primitive object={ALUMINUM} attach="material" />
      </mesh>
      <mesh position={[0, secHeight + toroidTube, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[ringRadius, toroidTube, 40, 128]} />
        <primitive object={ALUMINUM} attach="material" />
      </mesh>
    </group>
  );
}

function Fit({ span }: { span: number }) {
  const camera = useThree((state) => state.camera);
  const fitted = useRef(0);
  useEffect(() => {
    const dist = Math.max(span * 1.7, 3.2);
    const previous = fitted.current;
    if (previous !== 0 && dist < previous * 1.35 && dist > previous * 0.7) return;
    camera.position.set(dist * 0.9, dist * 0.38, dist * 0.9);
    camera.lookAt(0, 0, 0);
    camera.updateProjectionMatrix();
    fitted.current = dist;
  }, [span, camera]);
  return null;
}

function Studio() {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl);
    const room = new RoomEnvironment();
    const env = pmrem.fromScene(room, 0.04).texture;
    scene.environment = env;
    return () => {
      scene.environment = null;
      env.dispose();
      pmrem.dispose();
    };
  }, [gl, scene]);
  return (
    <>
      <ambientLight intensity={0.05} />
      <directionalLight position={[4.5, 8, 5]} intensity={0.55} />
      <directionalLight position={[-6, 3, -2]} intensity={0.15} />
    </>
  );
}

export default function CoilViewer3D(props: CoilViewer3DProps) {
  return (
    <div className="viewer">
      <Canvas
        camera={{ position: [4.2, 1.8, 4.2], fov: 38 }}
        gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping, toneMappingExposure: 1.05 }}
      >
        <color attach="background" args={['#000000']} />
        <Studio />
        <CoilModel {...props} />
        <OrbitControls enablePan enableZoom makeDefault />
      </Canvas>
      <div className="viewer-hud">
        <span className="tag">Model</span>
        <span className="tag">
          Primary <strong>{props.priTurns.toFixed(1)}</strong> · Secondary <strong>{Math.round(props.secTurns)}</strong>
        </span>
      </div>
      <div className="viewer-hint">
        <span className="tag">Drag to rotate. Scroll to zoom.</span>
      </div>
    </div>
  );
}
