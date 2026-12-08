import { useEffect, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { verticalShiftCrop } from './CameraVerticalShift'

// Applies an art option's camera (App's CAMERA_BY_SHAPE entry): position, fov,
// orientation (its `rotation`, or looking at the origin when it has none, as
// R3F does) and CameraVerticalShift's crop when it has `crop`. The first
// config is applied as is; when the config changes in place (Levels' art
// cycle) the camera glides from wherever it is to the new one.
const GLIDE_S = 3   // glide length, smoothstepped

const ORIGIN = new THREE.Vector3()
const UP = new THREE.Vector3(0, 1, 0)
const _m = new THREE.Matrix4()

// The crop is kept as fractions of the viewport height (extra frame height and
// the window's downward offset), so no crop is simply 0 / 0 and the two lerp.
function targetPose(config, size) {
  const position = new THREE.Vector3(...config.position)
  const quaternion = new THREE.Quaternion()
  if (config.rotation) quaternion.setFromEuler(new THREE.Euler(...config.rotation))
  else quaternion.setFromRotationMatrix(_m.lookAt(position, ORIGIN, UP))
  const fov = config.fov ?? 50
  let extra = 0, offset = 0
  if (config.crop != null) {
    const c = verticalShiftCrop(size, position.z, fov, config.crop)
    extra = c.fullHeight / size.height - 1
    offset = c.yOffset / size.height
  }
  return { position, quaternion, fov, extra, offset }
}

function poseOf(camera, size) {
  const v = camera.view
  const on = v && v.enabled
  return {
    position: camera.position.clone(),
    quaternion: camera.quaternion.clone(),
    fov: camera.fov,
    extra: on ? v.fullHeight / size.height - 1 : 0,
    offset: on ? v.offsetY / size.height : 0,
  }
}

function applyPose(camera, size, p) {
  camera.position.copy(p.position)
  camera.quaternion.copy(p.quaternion)
  camera.fov = p.fov
  if (p.extra > 1e-4) camera.setViewOffset(size.width, size.height * (1 + p.extra), 0, size.height * p.offset, size.width, size.height)
  else camera.clearViewOffset()
  camera.updateProjectionMatrix()
}

export default function CameraRig({ config }) {
  const { camera, size } = useThree()
  const glideRef = useRef(null)      // { from, at } while gliding
  const targetRef = useRef(null)
  const configRef = useRef(null)
  const work = useRef({ position: new THREE.Vector3(), quaternion: new THREE.Quaternion(), fov: 50, extra: 0, offset: 0 })

  useEffect(() => {
    if (!(camera instanceof THREE.PerspectiveCamera)) return
    targetRef.current = targetPose(config, size)
    if (configRef.current && configRef.current !== config) {
      glideRef.current = { from: poseOf(camera, size), at: performance.now() }
    } else if (!glideRef.current) {
      applyPose(camera, size, targetRef.current)
    }
    configRef.current = config
  }, [camera, size, config])

  useEffect(() => () => {
    camera.clearViewOffset()
    camera.updateProjectionMatrix()
  }, [camera])

  useFrame(() => {
    const g = glideRef.current
    const to = targetRef.current
    if (!g || !to) return
    const t = Math.min(1, (performance.now() - g.at) / (GLIDE_S * 1000))
    const k = t * t * (3 - 2 * t)
    const p = work.current
    p.position.lerpVectors(g.from.position, to.position, k)
    p.quaternion.slerpQuaternions(g.from.quaternion, to.quaternion, k)
    p.fov = THREE.MathUtils.lerp(g.from.fov, to.fov, k)
    p.extra = THREE.MathUtils.lerp(g.from.extra, to.extra, k)
    p.offset = THREE.MathUtils.lerp(g.from.offset, to.offset, k)
    applyPose(camera, size, p)
    if (t >= 1) glideRef.current = null
  })

  return null
}
