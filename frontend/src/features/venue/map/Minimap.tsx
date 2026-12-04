// Corner overview of the whole venue with a draggable rectangle for what's on screen.

import type Konva from 'konva'
import { Layer, Path, Rect, Stage } from 'react-konva'
import type { VenueLayout } from '../types'
import { alpha, type MapPalette } from './palette'
import type { Cam, Size } from './useCamera'

const W = 168

export function Minimap({
  layout,
  pal,
  cam,
  size,
  onMove,
}: {
  layout: VenueLayout
  pal: MapPalette
  cam: Cam
  size: Size
  onMove: (cam: Cam) => void
}) {
  const m = W / layout.bounds.w
  const H = Math.round(layout.bounds.h * m)
  const vx = (-cam.x / cam.scale) * m
  const vy = (-cam.y / cam.scale) * m
  const vw = (size.w / cam.scale) * m
  const vh = (size.h / cam.scale) * m

  const centreOn = (mx: number, my: number) => {
    const wx = mx / m
    const wy = my / m
    onMove({ scale: cam.scale, x: size.w / 2 - wx * cam.scale, y: size.h / 2 - wy * cam.scale })
  }

  return (
    <div
      className="overflow-hidden rounded-xl border border-line bg-glass shadow-2 backdrop-blur-md"
      aria-hidden
    >
      <Stage
        width={W}
        height={H}
        onMouseDown={(e) => {
          if (e.target.name() === 'viewport') return
          const p = e.target.getStage()!.getPointerPosition()!
          centreOn(p.x, p.y)
        }}
      >
        <Layer listening={false}>
          {layout.assets
            .filter((a) => a.kind === 'field' || a.kind === 'stage' || a.kind === 'pitch')
            .map((a) => (
              <Path
                key={a.id}
                data={a.path}
                scaleX={m}
                scaleY={m}
                fill={a.kind === 'stage' ? pal.inkDim : pal.field}
                opacity={0.7}
                perfectDrawEnabled={false}
              />
            ))}
          {layout.zones.map((z) => (
            <Path
              key={z.id}
              data={z.path}
              scaleX={m}
              scaleY={m}
              fill={alpha(pal.tier[z.tier], 0.75)}
              perfectDrawEnabled={false}
            />
          ))}
        </Layer>
        <Layer>
          <Rect
            name="viewport"
            x={vx}
            y={vy}
            width={vw}
            height={vh}
            stroke={pal.ink}
            strokeWidth={1.5}
            fill={alpha(pal.ink, 0.08)}
            cornerRadius={3}
            draggable
            onDragMove={(e: Konva.KonvaEventObject<DragEvent>) => {
              const r = e.target
              onMove({ scale: cam.scale, x: -(r.x() / m) * cam.scale, y: -(r.y() / m) * cam.scale })
            }}
          />
        </Layer>
      </Stage>
    </div>
  )
}
