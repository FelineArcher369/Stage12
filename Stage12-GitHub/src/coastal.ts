import * as T from 'three'
import { offset, type P } from './course'
import { paintTexture } from './car'

type XYZ = [number, number, number]
export type Stamp = (
  geo: T.BufferGeometry,
  mat: T.Material,
  p: P,
  d: number,
  y: number,
  size: XYZ,
  rot?: number,
  tilt?: number,
  roll?: number,
) => void

function boards(color: string, slats: number, along = false) {
  const map = paintTexture(512, 512, (g) => {
    g.fillStyle = color
    g.fillRect(0, 0, 512, 512)
    if (along) {
      g.translate(512, 0)
      g.rotate(Math.PI / 2)
    }
    const width = 512 / slats
    for (let i = 0; i < slats; i++) {
      const y = i * width
      g.fillStyle = ['#210b001c', '#fdd99914', '#fff4bc0b', '#47230d14', '#2c190826'][i % 5]
      g.fillRect(0, y, 512, width)
      g.fillStyle = '#301b0d77'
      g.fillRect(0, y, 512, 1.7)
      g.fillStyle = '#ffeeb12e'
      g.fillRect(0, y + 2, 512, 1.5)
    }
  })
  return new T.MeshStandardMaterial({ map, roughness: 0.87, side: T.DoubleSide })
}
// Closed gable prism. Both ends, the plank walls, rafters and deck share one local frame.
export function coastalVillage(night: boolean) {
  const gable = new T.Shape()
  gable.moveTo(-3.1, 0)
  gable.lineTo(3.1, 0)
  gable.lineTo(0, 3.42)
  gable.closePath()
  const roofBase = new T.ExtrudeGeometry(gable, { depth: 7.32, bevelEnabled: false })
  roofBase.translate(0, 0, -3.66)
  const uv = roofBase.attributes.uv
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 6.2 + 0.5, uv.getY(i) / 3.42)
  const cube = new T.BoxGeometry(),
    round = new T.CylinderGeometry(0.5, 0.53, 1, 14)
  const timber = [boards('#b77347', 18), boards('#c99e69', 18), boards('#98533d', 18)]
  const shake = boards('#806139', 47, true)
  const trim = new T.MeshStandardMaterial({ color: 0x57382a })
  const beam = new T.MeshStandardMaterial({ color: 0xa9754a })
  const window = new T.MeshStandardMaterial({
    color: 0x28404a,
    emissive: night ? 0xf6be75 : 0x0c1416,
    metalness: 0.48,
    roughness: 0.18,
  })
  return (stamp: Stamp, p: P, index: number) => {
    const house = offset(p, -(p.w + 11.65 + (index % 3) * 0.56))
    const floor = 1.57 + (index % 3) * 0.23,
      walls = timber[index % 3]
    function part(
      mat: T.Material,
      x: number,
      y: number,
      z: number,
      size: XYZ,
      roll = 0,
      shape: T.BufferGeometry = cube,
      tilt = 0,
    ) {
      // Local offsets keep every joint aligned even if the road bends underneath the house.
      const q = {
        ...p,
        x: house.x + x * Math.cos(p.a) - z * Math.sin(p.a),
        z: house.z + x * Math.sin(p.a) + z * Math.cos(p.a),
      }
      stamp(shape, mat, q, 0, floor + y, size, 0, tilt, roll)
    }
    part(trim, 0.88, -0.16, 0, [8.44, 0.34, 8.42])
    part(walls, 0, 1.81, 0, [6.2, 3.66, 7.32])
    part(walls, 0, 3.61, 0, [1, 1, 1], 0, roofBase)
    // Structural posts and diagonal bracing extend beneath the local slope.
    for (const z of [-3.77, 0, 3.77]) {
      for (const x of [-2.97, 0.62, 3.02, 4.82]) {
        part(trim, x, -2.48, z, [0.28, 4.98, 0.28], 0, round)
        part(beam, x, -0.39, z, [0.36, 0.18, 0.36])
      }
      part(beam, 0.9, -0.33, z, [8.55, 0.27, 0.25])
      part(trim, 4.87, 1.83, z, [0.174, 3.72, 0.174])
      part(
        beam,
        4.78,
        -0.86,
        z === 0 ? 0.57 : z - Math.sign(z) * 0.56,
        [0.16, 1.57, 0.16],
        0,
        cube,
        z > 0 ? -0.77 : 0.77,
      )
    }
    for (const k of [-1, 1]) {
      part(shake, 1.974 * k, 4.89, 0, [6.08, 0.18, 8.68], -k * 0.832)
      part(beam, k * 3.97, 2.59, 0, [0.19, 0.26, 8.8])
      part(trim, 0, 3.66, k * 3.72, [6.62, 0.18, 0.18])
      part(beam, 0, 5.15, k * 3.732, [0.15, 3.18, 0.16])
      for (const side of [-1, 1]) {
        part(beam, k * 1.97, 4.91, side * 4.33, [6.15, 0.25, 0.21], -k * 0.832)
        part(trim, k * 3.08, 1.8, side * 3.66, [0.16, 3.64, 0.16])
        part(trim, 1.49 * k, 1.96, 3.71 * side, [1.74, 1.78, 0.14])
        part(window, 1.49 * k, 1.96, 3.74 * side, [1.53, 1.55, 0.13])
        part(beam, 1.49 * k, 1.96, 3.83 * side, [0.085, 1.64, 0.09])
        part(beam, 1.49 * k, 1.96, 3.83 * side, [1.61, 0.084, 0.09])
      }
      part(trim, 3.13, 1.86, k * 2.08, [0.16, 1.88, 1.66])
      part(window, 3.22, 1.86, k * 2.08, [0.09, 1.68, 1.48])
      part(beam, 3.28, 1.86, k * 2.08, [0.07, 1.82, 0.08])
      part(trim, 4, 1.87, k * 3.89, [2.28, 0.17, 0.22])
      part(beam, 4.09, 0.56, k * 3.93, [2.09, 0.94, 0.096])
    }
    part(trim, 0, 7.09, 0, [0.34, 0.28, 8.98])
    part(beam, 4, 3.43, 0, [2.62, 0.15, 8.54], -0.21)
    part(trim, 3.16, 1.26, 0, [0.19, 2.52, 1.12])
    part(beam, 4.91, 1.12, 0, [0.16, 0.14, 8.1])
    part(beam, 4.91, 0.21, 0, [0.12, 0.11, 8.1])
    for (let j = -11; j <= 11; j++) part(beam, 4.91, 0.63, j * 0.352, [0.073, 0.9, 0.078])
  }
}
