import { forwardRef } from 'react'
import { RoundedBox } from '@react-three/drei'
import * as THREE from 'three'
import { makeTetraGeometry } from './breathCountB'

// Shape B (Morphing Cube) targets' shapes. They change with the landscape
// (landscapeIndexRef, advanced at each 5-breath change): rounded cubes, then
// spheres, then rounded tetrahedrons, repeating. Each is read when a target
// spawns, so targets already on screen keep theirs. Every shape's largest
// dimension is GATE_SIZE, the rounded cube's edge.
export const GATE_SIZE = 0.5
const CUBE_RADIUS = 0.1
export const GATE_KINDS = ['cube', 'sphere', 'tetra']
// baseRef (optional, a gates component's own ref, starting null): the landscape
// index when its first target spawns, so the first targets are always rounded
// cubes (Levels' first targets come in Sync, after a landscape change) and later
// ones cycle with the landscape from there.
export const gateKindFor = (landscapeIndexRef, baseRef = null) => {
  const n = GATE_KINDS.length
  const idx = landscapeIndexRef?.current ?? 0
  if (baseRef && baseRef.current === null) baseRef.current = idx
  const i = idx - (baseRef?.current ?? 0)
  return GATE_KINDS[((i % n) + n) % n]
}

let shared = null
function sharedGeometries() {
  if (shared) return shared
  const sphere = new THREE.SphereGeometry(GATE_SIZE / 2, 32, 16)
  // The cube count's chamfered tetrahedron, upright (one point up) with a
  // face toward the camera, scaled so its bounding box's largest side is
  // GATE_SIZE and centered where the cube sits.
  const tetra = makeTetraGeometry()
  const up = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(1, 1, 1).normalize(), new THREE.Vector3(0, 1, 0))
  tetra.applyQuaternion(up)
  const base = new THREE.Vector3(1, -1, -1).normalize().applyQuaternion(up)
  tetra.rotateY(Math.PI - Math.atan2(base.x, base.z))   // that base corner straight back (-Z)
  tetra.computeBoundingBox()
  const size = new THREE.Vector3()
  tetra.boundingBox.getSize(size)
  const k = GATE_SIZE / Math.max(size.x, size.y, size.z)
  tetra.scale(k, k, k)
  tetra.computeBoundingBox()
  const c = new THREE.Vector3()
  tetra.boundingBox.getCenter(c)
  tetra.translate(-c.x, -c.y, -c.z)
  shared = { sphere, tetra }
  return shared
}

// One target piece: all three shapes in one group sharing the material; only
// the current kind shows (setGateKind). The group takes the miss shrink.
export const GateShapeB = forwardRef(function GateShapeB({ material, position, visible = true }, ref) {
  const { sphere, tetra } = sharedGeometries()
  return (
    <group ref={ref} position={position} visible={visible}>
      <RoundedBox name="cube" args={[GATE_SIZE, GATE_SIZE, GATE_SIZE]} radius={CUBE_RADIUS} smoothness={3}>
        <primitive object={material} attach="material" />
      </RoundedBox>
      <mesh name="sphere" geometry={sphere} material={material} visible={false} />
      <mesh name="tetra" geometry={tetra} material={material} visible={false} />
    </group>
  )
})

export function setGateKind(group, kind) {
  if (!group) return
  for (const child of group.children) child.visible = child.name === kind
}
