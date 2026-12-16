// The 3D venue (ROADMAP §3): built from the same VenueLayout as the 2D map.
// Loaded lazily, so pages that never show 3D never download three.js.

import { Edges, Html, OrbitControls } from '@react-three/drei'
import { Canvas, invalidate, useFrame, useThree } from '@react-three/fiber'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  DoubleSide,
  ExtrudeGeometry,
  type Mesh,
  type MeshStandardMaterial,
  Object3D,
  Shape,
  ShapeGeometry,
  Vector2,
  Vector3,
} from 'three'
type OrbitControlsImpl = React.ComponentRef<typeof OrbitControls>
import type { TierKey } from '@/components/tiers'
import { formatPrice } from '@/lib/format'
import { dur } from '@/motion/tokens'
import { useReducedMotion } from '@/motion/useReducedMotion'
import { type MapPalette, mix, useMapPalette } from '../map/palette'
import type { Point, VenueLayout, Zone, ZoneCount } from '../types'
import { buildVenueScene, type VenueScene, type ZoneMesh } from './scene'

const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2)

function useScene(layout: VenueLayout, pal: MapPalette) {
  const scene = useMemo(() => buildVenueScene(layout, (z) => pal.tier[z.tier]), [layout, pal])
  useEffect(() => () => scene.zones.forEach((z) => z.geometry.dispose()), [scene])
  return scene
}

// ── Static pieces ───────────────────────────────────────────────────────────

function AssetMeshes({ scene, pal }: { scene: VenueScene; pal: MapPalette }) {
  const meshes = useMemo(() => {
    const out: {
      key: string
      geo: ShapeGeometry | ExtrudeGeometry
      color: string
      y: number
      glow?: boolean
    }[] = []
    for (const a of scene.assets)
      a.polys.forEach((poly, i) => {
        const shape = new Shape(poly.map(([x, z]) => new Vector2(x, -z)))
        const key = `${a.id}-${i}`
        if (a.kind === 'field')
          out.push({
            key,
            geo: new ShapeGeometry(shape, 24),
            color: mix(pal.field, '#2f9a5f', 0.45),
            y: 0.03,
          })
        else if (a.kind === 'pitch')
          out.push({ key, geo: new ShapeGeometry(shape), color: pal.pitch, y: 0.06 })
        else {
          const depth = a.kind === 'screen' ? 7 : a.kind === 'stage' ? 1.4 : 0.8
          const color =
            a.kind === 'gate'
              ? pal.line
              : a.kind === 'screen'
                ? mix(pal.surface2, pal.brand, 0.25)
                : pal.stage
          out.push({
            key,
            geo: new ExtrudeGeometry(shape, { depth, bevelEnabled: false }),
            color,
            y: 0,
            glow: a.kind === 'screen',
          })
        }
      })
    return out
  }, [scene, pal])
  useEffect(() => () => meshes.forEach((m) => m.geo.dispose()), [meshes])
  return (
    <>
      {meshes.map((m) => (
        <mesh key={m.key} geometry={m.geo} rotation-x={-Math.PI / 2} position-y={m.y}>
          <meshStandardMaterial
            color={m.color}
            roughness={0.85}
            emissive={m.glow ? pal.brand : '#000000'}
            emissiveIntensity={m.glow ? 0.25 : 0}
          />
        </mesh>
      ))}
    </>
  )
}

function Ground({ scene, pal }: { scene: VenueScene; pal: MapPalette }) {
  return (
    <mesh rotation-x={-Math.PI / 2} position={[scene.focus[0], -0.01, scene.focus[2]]}>
      <circleGeometry args={[scene.radius * 4, 64]} />
      <meshStandardMaterial color={mix(pal.bg, pal.surface2, 0.6)} roughness={1} />
    </mesh>
  )
}

/** Four floodlight towers that flicker on one after another. */
function Floodlights({
  scene,
  pal,
  scrollLit,
}: {
  scene: VenueScene
  pal: MapPalette
  scrollLit?: boolean
}) {
  const R = scene.radius * 0.95
  const H = Math.max(18, scene.radius * 0.42)
  const target = useMemo(() => {
    const o = new Object3D()
    o.position.set(scene.focus[0], 0, scene.focus[2])
    return o
  }, [scene])
  const towers = [45, 135, 225, 315].map((deg, i) => {
    const a = (deg * Math.PI) / 180
    return { i, x: scene.focus[0] + R * Math.cos(a), z: scene.focus[2] + R * Math.sin(a) }
  })
  return (
    <>
      <primitive object={target} />
      {towers.map((t) => (
        <Tower key={t.i} {...t} H={H} target={target} pal={pal} scrollLit={scrollLit} />
      ))}
    </>
  )
}

function Tower({
  i,
  x,
  z,
  H,
  target,
  pal,
  scrollLit,
}: {
  i: number
  x: number
  z: number
  H: number
  target: Object3D
  pal: MapPalette
  scrollLit?: boolean
}) {
  const head = useRef<MeshStandardMaterial>(null)
  const light = useRef<import('three').SpotLight>(null)
  const onAt = 0.6 + i * 0.35
  useFrame(({ clock }) => {
    const t = clock.elapsedTime - onAt
    let k = t < 0 ? 0 : t < 0.5 ? (Math.sin(t * 90 + i) > 0.1 ? 1 : 0.15) : 1
    if (scrollLit) k *= 0.55 + Math.min(0.45, window.scrollY / 500)
    if (head.current) head.current.emissiveIntensity = 0.2 + k * 2.4
    if (light.current) light.current.intensity = k * 900
  })
  return (
    <group position={[x, 0, z]}>
      <mesh position-y={H / 2}>
        <cylinderGeometry args={[0.35, 0.6, H, 8]} />
        <meshStandardMaterial color={pal.line} roughness={0.8} />
      </mesh>
      <mesh position-y={H + 0.8}>
        <boxGeometry args={[4, 2, 1]} />
        <meshStandardMaterial
          ref={head}
          color="#ffffff"
          emissive="#fff6dc"
          emissiveIntensity={0.2}
        />
      </mesh>
      <spotLight
        ref={light}
        position={[0, H + 0.8, 0]}
        target={target}
        angle={0.7}
        penumbra={0.7}
        decay={1.6}
        distance={H * 8}
        color="#fff3d6"
        intensity={0}
      />
    </group>
  )
}

// ── Stands ──────────────────────────────────────────────────────────────────

function Stand({
  zm,
  hovered,
  soldOut,
  interactive,
  glow,
  onHover,
  onClick,
}: {
  zm: ZoneMesh
  hovered: boolean
  soldOut: boolean
  interactive: boolean
  glow: string
  onHover: (zi: number | null) => void
  onClick: (zm: ZoneMesh) => void
}) {
  const mesh = useRef<Mesh>(null)
  const mat = useRef<MeshStandardMaterial>(null)
  useFrame((_, dt) => {
    const k = 1 - Math.exp(-dt * 12)
    if (mesh.current) mesh.current.position.y += ((hovered ? 0.7 : 0) - mesh.current.position.y) * k
    if (mat.current)
      mat.current.emissiveIntensity += ((hovered ? 0.45 : 0.06) - mat.current.emissiveIntensity) * k
  })
  return (
    <mesh
      ref={mesh}
      geometry={zm.geometry}
      onPointerOver={
        interactive
          ? (e) => {
              e.stopPropagation()
              onHover(zm.zi)
            }
          : undefined
      }
      onPointerOut={interactive ? () => onHover(null) : undefined}
      onClick={
        interactive
          ? (e) => {
              e.stopPropagation()
              onClick(zm)
            }
          : undefined
      }
    >
      <meshStandardMaterial
        ref={mat}
        vertexColors
        side={DoubleSide}
        roughness={0.62}
        metalness={0.05}
        color={soldOut ? '#5a5f6b' : '#ffffff'}
        emissive={soldOut ? '#000000' : glow}
        emissiveIntensity={0.06}
        flatShading
      />
      {hovered && <Edges threshold={40} color="#ffffff" />}
    </mesh>
  )
}

// ── Camera ──────────────────────────────────────────────────────────────────

interface Fly {
  zm: ZoneMesh
}

function Rig({
  scene,
  mode,
  fly,
  onArrive,
}: {
  scene: VenueScene
  mode: 'hero' | 'explore'
  fly: Fly | null
  onArrive: (zm: ZoneMesh) => void
}) {
  const controls = useRef<OrbitControlsImpl>(null)
  const camera = useThree((s) => s.camera)
  const reduced = useReducedMotion()
  const [idle, setIdle] = useState(true)
  const anim = useRef<{
    from: Vector3
    to: Vector3
    fromT: Vector3
    toT: Vector3
    t0: number
    zm: ZoneMesh
  } | null>(null)
  const clock = useThree((s) => s.clock)

  useEffect(() => {
    if (!fly || !controls.current) return
    const [cx, cy, cz] = fly.zm.centre
    const F = new Vector3(scene.focus[0], 0, scene.focus[2])
    const C = new Vector3(cx, cy, cz)
    const dir = C.clone().sub(F).setY(0)
    if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1)
    dir.normalize()
    const back = Math.max(14, scene.radius * 0.38)
    anim.current = {
      from: camera.position.clone(),
      to: C.clone()
        .addScaledVector(dir, -back)
        .setY(fly.zm.top + scene.radius * 0.2),
      fromT: controls.current.target.clone(),
      toT: C,
      t0: clock.elapsedTime,
      zm: fly.zm,
    }
  }, [fly, scene, camera, clock])

  useFrame(({ clock }) => {
    const a = anim.current
    if (!a || !controls.current) return
    const k = reduced ? 1 : Math.min(1, (clock.elapsedTime - a.t0) / dur.epic)
    const e = easeInOut(k)
    camera.position.lerpVectors(a.from, a.to, e)
    controls.current.target.lerpVectors(a.fromT, a.toT, e)
    controls.current.update()
    if (k >= 1) {
      anim.current = null
      onArrive(a.zm)
    }
  })

  return (
    <OrbitControls
      ref={controls}
      makeDefault
      target={scene.focus}
      enabled={mode === 'explore' && !fly}
      enablePan={false}
      enableZoom={mode === 'explore'}
      autoRotate={idle && !fly && !reduced}
      autoRotateSpeed={mode === 'hero' ? 0.35 : 0.5}
      maxPolarAngle={1.25}
      minDistance={scene.radius * 0.45}
      maxDistance={scene.radius * 2.4}
      enableDamping
      onStart={() => setIdle(false)}
    />
  )
}

// ── Public components ──────────────────────────────────────────────────────

export interface Venue3DProps {
  layout: VenueLayout
  mode?: 'hero' | 'explore'
  zoneCounts?: Record<string, ZoneCount>
  priceOf?: (t: TierKey) => number | undefined
  tierName?: (t: TierKey) => string
  /** Called once the camera has flown into the clicked stand. */
  onEnterZone?: (zone: Zone) => void
  /** Called once the first frame is on screen. */
  onReady?: () => void
  className?: string
}

export default function Venue3D({
  layout,
  mode = 'explore',
  zoneCounts,
  priceOf,
  tierName,
  onEnterZone,
  onReady,
  className,
}: Venue3DProps) {
  const pal = useMapPalette()
  const scene = useScene(layout, pal)
  const [hover, setHover] = useState<number | null>(null)
  const [fly, setFly] = useState<Fly | null>(null)
  const interactive = mode === 'explore' && !fly
  const R = scene.radius
  const camPos: [number, number, number] =
    mode === 'hero'
      ? [scene.focus[0] + R * 0.45, R * 0.62, scene.focus[2] + R * 1.55]
      : [scene.focus[0], R * 1.1, scene.focus[2] + R * 1.55]

  useEffect(() => {
    document.body.style.cursor = hover !== null && interactive ? 'pointer' : ''
    return () => {
      document.body.style.cursor = ''
    }
  }, [hover, interactive])

  const hz = hover !== null ? scene.zones[hover] : null

  return (
    <div className={className} style={mode === 'hero' ? { pointerEvents: 'none' } : undefined}>
      <Canvas
        dpr={[1, 1.75]}
        camera={{ fov: 40, position: camPos, near: 0.5, far: R * 12 }}
        gl={{ antialias: true, alpha: mode === 'hero' }}
        onPointerMissed={() => setHover(null)}
        onCreated={() => requestAnimationFrame(() => onReady?.())}
      >
        {mode === 'explore' && <color attach="background" args={[pal.bg]} />}
        <fog attach="fog" args={[pal.bg, R * 1.4, R * 4]} />
        <hemisphereLight args={[pal.dark ? '#7c8cff' : '#ffffff', pal.bg, pal.dark ? 0.55 : 1.1]} />
        <directionalLight position={[R, R * 1.5, R * 0.6]} intensity={pal.dark ? 0.5 : 1.2} />
        <Ground scene={scene} pal={pal} />
        <AssetMeshes scene={scene} pal={pal} />
        {scene.zones.map((zm) => (
          <Stand
            key={zm.zone.id}
            zm={zm}
            hovered={hover === zm.zi}
            soldOut={zoneCounts?.[zm.zone.id]?.left === 0}
            interactive={interactive}
            glow={pal.tier[zm.zone.tier]}
            onHover={setHover}
            onClick={(z) => {
              setHover(null)
              setFly({ zm: z })
            }}
          />
        ))}
        <Floodlights scene={scene} pal={pal} scrollLit={mode === 'hero'} />
        <Rig scene={scene} mode={mode} fly={fly} onArrive={(zm) => onEnterZone?.(zm.zone)} />
        {hz && interactive && (
          <Html
            position={[hz.centre[0], hz.top + 2.5, hz.centre[2]]}
            center
            style={{ pointerEvents: 'none' }}
          >
            <ZoneTag
              zone={hz.zone}
              color={pal.tier[hz.zone.tier]}
              count={zoneCounts?.[hz.zone.id]}
              price={priceOf?.(hz.zone.tier)}
              tierName={tierName?.(hz.zone.tier)}
            />
          </Html>
        )}
      </Canvas>
    </div>
  )
}

function ZoneTag({
  zone,
  color,
  count,
  price,
  tierName,
}: {
  zone: Zone
  color: string
  count?: ZoneCount
  price?: number
  tierName?: string
}) {
  return (
    <div className="bg-surface w-max max-w-60 rounded-xl border border-line px-3 py-2 text-sm text-ink shadow-2">
      <div className="flex items-center gap-2 font-semibold">
        <span
          className="size-2.5 rounded-full"
          style={{ background: color, boxShadow: `0 0 8px ${color}` }}
        />
        {zone.name}
      </div>
      <div className="mt-1 flex gap-3 text-xs text-ink-dim">
        {tierName && <span>{tierName}</span>}
        {count && (
          <span className="mono">
            {count.left === 0 ? 'Sold out' : `${count.left.toLocaleString()} left`}
          </span>
        )}
        {price !== undefined && <span className="mono">from {formatPrice(price)}</span>}
      </div>
      <p className="mt-1 text-[11px] text-brand">Click to fly in</p>
    </div>
  )
}

/** "View from your seat": the camera sits at the seat, eye height, looking at the action. */
export function SeatView3D({
  layout,
  seat,
  zone,
  className,
}: {
  layout: VenueLayout
  seat: Point
  zone: Zone
  className?: string
}) {
  const pal = useMapPalette()
  const scene = useScene(layout, pal)
  const [sx, sz] = scene.toWorld(seat)
  const eye: [number, number, number] = [sx, scene.heightAt(seat, zone) + 1.3, sz]
  return (
    <div className={className}>
      <Canvas
        frameloop="demand"
        dpr={[1, 1.5]}
        camera={{ fov: 62, position: eye, near: 0.2, far: scene.radius * 12 }}
      >
        <color attach="background" args={[pal.bg]} />
        <fog attach="fog" args={[pal.bg, scene.radius * 1.2, scene.radius * 4]} />
        <hemisphereLight args={[pal.dark ? '#7c8cff' : '#ffffff', pal.bg, pal.dark ? 0.7 : 1.1]} />
        <directionalLight position={[scene.radius, scene.radius * 1.5, 0]} intensity={0.8} />
        <LookAt eye={eye} at={scene.focus} />
        <Ground scene={scene} pal={pal} />
        <AssetMeshes scene={scene} pal={pal} />
        {scene.zones.map((zm) => (
          <mesh key={zm.zone.id} geometry={zm.geometry}>
            <meshStandardMaterial vertexColors side={DoubleSide} roughness={0.65} flatShading />
          </mesh>
        ))}
      </Canvas>
    </div>
  )
}

function LookAt({ eye, at }: { eye: [number, number, number]; at: [number, number, number] }) {
  const camera = useThree((s) => s.camera)
  useLayoutEffect(() => {
    camera.position.set(...eye)
    camera.lookAt(at[0], at[1], at[2])
    camera.updateProjectionMatrix()
    invalidate()
  }, [camera, eye[0], eye[1], eye[2], at[0], at[1], at[2]]) // eslint-disable-line react-hooks/exhaustive-deps
  return null
}
