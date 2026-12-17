import * as T from 'three'
import model from './mirror.json'
import { clamp } from './course'

// Generated in Blender by tools/mirror_bake.py. Pivot at the folding hinge.
// The race-distance model shares the car's existing material batches.
function part(data: typeof model.glass) {
  const geometry = new T.BufferGeometry()
  geometry.setAttribute(
    'position',
    new T.Float32BufferAttribute(
      data.p.map((n) => n / 10000),
      3,
    ),
  )
  geometry.setAttribute(
    'normal',
    new T.Float32BufferAttribute(
      data.n.map((n) => n / 1000),
      3,
    ),
  )
  const uv = data.uv.length
    ? data.uv.map((n) => clamp(n / 1000, 0, 1))
    : new Float32Array((data.p.length / 3) * 2)
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.setIndex(data.i)
  return geometry
}

export class DoorMirror {
  private hinge = new T.Group()
  private silver: T.Mesh
  private live?: T.Mesh
  constructor(
    parent: T.Group,
    private side: number,
    paint: T.Material,
    trim: T.Material,
    alloy: T.Material,
    local: boolean,
  ) {
    const shell = new T.Mesh(part(local ? model.paint : model.paintFar), paint)
    const foot = new T.Mesh(part(local ? model.rubber : model.rubberFar), trim)
    this.silver = new T.Mesh(part(local ? model.glass : model.glassFar), alloy)
    this.hinge.position.set(side * 0.84, 1.015, -0.66)
    this.hinge.scale.x = side
    this.hinge.add(shell, foot, this.silver)
    parent.add(this.hinge)
    if (!local) {
      this.hinge.updateMatrix()
      for (const mesh of [shell, foot, this.silver]) {
        mesh.applyMatrix4(this.hinge.matrix)
        parent.add(mesh)
      }
      parent.remove(this.hinge)
    }
  }
  connect(map: T.Texture, flipY: boolean) {
    const geometry = this.silver.geometry.clone()
    const uv = geometry.attributes.uv
    for (let i = 0; i < uv.count; i++) {
      if (this.side > 0) uv.setX(i, 1 - uv.getX(i))
      if (flipY) uv.setY(i, 1 - uv.getY(i))
    }
    this.live = new T.Mesh(
      geometry,
      new T.MeshBasicMaterial({ map, color: 0xe1f4ff, side: T.DoubleSide }),
    )
    this.live.visible = false
    this.hinge.add(this.live)
  }
  update(damage: number, enabled: boolean) {
    const fold = clamp((damage - 0.11) * 1.18, 0, 1)
    this.hinge.rotation.set(0, -this.side * fold * 0.97, -this.side * fold * 0.28, 'YXZ')
    this.hinge.position.x = this.side * (0.84 - 0.034 * fold)
    this.silver.visible = !this.live || !enabled
    if (this.live) this.live.visible = enabled
  }
}
