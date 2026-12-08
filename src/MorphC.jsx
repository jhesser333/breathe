import { useRef, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { RoundedBox } from '@react-three/drei'
import { ConvexGeometry } from 'three/examples/jsm/geometries/ConvexGeometry.js'
import * as THREE from 'three'
import { BASE_RADIUS, BASE_TUBE, GATE_SCALE } from './BackgroundRingsD'

const PARTICLE_COUNT = 1500       // system 1: static surface sparkle, no velocity
const PARTICLE_COUNT_2 = 700      // system 2: blown-away / sucked-in, XZ velocity only
const SPHERE_RADIUS = 0.5
const MAX_SPAWN_RATE = 300        // particles/sec, shared by both systems
const SPREAD_2 = 0.9              // max XZ travel distance for system 2
const MAX_SPAWN_PER_FRAME = 150   // safety cap against huge dt spikes (e.g. tab refocus)
const SPAWN_SENTINEL = -1e4
const DIRECTION_DEADBAND = 1e-5   // ignore sub-pixel lv jitter when deciding flow direction
const OPTION_D_EXHALE_X_SCALE = 3     // Option D only: replaces the shared 4 at full exhale
const OPTION_D_EXHALE_Y_SCALE = 0.25  // Option D only: replaces the shared 0.4 at full exhale
const OPTION_D_EXHALE_Z_SCALE = 0.25  // Option D only: replaces the shared 0.2 at full exhale
const OPTION_D_INHALE_X_SCALE = 2     // Option D only: replaces the shared 2.25 at full inhale
const OPTION_D_INHALE_Y_SCALE = 3     // Option D only: replaces the shared 3.5 at full inhale
const OPTION_D_INHALE_Z_SCALE = 2     // Option D only: replaces the shared 1.5 at full inhale
// Silhouette ring (Shape D): a permanent, non-animated thin outline of the
// fully-inhaled Morph as seen from the camera. The Morph's inhale half-axes
// are SPHERE_RADIUS x OPTION_D_INHALE_*_SCALE; from Shape D's camera on the Z
// axis at distance 10 (App.jsx CAMERA_BY_SHAPE.d), its outline crosses the
// z=0 plane at those half-axes x d/sqrt(d^2 - 1).
const SILHOUETTE_CAMERA_DIST = 10
const SILHOUETTE_K = SILHOUETTE_CAMERA_DIST / Math.sqrt(SILHOUETTE_CAMERA_DIST ** 2 - 1)
const SILHOUETTE_RING_SCALE = [
  SPHERE_RADIUS * OPTION_D_INHALE_X_SCALE * SILHOUETTE_K,
  SPHERE_RADIUS * OPTION_D_INHALE_Y_SCALE * SILHOUETTE_K,
  1,
]
const SILHOUETTE_RING_TUBE = 0.045 / 4   // the thin count-ring line weight (PaceRingsD COUNT_RING_TUBE)
const SILHOUETTE_RING_ALPHA = 0.1
const SILHOUETTE_RING_EMISSIVE = 1

// Breath-count rings: groups of 5 breaths, one ring fades in and locks per
// completed Inhale, all 5 fall away together on the 5th Exhale. "Breath" here
// means the right slider (1 - rightVal) unless App.jsx supplies a paced source --
// Box Breathing and Slowing Down count from their own phase clocks.
const BREATH_RING_COUNT = 5
const BREATH_SET_COUNT = 8   // sets take turns so one can fall while the next counts: still rings, spinning rings, sculpture cubes, cube stack, sculpture tetrahedrons, sphere rows, sphere-tetra spiral, squash rings
const BREATH_RING_TOTAL = BREATH_RING_COUNT * 2   // ring sets 0-1 (the Morph backlight glow tracks rings only)
const BREATH_TOTAL = BREATH_RING_COUNT * BREATH_SET_COUNT
const BREATH_RING_Z = [-144, -55, -21, -8, -3]
const BREATH_FADE_START = 0.25       // fraction of slider travel where fade-in begins (0 alpha before this)
const BREATH_FADE_THRESHOLD = 0.98   // fraction of slider travel where alpha reaches full and the ring locks in (smoothstepped 0.25 -> 0.98, same as the cube's scale-in, breathCountB LOCK_AT)
const BREATH_MAX_ALPHA = 0.5
// Same proportions as the pulse/hold ring in GatesBoxBreathingD.jsx (that
// file's PULSE_RING_TUBE/PULSE_RING_SCALE aren't exported, so the derivation
// is duplicated here from its exported inputs), tube tripled for visibility
// at these distances.
const BREATH_RING_TUBE = 0.015 * 3
// Spinning rings (set 1, see BREATH_SPIN_FROM_APPEAR_SET) have their own
// depths and a chunkier shape: tube 3x thicker, and 3x deeper along their
// own Z (= world/camera depth at rest; the shape tumbles with the spin).
const SPIN_RING_Z = [-45, -35, -25, -15, -5]
const SPIN_RING_TUBE = BREATH_RING_TUBE * 3
const SPIN_RING_Z_SCALE = 3
const BREATH_RING_INNER_EDGE_FACTOR = (BASE_RADIUS - BASE_TUBE) / BASE_RADIUS
const BREATH_RING_SCALE = GATE_SCALE.map(v => v * BREATH_RING_INNER_EDGE_FACTOR)
const SPIN_RING_MESH_SCALE = [BREATH_RING_SCALE[0], BREATH_RING_SCALE[1], BREATH_RING_SCALE[2] * SPIN_RING_Z_SCALE]
const BREATH_REVERSAL_DEADBAND = 0.08  // matches the deadband used elsewhere (App.jsx, SlowingDownController)
const BREATH_FALL_STAGGER_S = 0.2
const BREATH_FALL_HOLD_S = 2.0       // seconds a ring keeps falling/rotating at full opacity before fading
const BREATH_FALL_FADE_S = 1.0       // fade duration after the hold
const BREATH_FALL_Y_SPEED = 0.6 * 1.5  // units/sec, straight down -- 50% faster
// Every other cycle (the second set of the leap-frogging pair) starts each
// ring's slow random rotation the moment it first appears, instead of when it
// falls, and keeps that same spin through the fall.
const BREATH_SPIN_FROM_APPEAR_SET = 1
// Count Cubes (set 2, every third cycle): a growing abstract sculpture. For
// each cycle, all 5 get a random depth/size/starting angle up front, then
// each spins slowly from the moment it appears (see BREATH_SPIN_FROM_APPEAR_SET)
// until it falls. Seen from the camera, every cube stays behind the Morph and
// inside its full-Inhale outline, whatever its spin angle. Cubes may intersect
// and overlap, but each keeps at least CUBE_MIN_VISIBLE of its on-screen area
// clear of the others.
//
// The outline math: squash space by the Morph's inhale semi-axes (a, b, c) so
// it becomes a unit sphere; a unit sphere seen from distance d hides a cone
// with tan(theta) = 1/sqrt(d^2 - 1). Back in world units, a point at depth z
// is inside the outline when sqrt((x/a)^2 + (y/b)^2) <= (d - z/c) / sqrt(d^2 - 1)
// -- an ellipse of half-width a*k(z), half-height b*k(z). For Shape D
// (a=1, b=1.5, c=1, camera d=10): k(z) = (10 - z) / 9.95, e.g. X +/-1.41,
// Y +/-2.11 at z=-4 and X +/-1.91, Y +/-2.86 at z=-9. X/Y ranges are
// therefore derived per depth; only depth and size are knobs.
const CUBE_SET = 2
const CUBE_SPAWN_Z = [-9, -5]        // behind the Morph (its back is z=-1); range tuned by simulation for reliable 5-cube layouts
const CUBE_SCALE = [0.75, 1.5]       // edge length, based on a 1-unit cube
const TETRA_SCALE = [1.25, 2.25]     // tetrahedron edge length (bigger than the cubes so they overlap more)
const CUBE_CONTOUR_INSET = 1.0       // cubes' bounding spheres stay inside this fraction of the Morph's outline (spheres are already a margin around the cube)
const CUBE_MIN_VISIBLE = 0.5         // each cube keeps at least this much of its on-screen area clear of the others
const CUBE_DISK_RADIUS = Math.sqrt(1.5 / Math.PI)   // x edge length: circle with a cube's average silhouette area (1.5 s^2), so spinning doesn't matter
// Per-shape sizes (per unit edge) for placement: bounding-sphere radius and
// on-screen disk radius (average silhouette area = surface area / 4).
const SCULPTURE_SHAPES = {
  cube: { sphere: Math.sqrt(3) / 2, disk: CUBE_DISK_RADIUS, scale: CUBE_SCALE },
  tetra: { sphere: Math.sqrt(3 / 8), disk: Math.sqrt((Math.sqrt(3) / 4) / Math.PI), scale: TETRA_SCALE },
}
const CUBE_CHAMFER = 0.1             // RoundedBox radius on the 1-unit cube
const CUBE_MAX_ALPHA = 0.5
const CUBE_PLACE_TRIES = 400
const CUBE_LAYOUT_TRIES = 10
// TEMPORARY for testing: cycle 1 uses Count Cubes too (normally still rings).
const CUBE_STACK_SET = 3
const TETRA_SET = 4                  // sculpture tetrahedrons: same placement rules as CUBE_SET
const isSculptureSet = (set) => set === CUBE_SET || set === TETRA_SET
// Sphere rows: each piece is 3 spheres (radius 0.5) in a row along X, one
// sphere-diameter of gap between the middle and each outer sphere. Pieces sit
// on the axis at SPHERE_ROW_Z (in appearance order: farthest first), each at a random Z angle,
// turning about Z only at STACK_SPIN_SPEED rad/s (random direction).
const SPHERE_ROW_SET = 5
const SPHERE_ROW_RADIUS = 0.5
const SPHERE_ROW_SPACING = SPHERE_ROW_RADIUS * 2 + SPHERE_ROW_RADIUS   // center-to-center: one sphere diameter + a one-radius gap
const SPHERE_ROW_Z = [-30, -22, -16, -12, -10]
// Sphere-tetra spiral: same row layout, but the outer spheres are regular
// tetrahedrons (children of the center sphere, same size: circumradius =
// sphere radius), each tumbling on its own local axes. Pieces appear farthest
// first at SPHERE_ROW_Z; the whole series shares one random starting Z angle
// and one random Z speed, and each piece starts turning when it appears, so
// the later ones lag behind and the rows fan out into a spiral.
const SPIRAL_SET = 6
const SPIRAL_TETRA_SCALE = 1.5 * SPHERE_ROW_RADIUS / Math.sqrt(3 / 8)   // tetra circumradius = 1.5x the sphere radius (0.75; still clear of the sphere at 1.5 spacing)
// Squash rings: the Pulse/Hold ring shape (same torus/scale as the count
// rings) on the axis at a shuffled SQUASH_RING_Z depth, turning about Z only.
// As it turns, its own Y scale follows the angle: full when upright or upside
// down, SQUASH_RING_MIN_Y of that when sideways (smooth cos 2θ in between).
const SQUASH_RING_SET = 7
const SQUASH_RING_Z = [-5, -10, -15, -20, -25]   // even steps, shuffled each cycle
const SQUASH_RING_MIN_Y = 0.5
const isSolidSet = (set) => set >= CUBE_SET
// Optional testing override: the first cycles use these sets, then the
// normal pattern (set = cycle % BREATH_SET_COUNT) takes over.
const TEMP_FIRST_CYCLES = []   // set e.g. [SQUASH_RING_SET] to preview a set first while testing
// Rotation order of the sets (set ids stay fixed): the
// spinning rings come first, then the sculpture tetrahedrons; the still rings
// take the 5th slot.
const SET_ORDER = [1, TETRA_SET, 2, 3, 0, 5, 6, 7]
// See countHoldRef: a held Inhale still counts if the hold lifts this soon after.
const HOLD_CATCH_S = 0.5
const setForCycle = (c) => (c < TEMP_FIRST_CYCLES.length ? TEMP_FIRST_CYCLES[c] : SET_ORDER[c % BREATH_SET_COUNT])
const maxAlphaFor = (i) => {
  const set = Math.floor(i / BREATH_RING_COUNT)
  return isSolidSet(set) || set === BREATH_SPIN_FROM_APPEAR_SET ? CUBE_MAX_ALPHA : BREATH_MAX_ALPHA
}

// Cube stack series: 5 pieces in a vertical stack, the middle one at the
// Morph's center, all the same height with a thin gap between them. The top
// and bottom stay cubes; the middle three are widened in X/Z (square
// footprint, so any Y angle fits) as far as the Morph's full-Inhale ellipsoid
// allows. Pieces fill in random order, each at a random Y angle, turning
// about Y only at STACK_SPIN_SPEED rad/s (random direction); when they fall
// they drop from the bottom up and start tumbling on all axes.
const STACK_GAP = 0.05
const STACK_FIT_MARGIN = 0.97
const STACK_SPIN_SPEED = [0.3125, 0.625]   // rad/s magnitude, random direction (was 0.25-0.5, +25%)
const randSpin = (range) => (Math.random() < 0.5 ? -1 : 1) * THREE.MathUtils.randFloat(...range)
const CUBE_CORNERS = Array.from({ length: 8 }, (_, k) => [k & 1 ? 0.5 : -0.5, k & 2 ? 0.5 : -0.5, k & 4 ? 0.5 : -0.5])
// Largest cube edge whose whole 5-cube stack fits in the ellipsoid
// (x/a)^2 + (y/b)^2 + (z/c)^2 <= 1 (horizontal extent = each corner's distance
// from the Y axis, against min(a, c)); then the widest square footprint each
// of the middle three can take at its own height.
// Each piece is tipped STACK_TILT about its own X axis (top away from the
// camera) and turns about its own (tilted) Y axis: Euler order XYZ applies
// the tilt first, so ry spins in the piece's local frame.
const STACK_TILT = -Math.PI / 6
const STACK_FIT_ANGLES = 36   // Y-turn samples when checking the swept shape against the Morph
function layoutStack(morphHalf) {
  const [a, b, c] = morphHalf
  const ct = Math.cos(STACK_TILT), st = Math.sin(STACK_TILT)
  // Tilted pieces stay parallel, so their faces are separated along the
  // tilted Y axis by spacing * cos(tilt); widen the spacing so that gap is
  // still STACK_GAP.
  const spacingFor = (e) => (e + STACK_GAP) / ct
  // Does a (w x e x w) piece centered at height yc fit inside the Morph's
  // inhale ellipsoid at every Y-turn angle?
  const pieceFits = (w, e, yc) => {
    for (let n = 0; n < STACK_FIT_ANGLES; n++) {
      const th = (n / STACK_FIT_ANGLES) * Math.PI * 2, cy = Math.cos(th), sy = Math.sin(th)
      for (const [vx, vy, vz] of CUBE_CORNERS) {
        // scale, turn about Y, then tilt about X
        const x0 = vx * w, y0 = vy * e, z0 = vz * w
        const x1 = cy * x0 + sy * z0, z1 = -sy * x0 + cy * z0
        const y2 = ct * y0 - st * z1, z2 = st * y0 + ct * z1
        const y = y2 + yc
        if ((x1 * x1) / (a * a) + (y * y) / (b * b) + (z2 * z2) / (c * c) > 1) return false
      }
    }
    return true
  }
  const search = (ok, hi) => {
    let lo = 0
    for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (ok(mid)) lo = mid; else hi = mid }
    return lo
  }
  const e = search((e) => [-2, -1, 0, 1, 2].every((k) => pieceFits(e, e, k * spacingFor(e))), 4) * STACK_FIT_MARGIN
  const pieces = [-2, -1, 0, 1, 2].map((k) => {
    const y = k * spacingFor(e)
    // Top and bottom stay cubes; the middle three widen as far as they fit.
    const w = Math.abs(k) <= 1 ? search((w) => pieceFits(w, e, y), 4) * STACK_FIT_MARGIN : e
    return { x: 0, y, z: 0, rx: STACK_TILT, ry: Math.random() * Math.PI * 2, rz: 0, s: e, sx: w, sy: e, sz: w }
  })
  for (let i = pieces.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[pieces[i], pieces[j]] = [pieces[j], pieces[i]]
  }
  return pieces
}
// Squash rings turn at half the usual single-axis speed.
const SQUASH_SPIN_SPEED = STACK_SPIN_SPEED.map((v) => v * 0.5)
const makeSquashSpin = () => ({ rx: 0, ry: 0, rz: randSpin(SQUASH_SPIN_SPEED) })
const makeZSpin = () => ({
  rx: 0,
  ry: 0,
  rz: randSpin(STACK_SPIN_SPEED),
})
const makeStackSpin = () => ({
  rx: 0,
  ry: randSpin(STACK_SPIN_SPEED),
  rz: 0,
})
// Regular tetrahedron with edge 1, centered on its centroid, with rounded
// (chamfered) edges: the convex hull of small spheres placed at the corners
// of a slightly smaller tetrahedron, so the overall edge stays 1.
const TETRA_CHAMFER = 0.06
const TETRA_CIRCUMRADIUS = Math.sqrt(3 / 8)   // edge 1
function makeTetraGeometry() {
  const dirs = [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]].map((d) => new THREE.Vector3(...d).normalize())
  // Each corner sphere reaches r past the core along the vertex direction,
  // so shrink the core by r to keep the overall circumradius at edge 1's.
  const coreR = TETRA_CIRCUMRADIUS - TETRA_CHAMFER
  const pts = []
  const sphere = new THREE.IcosahedronGeometry(TETRA_CHAMFER, 2).getAttribute('position')
  for (const d of dirs) {
    const corner = d.clone().multiplyScalar(coreR)
    for (let k = 0; k < sphere.count; k++) {
      pts.push(new THREE.Vector3(sphere.getX(k), sphere.getY(k), sphere.getZ(k)).add(corner))
    }
  }
  return new ConvexGeometry(pts)
}

const _p = new THREE.Vector3()
const _u = new THREE.Vector3()
const _v = new THREE.Vector3()
const _view = new THREE.Vector3()

// True when the Morph (ellipsoid at `center` with semi-axes `axes`) lies
// entirely between the camera and point p -- i.e. p is behind the Morph and
// inside its outline as seen from the camera.
function hiddenBehindMorph(camPos, p, center, axes) {
  const ox = (camPos.x - center.x) / axes.x, oy = (camPos.y - center.y) / axes.y, oz = (camPos.z - center.z) / axes.z
  const dx = (p.x - camPos.x) / axes.x, dy = (p.y - camPos.y) / axes.y, dz = (p.z - camPos.z) / axes.z
  const A = dx * dx + dy * dy + dz * dz
  const B = 2 * (ox * dx + oy * dy + oz * dz)
  const C = ox * ox + oy * oy + oz * oz - 1
  const disc = B * B - 4 * A * C
  if (disc < 0) return false
  const sq = Math.sqrt(disc)
  const t1 = (-B - sq) / (2 * A), t2 = (-B + sq) / (2 * A)
  return t1 > 0 && t2 < 1
}

// A cube's bounding sphere (any spin angle) stays hidden behind the Morph:
// test its front point plus a ring of points on its silhouette as seen from
// the camera.
const SILHOUETTE_POINTS = 24
function sphereHiddenBehindMorph(camPos, q, r, center, axes) {
  _view.subVectors(q, camPos)
  const dist = _view.length()
  if (dist <= r) return false
  _view.divideScalar(dist)
  if (!hiddenBehindMorph(camPos, _p.copy(q).addScaledVector(_view, -r), center, axes)) return false
  _u.set(0, 1, 0).cross(_view)
  if (_u.lengthSq() < 1e-6) _u.set(1, 0, 0).cross(_view)
  _u.normalize()
  _v.crossVectors(_view, _u)
  const ringR = r * dist / Math.sqrt(dist * dist - r * r)   // widened so the ring projects onto the true silhouette
  for (let k = 0; k < SILHOUETTE_POINTS; k++) {
    const a = (k / SILHOUETTE_POINTS) * Math.PI * 2
    _p.copy(q).addScaledVector(_u, Math.cos(a) * ringR).addScaledVector(_v, Math.sin(a) * ringR)
    if (!hiddenBehindMorph(camPos, _p, center, axes)) return false
  }
  return true
}

// Fixed sunflower pattern of points in the unit disk, for area estimates.
const DISK_SAMPLES = Array.from({ length: 200 }, (_, i) => {
  const rho = Math.sqrt((i + 0.5) / 200), ang = i * 2.399963229728653
  return { x: rho * Math.cos(ang), y: rho * Math.sin(ang) }
})
// Fraction of disk i's area not covered by any other disk.
function visibleFraction(disks, i) {
  const d = disks[i]
  let clear = 0
  for (const s of DISK_SAMPLES) {
    const px = d.x + s.x * d.r, py = d.y + s.y * d.r
    let covered = false
    for (let j = 0; j < disks.length; j++) {
      if (j === i) continue
      const o = disks[j]
      if ((px - o.x) ** 2 + (py - o.y) ** 2 < o.r * o.r) { covered = true; break }
    }
    if (!covered) clear++
  }
  return clear / DISK_SAMPLES.length
}

// One attempt at a 5-cube layout (local to MorphC's root group, whose world y
// offset is rootY). morphHalf = the Morph's full-Inhale semi-axes. Keeps the
// best candidate per cube; `clean` reports whether every rule was met.
function placeCountCubesOnce(camera, rootY, morphHalf, shape) {
  camera.updateMatrixWorld()
  const aspect = camera.aspect || 1
  const center = new THREE.Vector3(0, rootY, 0)
  const axes = new THREE.Vector3(morphHalf[0], morphHalf[1], morphHalf[2]).multiplyScalar(CUBE_CONTOUR_INSET)
  const camPos = camera.position
  const dScaled = (camPos.z - center.z) / axes.z
  const coneK = (z) => (dScaled - (z - center.z) / axes.z) / Math.sqrt(Math.max(1e-6, dScaled * dScaled - 1))
  const q = new THREE.Vector3()
  const placed = []
  placed.clean = true
  for (let n = 0; n < BREATH_RING_COUNT; n++) {
    let best = null, bestScore = -Infinity
    for (let t = 0; t < CUBE_PLACE_TRIES; t++) {
      const c = {
        z: THREE.MathUtils.randFloat(...CUBE_SPAWN_Z),
        s: THREE.MathUtils.randFloat(...shape.scale),
        rx: Math.random() * Math.PI * 2,
        ry: Math.random() * Math.PI * 2,
        rz: Math.random() * Math.PI * 2,
      }
      // Uniform point inside the depth's allowed ellipse, shrunk by the
      // bounding-sphere radius; the silhouette test below has the final say.
      const k = coneK(c.z)
      const r = c.s * shape.sphere
      const hw = axes.x * k - r, hh = axes.y * k - r
      if (hw <= 0 || hh <= 0) continue
      const rho = Math.sqrt(Math.random()), ang = Math.random() * Math.PI * 2
      c.x = center.x + hw * rho * Math.cos(ang)
      c.y = hh * rho * Math.sin(ang)
      q.set(c.x, c.y + rootY, c.z)
      if (!sphereHiddenBehindMorph(camPos, q, r, center, axes)) continue
      // On-screen disk (aspect-corrected NDC) with the cube's average silhouette area.
      _p.copy(q).project(camera)
      const sx = _p.x * aspect, sy = _p.y
      _p.copy(q).add(_u.set(0, shape.disk * c.s, 0)).project(camera)
      c.disk = { x: sx, y: sy, r: Math.abs(_p.y - sy) }
      // Every cube -- including ones already placed -- must stay at least
      // CUBE_MIN_VISIBLE clear once this one is added.
      const disks = placed.map((o) => o.disk).concat(c.disk)
      let score = Infinity
      for (let i = 0; i < disks.length; i++) score = Math.min(score, visibleFraction(disks, i) - CUBE_MIN_VISIBLE)
      if (score > bestScore) { best = c; bestScore = score }
      if (score >= 0) break
    }
    if (!best || bestScore < 0) placed.clean = false
    placed.push(best || { x: 0, y: 0, z: CUBE_SPAWN_Z[1], rx: 0, ry: 0, rz: 0, s: shape.scale[0], disk: { x: 0, y: 0, r: 0 } })
  }
  return placed
}

// A layout occasionally paints itself into a corner; retry the full 5-cube
// layout a few times before settling for the best-effort one.
function placeCountCubes(camera, rootY, morphHalf, shape) {
  let layout
  for (let i = 0; i < CUBE_LAYOUT_TRIES; i++) {
    layout = placeCountCubesOnce(camera, rootY, morphHalf, shape)
    if (layout.clean) break
  }
  return layout
}
// All-axis random spin: each axis gets a magnitude in BREATH_SPIN_SPEED with
// a random direction, so no axis (and no object) ever sits at or near zero.
// Was a symmetric +/-0.25 rad/s per axis (magnitude 0-0.25); now 0.125-0.3125.
const BREATH_SPIN_SPEED = [0.125, 0.3125]
const makeBreathSpin = () => ({
  rx: randSpin(BREATH_SPIN_SPEED),
  ry: randSpin(BREATH_SPIN_SPEED),
  rz: randSpin(BREATH_SPIN_SPEED),
})
const BREATH_EMISSIVE_MULT = 10      // baseline emissive multiplier while fading in / persistent
const CUBE_EMISSIVE_MULT = 2         // solid count shapes' baseline (cubes, stacks); rings use BREATH_EMISSIVE_MULT
const emissiveMultFor = (i) => {
  const set = Math.floor(i / BREATH_RING_COUNT)
  return isSolidSet(set) || set === BREATH_SPIN_FROM_APPEAR_SET ? CUBE_EMISSIVE_MULT : BREATH_EMISSIVE_MULT
}
const BREATH_EMISSIVE_FALL_TARGET = 1  // ramped down to this over the first second of the fall
const BREATH_EMISSIVE_FALL_RAMP_S = 1.0
const BREATH_FADE_IN_DURATION_S = 1.5  // time to fade a ring from 0 to full opacity, independent of slider speed
const BREATH_FADE_RATE = BREATH_MAX_ALPHA / BREATH_FADE_IN_DURATION_S  // alpha/sec, slew-rate limits opacity changes
// Slider-driven count: each piece is counted the moment an Inhale starts,
// with no failed state -- reversing early doesn't undo it. It flashes from
// wherever it was (its dim ghost, see GHOST_*) up to
// full opacity and APPEAR_FLASH_EMISSIVE x its glow over APPEAR_FLASH_UP_S,
// holds there for APPEAR_FLASH_HOLD_S, then eases down to its activated look
// (max alpha, baseline glow) over APPEAR_FLASH_DOWN_S. No pop to 0 first.
const APPEAR_FLASH_UP_S = 0.4
const APPEAR_FLASH_HOLD_S = 0.5
const APPEAR_FLASH_DOWN_S = 1.2
const APPEAR_FLASH_EMISSIVE = 1   // 1 = the glow just ramps up to its activated level, no extra
// A piece's spin eases up from still to its full rate over this long
// (smoothstepped speed), starting when it appears.
const SPIN_EASE_IN_S = 0.5
// Spin angle-time for a smoothstep speed ramp over SPIN_EASE_IN_S: the
// integral of the ramp, so angle and speed are both continuous.
const spinTime = (ts) => {
  const T = SPIN_EASE_IN_S
  if (ts >= T) return ts - T / 2
  const u = Math.max(0, ts) / T
  return T * (u * u * u - (u * u * u * u) / 2)
}
// Every slider-driven count (Levels, Tutorial): the active set's pieces not
// yet counted show as faint "ghosts" at their spots, the next one breathing
// softly, so the 5 breaths ahead are visible. Fractions of each piece's own
// max alpha / emissive; the ghosts fade in over GHOST_FADE_S as a set
// activates and as counting starts or stops.
const GHOST_ALPHA = 0.12
const GHOST_EMISSIVE = 0.25
const GHOST_PULSE_GAIN = 1.2      // the next piece rises to GHOST_ALPHA x (1 + this)
const GHOST_PULSE_S = 2.4         // its soft pulse period
const GHOST_FADE_S = 1.5
// "Backlight" glow: rather than relying on transparent-object draw order
// (which didn't reliably show the rings through the Morph's own surface),
// each ring's position/intensity is fed into the Morph's own fragment
// shader as a fake point-light term added straight to its emissive, so it
// reads as light glowing through from behind regardless of depth/blend order.
const BREATH_GLOW_STRENGTH = 3.0     // multiplies each ring's opacity (0-0.5) into an emissive contribution
const BREATH_GLOW_FALLOFF = 0.15     // exponential distance falloff rate

const SPARKLE_VERTEX_SHADER = `
attribute float aSpawnTime;
attribute float aLifetime;
attribute float aSeed;
uniform float uTime;
uniform float uSize;
varying float vAlpha;
varying float vSeed;

void main() {
  float age = max(uTime - aSpawnTime, 0.0);
  float lifeT = clamp(age / aLifetime, 0.0, 1.0);
  float fadeIn = smoothstep(0.0, 0.15, lifeT);
  float fadeOut = 1.0 - smoothstep(0.7, 1.0, lifeT);
  float envelope = fadeIn * fadeOut;

  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = uSize * (1.0 + aSeed) * envelope / -mvPosition.z;
  gl_Position = projectionMatrix * mvPosition;

  vAlpha = envelope;
  vSeed = aSeed;
}
`

const FLOW_VERTEX_SHADER = `
attribute float aSpawnTime;
attribute float aLifetime;
attribute float aSpeed;
attribute float aMode;
attribute float aStartOffset;
attribute float aSeed;
attribute float aSwoopSpeed;
uniform float uTime;
uniform float uSpread;
uniform float uSize;
uniform float uPullRate;
varying float vAlpha;
varying float vSeed;

void main() {
  float age = max(uTime - aSpawnTime, 0.0);
  float lifeT = clamp(age / aLifetime, 0.0, 1.0);
  float fadeIn = smoothstep(0.0, 0.15, lifeT);
  float fadeOut = 1.0 - smoothstep(0.7, 1.0, lifeT);
  float envelope = fadeIn * fadeOut;

  // X-only travel, replacing the old radial XZ motion -- the random aSpeed
  // range still applies, just along a single axis now. Some particles get a
  // speed near 0, so they barely drift in X and are mostly just drawn toward
  // the center line.
  float dirX = position.x >= 0.0 ? 1.0 : -1.0;
  float travel = aSpeed * age;
  float extraX = aMode > 0.0
    ? min(travel, uSpread)                  // blown away: grows outward from the surface
    : max(aStartOffset - travel, 0.0);       // sucked in: shrinks back toward the surface

  // Y and Z are slowly pulled toward the horizontal center line (Y=0, Z=0).
  // Exponential decay approaches but mathematically never crosses zero, so
  // particles can't overshoot past the center line.
  float pull = exp(-uPullRate * lifeT);

  // Particles spawned while sucked in (slider moving toward inhale) get a
  // small drift on top of the pull -- sign varies per particle, so some
  // rise and others dip as they swoop into the mesh as it grows tall,
  // instead of sliding flat into the center line.
  float swoopY = aMode < 0.0 ? aSwoopSpeed * age : 0.0;

  // Sucked-in particles are also slowly pulled in toward X=0 (in addition to
  // shrinking back to the surface via extraX), using the same exponential
  // decay as the Y/Z pull so they're drawn toward the mesh without
  // overshooting past its center.
  float xBase = position.x + dirX * extraX;
  float xFinal = aMode < 0.0 ? xBase * pull : xBase;

  vec3 displaced = vec3(
    xFinal,
    position.y * pull + swoopY,
    position.z * pull
  );

  vec4 mvPosition = modelViewMatrix * vec4(displaced, 1.0);
  gl_PointSize = uSize * (1.0 + aSeed) * envelope / -mvPosition.z;
  gl_Position = projectionMatrix * mvPosition;

  vAlpha = envelope;
  vSeed = aSeed;
}
`

const PARTICLE_FRAGMENT_SHADER = `
uniform vec3 uColor;
uniform float uTime;
varying float vAlpha;
varying float vSeed;

void main() {
  vec2 c = gl_PointCoord - vec2(0.5);
  float d = length(c);
  if (d > 0.5) discard;
  float soft = smoothstep(0.5, 0.0, d);
  float twinkle = 0.6 + 0.4 * sin(uTime * 3.0 + vSeed * 50.0);
  gl_FragColor = vec4(uColor, vAlpha * soft * twinkle);
}
`

function sampleSpherePositions(count) {
  const positions = new Float32Array(count * 3)
  for (let i = 0; i < count; i++) {
    // Uniform distribution on a sphere surface (Archimedes method)
    const z = Math.random() * 2 - 1
    const theta = Math.acos(z)
    const phi = Math.random() * Math.PI * 2
    const sinTheta = Math.sin(theta)

    positions[i * 3]     = SPHERE_RADIUS * sinTheta * Math.cos(phi)
    positions[i * 3 + 1] = SPHERE_RADIUS * sinTheta * Math.sin(phi)
    positions[i * 3 + 2] = SPHERE_RADIUS * z
  }
  return positions
}

export default function MorphC({ rightVal, palette, shapeOption, breathCountingEnabledRef, breathCountSourceRef, livePaletteRef, onBreathPaletteCycle, onBreathCountEvent, countWindDownRef = null, countHoldRef = null }) {
  const groupRef = useRef()
  const matRef = useRef()

  // System 1 (sparkle): cyclic pool index + fractional spawn-rate accumulator.
  const spawnCursorRef = useRef(0)
  const spawnAccumulatorRef = useRef(0)

  // System 2 (flow): its own cyclic pool index + accumulator.
  const flowCursorRef = useRef(0)
  const flowAccumulatorRef = useRef(0)

  // Tracks whether lv is currently trending toward exhale (1) or inhale (-1),
  // used only to decide which way newly-spawned flow particles travel.
  // (lv=0 is exhale, lv=1 is inhale -- opposite numeric convention from rv.)
  // lv is derived from the right slider (1 - rightVal): every visual follows
  // the right slider; the left one is reserved for audio later.
  const prevLvRef = useRef(1 - rightVal.current)
  const flowDirRef = useRef(1)

  // Breath-count rings state (see module-level BREATH_* constants above).
  const breathGroupRefs = useMemo(() => (
    Array.from({ length: BREATH_TOTAL }, () => ({ current: null }))
  ), [])
  const breathLockedCountRef = useRef(0)
  // Deadband rise/fall tracker (same pattern as SlowingDownController /
  // App.jsx's stroke counters) -- breathDirRef starts "falling" (-1) so the
  // very first upward movement confirms a fresh rise. breathArmedRef only
  // becomes true again once a confirmed rise-from-a-trough happens, which is
  // what makes each lock require its own distinct Inhale instead of letting
  // a single held-up slider cascade through all 5 rings at once.
  const breathDirRef = useRef(-1)
  const breathExtremeRef = useRef(0)
  const breathArmedRef = useRef(true)
  const heldRiseAtRef = useRef(null)   // an Inhale start seen while held (countHoldRef)
  const breathActiveSetRef = useRef(0)   // set currently counting
  const ghostOnRef = useRef(0)            // ghosts: 0 off -> 1 on (eased)
  const ghostSetRef = useRef({ set: -1, t: 0 })
  const ghostShownRef = useRef(false)   // the set the ghosts are on, and when it took over
  const breathSetFallingRef = useRef(new Array(BREATH_SET_COUNT).fill(false))
  const breathFallStartTimesRef = useRef(new Array(BREATH_TOTAL).fill(null))
  const breathFallSpinRef = useRef(new Array(BREATH_TOTAL).fill(null))
  const breathSpinStartRef = useRef(new Array(BREATH_TOTAL).fill(null))   // set when spin began on appearance (see BREATH_SPIN_FROM_APPEAR_SET)
  const breathTumbleRef = useRef(new Array(BREATH_TOTAL).fill(null))   // cube stack: all-axis spin added once each piece starts falling
  const breathAppearStartRef = useRef(new Array(BREATH_TOTAL).fill(null))   // slider-driven count: when each piece's flash began (APPEAR_FLASH_*)
  const breathAppearFromRef = useRef(Array.from({ length: BREATH_TOTAL }, () => ({ opacity: 0, emissive: 0 })))   // its opacity / emissive when the flash began
  const squashMeshRefs = useMemo(() => Array.from({ length: BREATH_RING_COUNT }, () => ({ current: null })), [])
  const spiralZSpinRef = useRef(0)   // sphere-tetra spiral: one shared Z speed per series
  const spiralTetraRefs = useMemo(() => Array.from({ length: BREATH_RING_COUNT * 2 }, () => ({ current: null })), [])
  const spiralTetraSpinRef = useRef(Array.from({ length: BREATH_RING_COUNT * 2 }, () => null))
  const breathCycleIndexRef = useRef(0)   // 5-breath cycles completed since counting started (picks each cycle's set)
  // Per-object rest transform: rings sit on the axis at BREATH_RING_Z; Count
  // Cubes get a fresh random placement each time their set becomes active.
  const breathBaseRef = useRef(Array.from({ length: BREATH_TOTAL }, (_, i) => ({
    x: 0, y: 0, z: (Math.floor(i / BREATH_RING_COUNT) === BREATH_SPIN_FROM_APPEAR_SET ? SPIN_RING_Z : BREATH_RING_Z)[i % BREATH_RING_COUNT], rx: 0, ry: 0, rz: 0, s: 1,
  })))
  // Set true when a group's fall-away triggers; consumed on the very next
  // confirmed rise (breath 1's inhale of the next cycle), which is when
  // onBreathPaletteCycle actually fires (App.jsx owns the lerp itself, since
  // it now drives the whole app's palette, not just MorphC's own colors).
  const paletteLerpPendingRef = useRef(false)
  const breathCountingWasEnabledRef = useRef(false)
  // Last piece reported to App's onBreathCountEvent ("cycle:index"), so each
  // breath is reported once even if the Inhale reverses before locking.
  const breathEventFiredRef = useRef(null)

  const tetraGeometry = useMemo(() => makeTetraGeometry(), [])
  const silhouetteMaterial = useMemo(() => new THREE.MeshStandardMaterial({
    color: new THREE.Color(palette.secondaryColor),
    emissive: new THREE.Color(palette.secondaryColor),
    emissiveIntensity: SILHOUETTE_RING_EMISSIVE,
    transparent: true,
    opacity: SILHOUETTE_RING_ALPHA,
    depthWrite: false,
    depthTest: false,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [])
  const sphereRowGeometry = useMemo(() => new THREE.SphereGeometry(SPHERE_ROW_RADIUS, 32, 16), [])
  const breathMaterials = useMemo(() => (
    Array.from({ length: BREATH_TOTAL }, (_, i) => new THREE.MeshStandardMaterial({
      color: new THREE.Color(palette.primaryColor),
      emissive: new THREE.Color(palette.primaryColor),
      emissiveIntensity: emissiveMultFor(i),
      roughness: 1,
      metalness: 0,
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    }))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ), [])

  const { material, fresnelUniforms } = useMemo(() => {
    const fresnelUniforms = {
      fresnelPower:     { value: 1.5 },
      fresnelIntensity: { value: 1.0 },
      dissolveProgress: { value: 0 },
      dissolveScale:    { value: 80.0 },
      dissolveEdge:     { value: 0.12 },
      uBreathGlowPos:       { value: Array.from({ length: BREATH_RING_TOTAL }, () => new THREE.Vector3()) },
      uBreathGlowIntensity: { value: new Float32Array(BREATH_RING_TOTAL) },
      uBreathGlowColor:     { value: new THREE.Color(palette.primaryColor) },
      uBreathGlowFalloff:   { value: BREATH_GLOW_FALLOFF },
    }

    const mat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(palette.tertiaryColor),
      emissive: new THREE.Color(palette.primaryColor),
      emissiveIntensity: 2,
      roughness: 1,
      metalness: 0,
      transparent: true,
    })

    mat.customProgramCacheKey = () => `fresnel-morph-c-${palette.primaryColor}`

    mat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, fresnelUniforms)

      // Pass view direction, local (unscaled) position, and world position
      // from vertex to fragment via custom varyings -- local position drives
      // the dissolve grain so dot size stays stable regardless of the mesh's
      // breathing scale; world position drives the breath-ring backlight glow.
      shader.vertexShader = 'varying vec3 vFresnelDir;\nvarying vec3 vDissolvePos;\nvarying vec3 vWorldPos;\n' + shader.vertexShader
      shader.vertexShader = shader.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vFresnelDir = normalize(-mvPosition.xyz);
        vDissolvePos = position;
        vWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;`
      )

      // Inject uniforms + varying declaration, then add Fresnel to emissive
      shader.fragmentShader =
        `uniform float fresnelPower;
uniform float fresnelIntensity;
uniform float dissolveProgress;
uniform float dissolveScale;
uniform float dissolveEdge;
uniform vec3 uBreathGlowPos[${BREATH_RING_TOTAL}];
uniform float uBreathGlowIntensity[${BREATH_RING_TOTAL}];
uniform vec3 uBreathGlowColor;
uniform float uBreathGlowFalloff;
varying vec3 vFresnelDir;
varying vec3 vDissolvePos;
varying vec3 vWorldPos;

float dissolveHash(vec3 p) {
  p = fract(p * vec3(443.897, 441.423, 437.195));
  p += dot(p, p.yzx + 19.19);
  return fract((p.x + p.y) * p.z);
}
\n` + shader.fragmentShader

      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          // Base kept above 0 and power 0 skipped: pow(0, 0) is NaN on some GPUs
        // (exp2(0 * log2 0)), and one NaN pixel blooms into a screen flash.
        float fBase = clamp(1.0 - dot(normalize(vNormal), vFresnelDir), 1e-4, 1.0);
        float fr = fresnelPower > 0.0 ? pow(fBase, fresnelPower) : 1.0;
          totalEmissiveRadiance *= (1.0 - fr * fresnelIntensity);
        }
        {
          // Breath-count rings "backlight" the Morph: faked as point-light-like
          // additions to emissive based on distance, independent of actual
          // transparent-object draw order/depth, so they read as glowing
          // through the surface rather than being hidden behind it.
          for (int i = 0; i < ${BREATH_RING_TOTAL}; i++) {
            float bd = length(vWorldPos - uBreathGlowPos[i]);
            float bGlow = uBreathGlowIntensity[i] * exp(-bd * uBreathGlowFalloff);
            totalEmissiveRadiance += uBreathGlowColor * bGlow;
          }
        }`
      )

      // Dissolve: each lattice point owns a small soft circle (never a square
      // -- that's the only shape ever drawn). A fragment unions the circles
      // from its cell's nearby lattice neighbors (a cheap metaball blend), so
      // when neighbors are all intact their overlapping circles merge into a
      // seamless smooth surface with no cell-boundary edges; as cells dissolve
      // in noise order, the union shrinks down to isolated shrinking/fading
      // dots before disappearing entirely. Pure corner neighbors are skipped
      // to keep the loop cheap without leaving gaps (the remaining face/edge
      // neighbors already give full overlap at the chosen radius).
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <opaque_fragment>',
        `#include <opaque_fragment>
        {
          vec3 dScaled = vDissolvePos * dissolveScale;
          vec3 dBaseCell = floor(dScaled);
          float dCoverage = 0.0;
          for (int ix = -1; ix <= 1; ix++) {
            for (int iy = -1; iy <= 1; iy++) {
              for (int iz = -1; iz <= 1; iz++) {
                if (abs(ix) + abs(iy) + abs(iz) > 2) continue;
                vec3 dNeighbor = dBaseCell + vec3(float(ix), float(iy), float(iz));
                float dNoise = dissolveHash(dNeighbor);
                float dProgress = smoothstep(dissolveProgress - dissolveEdge, dissolveProgress + dissolveEdge, dNoise);
                float dDist = length(dScaled - (dNeighbor + 0.5));
                float dFalloff = 1.0 - smoothstep(0.8, 1.3, dDist);
                dCoverage = max(dCoverage, dFalloff * dProgress);
              }
            }
          }
          gl_FragColor.a *= dCoverage;
        }`
      )
    }

    return { material: mat, fresnelUniforms }
  }, [palette.tertiaryColor, palette.primaryColor])

  const sparkleAttrs = useMemo(() => {
    const positions = sampleSpherePositions(PARTICLE_COUNT)
    const seeds = new Float32Array(PARTICLE_COUNT)
    const spawnTimes = new Float32Array(PARTICLE_COUNT)
    const lifetimes = new Float32Array(PARTICLE_COUNT)

    for (let i = 0; i < PARTICLE_COUNT; i++) {
      seeds[i] = Math.random()
      spawnTimes[i] = SPAWN_SENTINEL
      lifetimes[i] = 1
    }

    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1))
    const spawnTimeAttr = new THREE.BufferAttribute(spawnTimes, 1).setUsage(THREE.DynamicDrawUsage)
    const lifetimeAttr = new THREE.BufferAttribute(lifetimes, 1).setUsage(THREE.DynamicDrawUsage)
    geometry.setAttribute('aSpawnTime', spawnTimeAttr)
    geometry.setAttribute('aLifetime', lifetimeAttr)

    return { geometry, spawnTimeAttr, lifetimeAttr }
  }, [])

  const flowAttrs = useMemo(() => {
    // Unscaled anchor points on the unit sphere -- used only at spawn time to
    // compute where the mesh surface actually is (after applying the current
    // breathing scale). Never touched again after a particle spawns.
    const basePositions = sampleSpherePositions(PARTICLE_COUNT_2)
    const positions = basePositions.slice()
    const seeds = new Float32Array(PARTICLE_COUNT_2)
    const spawnTimes = new Float32Array(PARTICLE_COUNT_2)
    const lifetimes = new Float32Array(PARTICLE_COUNT_2)
    const speeds = new Float32Array(PARTICLE_COUNT_2)
    const modes = new Float32Array(PARTICLE_COUNT_2)
    const startOffsets = new Float32Array(PARTICLE_COUNT_2)
    const swoopSpeeds = new Float32Array(PARTICLE_COUNT_2)

    for (let i = 0; i < PARTICLE_COUNT_2; i++) {
      seeds[i] = Math.random()
      spawnTimes[i] = SPAWN_SENTINEL
      lifetimes[i] = 1
      // Lerp down to 0 so some particles get ~no X velocity and just drift
      // toward the center line instead of spreading outward.
      speeds[i] = THREE.MathUtils.lerp(0, 0.65, Math.random())
      modes[i] = 1
      startOffsets[i] = 0
      swoopSpeeds[i] = 0
    }

    const geometry = new THREE.BufferGeometry()
    const positionAttr = new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage)
    geometry.setAttribute('position', positionAttr)
    geometry.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1))
    geometry.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1))
    const spawnTimeAttr = new THREE.BufferAttribute(spawnTimes, 1).setUsage(THREE.DynamicDrawUsage)
    const lifetimeAttr = new THREE.BufferAttribute(lifetimes, 1).setUsage(THREE.DynamicDrawUsage)
    const modeAttr = new THREE.BufferAttribute(modes, 1).setUsage(THREE.DynamicDrawUsage)
    const startOffsetAttr = new THREE.BufferAttribute(startOffsets, 1).setUsage(THREE.DynamicDrawUsage)
    const swoopSpeedAttr = new THREE.BufferAttribute(swoopSpeeds, 1).setUsage(THREE.DynamicDrawUsage)
    geometry.setAttribute('aSpawnTime', spawnTimeAttr)
    geometry.setAttribute('aLifetime', lifetimeAttr)
    geometry.setAttribute('aMode', modeAttr)
    geometry.setAttribute('aStartOffset', startOffsetAttr)
    geometry.setAttribute('aSwoopSpeed', swoopSpeedAttr)

    return { geometry, positionAttr, spawnTimeAttr, lifetimeAttr, modeAttr, startOffsetAttr, swoopSpeedAttr, basePositions }
  }, [])

  const sparkleMaterial = useMemo(() => {
    return new THREE.ShaderMaterial({
      uniforms: {
        uSize:  { value: 120 },
        uColor: { value: new THREE.Color(palette.primaryColor) },
        uTime:  { value: 0 },
      },
      vertexShader: SPARKLE_VERTEX_SHADER,
      fragmentShader: PARTICLE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    })
  }, [palette.primaryColor])

  const flowMaterial = useMemo(() => {
    return new THREE.ShaderMaterial({
      uniforms: {
        uSize:   { value: 120 },
        uColor:  { value: new THREE.Color(palette.primaryColor) },
        uTime:   { value: 0 },
        uSpread: { value: SPREAD_2 },
        uPullRate: { value: 1.2 },
      },
      vertexShader: FLOW_VERTEX_SHADER,
      fragmentShader: PARTICLE_FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
    })
  }, [palette.primaryColor])

  useFrame((state, delta) => {
    if (!groupRef.current) return
    // Ease slider input in/out (default convention -- see CLAUDE.md) so
    // every value derived below moves smoothly rather than tracking the
    // thumb's raw position 1:1.
    // Right slider only (see prevLvRef): lv = the eased right slider,
    // inverted to the old left-slider convention (0 exhale -> 1 inhale).
    const lv = THREE.MathUtils.smoothstep(1 - rightVal.current, 0, 1)
    const rv = THREE.MathUtils.smoothstep(rightVal.current, 0, 1)

    const isD = shapeOption === 'd'
    const xScale = THREE.MathUtils.lerp(isD ? OPTION_D_EXHALE_X_SCALE : 4, isD ? OPTION_D_INHALE_X_SCALE : 2.25, lv)
    const zScale = THREE.MathUtils.lerp(isD ? OPTION_D_EXHALE_Z_SCALE : 0.2, isD ? OPTION_D_INHALE_Z_SCALE : 1.5, lv)
    const yScale = THREE.MathUtils.lerp(isD ? OPTION_D_INHALE_Y_SCALE : 3.5, isD ? OPTION_D_EXHALE_Y_SCALE : 0.4, rv)
    groupRef.current.scale.set(xScale, yScale, zScale)

    material.emissiveIntensity = THREE.MathUtils.lerp(1.5, 0, rv)
    material.roughness = THREE.MathUtils.lerp(0.3, 1, rv)
    fresnelUniforms.fresnelPower.value = THREE.MathUtils.lerp(0.0, 0.2, lv)

    // Mesh dissolves into grain across the entire slider travel -- solid and
    // smooth at full inhale (rv=0), fully gone at full exhale (rv=1) -- instead
    // of fading alpha uniformly. The dissolve uniform controls how much of the
    // surface has "burned away" into dots; material.opacity is a separate
    // overall alpha multiplied on top, ramping 0.75 (inhale) -> 0 (exhale).
    const fadeProgress = rv
    material.opacity = THREE.MathUtils.lerp(0.75, 0, rv)
    // Push the mapped range past the noise's [0,1) span by a safety margin so
    // every cell is fully solid at fadeProgress=0 (no holes at rest) and fully
    // gone at fadeProgress=1, instead of some cells already being mid-fade.
    const dissolveMargin = fresnelUniforms.dissolveEdge.value * 2
    fresnelUniforms.dissolveProgress.value = THREE.MathUtils.lerp(-dissolveMargin, 1 + dissolveMargin, fadeProgress)

    // Spawn rate holds steady through 75% of the way to exhale, then ramps to 0.
    const spawnRampProgress = THREE.MathUtils.smoothstep(rv, 0.75, 1.0)
    const spawnRate = THREE.MathUtils.lerp(MAX_SPAWN_RATE, 0, spawnRampProgress)

    // System 2 is fully controlled by lv (the right slider, inverted), and ramps down to 0 at
    // BOTH ends: full rate only in the middle (lv 0.25 -> 0.5), ramping to 0
    // toward exhale (matches system 1's timing when both sliders move together)
    // and ramping to 0 toward inhale on the other side.
    const flowExhaleRamp = THREE.MathUtils.smoothstep(1 - lv, 0.75, 1.0)
    const flowInhaleRamp = THREE.MathUtils.smoothstep(lv, 0.5, 0.75)
    const flowRampProgress = Math.max(flowExhaleRamp, flowInhaleRamp)
    const flowSpawnRate = THREE.MathUtils.lerp(MAX_SPAWN_RATE, 0, flowRampProgress)

    const now = state.clock.elapsedTime

    // Track whether lv is currently trending toward exhale or inhale, for
    // newly-spawned flow particles -- held over when the slider is still.
    const dLv = lv - prevLvRef.current
    prevLvRef.current = lv
    if (Math.abs(dLv) > DIRECTION_DEADBAND) {
      flowDirRef.current = dLv < 0 ? 1 : -1
    }

    // System 1: static surface sparkle, no velocity.
    spawnAccumulatorRef.current += spawnRate * delta
    let toSpawn = Math.floor(spawnAccumulatorRef.current)
    if (toSpawn > 0) {
      spawnAccumulatorRef.current -= toSpawn
      toSpawn = Math.min(toSpawn, MAX_SPAWN_PER_FRAME)

      const { spawnTimeAttr, lifetimeAttr } = sparkleAttrs
      for (let k = 0; k < toSpawn; k++) {
        const idx = spawnCursorRef.current % PARTICLE_COUNT
        spawnCursorRef.current += 1
        spawnTimeAttr.array[idx] = now
        lifetimeAttr.array[idx] = 1 + Math.random()
      }
      spawnTimeAttr.needsUpdate = true
      lifetimeAttr.needsUpdate = true
    }
    sparkleMaterial.uniforms.uTime.value = now

    // System 2: blown-away (toward exhale) / sucked-in (toward inhale), XZ-only velocity.
    // Driven entirely by the left slider.
    flowAccumulatorRef.current += flowSpawnRate * delta
    let toSpawnFlow = Math.floor(flowAccumulatorRef.current)
    if (toSpawnFlow > 0) {
      flowAccumulatorRef.current -= toSpawnFlow
      toSpawnFlow = Math.min(toSpawnFlow, MAX_SPAWN_PER_FRAME)

      const { positionAttr, spawnTimeAttr, lifetimeAttr, modeAttr, startOffsetAttr, swoopSpeedAttr, basePositions } = flowAttrs
      const goingOut = flowDirRef.current > 0
      for (let k = 0; k < toSpawnFlow; k++) {
        const idx = flowCursorRef.current % PARTICLE_COUNT_2
        flowCursorRef.current += 1
        // Spawn exactly on the mesh surface as it currently appears, by
        // applying this frame's breathing scale to the base anchor. After
        // this, the particle's position is driven only by the shader's own
        // XZ velocity -- it never reads the scale again.
        positionAttr.array[idx * 3]     = basePositions[idx * 3] * xScale
        positionAttr.array[idx * 3 + 1] = basePositions[idx * 3 + 1] * yScale
        positionAttr.array[idx * 3 + 2] = basePositions[idx * 3 + 2] * zScale
        spawnTimeAttr.array[idx] = now
        lifetimeAttr.array[idx] = 1 + Math.random()
        modeAttr.array[idx] = goingOut ? 1 : -1
        startOffsetAttr.array[idx] = goingOut ? 0 : SPREAD_2 * (0.4 + Math.random() * 0.6)
        // Only particles spawned while moving toward inhale (sucked in) get
        // a swoop; blown-away particles get none. Sign is randomized so some
        // particles rise and others dip as they're drawn into the growing mesh.
        swoopSpeedAttr.array[idx] = goingOut ? 0 : (0.15 + Math.random() * 0.4) * (Math.random() < 0.5 ? -1 : 1)
      }
      positionAttr.needsUpdate = true
      spawnTimeAttr.needsUpdate = true
      lifetimeAttr.needsUpdate = true
      modeAttr.needsUpdate = true
      startOffsetAttr.needsUpdate = true
      swoopSpeedAttr.needsUpdate = true
    }
    flowMaterial.uniforms.uTime.value = now

    // Breath-count rings (see module-level BREATH_* constants). Two sets of 5
    // take turns: when the counting set's fall-away triggers, counting moves
    // straight to the other set, so a breath taken while the previous cycle's
    // rings are still falling is counted (and visible) immediately.
    const countingEnabled = !!(breathCountingEnabledRef && breathCountingEnabledRef.current)
    // Winding down (Levels' Sync after its last cycle): the falling set plays
    // out, but no next set shows (no ghosts, no new pieces). Counting stays
    // on so nothing is cut off.
    const windDown = !!(countWindDownRef && countWindDownRef.current)
    // Held: no new pieces either, but the ghosts still show.
    const hold = !!(countHoldRef && countHoldRef.current)
    // Count source: the left slider, or (Box Breathing / Slowing Down) a paced
    // 0 (exhale) -> 1 (inhale) progress ref chosen by App.jsx.
    const countSource = breathCountSourceRef && breathCountSourceRef.current
    const raw = countSource ? countSource.current : 1 - rightVal.current   // right slider, 0 exhale -> 1 inhale
    const userDriven = !countSource
    // Timed fade-in progress (0..1) of a slider-driven piece; 1 for paced pieces.
    // A slider-driven piece's flash (see APPEAR_FLASH_*): from its starting
    // values up to the peak, then eased down to its activated look. Paced
    // pieces (no flash) are simply at their activated look.
    const appearValue = (i, from, peak, rest) => {
      const start = breathAppearStartRef.current[i]
      if (start === null) return rest
      const t = now - start
      if (t < APPEAR_FLASH_UP_S) return THREE.MathUtils.lerp(from, peak, THREE.MathUtils.smoothstep(t / APPEAR_FLASH_UP_S, 0, 1))
      if (t < APPEAR_FLASH_UP_S + APPEAR_FLASH_HOLD_S) return peak
      return THREE.MathUtils.lerp(peak, rest, THREE.MathUtils.smoothstep((t - APPEAR_FLASH_UP_S - APPEAR_FLASH_HOLD_S) / APPEAR_FLASH_DOWN_S, 0, 1))
    }
    const appearOpacity = (i) => appearValue(i, breathAppearFromRef.current[i].opacity, 1, maxAlphaFor(i))
    const appearEmissive = (i) => appearValue(i, breathAppearFromRef.current[i].emissive, emissiveMultFor(i) * APPEAR_FLASH_EMISSIVE, emissiveMultFor(i))
    const resetBreathSet = (set) => {
      breathSetFallingRef.current[set] = false
      for (let i = set * BREATH_RING_COUNT; i < (set + 1) * BREATH_RING_COUNT; i++) {
        breathFallStartTimesRef.current[i] = null
        breathFallSpinRef.current[i] = null
        breathSpinStartRef.current[i] = null
        breathTumbleRef.current[i] = null
        breathAppearStartRef.current[i] = null
        const group = breathGroupRefs[i].current
        const b = breathBaseRef.current[i]
        if (group) {
          group.position.set(b.x, b.y, b.z)
          group.rotation.set(b.rx, b.ry, b.rz)
          group.scale.set(b.sx ?? b.s, b.sy ?? b.s, b.sz ?? b.s)
        }
        breathMaterials[i].opacity = 0
        breathMaterials[i].emissiveIntensity = emissiveMultFor(i)
      }
    }
    // New random Count Cube layout, applied as their rest transforms.
    const activateBreathSet = (set) => {
      const morphHalf = shapeOption === 'd'
        ? [OPTION_D_INHALE_X_SCALE, OPTION_D_INHALE_Y_SCALE, OPTION_D_INHALE_Z_SCALE].map(v => v * SPHERE_RADIUS)
        : [2.25, 3.5, 1.5].map(v => v * SPHERE_RADIUS)
      if (set === SPHERE_ROW_SET) {
        SPHERE_ROW_Z.forEach((z, k) => {
          breathBaseRef.current[set * BREATH_RING_COUNT + k] = { x: 0, y: 0, z, rx: 0, ry: 0, rz: Math.random() * Math.PI * 2, s: 1 }
        })
      }
      if (set === SQUASH_RING_SET) {
        const depths = SQUASH_RING_Z.slice()
        for (let i = depths.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1))
          ;[depths[i], depths[j]] = [depths[j], depths[i]]
        }
        depths.forEach((z, k) => {
          breathBaseRef.current[set * BREATH_RING_COUNT + k] = { x: 0, y: 0, z, rx: 0, ry: 0, rz: Math.random() * Math.PI * 2, s: 1 }
        })
      }
      if (set === SPIRAL_SET) {
        const angle0 = Math.random() * Math.PI * 2
        spiralZSpinRef.current = randSpin(STACK_SPIN_SPEED)
        SPHERE_ROW_Z.forEach((z, k) => {
          breathBaseRef.current[set * BREATH_RING_COUNT + k] = { x: 0, y: 0, z, rx: 0, ry: 0, rz: angle0, s: 1 }
        })
        spiralTetraSpinRef.current = spiralTetraSpinRef.current.map(() => ({
          start: [Math.random() * Math.PI * 2, Math.random() * Math.PI * 2, Math.random() * Math.PI * 2],
          spin: makeBreathSpin(),
        }))
      }
      if (set === CUBE_STACK_SET) {
        layoutStack(morphHalf).forEach((b, k) => { breathBaseRef.current[set * BREATH_RING_COUNT + k] = b })
      }
      if (isSculptureSet(set)) {
        const shape = set === TETRA_SET ? SCULPTURE_SHAPES.tetra : SCULPTURE_SHAPES.cube
        const placed = placeCountCubes(state.camera, shapeOption === 'd' ? 0 : 0.25, morphHalf, shape)
        placed.forEach((c, k) => {
          const { disk, ...b } = c
          breathBaseRef.current[set * BREATH_RING_COUNT + k] = b
        })
      }
      resetBreathSet(set)
      breathActiveSetRef.current = set
    }
    if (countingEnabled !== breathCountingWasEnabledRef.current) {
      // Counting just started (per-mode start point, see App.jsx) or stopped
      // (mode restart): clear to a clean cycle so counting begins at breath 1.
      breathCycleIndexRef.current = 0
      breathLockedCountRef.current = 0
      breathDirRef.current = -1
      breathExtremeRef.current = raw
      breathArmedRef.current = true
      paletteLerpPendingRef.current = false
      breathEventFiredRef.current = null
      for (let s = 0; s < BREATH_SET_COUNT; s++) resetBreathSet(s)
      activateBreathSet(setForCycle(0))
    }
    breathCountingWasEnabledRef.current = countingEnabled

    // Rings spinning since they appeared keep one continuous rotation,
    // including while waiting for and during their fall.
    for (let i = 0; i < BREATH_TOTAL; i++) {
      const spinStart = breathSpinStartRef.current[i]
      const group = breathGroupRefs[i].current
      if (spinStart === null || !group) continue
      const spin = breathFallSpinRef.current[i]
      const b = breathBaseRef.current[i]
      const fallStart = breathFallStartTimesRef.current[i]
      const tumble = breathTumbleRef.current[i]
      if (tumble && fallStart !== null && now >= fallStart) {
        // Keep the Y turn it had reached, then tumble on all axes from there.
        const ts = spinTime(fallStart - spinStart), tf = now - fallStart
        group.rotation.set(b.rx + spin.rx * ts + tumble.rx * tf, b.ry + spin.ry * ts + tumble.ry * tf, b.rz + spin.rz * ts + tumble.rz * tf)
      } else {
        const ts = spinTime(now - spinStart)
        group.rotation.set(b.rx + spin.rx * ts, b.ry + spin.ry * ts, b.rz + spin.rz * ts)
      }
    }

    // Squash rings: Y scale follows the current Z angle.
    for (let k = 0; k < BREATH_RING_COUNT; k++) {
      const group = breathGroupRefs[SQUASH_RING_SET * BREATH_RING_COUNT + k].current
      const mesh = squashMeshRefs[k].current
      if (!group || !mesh) continue
      const f = (1 + SQUASH_RING_MIN_Y) / 2 + ((1 - SQUASH_RING_MIN_Y) / 2) * Math.cos(2 * group.rotation.z)
      mesh.scale.y = BREATH_RING_SCALE[1] * f
    }

    // Sphere-tetra spiral: each child tetrahedron tumbles on its own local
    // axes from the moment its piece appears.
    for (let k = 0; k < BREATH_RING_COUNT; k++) {
      const i = SPIRAL_SET * BREATH_RING_COUNT + k
      const spinStart = breathSpinStartRef.current[i]
      const t = spinStart === null ? 0 : spinTime(now - spinStart)
      for (let side = 0; side < 2; side++) {
        const mesh = spiralTetraRefs[k * 2 + side].current
        const cs = spiralTetraSpinRef.current[k * 2 + side]
        if (!mesh || !cs) continue
        mesh.rotation.set(cs.start[0] + cs.spin.rx * t, cs.start[1] + cs.spin.ry * t, cs.start[2] + cs.spin.rz * t)
      }
    }

    // Falling sets animate independently of counting.
    for (let s = 0; s < BREATH_SET_COUNT; s++) {
      if (!breathSetFallingRef.current[s]) continue
      let allDone = true
      for (let i = s * BREATH_RING_COUNT; i < (s + 1) * BREATH_RING_COUNT; i++) {
        const start = breathFallStartTimesRef.current[i]
        if (start === null || now < start) { allDone = false; continue }
        const t = now - start
        const group = breathGroupRefs[i].current
        const spin = breathFallSpinRef.current[i]
        if (group) {
          const b = breathBaseRef.current[i]
          group.position.set(b.x, b.y - BREATH_FALL_Y_SPEED * t, b.z)
          if (breathSpinStartRef.current[i] === null) group.rotation.set(b.rx + spin.rx * t, b.ry + spin.ry * t, b.rz + spin.rz * t)
        }
        const fadeT = THREE.MathUtils.clamp((t - BREATH_FALL_HOLD_S) / BREATH_FALL_FADE_S, 0, 1)
        breathMaterials[i].opacity = appearOpacity(i) * (1 - fadeT)
        const emissiveT = THREE.MathUtils.clamp(t / BREATH_EMISSIVE_FALL_RAMP_S, 0, 1)
        breathMaterials[i].emissiveIntensity = THREE.MathUtils.lerp(emissiveMultFor(i), BREATH_EMISSIVE_FALL_TARGET, emissiveT)
        if (fadeT < 1) allDone = false
      }
      if (allDone) resetBreathSet(s)
    }

    if (countingEnabled) {
      const base = breathActiveSetRef.current * BREATH_RING_COUNT
      const maxAlpha = maxAlphaFor(base)
      let risingStarted = false

      // Deadband rise/fall tracker: only a confirmed reversal from a real
      // trough back to rising re-arms the next ring, so holding the
      // slider up (or wobbling near the threshold) can't lock more than
      // one ring per distinct Inhale.
      if (breathDirRef.current >= 0) {
        if (raw > breathExtremeRef.current) {
          breathExtremeRef.current = raw
        } else if (breathExtremeRef.current - raw > BREATH_REVERSAL_DEADBAND) {
          breathDirRef.current = -1
          breathExtremeRef.current = raw
        }
      } else {
        if (raw < breathExtremeRef.current) {
          breathExtremeRef.current = raw
        } else if (raw - breathExtremeRef.current > BREATH_REVERSAL_DEADBAND) {
          breathDirRef.current = 1
          breathExtremeRef.current = raw
          breathArmedRef.current = true
          risingStarted = true
          if (paletteLerpPendingRef.current) {
            paletteLerpPendingRef.current = false
            if (onBreathPaletteCycle) onBreathPaletteCycle(now)
          }
        }
      }
      // Held (countHoldRef: Levels' Count end until Sync's pace starts): an
      // Inhale that starts while held is remembered, and counted if the hold
      // lifts within HOLD_CATCH_S -- the pace starts on that same Inhale.
      if (risingStarted && hold) heldRiseAtRef.current = now
      else if (!hold && heldRiseAtRef.current !== null) {
        if (breathDirRef.current === 1 && now - heldRiseAtRef.current <= HOLD_CATCH_S) risingStarted = true
        heldRiseAtRef.current = null
      }

      // Already-locked rings keep easing toward full opacity at a capped
      // rate too, in case a very fast Inhale locked one before its own
      // fade-in visually caught up.
      const maxDelta = BREATH_FADE_RATE * delta
      for (let i = 0; i < breathLockedCountRef.current; i++) {
        const cur = breathMaterials[base + i].opacity
        if (breathAppearStartRef.current[base + i] !== null) {
          breathMaterials[base + i].opacity = appearOpacity(base + i)
          breathMaterials[base + i].emissiveIntensity = appearEmissive(base + i)
        } else if (cur < maxAlpha) {
          breathMaterials[base + i].opacity = Math.min(maxAlpha, cur + maxDelta)
        }
      }

      const startAppearSpin = (activeIdx) => {
        const activeSet = breathActiveSetRef.current
        if ((activeSet === BREATH_SPIN_FROM_APPEAR_SET || isSolidSet(activeSet)) && breathSpinStartRef.current[activeIdx] === null) {
          breathFallSpinRef.current[activeIdx] = activeSet === CUBE_STACK_SET ? makeStackSpin()
            : activeSet === SPHERE_ROW_SET ? makeZSpin()
            : activeSet === SQUASH_RING_SET ? makeSquashSpin()
            : activeSet === SPIRAL_SET ? { rx: 0, ry: 0, rz: spiralZSpinRef.current }
            : makeBreathSpin()
          breathSpinStartRef.current[activeIdx] = now
        }
      }

      if (userDriven) {
        // Slider-driven: the start of each Inhale counts the next piece right
        // away; it fades in on its own timer (loop above), so turning back
        // early never undoes it and fast breaths overlap their fade-ins.
        if (risingStarted && !windDown && !hold && breathLockedCountRef.current < BREATH_RING_COUNT) {
          const activeIdx = base + breathLockedCountRef.current
          breathAppearStartRef.current[activeIdx] = now
          // The flash starts from wherever the piece is (its dim ghost, or 0).
          breathAppearFromRef.current[activeIdx].opacity = breathMaterials[activeIdx].opacity
          breathAppearFromRef.current[activeIdx].emissive = breathMaterials[activeIdx].emissiveIntensity
          startAppearSpin(activeIdx)
          breathEventFiredRef.current = breathCycleIndexRef.current + ':' + breathLockedCountRef.current
          if (onBreathCountEvent) onBreathCountEvent('breath', breathCycleIndexRef.current, breathLockedCountRef.current + 1)
          breathLockedCountRef.current += 1
          breathArmedRef.current = false
        }
      }

      if (breathLockedCountRef.current < BREATH_RING_COUNT) {
        if (breathArmedRef.current && !userDriven && !windDown && !hold) {
          const activeIdx = base + breathLockedCountRef.current
          if (breathMaterials[activeIdx].opacity > 0) startAppearSpin(activeIdx)
          const progress = THREE.MathUtils.clamp((raw - BREATH_FADE_START) / (BREATH_FADE_THRESHOLD - BREATH_FADE_START), 0, 1)
          const eventKey = breathCycleIndexRef.current + ':' + breathLockedCountRef.current
          if (progress > 0 && breathEventFiredRef.current !== eventKey) {
            breathEventFiredRef.current = eventKey
            if (onBreathCountEvent) onBreathCountEvent('breath', breathCycleIndexRef.current, breathLockedCountRef.current + 1)
          }
          // Slew-rate limited toward the slider-driven target instead of
          // snapping straight to it, so a fast Inhale still reads as a
          // smooth fade in from 0 rather than an instant pop -- reversing
          // before locking still fades the ring back out, just at the same
          // capped rate rather than instantly.
          const target = maxAlpha * THREE.MathUtils.smoothstep(progress, 0, 1)
          const cur = breathMaterials[activeIdx].opacity
          breathMaterials[activeIdx].opacity = target > cur
            ? Math.min(target, cur + maxDelta)
            : Math.max(target, cur - maxDelta)
          if (progress >= 1) {
            breathLockedCountRef.current += 1
            breathArmedRef.current = false
          }
        }
      } else if (breathDirRef.current === -1) {
        // All 5 locked, and the tracker above just confirmed the downward
        // reversal that starts breath 5's exhale -- trigger this set's
        // fall-away and hand counting to the other set.
        const set = breathActiveSetRef.current
        breathSetFallingRef.current[set] = true
        const order = [0, 1, 2, 3, 4]
        if (set === CUBE_STACK_SET || set === SPHERE_ROW_SET || set === SPIRAL_SET || set === SQUASH_RING_SET) {
          // Each piece starts an all-axis tumble on top of the turn it had
          // reached (see breathTumbleRef); the cube stack also falls bottom-up.
          order.forEach((k) => { breathTumbleRef.current[base + k] = makeBreathSpin() })
        }
        if (set === CUBE_STACK_SET) {
          order.sort((p, q) => breathBaseRef.current[base + p].y - breathBaseRef.current[base + q].y)
        } else {
          for (let i = order.length - 1; i > 0; i--) {
            const j = Math.floor(Math.random() * (i + 1))
            ;[order[i], order[j]] = [order[j], order[i]]
          }
        }
        order.forEach((ringIdx, orderPos) => {
          breathFallStartTimesRef.current[base + ringIdx] = now + orderPos * BREATH_FALL_STAGGER_S
          if (!breathFallSpinRef.current[base + ringIdx]) breathFallSpinRef.current[base + ringIdx] = makeBreathSpin()
        })

        // Palette lerp doesn't start yet -- queued for the next cycle's
        // breath 1 inhale (see the rise-confirmation branch above).
        paletteLerpPendingRef.current = true
        if (onBreathCountEvent) onBreathCountEvent('cycleDone', breathCycleIndexRef.current)

        // Next cycle counts on the other set; the tracker is already heading
        // down and unarmed, so the next confirmed rise arms its breath 1.
        breathCycleIndexRef.current += 1
        const next = setForCycle(breathCycleIndexRef.current)
        breathSetFallingRef.current[next] = false   // only with very fast breathing: snap it back
        activateBreathSet(next)
        breathLockedCountRef.current = 0
      }
    }

    // Ghosts (see GHOST_*): the pieces still to come, faint, the next one
    // pulsing. Slider-driven counting only.
    {
      const want = countingEnabled && userDriven && !windDown ? 1 : 0
      const step = delta / GHOST_FADE_S
      ghostOnRef.current = Math.min(1, Math.max(0, ghostOnRef.current + THREE.MathUtils.clamp(want - ghostOnRef.current, -step, step)))
      const set = breathActiveSetRef.current
      if (ghostSetRef.current.set !== set) ghostSetRef.current = { set, t: now }
      const g = ghostOnRef.current * THREE.MathUtils.smoothstep((now - ghostSetRef.current.t) / GHOST_FADE_S, 0, 1)
      // (One last pass once g reaches 0 clears them; untouched otherwise.)
      const shown = g > 0 || ghostShownRef.current
      ghostShownRef.current = g > 0
      if (shown && countingEnabled && userDriven && !windDown && !breathSetFallingRef.current[set]) {
        const base = set * BREATH_RING_COUNT
        const locked = breathLockedCountRef.current
        for (let k = locked; k < BREATH_RING_COUNT; k++) {
          const i = base + k
          if (breathAppearStartRef.current[i] !== null) continue
          const pulse = k === locked ? 0.5 - 0.5 * Math.cos((2 * Math.PI * now) / GHOST_PULSE_S) : 0
          breathMaterials[i].opacity = maxAlphaFor(i) * GHOST_ALPHA * (1 + GHOST_PULSE_GAIN * pulse) * g
          breathMaterials[i].emissiveIntensity = emissiveMultFor(i) * GHOST_EMISSIVE
        }
      }
    }

    // Sync from the shared live palette (App.jsx owns the actual lerp, since
    // it now drives the whole app's palette, not just MorphC's own colors) --
    // cheap in-place copies every frame, no branching needed.
    if (livePaletteRef && livePaletteRef.current) {
      const live = livePaletteRef.current
      material.color.copy(live.tertiary)
      material.emissive.copy(live.primary)
      sparkleMaterial.uniforms.uColor.value.copy(live.primary)
      flowMaterial.uniforms.uColor.value.copy(live.primary)
      fresnelUniforms.uBreathGlowColor.value.copy(live.primary)
      breathMaterials.forEach((m) => {
        m.color.copy(live.primary)
        m.emissive.copy(live.primary)
      })
      silhouetteMaterial.color.copy(live.secondary)
      silhouetteMaterial.emissive.copy(live.secondary)
    }

    // Feed each breath ring's current world position/opacity into the
    // Morph's backlight-glow uniforms (see BREATH_GLOW_* constants and the
    // onBeforeCompile injection above).
    {
      const groupOffsetY = shapeOption === 'd' ? 0 : 0.25
      const glowPos = fresnelUniforms.uBreathGlowPos.value
      const glowIntensity = fresnelUniforms.uBreathGlowIntensity.value
      for (let i = 0; i < BREATH_RING_TOTAL; i++) {
        const group = breathGroupRefs[i].current
        const fallY = group ? group.position.y : 0
        glowPos[i].set(0, groupOffsetY + fallY, breathBaseRef.current[i].z)
        // Scale by the ring's own emissive ratio too, so the backlight glow
        // dims in step with its visible emissive during the fall-away.
        const emissiveRatio = breathMaterials[i].emissiveIntensity / emissiveMultFor(i)
        glowIntensity[i] = breathMaterials[i].opacity * BREATH_GLOW_STRENGTH * emissiveRatio
      }
    }
  })

  return (
    <group position={shapeOption === 'd' ? [0, 0, 0] : [0, 0.25, 0]}>
      <group ref={groupRef}>
        <mesh ref={matRef}>
          <sphereGeometry args={[SPHERE_RADIUS, 32, 16]} />
          <primitive object={material} attach="material" />
        </mesh>
        <points geometry={sparkleAttrs.geometry}>
          <primitive object={sparkleMaterial} attach="material" />
        </points>
      </group>
      {/* System 2 sits outside the scaled group so its particles' travel is
          never stretched/squished by the morph's breathing scale animation. */}
      <points geometry={flowAttrs.geometry}>
        <primitive object={flowMaterial} attach="material" />
      </points>
      {/* Silhouette ring: drawn first (lowest renderOrder, no depth test) so
          everything else draws over it. */}
      {shapeOption === 'd' && (
        <mesh renderOrder={-1000} scale={SILHOUETTE_RING_SCALE} material={silhouetteMaterial}>
          <torusGeometry args={[BASE_RADIUS, SILHOUETTE_RING_TUBE, 16, 128]} />
        </mesh>
      )}
      {/* Breath-count rings -- also outside the scaled group so they don't
          inherit the sphere's breathing scale. */}
      {breathGroupRefs.map((ref, i) => (
        // No position prop: a re-render would re-apply it and snap the piece
        // to x = y = 0. The rest spot is set here once, then only in code.
        <group key={i} ref={(obj) => {
          if (obj && ref.current !== obj) {
            const b = breathBaseRef.current[i]
            obj.position.set(b.x ?? 0, b.y ?? 0, b.z ?? 0)
          }
          ref.current = obj
        }}>
          {Math.floor(i / BREATH_RING_COUNT) === CUBE_SET || Math.floor(i / BREATH_RING_COUNT) === CUBE_STACK_SET ? (
            <RoundedBox args={[1, 1, 1]} radius={CUBE_CHAMFER} smoothness={4} material={breathMaterials[i]} />
          ) : Math.floor(i / BREATH_RING_COUNT) === TETRA_SET ? (
            <mesh geometry={tetraGeometry} material={breathMaterials[i]} />
          ) : Math.floor(i / BREATH_RING_COUNT) === SQUASH_RING_SET ? (
            <mesh ref={(obj) => { squashMeshRefs[i % BREATH_RING_COUNT].current = obj }} scale={BREATH_RING_SCALE}>
              <torusGeometry args={[BASE_RADIUS, BREATH_RING_TUBE, 16, 64]} />
              <primitive object={breathMaterials[i]} attach="material" />
            </mesh>
          ) : Math.floor(i / BREATH_RING_COUNT) === SPIRAL_SET ? (
            <>
              <mesh geometry={sphereRowGeometry} material={breathMaterials[i]} />
              {[-1, 1].map((dir, side) => (
                <mesh key={dir} ref={(obj) => { spiralTetraRefs[(i % BREATH_RING_COUNT) * 2 + side].current = obj }}
                  position={[dir * SPHERE_ROW_SPACING, 0, 0]} scale={SPIRAL_TETRA_SCALE}
                  geometry={tetraGeometry} material={breathMaterials[i]} />
              ))}
            </>
          ) : Math.floor(i / BREATH_RING_COUNT) === SPHERE_ROW_SET ? (
            <>
              {[-1, 0, 1].map((k) => (
                <mesh key={k} position={[k * SPHERE_ROW_SPACING, 0, 0]} geometry={sphereRowGeometry} material={breathMaterials[i]} />
              ))}
            </>
          ) : (
            <mesh scale={Math.floor(i / BREATH_RING_COUNT) === BREATH_SPIN_FROM_APPEAR_SET ? SPIN_RING_MESH_SCALE : BREATH_RING_SCALE}>
              <torusGeometry args={[BASE_RADIUS, Math.floor(i / BREATH_RING_COUNT) === BREATH_SPIN_FROM_APPEAR_SET ? SPIN_RING_TUBE : BREATH_RING_TUBE, 16, 64]} />
              <primitive object={breathMaterials[i]} attach="material" />
            </mesh>
          )}
        </group>
      ))}
    </group>
  )
}
