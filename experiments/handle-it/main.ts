import * as THREE from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import { gsap } from 'gsap'
import { mountPanel } from '../../src/panel'
import { PARAM_GROUPS, params, store } from './params'
import modelUrl from './hand.glb?url'
import { subdivide } from './subdivide'

const GRIP_CLIP = 'GrabHold' // в модели два клипа: GrabHold (сжать) и GrabRelease (разжать)
const FOV = 30

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches

const stage = document.querySelector<HTMLElement>('.stage')!
const canvas = document.querySelector<HTMLCanvasElement>('canvas')!
const title = document.querySelector<HTMLElement>('.title span')!

// --- Заголовок на всю ширину: меряем при 100px и масштабируем ---
const fitTitle = () => {
  title.style.fontSize = '100px'
  const w = title.getBoundingClientRect().width
  title.style.fontSize = `${(100 * (innerWidth - 32)) / w}px`
}
fitTitle()
document.fonts.ready.then(fitTitle)

// --- Сцена ---
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true })
renderer.setClearColor(0x000000, 0) // прозрачный фон — под моделью виден текст
renderer.outputColorSpace = THREE.SRGBColorSpace
renderer.toneMapping = THREE.ACESFilmicToneMapping

const scene = new THREE.Scene()
const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100)
camera.position.set(0, 0, 10)

// Мягкий студийный свет без внешних файлов + ключевой источник для объёма
const pmrem = new THREE.PMREMGenerator(renderer)
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture
const key = new THREE.DirectionalLight(0xffffff, 1.5)
key.position.set(3, 4, 5)
scene.add(key)

// pivot поворачивается за курсором, fit — центрирует и масштабирует модель
// orient — базовый разворот модели: 90° против часовой по X, затем по Z.
// В файле пальцы смотрят вправо, ладонь вниз → после разворота пальцы вверх, ладонь от зрителя
const pivot = new THREE.Group()
const orient = new THREE.Group()
orient.rotation.set(Math.PI / 2, 0, Math.PI / 2, 'ZYX') // порядок ZYX: сначала X, потом Z
const fit = new THREE.Group()
pivot.add(orient)
orient.add(fit)
scene.add(pivot)

const resize = () => {
  const w = innerWidth
  const h = innerHeight
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.setSize(w, h, false)
  camera.aspect = w / h
  camera.updateProjectionMatrix()
  fitTitle()
}
resize()
addEventListener('resize', resize)

// --- Курсор: нормализованные координаты -1..1 ---
const pointer = { x: 0, y: 0 }
const look = { x: 0, y: 0 } // сглаженный поворот
addEventListener('pointermove', (e) => {
  pointer.x = (e.clientX / innerWidth) * 2 - 1
  pointer.y = (e.clientY / innerHeight) * 2 - 1
})

// --- Сжатие: время клипа управляется вручную, сама анимация не играет ---
const grip = { t: 0 }
let gripEnd = 0

const setGrip = (to: number) => {
  if (!gripEnd) return
  const end = to ? gripEnd : 0
  gsap.to(grip, {
    t: end,
    duration: reduceMotion ? 0.01 : Math.abs(end - grip.t) / params.gripSpeed,
    ease: 'none', // время клипа — линейно, своя динамика уже в ключах
    overwrite: true,
  })
}

stage.addEventListener('pointerdown', (e) => {
  if (e.button > 0) return
  stage.setPointerCapture(e.pointerId)
  setGrip(1)
})
const release = () => setGrip(0)
stage.addEventListener('pointerup', release)
stage.addEventListener('pointercancel', release)


// --- Модель ---
const gltf = await new GLTFLoader().loadAsync(modelUrl)
const model = gltf.scene
fit.add(model)

// Сглаживание: подразбиваем исходную геометрию, оригинал храним, чтобы пересчитать с панели
const meshes: { mesh: THREE.Mesh; source: THREE.BufferGeometry }[] = []
model.traverse((o) => {
  if ((o as THREE.Mesh).isMesh) {
    const mesh = o as THREE.Mesh
    mesh.frustumCulled = false // габариты skinned-меша считаются по позе привязки — не доверяем им
    meshes.push({ mesh, source: mesh.geometry })
  }
})
const applySmoothing = () => {
  for (const m of meshes) {
    if (m.mesh.geometry !== m.source) m.mesh.geometry.dispose()
    m.mesh.geometry = params.smooth ? subdivide(m.source, params.smooth) : m.source
  }
}
applySmoothing()

mountPanel(store, PARAM_GROUPS, (key) => {
  if (['smooth', '*'].includes(key as string)) applySmoothing()
})

// Центрируем по габаритам и подгоняем высоту к 1 — дальше масштаб задаёт params.size
model.updateMatrixWorld(true)
const box = new THREE.Box3().setFromObject(model)
const center = box.getCenter(new THREE.Vector3())
const sizeV = box.getSize(new THREE.Vector3())
model.position.sub(center)
const unit = 1 / Math.max(sizeV.x, sizeV.y, sizeV.z)

const mixer = new THREE.AnimationMixer(model)
const clip = gltf.animations.find((a) => a.name === GRIP_CLIP) ?? gltf.animations[0]
const action = mixer.clipAction(clip)
action.setLoop(THREE.LoopOnce, 1)
action.clampWhenFinished = true
action.play()
gripEnd = clip.duration - 1e-3

// --- Кадр ---
gsap.ticker.add((_, deltaMs) => {
  const frames = (Math.min(deltaMs, 50) / 1000) * 60
  const k = 1 - Math.pow(1 - params.follow, frames)
  look.x += (pointer.x - look.x) * k
  look.y += (pointer.y - look.y) * k
  // Кисть стоит пальцами вверх, ладонью от зрителя. Базовая поза — наклон вправо (Z)
  // и верхом к зрителю (X); поверх неё курсор левее/правее поворачивает кисть вокруг Y,
  // выше/ниже — наклоняет вокруг X
  pivot.rotation.set(
    THREE.MathUtils.degToRad(params.leanForward + look.y * params.pitch),
    THREE.MathUtils.degToRad(look.x * params.yaw),
    THREE.MathUtils.degToRad(-params.leanRight),
  )

  // высота видимой области на z=0 → модель занимает params.size от неё
  const viewH = 2 * camera.position.z * Math.tan(THREE.MathUtils.degToRad(FOV / 2))
  // на портретном экране (телефон) модель меньше — иначе кисть закрывает весь текст
  const mobile = innerWidth < innerHeight ? params.mobileScale : 1
  fit.scale.setScalar(viewH * params.size * mobile * unit)

  action.time = grip.t
  mixer.update(0)

  renderer.toneMappingExposure = params.exposure
  renderer.render(scene, camera)
})
