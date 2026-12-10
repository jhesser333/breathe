import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import { useGateBurstB, missFactor, applyMissScale } from './gateReactionsB'
import { createPlaneGateMaterial, ringPulseEmissive, GATE_EMISSIVE } from './planeCloudsG'
import { createCubeMorphMaterial, gateLookT, applyGateLook } from './cubeMaterialB'
import { computePhaseDurations } from './BackgroundRingsD'
import { TEXTS } from './copy'
import { BREATH_CYCLE_PALETTES } from './breathCyclePalettes'
import {
  shipLimits, makeCourse, EXIT_TURN_S, SHIP_SPEED, COURSE_SIZE, COURSE_END_Z, WINGSPAN, THICKNESS,
  PANEL_W, PANEL_H, PANEL_D, DOOR_GAP, FRONT_DOOR_T, FRONT_DOOR_Z, FRONT_DOOR_CLEAR,
  COLUMN_R, GLOW_COLUMN_SCALE, TARGET_SIZE, SPHERE_R, SPHERE_Z, resolveCourse, halfWidthAt, SHIP_EDGE_INSET, SPHERE_COUNT,
} from './spaceshipJ'

// Shape J (Space Ship): the docking bay, columns, front door, cube targets
// and the three destination spheres, plus the pace. The bay never moves; the
// ship flies away, and after docking in a sphere everything out there is
// pulled back to the bay (which reads as the bay moving up to the ship).
// The app paces the inhale; the user's exhale flies the ship.
//
// Phases (shipPaceRef.phase; nothing runs until gatesEnabledRef turns on):
//   'idle'    -- before the pace: the ship waits under the closed floor.
//   'inhale'  -- Inhale bell. The floor doors slide apart, the ship rises,
//                the doors close under it, the front door rises. Over the
//                inhale time the ship floats up to full height, its engines
//                rev (glow, particles, rocking) and the glowing columns
//                rise to cover the plain ones. Blowing is ignored.
//   'ready'   -- Exhale bell: the front door sinks into the floor. The ship
//                waits at full height until the first blow, however long.
//   'flying'  -- the ship flies away at a steady SHIP_SPEED (blow strength
//                doesn't matter), steered by the held finger's x, judging each
//                cube it passes. STOP_GRACE_S without a blow -> 'slowing'.
//                Reaching a sphere's front edge inside it -> 'arriving';
//                outside both, it flies on to COURSE_END_Z and exits.
//   'slowing' -- SLOW_FACTOR speed for SLOW_S; a blow goes back to 'flying'.
//   'arriving'-- the ship eases to a stop at the sphere's center (the ease's
//                starting speed matches its speed). Blowing is ignored.
//   'docking' -- the next inhale (Inhale bell). Over the inhale time the
//                ship, the spheres and the cubes are pulled back to the bay
//                (smoothstep), the chosen sphere grows and fades, the other
//                fades first, the palette and audio lerp to the chosen
//                sphere's world, and a new course fades in. Then 'ready'.
//   'exiting' -- the ship dives down and off the side the finger last steered
//                toward (random near the middle or with no finger), the cubes fade out and the
//                glowing columns sink. Once it's off the screen it pops out,
//                and a new course and the next 'inhale' start.
//
// Screen placement: the layout is worked out on an unshifted copy of the
// camera, then the real camera gets a lens shift (setViewOffset, no zoom)
// that puts the floor's front edge FLOOR_SCREEN_PX above the screen's bottom,
// just above Home/Restart (on the mic: FLOOR_SCREEN_PX_MIC; the ship slider
// and its inhale/exhale labels overlap the bay's bottom).

const DOOR_SLIDE_S = 0.6        // floor doors open/close
const RISE_DELAY_S = 0.3        // the ship starts rising this long after the Inhale bell
const RISE_S = 1.2              // ...and reaches its hover height this long after that
const SHIP_FADE_IN_S = 0.4
const FRONT_DOOR_S = 0.5        // front door sinks/rises
const STOP_GRACE_S = 0.5        // blow-off this long counts as the exhale stopping (rides out brief mic dropouts)
const SLOW_S = 1.5
const SLOW_FACTOR = 0.25
// Exit: forward speed eases from the slow-down speed up to EXIT_FORWARD_SPEED
// while the down and sideways pulls (sideways is in MorphJ) ramp in over
// EXIT_TURN_S, so the ship curves gently off its line rather than snapping.
const EXIT_FORWARD_SPEED = 1.5
const EXIT_DOWN_ACCEL = 2.5     // units/s², at full ramp
const EXIT_FADE_START_S = 1.8   // fades out from here to EXIT_MAX_S (or pops once off the screen)
const EXIT_STEER_DEADZONE = 0.1  // finger steer (-1..1) under this = the middle: random exit side
const EXIT_OFFSCREEN_NDC = 1.15  // pops out once past this far off the screen
const EXIT_MAX_S = 2.8           // ...or after this long
const FLOOR_SCREEN_PX = 80       // floor front edge above the screen's bottom
const FLOOR_SCREEN_PX_MIC = 96   // ...on the mic (the ship slider overlaps the bay's bottom)
const CUBE_FADE_S = 1
const COLUMN_SINK_S = 0.6
// Coaching text (onShipText; App fades each in/out over TEXT_FADE_S):
// each inhale alternates shipInhaleA / shipInhaleB, hidden INHALE_TEXT_S after
// it has faded in; while waiting for a blow, shipBlow shows for
// BLOW_PROMPT_S after fading in, then comes back BLOW_PROMPT_WAIT_S after
// fading out, until the first blow.
const TEXT_FADE_S = 1
const INHALE_TEXT_S = 4
const BLOW_PROMPT_S = 1
const BLOW_PROMPT_WAIT_S = 3
const SLIDER_BLOW_RATE = 0.08   // mic failed (Double Sliders): breath falling this fast (per s) = blowing
const FLYING = { flying: true, slowing: true, exiting: true }
// Docking, as fractions of the inhale time:
const DOCK_GROW_END = 0.7       // chosen sphere grows x1 -> xDOCK_GROW_SCALE by here
const DOCK_GROW_SCALE = 4
const DOCK_FADE_START = 0.4     // ...and fades out from here to the end (the palette lerps over the same window)
const DOCK_OTHER_FADE_END = 0.2 // the other sphere is gone by here
const DOCK_CUBE_FADE_END = 0.4  // the old cubes are gone by here
const DOCK_NEW_COURSE_AT = 0.75 // the new course starts fading in (over CUBE_FADE_S)
// Spheres: inverted normals (BackSide), each in its world's palette.
const SPHERE_EMISSIVE = 0.4
// Arrival: the nearest sphere whose center the ship is within SPHERE_R of
// (sideways) when it reaches the front edge; otherwise a miss.
const ARRIVE_SIDE_SPEED = 3   // the sideways glide onto the sphere's x takes at least |dx| / this
const WORLD_COLORS = BREATH_CYCLE_PALETTES.map((p) => ({ base: new THREE.Color(p.tertiaryColor), glow: new THREE.Color(p.primaryColor) }))

// One cube's state on the current course. skipped = not the cube in its row
// nearest the ship as it passed (the trail it didn't follow): never judged,
// keeps its approach look.
const makeCube = (c) => ({ ...c, judged: false, skipped: false, missElapsed: null })
const makeCourseState = (world) => {
  const c = makeCourse(world)
  return { cubes: c.cubes.map(makeCube), spheres: c.spheres }
}

// Moves value toward target at 1/seconds per second.
const approach = (value, target, seconds, dt) => {
  const step = dt / seconds
  return value < target ? Math.min(target, value + step) : Math.max(target, value - step)
}

export default function SpaceshipBayJ({
  leftVal, gatesEnabledRef, spawnIntervalRef, inhaleSecondsRef, exhaleSecondsRef,
  blowRef, micFailed, shipStateRef, shipPaceRef, planePosRef, palette, livePaletteRef, onShipText,
  currentWorldRef, onSphereAudio, onSpherePalette, blowDetailRef, onFlightStart,
}) {
  const currentWorld = () => (currentWorldRef ? currentWorldRef.current : 0) || 0
  const st = useRef(null)
  if (st.current === null) {
    st.current = {
      phase: 'idle', start: 0, inhaleCount: 0, text: null, lastBlow: -Infinity, z: 0, exitDir: 0, exitVy: 0, exitDrop: 0, seq: 0, doorOpen: 0, frontDoor: 1, columnH: 0,
      courseFade: 0, course: makeCourseState(currentWorld()), prevV: null, fallRate: 0,
      passedFront: false, arrive: null, dock: null, blowS: 0, lastEnd: '-',
    }
  }
  const refs = useRef({ panels: [], columns: [], glows: [], frontDoor: null, cubes: [], spheres: [] })

  const panelGeometry = useMemo(() => new RoundedBoxGeometry(PANEL_W, PANEL_H, PANEL_D, 2, 0.05), [])
  const frontDoorGeometry = useMemo(() => new RoundedBoxGeometry(PANEL_W, 1, FRONT_DOOR_T, 2, 0.04), [])
  const columnGeometry = useMemo(() => new THREE.CylinderGeometry(COLUMN_R, COLUMN_R, 1, 24), [])
  const glowGeometry = useMemo(() => new THREE.CylinderGeometry(COLUMN_R * GLOW_COLUMN_SCALE, COLUMN_R * GLOW_COLUMN_SCALE, 1, 24), [])
  const cubeGeometry = useMemo(() => new RoundedBoxGeometry(TARGET_SIZE, TARGET_SIZE, TARGET_SIZE, 2, 0.08), [])
  const sphereGeometry = useMemo(() => new THREE.SphereGeometry(SPHERE_R, 48, 32), [])
  useEffect(() => () => [panelGeometry, frontDoorGeometry, columnGeometry, glowGeometry, cubeGeometry, sphereGeometry].forEach((g) => g.dispose()),
    [panelGeometry, frontDoorGeometry, columnGeometry, glowGeometry, cubeGeometry, sphereGeometry])

  const mats = useMemo(() => ({
    panel: createPlaneGateMaterial(palette),
    frontDoor: createPlaneGateMaterial(palette),
    column: new THREE.MeshStandardMaterial({ color: palette.tertiaryColor, roughness: 0.5 }),
    glow: new THREE.MeshStandardMaterial({ color: palette.tertiaryColor, emissive: palette.tertiaryColor, emissiveIntensity: 3, roughness: 0.5 }),
    cubes: Array.from({ length: COURSE_SIZE }, () => createCubeMorphMaterial(palette.secondaryColor, palette.primaryColor)),
    // Slots 0..SPHERE_COUNT-1: the current course's spheres; the next SPHERE_COUNT: the docking set.
    spheres: Array.from({ length: SPHERE_COUNT * 2 }, () => new THREE.MeshStandardMaterial({
      side: THREE.BackSide, transparent: true, depthWrite: false, roughness: 0.5, emissiveIntensity: SPHERE_EMISSIVE,
    })),
  }), [palette])
  useEffect(() => () => {
    mats.panel.dispose(); mats.frontDoor.dispose(); mats.column.dispose(); mats.glow.dispose()
    mats.cubes.forEach((c) => c.material.dispose())
    mats.spheres.forEach((m) => m.dispose())
  }, [mats])

  const gateBurst = useGateBurstB(palette.primaryColor)

  // Unshifted copy of the camera for the layout, and the lens shift's cleanup.
  const { camera } = useThree()
  const refCam = useMemo(() => new THREE.PerspectiveCamera(), [])
  const shiftRef = useRef(null)
  useEffect(() => () => { camera.clearViewOffset(); camera.updateProjectionMatrix() }, [camera])
  const _v = useMemo(() => new THREE.Vector3(), [])

  // ?shipdebug in the URL: a readout of the trip (phase, z, x, blow time,
  // how the last trip ended), for checking docking on a phone.
  const debugRef = useRef(null)
  useEffect(() => {
    if (!/[?&]shipdebug/.test(window.location.search)) return undefined
    const el = document.createElement('div')
    Object.assign(el.style, {
      position: 'fixed', top: '200px', left: '8px', zIndex: 1000, pointerEvents: 'none',
      font: '12px monospace', color: '#fff', background: 'rgba(0,0,0,0.6)', padding: '4px 6px', whiteSpace: 'pre',
    })
    document.body.appendChild(el)
    debugRef.current = el
    return () => { el.remove(); debugRef.current = null }
  }, [])

  useFrame((state, delta) => {
    const now = state.clock.elapsedTime
    const dt = Math.min(delta, 0.05)
    const s = st.current
    const live = livePaletteRef && livePaletteRef.current
    const cam = state.camera
    const { width: W, height: H } = state.size
    refCam.fov = cam.fov
    refCam.aspect = W / H
    refCam.near = cam.near
    refCam.far = cam.far
    refCam.position.copy(cam.position)
    refCam.quaternion.copy(cam.quaternion)
    refCam.updateProjectionMatrix()
    refCam.updateMatrixWorld()
    const limits = shipLimits(refCam, state.size)
    // Spheres at the screen edges and the S trails, for this screen's width.
    resolveCourse(s.course, refCam, limits.fullY)
    // Lens shift: drop the scene so the floor's front edge sits FLOOR_SCREEN_PX up.
    _v.set(0, limits.floorTop, PANEL_D / 2).project(refCam)
    const shift = (_v.y + 1) / 2 * H - (micFailed ? FLOOR_SCREEN_PX : FLOOR_SCREEN_PX_MIC)
    if (shiftRef.current === null || Math.abs(shift - shiftRef.current) > 0.5) {
      shiftRef.current = shift
      cam.setViewOffset(W, H, 0, -shift, W, H)
      cam.updateProjectionMatrix()
    }
    const paced = !!gatesEnabledRef.current
    const { inhaleDuration } = computePhaseDurations(spawnIntervalRef, inhaleSecondsRef, exhaleSecondsRef)
    const inhaleDur = Math.max(0.05, inhaleDuration)

    // Blowing: the mic (blowRef), or with the mic failed, the breath value falling.
    const v = THREE.MathUtils.clamp(leftVal.current, 0, 1)
    if (s.prevV !== null && dt > 0) s.fallRate += ((s.prevV - v) / dt - s.fallRate) * (1 - Math.exp(-dt / 0.15))
    s.prevV = v
    // On the mic: the strict detector, the candidate (a blow that lasts, is
    // steady and has the user's shape, with a looser tone limit so the ringing
    // Exhale bell or a swell in the music can't hold it back), or early (the
    // user's stop level and shape held 0.15 s, so a gentle exhale starts the
    // ship at once and keeps it going). Taps, bumps and voices pass none.
    const strict = !!(blowRef && blowRef.current > 0.5)
    const detail = blowDetailRef && blowDetailRef.current
    const blowing = micFailed ? s.fallRate > SLIDER_BLOW_RATE : strict || !!(detail && (detail.candidate || detail.early))
    if (blowing) s.lastBlow = now
    // ?shipdebug: why the mic stopped hearing the blow mid-flight (it only flashes by live).
    if (!blowing && s.wasBlowing && (s.phase === 'flying' || s.phase === 'slowing') && detail) {
      s.lostBlow = `after ${s.blowS.toFixed(1)} s: strict off by ${detail.offWhy || '--'} (rise ${detail.offRise.toFixed(1)}dB), cand blocked by ${detail.why || '--'} (rise ${detail.rise.toFixed(1)}dB)`
    }
    s.wasBlowing = blowing
    if (blowing && (s.phase === 'flying' || s.phase === 'slowing')) s.blowS += dt

    const setPhase = (p) => { s.phase = p; s.start = now }
    const startInhale = () => {
      setPhase('inhale')
      s.seq++
      s.inhaleCount++
      s.z = 0
      s.exitDir = 0
      s.passedFront = false
    }
    // Entered a sphere (seen from above, the ship's center inside its circle,
    // from the front or a little from the side, as the curved side paths
    // arrive) -> glide to its center and park. Past the spheres' centers
    // without entering one: a miss.
    const checkArrival = (speed) => {
      const sp = s.course.spheres[0]
      if (s.passedFront || s.z > sp.z + SPHERE_R) return false
      const px = planePosRef?.current?.x ?? 0
      const dist = (q) => Math.hypot(px - q.x, s.z - q.z)
      let idx = -1
      s.course.spheres.forEach((q, n) => {
        if (dist(q) < SPHERE_R && (idx < 0 || dist(q) < dist(s.course.spheres[idx]))) idx = n
      })
      if (idx < 0) {
        if (s.z <= sp.z) s.passedFront = true
        return false
      }
      const target = s.course.spheres[idx]
      setPhase('arriving')
      const zDur = Math.max(0.1, (2 * (s.z - target.z)) / Math.max(0.1, speed))
      const xDur = Math.max(0.1, Math.abs(target.x - px) / ARRIVE_SIDE_SPEED)
      s.arrive = { idx, x0: px, z0: s.z, zDur, xDur, dur: Math.max(zDur, xDur) }
      return true
    }
    // Docked: the inhale starts, and everything out there is pulled back to the bay.
    const startDock = () => {
      const idx = s.arrive.idx
      const sphere = s.course.spheres[idx]
      setPhase('docking')
      s.lastEnd = 'docked'
      s.inhaleCount++
      s.dock = {
        idx, fromX: sphere.x, fromZ: sphere.z, world: sphere.world, spheres: s.course.spheres,
        fade0: s.courseFade, paletteSent: false, swapped: false, next: makeCourseState(sphere.world),
      }
      s.arrive = null
      onSphereAudio?.(sphere.world, inhaleDur)
    }
    // Exit side: the way the phone is tipped, or random when it's level.
    const startExit = () => {
      setPhase('exiting')
      s.lastEnd = s.passedFront ? 'missed the sphere (off to the side)' : 'short (exhale ended)'
      const steerX = shipStateRef.current.steerX
      s.exitDir = steerX == null || Math.abs(steerX) < EXIT_STEER_DEADZONE ? (Math.random() < 0.5 ? -1 : 1) : Math.sign(steerX)
      s.exitVy = 0
      s.exitVz = SHIP_SPEED * SLOW_FACTOR
      s.exitDrop = 0
    }

    if (s.phase === 'idle' && paced) startInhale()
    const elapsed = now - s.start
    const riseEnd = RISE_DELAY_S + RISE_S
    switch (s.phase) {
      case 'inhale':
        if (elapsed >= inhaleDur) setPhase('ready')
        break
      case 'ready':
        if (blowing) { setPhase('flying'); s.blowS = 0; onFlightStart?.() }
        break
      case 'flying':
        s.z -= SHIP_SPEED * dt
        if (checkArrival(SHIP_SPEED)) break
        if (now - s.lastBlow > STOP_GRACE_S) setPhase('slowing')
        if (s.z <= COURSE_END_Z) startExit()
        break
      case 'slowing':
        s.z -= SHIP_SPEED * SLOW_FACTOR * dt
        if (checkArrival(SHIP_SPEED * SLOW_FACTOR)) break
        if (blowing) setPhase('flying')
        else if (elapsed >= SLOW_S || s.z <= COURSE_END_Z) startExit()
        break
      case 'arriving': {
        const a = s.arrive
        const u = THREE.MathUtils.clamp(elapsed / a.zDur, 0, 1)
        const target = s.course.spheres[a.idx]
        s.z = a.z0 + (target.z - a.z0) * (1 - (1 - u) * (1 - u))   // ease-out from the flying speed
        if (elapsed >= a.dur) startDock()
        break
      }
      case 'docking': {
        const d = s.dock
        const t = elapsed / inhaleDur
        s.z = d.fromZ * (1 - THREE.MathUtils.smoothstep(t, 0, 1))
        if (!d.paletteSent && t >= DOCK_FADE_START) {
          d.paletteSent = true
          onSpherePalette?.(d.world, (1 - DOCK_FADE_START) * inhaleDur, now)
        }
        if (!d.swapped && t >= DOCK_NEW_COURSE_AT) {
          d.swapped = true
          s.course = d.next
          s.courseFade = 0
          s.passedFront = false
        }
        if (t >= 1) {
          s.z = 0
          s.dock = null
          setPhase('ready')
        }
        break
      }
      case 'exiting': {
        const turn = THREE.MathUtils.smoothstep(elapsed / EXIT_TURN_S, 0, 1)
        s.exitVz = THREE.MathUtils.lerp(SHIP_SPEED * SLOW_FACTOR, EXIT_FORWARD_SPEED, THREE.MathUtils.smoothstep(elapsed / 1, 0, 1))
        s.z -= s.exitVz * dt
        s.exitVy += EXIT_DOWN_ACCEL * turn * dt
        s.exitDrop += s.exitVy * dt
        const pos = planePosRef?.current
        let off = elapsed >= EXIT_MAX_S
        if (pos && !off) {
          _v.set(pos.x, pos.y, pos.z ?? s.z).project(cam)
          off = Math.abs(_v.x) > EXIT_OFFSCREEN_NDC || _v.y < -EXIT_OFFSCREEN_NDC
        }
        if (off) {
          s.course = makeCourseState(currentWorld())
          s.courseFade = 0
          startInhale()
        }
        break
      }
      default:
    }
    const pe = now - s.start   // elapsed in the (possibly new) phase

    // The ship.
    const belowY = limits.floorTop - PANEL_H - THICKNESS
    const ship = shipStateRef.current
    ship.seq = s.seq
    ship.z = s.z
    ship.steer = !!FLYING[s.phase]
    ship.exitDir = s.phase === 'exiting' ? s.exitDir : 0
    ship.exitT = s.phase === 'exiting' ? pe : 0
    ship.exitVy = s.phase === 'exiting' ? s.exitVy : 0
    ship.exitVz = s.phase === 'exiting' ? s.exitVz : 0
    // Docking: everything out there shares this pull back toward the bay.
    const dockK = s.dock ? THREE.MathUtils.smoothstep(pe / inhaleDur, 0, 1) : 0
    const offX = s.dock ? -s.dock.fromX * dockK : 0
    const offZ = s.dock ? -s.dock.fromZ * dockK : 0
    if (s.phase === 'arriving') {
      const a = s.arrive
      ship.xOverride = THREE.MathUtils.lerp(a.x0, s.course.spheres[a.idx].x, THREE.MathUtils.smoothstep(pe / a.xDur, 0, 1))
    } else if (s.phase === 'docking') {
      ship.xOverride = s.dock.fromX + offX
    } else ship.xOverride = null
    // Steering reach: the screen edge at the ship's depth (MorphJ), its center
    // SHIP_EDGE_INSET inside, so full steer clips it a little.
    const sideRangeAt = (y) => Math.max(0.3, halfWidthAt(refCam, y, s.z) - SHIP_EDGE_INSET)
    if (s.phase === 'idle') {
      Object.assign(ship, { y: belowY, alpha: 0, rev: 0, rock: 0, emit: 0 })
    } else if (s.phase === 'inhale') {
      const rev = THREE.MathUtils.clamp(pe / inhaleDur, 0, 1)
      const y = pe < riseEnd
        ? THREE.MathUtils.lerp(belowY, limits.hoverY, THREE.MathUtils.smoothstep((pe - RISE_DELAY_S) / RISE_S, 0, 1))
        : THREE.MathUtils.lerp(limits.hoverY, limits.fullY, THREE.MathUtils.smoothstep((pe - riseEnd) / Math.max(0.05, inhaleDur - riseEnd), 0, 1))
      Object.assign(ship, { y, alpha: THREE.MathUtils.smoothstep((pe - RISE_DELAY_S) / SHIP_FADE_IN_S, 0, 1), rev, rock: rev, emit: rev })
    } else if (s.phase === 'ready') {
      Object.assign(ship, { y: limits.fullY, alpha: 1, rev: 1, rock: 1, emit: 1 })
    } else if (s.phase === 'arriving') {
      Object.assign(ship, { y: limits.fullY, alpha: 1, rev: 1, rock: 0, emit: 0.4 })
    } else if (s.phase === 'docking') {
      Object.assign(ship, { y: limits.fullY, alpha: 1, rev: 1, rock: dockK, emit: 0.4 })
    } else {
      const drop = s.phase === 'exiting' ? s.exitDrop : 0
      const alpha = s.phase === 'exiting' ? 1 - THREE.MathUtils.smoothstep((pe - EXIT_FADE_START_S) / (EXIT_MAX_S - EXIT_FADE_START_S), 0, 1) : 1
      Object.assign(ship, { y: limits.fullY - drop, alpha, rev: 1, rock: 0, emit: s.phase === 'flying' ? 1 : 0.4 })
    }

    ship.sideRange = sideRangeAt(ship.y)

    // Floor doors: apart while the ship rises, closed under it after.
    // Docking: open as the pull starts, slide closed under the ship as it arrives.
    const doorsOpen = (s.phase === 'inhale' && pe < riseEnd) || (s.phase === 'docking' && pe < inhaleDur - DOOR_SLIDE_S)
    s.doorOpen = approach(s.doorOpen, doorsOpen ? 1 : 0, DOOR_SLIDE_S, dt)
    const slide = THREE.MathUtils.smoothstep(s.doorOpen, 0, 1) * PANEL_W
    refs.current.panels.forEach((p, n) => {
      if (!p) return
      const side = n === 0 ? -1 : 1
      p.position.set(side * (PANEL_W / 2 + DOOR_GAP / 2 + slide), limits.floorTop - PANEL_H / 2, 0)
    })

    // Columns: plain ones floor -> top; the glowing ones grow up from the floor
    // over the inhale, reaching the top at the Exhale bell.
    const colH = limits.columnTop - limits.floorTop
    if (s.phase === 'inhale') s.columnH = THREE.MathUtils.clamp(pe / inhaleDur, 0, 1)
    else if (s.phase === 'docking') {
      // Sink, then grow back over the rest of the inhale.
      const sink = Math.min(COLUMN_SINK_S, inhaleDur / 3)
      s.columnH = pe < sink ? approach(s.columnH, 0, sink, dt) : THREE.MathUtils.clamp((pe - sink) / (inhaleDur - sink), 0, 1)
    } else if (s.phase === 'idle') s.columnH = 0
    else if (s.phase === 'exiting') s.columnH = approach(s.columnH, 0, COLUMN_SINK_S, dt)
    else s.columnH = 1
    for (let n = 0; n < 2; n++) {
      const x = (n === 0 ? -1 : 1) * limits.columnX
      const c = refs.current.columns[n]
      if (c) { c.scale.y = colH; c.position.set(x, limits.floorTop + colH / 2, 0) }
      const g = refs.current.glows[n]
      if (g) {
        const h = colH * s.columnH
        g.visible = h > 0.001
        g.scale.y = Math.max(h, 0.001)
        g.position.set(x, limits.floorTop + h / 2, 0)
      }
    }

    // Front door: up through the inhale, sinks at the Exhale bell.
    const doorUp = s.phase === 'idle' || s.phase === 'inhale'
    s.frontDoor = approach(s.frontDoor, doorUp ? 1 : 0, FRONT_DOOR_S, dt)
    const fd = refs.current.frontDoor
    if (fd) {
      const h = (limits.fullY + THICKNESS / 2 + FRONT_DOOR_CLEAR - limits.floorTop) * THREE.MathUtils.smoothstep(s.frontDoor, 0, 1)
      fd.visible = h > 0.001
      fd.scale.y = Math.max(h, 0.001)
      fd.position.set(0, limits.floorTop + h / 2, FRONT_DOOR_Z)
    }

    // Floor panels: no emissive, like the balloon's barriers; the front door
    // keeps the balloon door's GATE_EMISSIVE glow.
    for (const [mat, color, glow] of [[mats.panel, 'text', 0], [mats.frontDoor, 'primary', GATE_EMISSIVE]]) {
      mat.emissiveIntensity = glow
      if (live) { mat.color.copy(live[color]); mat.emissive.copy(live.secondary) }
    }
    if (live) { mats.column.color.copy(live.tertiary); mats.glow.color.copy(live.tertiary); mats.glow.emissive.copy(live.tertiary) }

    // Cube targets: fade out with the ship, fade in with a new course. While
    // docking (until the new course swaps in) the old ones ride the pull and fade.
    s.courseFade = s.phase === 'exiting'
      ? Math.min(s.courseFade, 1 - THREE.MathUtils.smoothstep(pe / CUBE_FADE_S, 0, 1))
      : approach(s.courseFade, 1, CUBE_FADE_S, dt)
    const pulling = !!s.dock && !s.dock.swapped
    const courseFade = pulling
      ? THREE.MathUtils.smoothstep(s.dock.fade0, 0, 1) * (1 - THREE.MathUtils.smoothstep(pe / (DOCK_CUBE_FADE_END * inhaleDur), 0, 1))
      : THREE.MathUtils.smoothstep(s.courseFade, 0, 1)
    const cubeOffX = pulling ? offX : 0
    const cubeOffZ = pulling ? offZ : 0
    const px = planePosRef?.current?.x ?? 0
    const judging = FLYING[s.phase] || s.phase === 'arriving'
    // Passing a row: only its cube nearest the ship is judged (the line it's
    // following); the others are skipped, as are hidden branch cubes.
    if (judging) {
      const nearest = new Map()
      for (const cube of s.course.cubes) {
        if (cube.judged || cube.skipped || cube.hidden || s.z > cube.z) continue
        const best = nearest.get(cube.row)
        if (!best || Math.abs(px - cube.x) < Math.abs(px - best.x)) nearest.set(cube.row, cube)
      }
      for (const cube of s.course.cubes) {
        if (!cube.judged && !cube.skipped && s.z <= cube.z && (cube.hidden || nearest.get(cube.row) !== cube)) cube.skipped = true
      }
    }
    s.course.cubes.forEach((cube, n) => {
      const mesh = refs.current.cubes[n]
      if (!mesh) return
      if (!cube.judged && !cube.skipped && judging && s.z <= cube.z) {
        cube.judged = true
        if (Math.abs(px - cube.x) < WINGSPAN / 2 + TARGET_SIZE / 2) {
          gateBurst.burstFrom(() => {
            const p = [Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5]
            p[Math.floor(Math.random() * 3)] = Math.random() < 0.5 ? -0.5 : 0.5
            return [cube.x + p[0] * TARGET_SIZE, limits.fullY + p[1] * TARGET_SIZE, cube.z + p[2] * TARGET_SIZE]
          }, TARGET_SIZE / 2, now, 1, cube.x)
        } else cube.missElapsed = 0
      }
      if (cube.missElapsed != null) cube.missElapsed += dt
      const missF = missFactor(cube.missElapsed)
      const rel = cube.judged ? 0 : cube.skipped ? -10 : Math.min(cube.z - s.z, -1e-4)   // < 0 = still ahead of the ship
      applyGateLook(mats.cubes[n], gateLookT(rel), courseFade, ringPulseEmissive(rel) * (1 - missF), live)
      mats.cubes[n].material.opacity = courseFade   // opaque, not the look's 50% approach
      applyMissScale(mesh, missF)
      mesh.position.set(cube.x + cubeOffX, limits.fullY, cube.z + cubeOffZ)
      mesh.rotation.y = cube.rotY
      mesh.visible = courseFade > 0.001 && !cube.hidden
    })
    gateBurst.tick(now, livePaletteRef)

    // Spheres. Slots 0..SPHERE_COUNT-1: the current course's set at rest
    // (hidden while that same set is being pulled in). The next SPHERE_COUNT:
    // the docking set.
    const placeSphere = (slot, sphere, x, z, scale, opacity) => {
      const mesh = refs.current.spheres[slot]
      if (!mesh) return
      const mat = mats.spheres[slot]
      const c = WORLD_COLORS[sphere ? sphere.world % WORLD_COLORS.length : 0]
      mat.color.copy(c.base)
      mat.emissive.copy(c.glow)
      mat.opacity = opacity
      mesh.visible = !!sphere && opacity > 0.001
      mesh.position.set(x, limits.fullY, z)
      mesh.scale.setScalar(scale)
    }
    for (let n = 0; n < SPHERE_COUNT; n++) {
      const sp = s.course.spheres[n]
      if (!sp) { placeSphere(n, null, 0, 0, 1, 0); continue }
      placeSphere(n, sp, sp.x, sp.z, 1, pulling ? 0 : courseFade)
    }
    for (let n = 0; n < SPHERE_COUNT; n++) {
      const d = s.dock
      const sp = d ? d.spheres[n] : null
      if (!sp) { placeSphere(SPHERE_COUNT + n, null, 0, 0, 1, 0); continue }
      const t = pe / inhaleDur
      const fade0 = THREE.MathUtils.smoothstep(d.fade0, 0, 1)
      const chosen = n === d.idx
      const scale = chosen ? 1 + (DOCK_GROW_SCALE - 1) * THREE.MathUtils.smoothstep(t / DOCK_GROW_END, 0, 1) : 1
      const opacity = fade0 * (chosen
        ? 1 - THREE.MathUtils.smoothstep((t - DOCK_FADE_START) / (1 - DOCK_FADE_START), 0, 1)
        : 1 - THREE.MathUtils.smoothstep(t / DOCK_OTHER_FADE_END, 0, 1))
      placeSphere(SPHERE_COUNT + n, sp, sp.x + offX, sp.z + offZ, scale, opacity)
    }

    // Coaching text.
    let text = null
    if ((s.phase === 'inhale' || s.phase === 'docking') && pe < TEXT_FADE_S + INHALE_TEXT_S) {
      // Rotates: fill your lungs (1st), five seconds (2nd), slide to choose (3rd), ...
      text = [TEXTS.shipChoose, TEXTS.shipInhaleA, TEXTS.shipInhaleB][s.inhaleCount % 3]
    } else if (s.phase === 'ready') {
      const cycle = TEXT_FADE_S + BLOW_PROMPT_S + TEXT_FADE_S + BLOW_PROMPT_WAIT_S
      if (pe % cycle < TEXT_FADE_S + BLOW_PROMPT_S) text = TEXTS.shipBlow
    }
    if (text !== s.text) { s.text = text; onShipText?.(text) }

    const pace = shipPaceRef.current
    pace.paced = paced
    pace.phase = s.phase
    pace.inhaleDur = inhaleDur
    if (debugRef.current) {
      const px = planePosRef?.current?.x ?? 0
      const inside = s.course.spheres.some((q) => Math.abs(px - q.x) < SPHERE_R)   // lined up (from the front)
      debugRef.current.textContent = [
        `ship ${s.phase}`,
        `z ${s.z.toFixed(1)} (spheres at ${(SPHERE_Z + SPHERE_R).toFixed(1)})`,
        `x ${px.toFixed(2)} ${inside ? 'lined up' : 'off to the side'}`,
        `blow ${s.blowS.toFixed(1)} s  ${blowing ? 'BLOWING' : 'quiet'}`,
        `slider ${detail && detail.listening ? 'held' : 'not held'}  steer ${ship.steerX == null ? '--' : ship.steerX.toFixed(2)}  strict ${strict ? 'on' : 'off'}  cand ${detail && detail.candidate ? 'on' : 'off'}  early ${detail && detail.early ? 'on' : 'off'}  tone ${detail ? detail.tone.toFixed(2) : '--'}  why ${detail && detail.why ? detail.why : '--'}`,
        `last trip: ${s.lastEnd}`,
        `blow lost: ${s.lostBlow || '--'}`,
      ].join('\n')
    }
  })

  return (
    <>
      {gateBurst.points}
      {[0, 1].map((n) => (
        <mesh key={`p${n}`} ref={(el) => { refs.current.panels[n] = el }} geometry={panelGeometry} material={mats.panel} />
      ))}
      {[0, 1].map((n) => (
        <mesh key={`c${n}`} ref={(el) => { refs.current.columns[n] = el }} geometry={columnGeometry} material={mats.column} />
      ))}
      {[0, 1].map((n) => (
        <mesh key={`g${n}`} ref={(el) => { refs.current.glows[n] = el }} geometry={glowGeometry} material={mats.glow} visible={false} />
      ))}
      <mesh ref={(el) => { refs.current.frontDoor = el }} geometry={frontDoorGeometry} material={mats.frontDoor} />
      {Array.from({ length: COURSE_SIZE }, (_, n) => (
        <mesh key={`t${n}`} ref={(el) => { refs.current.cubes[n] = el }} geometry={cubeGeometry} material={mats.cubes[n].material} />
      ))}
      {mats.spheres.map((m, n) => (
        <mesh key={`s${n}`} ref={(el) => { refs.current.spheres[n] = el }} geometry={sphereGeometry} material={m} visible={false} />
      ))}
    </>
  )
}
