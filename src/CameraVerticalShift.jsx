import { useEffect } from 'react'
import { useThree } from '@react-three/fiber'
import * as THREE from 'three'

// Shift-lens-style vertical crop: renders a taller virtual frame than the
// visible viewport and displays only a sub-window of it, offset downward.
// This re-centers the frustum's angular window lower (less sky, more ground)
// without rotating the camera or moving anything in world space -- the
// horizon/ground plane and everything on it (Morph, reference cube, etc.)
// simply appears higher in the cropped frame, exactly like a camera rise
// movement in architectural photography.
const EXTRA_HEIGHT_FRACTION = 0.6  // how much taller the virtual frame is than the viewport; more headroom allows a bigger shift but narrows the effective FOV shown
const SHIFT_FRACTION = 0.65        // how much of that headroom to use (0 = centered/no shift, 1 = maximum downward crop)
const EXTRA_SHIFT_PX = 24          // additional fixed rise in CSS px (~1/4 inch) on top of SHIFT_FRACTION

// The crop's virtual frame for a camera at depth z with this fov: the full
// (taller) frame height and the downward offset of the visible window, in px.
export function verticalShiftCrop(size, z, fov, lowerWorldUnits = 0) {
  const fullHeight = size.height * (1 + EXTRA_HEIGHT_FRACTION)
  const extra = fullHeight - size.height
  const pxPerUnit = fullHeight / (2 * Math.abs(z) * Math.tan(THREE.MathUtils.degToRad(fov) / 2))
  const yOffset = THREE.MathUtils.clamp(extra * SHIFT_FRACTION + EXTRA_SHIFT_PX - lowerWorldUnits * pxPerUnit, 0, extra)
  return { fullHeight, yOffset }
}

// lowerWorldUnits: shifts the crop back up so the z=0 plane appears this many
// world units lower on screen than the default crop (exact for objects at z=0).
export default function CameraVerticalShift({ lowerWorldUnits = 0 }) {
  const { camera, size } = useThree()

  useEffect(() => {
    if (!(camera instanceof THREE.PerspectiveCamera)) return
    const { fullHeight, yOffset } = verticalShiftCrop(size, camera.position.z, camera.fov, lowerWorldUnits)
    camera.setViewOffset(size.width, fullHeight, 0, yOffset, size.width, size.height)
    camera.updateProjectionMatrix()
    return () => {
      camera.clearViewOffset()
      camera.updateProjectionMatrix()
    }
  }, [camera, size, lowerWorldUnits])

  return null
}
