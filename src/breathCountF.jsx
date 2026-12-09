import { useMemo, useRef } from 'react'
import { RoundedBox } from '@react-three/drei'
import * as THREE from 'three'
import { makeTetraGeometry } from './breathCountB'

// Shape F (Hot Air Balloon) only: 5-breath count pieces hanging below the
// basket. Same counting engine as the cube's (breathCountB.jsx: deadband
// breath tracker, palette change, count events, material), with its own 7
// sets fitted to the envelope's Inhale ellipsoid (so they'd fit inside it),
// shown the Morphing Sphere's way (MorphC): faint ghosts of the pieces to
// come, a flash as each is counted; after the 5th, the set parts sideways
// (2 pieces one way, 3 the other) so the descending balloon passes between.
//
// Layouts are in world units, relative to the count group's center. MorphF
// moves that group (scale 1, not parented to the balloon) to hang below the
// basket and passes its y to update(), so parting pieces stay where they are
// in the world while the balloon moves.

export const COUNT = 5
const FIT_MARGIN = 0.02                  // fraction of the envelope kept clear
const GROW_START = 0.25
const LOCK_AT = 0.98
const REVERSAL_DEADBAND = 0.08
// In the basket's color (the live primary), normal blending.
const MAX_ALPHA = 0.7
const EMISSIVE = 1.0
// Appear (MorphC's flash): from its ghost up to opacity 1 over UP, held for
// HOLD, then eased down to its max alpha over DOWN; the glow rises from the
// ghost's to EMISSIVE over UP.
const APPEAR_FLASH_UP_S = 0.4
const APPEAR_FLASH_HOLD_S = 0.5
const APPEAR_FLASH_DOWN_S = 1.2
const SPIN_EASE_IN_S = 0.5               // a counted piece's spin eases up from still
// Ghosts (slider-driven counting): the active set's pieces still to come,
// faint, the next one pulsing; they fade in as the set activates and as
// counting starts / stops. Hidden while winding down (shown while held).
const GHOST_ALPHA = 0.12                 // x the piece's max alpha
const GHOST_EMISSIVE = 0.25              // x EMISSIVE
const GHOST_PULSE_GAIN = 1.2             // the next piece rises to GHOST_ALPHA x (1 + this)
const GHOST_PULSE_S = 2.4
const GHOST_FADE_S = 1.5
// Parting (in place of MorphC's fall): after breath 5's Exhale starts, the
// pieces move off one by one (FALL_STAGGER_S apart), sideways in world X, 2
// to one side and 3 to the other (random which), staying at their world
// height so the descending balloon passes between them. Each eases up to
// PART_X_SPEED over PART_EASE_S, tumbling, at its alpha for FALL_HOLD_S, then
// fades over FALL_FADE_S.
const FALL_STAGGER_S = 0.1
const FALL_HOLD_S = 2
const FALL_FADE_S = 1
const PART_X_SPEED = 5
const PART_EASE_S = 0.3
const TUMBLE_SPEED = [0.125, 0.3125]                 // rad/s per axis (MorphC's BREATH_SPIN_SPEED)

// Sets take turns, one per 5-breath group, in this order.
const NEST_SPHERE_SET = 0   // nested spheres (envelope-shaped)
const TOWER_SET = 1         // tilted cube tower
const NEST_CUBE_SET = 2     // nested rounded cubes
const TETRA_RANDOM_SET = 3  // tetrahedrons, random spawn
const RING_SET = 4          // nested thick circular rings
const NEST_TETRA_SET = 5    // nested tetrahedrons
const CUBE_RANDOM_SET = 6   // rounded cubes, random spawn
const SET_COUNT = 7
// Rotation order (set ids stay fixed): one set per 5-breath group.
const SET_ORDER = [TETRA_RANDOM_SET, TOWER_SET, NEST_CUBE_SET, NEST_SPHERE_SET, RING_SET, NEST_TETRA_SET, CUBE_RANDOM_SET]
const setForCycle = (c) => SET_ORDER[c % SET_COUNT]
// Held count (App's countHoldRef / countWindDownRef): an Inhale that starts
// while held is still counted if the hold lifts within this long (Levels'
// Sync pace starts on that same Inhale, seen by App's own tracker).
const HOLD_CATCH_S = 0.5

// Nested sets: all centered, #1 is 25% of #5, appearing smallest -> largest.
const NEST_STEPS = [0.25, 0.4375, 0.625, 0.8125, 1]
const NEST_SPHERE_FIT = 0.98              // #5 sphere: the envelope's Inhale shape x this
const NEST_CUBE_CHAMFER = 0.15            // RoundedBox radius on the unit cube
const RING_TUBE = 0.1                     // ring tube / ring radius (2x+ the cube's rings)
// Random-spawn sets: sizes per piece; each piece's bounding sphere stays
// inside the envelope, so it can tumble freely without clipping the balloon.
const TETRA_RANDOM_R = [0.6, 1.2]         // circumradius
const CUBE_RANDOM_EDGE = [0.8, 1.6]
const RANDOM_CHAMFER = 0.1
const RANDOM_TRIES = 200

// Cube tower: the cube's stack rules (tilted 30 deg, random Y angle, Y spin).
const STACK_GAP = 0.05
const STACK_FIT_MARGIN = 0.97
const STACK_TILT = -Math.PI / 6
const STACK_FIT_ANGLES = 36
const STACK_CHAMFER = 0.1
const SPIN_SPEED = [0.3125, 0.625]
const CUBE_CORNERS = Array.from({ length: 8 }, (_, k) => [k & 1 ? 0.5 : -0.5, k & 2 ? 0.5 : -0.5, k & 4 ? 0.5 : -0.5])

const randSpin = (range) => (Math.random() < 0.5 ? -1 : 1) * THREE.MathUtils.randFloat(...range)
const smooth = (t) => { t = THREE.MathUtils.clamp(t, 0, 1); return t * t * (3 - 2 * t) }
const bisect = (ok, hi) => {
  let lo = 0
  for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if (ok(mid)) lo = mid; else hi = mid }
  return lo
}
const shuffle = (a) => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[a[i], a[j]] = [a[j], a[i]]
  }
  return a
}

// Points spread over a unit sphere (Fibonacci).
const SPHERE_SAMPLES = Array.from({ length: 64 }, (_, i) => {
  const y = 1 - (2 * (i + 0.5)) / 64
  const r = Math.sqrt(1 - y * y)
  const th = i * Math.PI * (3 - Math.sqrt(5))
  return [r * Math.cos(th), y, r * Math.sin(th)]
})

// Fit helpers and fixed sizes for an envelope with Inhale half-extents E.
function makeFit(E) {
  const lim = (1 - FIT_MARGIN) ** 2
  const inside = (x, y, z) => (x / E[0]) ** 2 + (y / E[1]) ** 2 + (z / E[2]) ** 2 <= lim
  const sphereFits = (x, y, z, r) => SPHERE_SAMPLES.every(([sx, sy, sz]) => inside(x + sx * r, y + sy * r, z + sz * r))
  const maxE = Math.max(...E)

  // Largest sphere at the center: nested tetrahedrons' #5 circumradius.
  const centerRadius = bisect((r) => sphereFits(0, 0, 0, r), maxE)

  // Nested cubes: box proportional to E with the unit cube's corner rounding
  // (scaled with it); #5 = the largest that fits, from sampled corner points.
  const roundedPts = []
  for (const [cx, cy, cz] of CUBE_CORNERS) {
    const inner = 0.5 - NEST_CUBE_CHAMFER
    for (const [sx, sy, sz] of SPHERE_SAMPLES) {
      roundedPts.push([Math.sign(cx) * inner + sx * NEST_CUBE_CHAMFER, Math.sign(cy) * inner + sy * NEST_CUBE_CHAMFER, Math.sign(cz) * inner + sz * NEST_CUBE_CHAMFER])
    }
  }
  const nestCubeK = bisect((k) => roundedPts.every(([x, y, z]) => inside(x * 2 * k * E[0], y * 2 * k * E[1], z * 2 * k * E[2])), 1)
  const nestCubeSize = E.map((v) => 2 * nestCubeK * v)

  // Rings: largest circle (radius R, tube RING_TUBE x R) whose whole tube
  // stays inside at every Y angle, so the Y spin never clips.
  const ringPts = []
  for (let a = 0; a < 24; a++) {
    const phi = (a / 24) * Math.PI * 2
    for (let b = 0; b < 12; b++) {
      const psi = (b / 12) * Math.PI * 2
      const rr = 1 + RING_TUBE * Math.cos(psi)
      ringPts.push([rr * Math.cos(phi), rr * Math.sin(phi), RING_TUBE * Math.sin(psi)])
    }
  }
  const ringFits = (R) => {
    for (let n = 0; n < 12; n++) {
      const th = (n / 12) * Math.PI, c = Math.cos(th), s = Math.sin(th)
      for (const [x, y, z] of ringPts) {
        if (!inside(R * (c * x + s * z), R * y, R * (-s * x + c * z))) return false
      }
    }
    return true
  }
  const ringRadius = bisect(ringFits, maxE)

  // Cube tower (the cube's layoutStack, fitted to the ellipsoid).
  const ct = Math.cos(STACK_TILT), st = Math.sin(STACK_TILT)
  const spacingFor = (e) => (e + STACK_GAP) / ct
  const pieceFits = (w, e, yc) => {
    for (let n = 0; n < STACK_FIT_ANGLES; n++) {
      const th = (n / STACK_FIT_ANGLES) * Math.PI * 2, cy = Math.cos(th), sy = Math.sin(th)
      for (const [vx, vy, vz] of CUBE_CORNERS) {
        // scale, turn about Y, then tilt about X
        const x0 = vx * w, y0 = vy * e, z0 = vz * w
        const x1 = cy * x0 + sy * z0, z1 = -sy * x0 + cy * z0
        const y2 = ct * y0 - st * z1, z2 = st * y0 + ct * z1
        if (!inside(x1, y2 + yc, z2)) return false
      }
    }
    return true
  }
  const towerEdge = bisect((e) => [-2, -1, 0, 1, 2].every((k) => pieceFits(e, e, k * spacingFor(e))), 2 * maxE) * STACK_FIT_MARGIN
  const towerWidths = [-2, -1, 0, 1, 2].map((k) => (Math.abs(k) <= 1
    ? bisect((w) => pieceFits(w, towerEdge, k * spacingFor(towerEdge)), 2 * maxE) * STACK_FIT_MARGIN
    : towerEdge))

  // Random point where a bounding sphere of radius r fits.
  const randomFit = (r) => {
    for (let t = 0; t < RANDOM_TRIES; t++) {
      const x = THREE.MathUtils.randFloatSpread(2 * E[0]), y = THREE.MathUtils.randFloatSpread(2 * E[1]), z = THREE.MathUtils.randFloatSpread(2 * E[2])
      if (sphereFits(x, y, z, r)) return [x, y, z]
    }
    return [0, 0, 0]
  }

  return { centerRadius, nestCubeSize, ringRadius, towerEdge, towerWidths, spacingFor, randomFit }
}

const centered = (sx, sy, sz, ry = 0) => ({ x: 0, y: 0, z: 0, rx: 0, ry, rz: 0, sx, sy, sz })
const randAngle = () => Math.random() * Math.PI * 2
const randomPiece = (fit, r, size) => {
  const [x, y, z] = fit.randomFit(r)
  return { x, y, z, rx: randAngle(), ry: randAngle(), rz: randAngle(), sx: size, sy: size, sz: size }
}

// Layout for a set; pieces appear in array order.
function layoutSet(set, E, fit) {
  if (set === NEST_SPHERE_SET) return NEST_STEPS.map((k) => centered(E[0] * NEST_SPHERE_FIT * k, E[1] * NEST_SPHERE_FIT * k, E[2] * NEST_SPHERE_FIT * k))
  if (set === TOWER_SET) {
    // Random spawn: slots fill in shuffled order.
    return shuffle([-2, -1, 0, 1, 2].map((k, i) => {
      const w = fit.towerWidths[i]
      return { x: 0, y: k * fit.spacingFor(fit.towerEdge), z: 0, rx: STACK_TILT, ry: randAngle(), rz: 0, sx: w, sy: fit.towerEdge, sz: w }
    }))
  }
  if (set === NEST_CUBE_SET) return NEST_STEPS.map((k) => centered(fit.nestCubeSize[0] * k, fit.nestCubeSize[1] * k, fit.nestCubeSize[2] * k))
  if (set === TETRA_RANDOM_SET) {
    return Array.from({ length: COUNT }, () => {
      const r = THREE.MathUtils.randFloat(...TETRA_RANDOM_R)
      return randomPiece(fit, r, r)
    })
  }
  if (set === RING_SET) return shuffle(NEST_STEPS.slice()).map((k) => centered(fit.ringRadius * k, fit.ringRadius * k, fit.ringRadius * k, randAngle()))
  if (set === NEST_TETRA_SET) {
    return NEST_STEPS.map((k) => {
      const r = fit.centerRadius * k
      return { x: 0, y: 0, z: 0, rx: randAngle(), ry: randAngle(), rz: randAngle(), sx: r, sy: r, sz: r }
    })
  }
  // CUBE_RANDOM_SET
  return Array.from({ length: COUNT }, () => {
    const edge = THREE.MathUtils.randFloat(...CUBE_RANDOM_EDGE)
    return randomPiece(fit, edge * Math.sqrt(3) / 2, edge)
  })
}

// Spin (rad/s per axis) a piece starts when it begins to appear.
function makeSpin(set) {
  if (set === TOWER_SET || set === RING_SET) return [0, randSpin(SPIN_SPEED), 0]
  if (set === TETRA_RANDOM_SET || set === NEST_TETRA_SET || set === CUBE_RANDOM_SET) return [randSpin(SPIN_SPEED), randSpin(SPIN_SPEED), randSpin(SPIN_SPEED)]
  return null
}

const makePieceState = () => ({
  grow: 0, appearStart: null, from: { o: 0, e: 0 },
  spinStart: null, spin: null, angle: [0, 0, 0],
  fallStart: null, fallY0: null, fallOpacity: 0, tumble: null, side: 1,
})
const randTumble = () => [0, 1, 2].map(() => randSpin(TUMBLE_SPEED))

// inhaleHalf: the envelope's world half-extents at full Inhale (the sets fit inside it).
export function useBreathCountF(palette, inhaleHalf) {
  const total = COUNT * SET_COUNT
  const [e0, e1, e2] = inhaleHalf
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const E = useMemo(() => [e0, e1, e2], [e0, e1, e2])
  const fit = useMemo(() => makeFit(E), [E])
  const pieceRefs = useMemo(() => Array.from({ length: total }, () => ({ current: null })), [total])
  const materials = useMemo(() => Array.from({ length: total }, () => new THREE.MeshStandardMaterial({
    color: new THREE.Color(palette.primaryColor),
    emissive: new THREE.Color(palette.primaryColor),
    emissiveIntensity: EMISSIVE,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    // eslint-disable-next-line react-hooks/exhaustive-deps
  })), [total])
  const sphereGeometry = useMemo(() => new THREE.SphereGeometry(1, 32, 16), [])
  const tetraGeometry = useMemo(() => makeTetraGeometry(), [])
  const ringGeometry = useMemo(() => new THREE.TorusGeometry(1, RING_TUBE, 16, 64), [])

  const layoutRef = useRef(Array.from({ length: total }, () => ({ x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, sx: 1, sy: 1, sz: 1 })))
  const pieceStateRef = useRef(Array.from({ length: total }, makePieceState))
  const s = useRef({
    wasEnabled: false, cycle: 0, activeSet: SET_ORDER[0], locked: 0, heldRiseAt: null,
    dir: -1, extreme: 0, armed: true, palettePending: false,
    setAt: 0, ghostOn: 0, lastNow: null,
  })

  const applyLayout = (i) => {
    const p = pieceRefs[i].current
    const b = layoutRef.current[i]
    if (p) { p.position.set(b.x, b.y, b.z); p.scale.set(b.sx, b.sy, b.sz) }
  }
  const resetPiece = (i) => {
    pieceStateRef.current[i] = makePieceState()
    materials[i].opacity = 0
    const p = pieceRefs[i].current
    if (p) p.visible = false
  }
  const resetSet = (set) => {
    for (let i = set * COUNT; i < (set + 1) * COUNT; i++) resetPiece(i)
  }
  const activateSet = (set, now) => {
    const layout = layoutSet(set, E, fit)
    resetSet(set)
    layout.forEach((b, k) => { layoutRef.current[set * COUNT + k] = b; applyLayout(set * COUNT + k) })
    s.current.activeSet = set
    s.current.setAt = now
  }

  // Same signature and counting as breathCountB's update, plus groupY: the
  // count group's current world y (MorphF), so falling pieces leave it behind.
  const update = (now, raw, countingEnabled, onBreathPaletteCycle, livePaletteRef, landscapeIndexRef, onBreathCountEvent, userDriven = false, { windDown = false, hold = false } = {}, groupY = 0) => {
    const st = s.current
    const dt = st.lastNow === null ? 0 : THREE.MathUtils.clamp(now - st.lastNow, 0, 0.1)
    st.lastNow = now
    // windDown (Sync's end) / hold (Count's end until Sync's pace): no new pieces.
    const blocked = windDown || hold
    if (countingEnabled !== st.wasEnabled) {
      st.cycle = 0; st.locked = 0; st.dir = -1; st.extreme = raw; st.armed = raw <= GROW_START; st.palettePending = false; st.heldRiseAt = null
      if (landscapeIndexRef) landscapeIndexRef.current = 0
      for (let set = 0; set < SET_COUNT; set++) resetSet(set)
      activateSet(SET_ORDER[0], now)
    }
    st.wasEnabled = countingEnabled

    if (countingEnabled) {
      const countPiece = () => {
        const i = st.activeSet * COUNT + st.locked
        const ps = pieceStateRef.current[i]
        ps.appearStart = now
        // The flash starts from wherever the piece is (its ghost, or 0).
        ps.from = { o: materials[i].opacity, e: materials[i].emissiveIntensity }
        ps.spinStart = now
        ps.spin = makeSpin(st.activeSet)
        if (onBreathCountEvent) onBreathCountEvent('breath', st.cycle, st.locked + 1)
        st.locked += 1
        st.armed = false
      }
      if (st.dir >= 0) {
        if (raw > st.extreme) st.extreme = raw
        else if (st.extreme - raw > REVERSAL_DEADBAND) { st.dir = -1; st.extreme = raw }
      } else if (raw < st.extreme) {
        st.extreme = raw
      } else if (raw - st.extreme > REVERSAL_DEADBAND) {
        st.dir = 1; st.extreme = raw; st.armed = true
        if (st.palettePending) {
          st.palettePending = false
          if (onBreathPaletteCycle) onBreathPaletteCycle(now)
          if (landscapeIndexRef) landscapeIndexRef.current += 1
        }
        if (userDriven && st.locked < COUNT) {
          // Slider-driven: the start of the Inhale counts the next piece right
          // away (countPiece); held, it's remembered for HOLD_CATCH_S.
          if (blocked) st.heldRiseAt = now
          else countPiece()
        }
      }

      // The hold lifted just after an Inhale started: count that Inhale now.
      if (!blocked && st.heldRiseAt !== null) {
        if (userDriven && st.dir === 1 && now - st.heldRiseAt <= HOLD_CATCH_S && st.locked < COUNT) countPiece()
        st.heldRiseAt = null
      }

      const base = st.activeSet * COUNT
      if (st.locked < COUNT) {
        if (st.armed && !userDriven && !blocked) {
          // Paced source (kept, unused): the piece fades in with the source.
          const i = base + st.locked
          const ps = pieceStateRef.current[i]
          ps.grow = smooth((raw - GROW_START) / (LOCK_AT - GROW_START))
          if (ps.grow > 0 && ps.spinStart === null) {
            ps.spinStart = now
            ps.spin = makeSpin(st.activeSet)
            if (onBreathCountEvent) onBreathCountEvent('breath', st.cycle, st.locked + 1)
          }
          if (raw >= LOCK_AT) { ps.grow = 1; st.locked += 1; st.armed = false }
        }
      } else if (st.dir === -1) {
        // All 5 locked and breath 5's Exhale has begun: they fall.
        const order = [0, 1, 2, 3, 4]
        if (st.activeSet === TOWER_SET) {
          order.sort((p, q) => layoutRef.current[base + q].y - layoutRef.current[base + p].y)   // top-down
        } else if (st.activeSet === NEST_SPHERE_SET || st.activeSet === NEST_CUBE_SET || st.activeSet === NEST_TETRA_SET) {
          order.reverse()   // largest first, so the inner ones go last
        } else {
          shuffle(order)
        }
        order.forEach((k, pos) => { pieceStateRef.current[base + k].fallStart = now + pos * FALL_STAGGER_S })
        // Sides: 2 pieces one way, 3 the other (random pieces, random side).
        const sides = [0, 1, 2, 3, 4]
        shuffle(sides)
        const twoSide = Math.random() < 0.5 ? -1 : 1
        sides.forEach((k, pos) => { pieceStateRef.current[base + k].side = pos < 2 ? twoSide : -twoSide })
        st.palettePending = true
        if (onBreathCountEvent) onBreathCountEvent('cycleDone', st.cycle)
        st.cycle += 1
        st.locked = 0
        activateSet(setForCycle(st.cycle), now)
      }
    }

    // The basket's color (the live primary).
    const maxA = MAX_ALPHA
    if (livePaletteRef && livePaletteRef.current) {
      const c = livePaletteRef.current.primary
      materials.forEach((m) => { m.color.copy(c); m.emissive.copy(c) })
    }

    // Ghosts' overall level: on while slider-driven counting runs (not winding down).
    {
      const want = countingEnabled && userDriven && !windDown ? 1 : 0
      const step = dt / GHOST_FADE_S
      st.ghostOn = THREE.MathUtils.clamp(st.ghostOn + THREE.MathUtils.clamp(want - st.ghostOn, -step, step), 0, 1)
    }
    const ghostSet = smooth((now - st.setAt) / GHOST_FADE_S) * smooth(st.ghostOn)
    const pulse = 1 + GHOST_PULSE_GAIN * 0.5 * (1 - Math.cos(2 * Math.PI * now / GHOST_PULSE_S))

    // Pose every piece: opacity / glow, spin, fall.
    for (let i = 0; i < total; i++) {
      const p = pieceRefs[i].current
      if (!p) continue
      const ps = pieceStateRef.current[i]
      const b = layoutRef.current[i]
      const m = materials[i]
      const set = Math.floor(i / COUNT)
      const k = i - set * COUNT
      let o = 0
      let e = EMISSIVE
      let yOff = 0
      let xOff = 0
      if (ps.appearStart !== null) {
        const t = now - ps.appearStart
        if (t < APPEAR_FLASH_UP_S) o = THREE.MathUtils.lerp(ps.from.o, 1, smooth(t / APPEAR_FLASH_UP_S))
        else if (t < APPEAR_FLASH_UP_S + APPEAR_FLASH_HOLD_S) o = 1
        else o = THREE.MathUtils.lerp(1, maxA, smooth((t - APPEAR_FLASH_UP_S - APPEAR_FLASH_HOLD_S) / APPEAR_FLASH_DOWN_S))
        e = THREE.MathUtils.lerp(ps.from.e, EMISSIVE, smooth(t / APPEAR_FLASH_UP_S))
      } else if (ps.grow > 0) {
        o = maxA * ps.grow
      } else if (set === st.activeSet && countingEnabled && k >= st.locked && ps.fallStart === null) {
        o = maxA * GHOST_ALPHA * ghostSet * (k === st.locked ? pulse : 1)
        e = EMISSIVE * GHOST_EMISSIVE
      }
      if (!countingEnabled && ps.fallStart === null) o = 0
      if (ps.fallStart !== null && now >= ps.fallStart) {
        if (ps.fallY0 === null) { ps.fallY0 = groupY; ps.fallOpacity = o; ps.tumble = randTumble() }
        const ft = now - ps.fallStart
        if (ft >= FALL_HOLD_S + FALL_FADE_S) { resetPiece(i); continue }
        o = ps.fallOpacity * (ft < FALL_HOLD_S ? 1 : 1 - smooth((ft - FALL_HOLD_S) / FALL_FADE_S))
        yOff = ps.fallY0 - groupY   // stays at its world height
        const dist = ft < PART_EASE_S ? PART_X_SPEED * ft * ft / (2 * PART_EASE_S) : PART_X_SPEED * (ft - PART_EASE_S / 2)
        xOff = ps.side * dist
      }
      m.opacity = o
      m.emissiveIntensity = e
      p.visible = o > 0.001
      if (!p.visible) continue
      p.position.set(b.x + xOff, b.y + yOff, b.z)
      // Spin eases up from still; the fall adds a tumble.
      if (ps.spin && ps.spinStart !== null) {
        const f = smooth((now - ps.spinStart) / SPIN_EASE_IN_S)
        for (let a = 0; a < 3; a++) ps.angle[a] += ps.spin[a] * f * dt
      }
      if (ps.tumble) for (let a = 0; a < 3; a++) ps.angle[a] += ps.tumble[a] * dt
      p.rotation.set(b.rx + ps.angle[0], b.ry + ps.angle[1], b.rz + ps.angle[2])
    }
  }

  const elements = Array.from({ length: total }, (_, i) => {
    const set = Math.floor(i / COUNT)
    return (
      <group key={`count-${i}`} ref={(obj) => { pieceRefs[i].current = obj; applyLayout(i) }} visible={false}>
        {set === NEST_SPHERE_SET ? (
          <mesh geometry={sphereGeometry} material={materials[i]} />
        ) : set === TETRA_RANDOM_SET || set === NEST_TETRA_SET ? (
          <mesh geometry={tetraGeometry} material={materials[i]} />
        ) : set === RING_SET ? (
          <mesh geometry={ringGeometry} material={materials[i]} />
        ) : (
          <RoundedBox args={[1, 1, 1]} radius={set === NEST_CUBE_SET ? NEST_CUBE_CHAMFER : set === TOWER_SET ? STACK_CHAMFER : RANDOM_CHAMFER} smoothness={4} material={materials[i]} />
        )}
      </group>
    )
  })

  return { elements, update }
}
