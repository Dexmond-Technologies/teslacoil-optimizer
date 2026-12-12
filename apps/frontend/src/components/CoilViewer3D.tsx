import { useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';

interface CoilViewer3DProps {
  priTurns: number;
  secTurns: number;
  secRadiusMm: number;
  secHeightMm: number;
  priInnerRadiusMm: number;
  priOuterRadiusMm: number;
  topMajorMm: number;
  topMinorMm: number;
}

const SCALE = 0.008;

const CoilModel = ({
  priTurns,
  secRadiusMm,
  secHeightMm,
  priInnerRadiusMm,
  priOuterRadiusMm,
  topMajorMm,
  topMinorMm,
}: CoilViewer3DProps) => {
  const secondaryRef = useRef<THREE.Mesh>(null);
  const primaryRef = useRef<THREE.Mesh>(null);

  useFrame((state) => {
    const time = state.clock.getElapsedTime();
    if (secondaryRef.current) secondaryRef.current.rotation.y = time * 0.2;
    if (primaryRef.current) primaryRef.current.rotation.y = time * -0.1;
  });

  const secRadius = secRadiusMm * SCALE;
  const secHeight = Math.max(secHeightMm * SCALE, 0.2);
  const primarySpiral = useMemo(() => {
    const points = [];
    const startRadius = Math.max(priInnerRadiusMm * SCALE, 0.05);
    const endRadius = Math.max(priOuterRadiusMm * SCALE, startRadius + 0.05);
    const totalAngle = Math.max(priTurns, 0.5) * Math.PI * 2;
    for (let i = 0; i <= 120; i++) {
      const t = i / 120;
      const angle = t * totalAngle;
      const radius = startRadius + t * (endRadius - startRadius);
      points.push(new THREE.Vector3(Math.cos(angle) * radius, 0, Math.sin(angle) * radius));
    }
    return new THREE.CatmullRomCurve3(points);
  }, [priTurns, priInnerRadiusMm, priOuterRadiusMm]);

  const ringRadius = Math.max((topMajorMm - topMinorMm) / 2, 1) * SCALE;
  const tubeRadius = Math.max(topMinorMm / 2, 1) * SCALE;

  return (
    <group position={[0, -secHeight / 2, 0]}>
      <mesh ref={secondaryRef} position={[0, secHeight / 2, 0]}>
        <cylinderGeometry args={[secRadius, secRadius, secHeight, 32, 40]} />
        <meshBasicMaterial color="#00BFFF" wireframe transparent opacity={0.4} />
      </mesh>
      <mesh ref={primaryRef} position={[0, 0.02, 0]}>
        <tubeGeometry args={[primarySpiral, 120, 0.03, 8, false]} />
        <meshBasicMaterial color="#FF8C00" wireframe />
      </mesh>
      <mesh position={[0, secHeight + tubeRadius, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[ringRadius, tubeRadius, 16, 48]} />
        <meshStandardMaterial color="#E2E8F0" metalness={0.9} roughness={0.1} transparent opacity={0.8} />
      </mesh>
    </group>
  );
};

export default function CoilViewer3D(props: CoilViewer3DProps) {
  return (
    <div className="w-full h-full relative border border-[rgba(0,191,255,0.2)] rounded-sm overflow-hidden bg-[#020204]">
      <Canvas camera={{ position: [4, 3, 4], fov: 50 }}>
        <color attach="background" args={['#020204']} />
        <ambientLight intensity={0.5} />
        <pointLight position={[10, 10, 10]} intensity={1.5} color="#00BFFF" />
        <pointLight position={[-10, -10, -10]} intensity={0.8} color="#FF003C" />
        <CoilModel {...props} />
        <OrbitControls enablePan={true} enableZoom={true} />
        <gridHelper args={[10, 20, '#00BFFF', '#020204']} position={[0, -0.01, 0]} />
      </Canvas>
      <div className="absolute top-0 left-0 w-full p-2 flex justify-between pointer-events-none z-10">
        <h3 className="text-[10px] font-orbitron text-metallic-steel tracking-widest bg-black/70 px-2 py-1 border border-neon-cyan/30 rounded">
          SCHEMATIC VIEW
        </h3>
        <div className="flex gap-2">
          <span className="text-[10px] text-neon-cyan bg-black/70 px-2 py-1 border border-neon-cyan/30 rounded">PRI: {props.priTurns.toFixed(1)}T</span>
          <span className="text-[10px] text-neon-blue bg-black/70 px-2 py-1 border border-neon-cyan/30 rounded">SEC: {Math.round(props.secTurns)}T</span>
        </div>
      </div>
      <div className="absolute bottom-2 right-2 pointer-events-none z-10">
        <p className="text-[9px] text-metallic-silver uppercase tracking-widest bg-black/50 px-2 py-1 rounded">
          [ DRAG ROTATE // SCROLL ZOOM ]
        </p>
      </div>
    </div>
  );
}
