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
const TITLE = 'HANDLE IT!'
const TEXT_Z = -3 // плоскость с текстом стоит позади кисти — стекло её преломляет

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches

const stage = document.querySelector<HTMLElement>('.stage')!
const canvas = document.querySelector<HTMLCanvasElement>('canvas')!
// --- Сцена ---
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true })
renderer.setClearColor(0x000000, 1)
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

// --- Заголовок: рисуем на 2D-канвасе и кладём плоскостью в сцену ---
// HTML-текст стекло не видит: WebGL преломляет только то, что нарисовано в самой сцене.
// Плоскость занимает ровно весь экран на своей глубине, так что текст выглядит как раньше.
const textCanvas = document.createElement('canvas')
const tctx = textCanvas.getContext('2d')!
const textTex = new THREE.CanvasTexture(textCanvas)
textTex.colorSpace = THREE.SRGBColorSpace
const textPlane = new THREE.Mesh(
  new THREE.PlaneGeometry(1, 1),
  new THREE.MeshBasicMaterial({ map: textTex, toneMapped: false }), // цвет #C0C0C0 без тонмаппинга
)
textPlane.position.z = TEXT_Z
scene.add(textPlane)

const drawTitle = () => {
  const dpr = Math.min(devicePixelRatio, 2)
  const W = Math.round(innerWidth * dpr)
  const H = Math.round(innerHeight * dpr)
  textCanvas.width = W
  textCanvas.height = H
  const family = getComputedStyle(document.body).fontFamily
  const setFont = (px: number) => {
    tctx.font = `800 ${px}px ${family}`
    tctx.letterSpacing = `${-0.03 * px}px`
  }
  // подгоняем по видимым контурам букв: строка ровно во всю ширину минус 16px с каждой стороны
  const inkWidth = (m: TextMetrics) => m.actualBoundingBoxLeft + m.actualBoundingBoxRight
  setFont(100)
  setFont((100 * (W - 32 * dpr)) / inkWidth(tctx.measureText(TITLE)))
  const m = tctx.measureText(TITLE)
  tctx.fillStyle = '#000'
  tctx.fillRect(0, 0, W, H)
  tctx.fillStyle = '#c0c0c0'
  tctx.fillText(
    TITLE,
    (W - inkWidth(m)) / 2 + m.actualBoundingBoxLeft,
    H / 2 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2,
  )
  textTex.dispose() // размер канваса мог поменяться — пусть текстура пересоздастся
  textTex.needsUpdate = true

  const h = 2 * (camera.position.z - TEXT_Z) * Math.tan(THREE.MathUtils.degToRad(FOV / 2))
  textPlane.scale.set(h * camera.aspect, h, 1)
}
document.fonts.ready.then(drawTitle)

// --- Жидкое стекло: преломление, дисперсия, глянцевый слой ---
const glass = new THREE.MeshPhysicalMaterial({
  color: 0xffffff,
  metalness: 0,
  transmission: 1,
  specularIntensity: 1,
  clearcoat: 1,
  clearcoatRoughness: 0.05,
})
const updateGlass = () => {
  glass.ior = params.ior
  glass.thickness = params.thickness
  glass.dispersion = params.dispersion
  glass.roughness = params.roughness
  glass.envMapIntensity = params.reflections
}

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
  drawTitle()
}
resize()
addEventListener('resize', resize)

// --- Курсор: нормализованные координаты -1..1 ---
const pointer = { x: 0, y: 0 }
const look = { x: 0, y: 0 } // сглаженный поворот
let clientX = innerWidth / 2
let clientY = innerHeight / 2
addEventListener('pointermove', (e) => {
  clientX = e.clientX
  clientY = e.clientY
  pointer.x = (clientX / innerWidth) * 2 - 1
  pointer.y = (clientY / innerHeight) * 2 - 1
})

// --- Перетаскивание: доступно, только когда кулак сжат до конца ---
// offset — куда сдвинута кисть (px экрана), target — куда её тянет рука
const offset = { x: 0, y: 0 }
const target = { x: 0, y: 0 }
let grabbed = false
let anchorX = 0 // где был курсор в момент захвата
let anchorY = 0

const grab = () => {
  grabbed = true
  gsap.killTweensOf(target)
  anchorX = clientX - target.x
  anchorY = clientY - target.y
  stage.classList.add('is-grabbing')
}

const letGo = () => {
  grabbed = false
  stage.classList.remove('is-grabbing')
  gsap.to(target, { x: 0, y: 0, duration: reduceMotion ? 0.01 : params.returnDuration, ease: 'power3.inOut' })
}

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
    onComplete: to ? grab : undefined, // досжали — можно тащить
  })
}

stage.addEventListener('pointerdown', (e) => {
  if (e.button > 0) return
  stage.setPointerCapture(e.pointerId)
  setGrip(1)
})
const release = () => {
  setGrip(0)
  letGo()
}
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
    mesh.material = glass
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
  // Драг: пока кулак сжат, кисть тянется за курсором с лёгкой задержкой
  if (grabbed) {
    target.x = clientX - anchorX
    target.y = clientY - anchorY
  }
  const kd = 1 - Math.pow(1 - params.dragFollow, frames)
  offset.x += (target.x - offset.x) * kd
  offset.y += (target.y - offset.y) * kd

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
  // px экрана → единицы сцены на глубине кисти
  const pxToWorld = viewH / innerHeight
  pivot.position.set(offset.x * pxToWorld, -offset.y * pxToWorld, 0)

  action.time = grip.t
  mixer.update(0)

  updateGlass()
  renderer.toneMappingExposure = params.exposure
  renderer.render(scene, camera)
})
