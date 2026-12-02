import { createParams, type ParamGroup } from '../../src/panel'

// Настраиваемые параметры. Панель (src/panel.ts) меняет их на лету, main.ts читает каждый кадр.
const defaults = {
  // Model
  size: 0.9, // высота модели, доля высоты экрана
  mobileScale: 0.5, // множитель размера на портретном экране (телефон)
  exposure: 0.5, // яркость рендера
  smooth: 2, // уровни подразбиения: каждый делит треугольник на 4 и скругляет форму
  leanRight: 30, // град — наклон кисти вправо в плоскости экрана
  leanForward: 30, // град — наклон верхом к зрителю
  // Glass
  ior: 2.5, // коэффициент преломления (стекло ≈ 1.5, вода 1.33, алмаз 2.4)
  thickness: 5, // толщина стекла — насколько сильно гнётся то, что за ним
  dispersion: 15, // радужное расщепление на краях
  roughness: 0, // матовость стекла: 0 — прозрачное, больше — запотевшее
  reflections: 3, // яркость отражений окружения
  // Follow
  yaw: 35, // град — максимальный поворот влево/вправо за курсором
  pitch: 25, // град — максимальный наклон вверх/вниз
  follow: 0.08, // как быстро модель догоняет курсор (доля за кадр)
  // Grip
  gripSpeed: 2.5, // скорость проигрывания анимации сжатия (1 — как в модели)
  dragFollow: 0.35, // как плотно кисть идёт за курсором при драге (доля за кадр)
  returnDuration: 0.9, // с — возврат на место после отпускания
}

export type Params = typeof defaults

export const PARAM_GROUPS: ParamGroup<keyof Params>[] = [
  {
    title: 'Model',
    params: [
      { key: 'size', label: 'Size', min: 0.2, max: 1.5, step: 0.01, hint: 'share of screen height' },
      { key: 'mobileScale', label: 'Mobile scale', min: 0.2, max: 1.5, step: 0.05, hint: '× size on portrait screens' },
      { key: 'exposure', label: 'Exposure', min: 0.2, max: 3, step: 0.05 },
      { key: 'smooth', label: 'Smoothing', min: 0, max: 3, step: 1, hint: 'subdivision levels, each ×4 triangles' },
      { key: 'leanRight', label: 'Lean right', min: -90, max: 90, step: 1, hint: 'degrees' },
      { key: 'leanForward', label: 'Lean forward', min: -90, max: 90, step: 1, hint: 'degrees toward the viewer' },
    ],
  },
  {
    title: 'Glass',
    params: [
      { key: 'ior', label: 'IOR', min: 1, max: 4, step: 0.01, hint: 'index of refraction' },
      { key: 'thickness', label: 'Thickness', min: 0, max: 10, step: 0.05, hint: 'how much the background bends' },
      { key: 'dispersion', label: 'Dispersion', min: 0, max: 30, step: 0.1, hint: 'rainbow split at the edges' },
      { key: 'roughness', label: 'Roughness', min: 0, max: 0.6, step: 0.01, hint: 'frosted look' },
      { key: 'reflections', label: 'Reflections', min: 0, max: 6, step: 0.05, hint: 'environment reflection strength' },
    ],
  },
  {
    title: 'Follow',
    params: [
      { key: 'yaw', label: 'Yaw', min: 0, max: 90, step: 1, hint: 'degrees left/right' },
      { key: 'pitch', label: 'Pitch', min: 0, max: 90, step: 1, hint: 'degrees up/down' },
      { key: 'follow', label: 'Smoothing', min: 0.01, max: 1, step: 0.01, hint: 'share per frame' },
    ],
  },
  {
    title: 'Grip',
    params: [
      { key: 'gripSpeed', label: 'Speed', min: 0.1, max: 4, step: 0.05, hint: '× clip speed' },
      { key: 'dragFollow', label: 'Drag follow', min: 0.02, max: 1, step: 0.01, hint: 'share per frame while dragging' },
      { key: 'returnDuration', label: 'Return', min: 0.1, max: 3, step: 0.05, hint: 'seconds back to the centre' },
    ],
  },
]

export const store = createParams('handle-it:params', defaults)
export const params = store.params
