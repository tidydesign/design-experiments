import * as THREE from 'three'
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

// Сглаживание низкополигональной модели при загрузке: подразбиение Loop.
// Каждый треугольник делится на 4, старые и новые вершины сдвигаются к гладкой поверхности.
// Работает со skinned-геометрией: новым вершинам достаются смешанные веса костей.

type Skin = { joints: number[]; weights: number[] }

const readSkin = (geo: THREE.BufferGeometry, i: number): Skin => {
  const j = geo.getAttribute('skinIndex')
  const w = geo.getAttribute('skinWeight')
  return {
    joints: [j.getX(i), j.getY(i), j.getZ(i), j.getW(i)],
    weights: [w.getX(i), w.getY(i), w.getZ(i), w.getW(i)],
  }
}

// Средние веса двух вершин: суммируем по костям, оставляем 4 самых сильных, нормируем
const blendSkin = (a: Skin, b: Skin): Skin => {
  const acc = new Map<number, number>()
  for (const s of [a, b])
    s.weights.forEach((w, k) => w && acc.set(s.joints[k], (acc.get(s.joints[k]) ?? 0) + w * 0.5))
  const top = [...acc].sort((x, y) => y[1] - x[1]).slice(0, 4)
  const sum = top.reduce((t, [, w]) => t + w, 0) || 1
  while (top.length < 4) top.push([0, 0])
  return { joints: top.map(([j]) => j), weights: top.map(([, w]) => w / sum) }
}

const loopOnce = (geo: THREE.BufferGeometry): THREE.BufferGeometry => {
  const pos = geo.getAttribute('position')
  const index = geo.getIndex()!
  const n = pos.count
  const skinned = !!geo.getAttribute('skinIndex')

  const P = (i: number) => new THREE.Vector3().fromBufferAttribute(pos, i)

  // Рёбра: ключ — пара вершин, значение — противолежащие вершины и номер новой вершины
  type Edge = { a: number; b: number; opp: number[]; id: number }
  const edges = new Map<number, Edge>()
  const neighbours: Set<number>[] = Array.from({ length: n }, () => new Set())
  const edgeOf = (a: number, b: number, c: number) => {
    const key = a < b ? a * n + b : b * n + a
    let e = edges.get(key)
    if (!e) edges.set(key, (e = { a, b, opp: [], id: -1 }))
    e.opp.push(c)
    neighbours[a].add(b)
    neighbours[b].add(a)
    return e
  }

  const faces: Edge[][] = []
  const tris: number[][] = []
  for (let f = 0; f < index.count; f += 3) {
    const a = index.getX(f)
    const b = index.getX(f + 1)
    const c = index.getX(f + 2)
    tris.push([a, b, c])
    faces.push([edgeOf(a, b, c), edgeOf(b, c, a), edgeOf(c, a, b)])
  }

  // Граничные вершины — у которых есть ребро только с одним треугольником (край манжеты)
  const boundary: number[][] = Array.from({ length: n }, () => [])
  for (const e of edges.values())
    if (e.opp.length === 1) {
      boundary[e.a].push(e.b)
      boundary[e.b].push(e.a)
    }

  const out: THREE.Vector3[] = []
  const skins: Skin[] = []

  // Старые вершины
  for (let i = 0; i < n; i++) {
    const v = P(i)
    if (boundary[i].length) {
      if (boundary[i].length === 2) {
        v.multiplyScalar(0.75).addScaledVector(P(boundary[i][0]), 0.125).addScaledVector(P(boundary[i][1]), 0.125)
      }
    } else {
      const k = neighbours[i].size
      if (k > 2) {
        const beta = k === 3 ? 3 / 16 : 3 / (8 * k)
        v.multiplyScalar(1 - k * beta)
        for (const j of neighbours[i]) v.addScaledVector(P(j), beta)
      }
    }
    out.push(v)
    if (skinned) skins.push(readSkin(geo, i))
  }

  // Новые вершины на рёбрах
  for (const e of edges.values()) {
    const v = P(e.a).add(P(e.b))
    if (e.opp.length === 2) {
      v.multiplyScalar(3 / 8).addScaledVector(P(e.opp[0]), 1 / 8).addScaledVector(P(e.opp[1]), 1 / 8)
    } else {
      v.multiplyScalar(0.5)
    }
    e.id = out.length
    out.push(v)
    if (skinned) skins.push(blendSkin(skins[e.a], skins[e.b]))
  }

  const indices: number[] = []
  tris.forEach(([a, b, c], f) => {
    const [ab, bc, ca] = faces[f].map((e) => e.id)
    indices.push(a, ab, ca, ab, b, bc, ca, bc, c, ab, bc, ca)
  })

  const res = new THREE.BufferGeometry()
  res.setAttribute('position', new THREE.Float32BufferAttribute(out.flatMap((v) => [v.x, v.y, v.z]), 3))
  if (skinned) {
    res.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skins.flatMap((s) => s.joints), 4))
    res.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skins.flatMap((s) => s.weights), 4))
  }
  res.setIndex(indices)
  return res
}

/** Гладкая копия геометрии. UV и нормали отбрасываются (текстур у модели нет), нормали пересчитываются. */
export const subdivide = (source: THREE.BufferGeometry, iterations: number) => {
  let geo = source.clone()
  geo.deleteAttribute('normal')
  geo.deleteAttribute('uv')
  // Сшиваем вершины, разрезанные по швам, — иначе на швах появятся щели
  geo = mergeVertices(geo, 1e-3)
  for (let i = 0; i < iterations; i++) geo = loopOnce(geo)
  geo.computeVertexNormals()
  return geo
}
