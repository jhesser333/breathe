import { useRef, useMemo } from 'react'
import { useFrame } from '@react-three/fiber'
import { RoundedBox } from '@react-three/drei'
import * as THREE from 'three'
import { useGateBurstB, isSuccess, missFactor, applyMissScale } from './gateReactionsB'
import { createCubeMorphMaterial, gateLookT, applyGateLook } from './cubeMaterialB'
import { GateShapeB, gateKindFor, setGateKind } from './gateShapesB'

const POOL_A = 3
const POOL_B = 3
const SPAWN_Z = -20
const GATE_B_Z = -30
const GATE_B_FADE_Z = -20
const DESPAWN_Z = 6
const FADE_DURATION = 1.0
// Emissive ramps 0 -> 1 from the moment a target appears (z=-20) until just
// before the Morph (EMISSIVE_MID_Z), then pulses 1 -> 2 at z=0. Targets stay
// fully visible until DESPAWN_Z, which is past the bottom of the screen.
const EMISSIVE_START_Z = SPAWN_Z
const EMISSIVE_MID_Z = -0.5
const MAX_EMISSIVE = 2

function smoothstep(t) {
  t = Math.max(0, Math.min(1, t))
  return t * t * (3 - 2 * t)
}

function calcEmissive(z) {
  if (z >= 0) return MAX_EMISSIVE
  if (z >= EMISSIVE_MID_Z)
    return 1 + smoothstep((z - EMISSIVE_MID_Z) / (-EMISSIVE_MID_Z))
  if (z >= EMISSIVE_START_Z)
    return smoothstep((z - EMISSIVE_START_Z) / (EMISSIVE_MID_Z - EMISSIVE_START_Z))
  return 0
}

// Gate cube size (also the shapes' size, gateShapesB); ties clear it.
const CUBE_ARGS = [0.5, 0.5, 0.5]

// Gate A (exhale) — a cube above and below the morph
const GATE_A_TOP_Y = 0.65    // above morph at exhale (center 0.25 + half-extent 0.2 + clearance)
const GATE_A_BOT_Y = -0.15   // below morph at exhale

// Gate B (inhale) — a cube left and right of the morph
const GATE_B_X = 0.9         // morph X half-extent (0.6) + clearance + cube half-width
const GATE_B_Y = 0.25        // centered at morph height

const TIES_PER_SEGMENT = 6   // 1 tie at the segment's leading gate + 5 equally spaced before the next gate
const LERP_SEGMENTS_MAX = 2  // max simultaneous real-gate-to-real-gate intervals (normally 1, with headroom)
// Ties are hidden: the landscape (LandscapeB) now shows the forward motion.
// Their layout still runs, so setting this back to true restores them as-is.
const SHOW_TIES = false
const TIE_ALPHA = 0.15
const TIE_GAP = 0.1          // inset so ties don't overlap the inhale pillars' inner faces
const TIE_HEIGHT_Y = 0.02
const TIE_DEPTH_Z = 0.03
const TIE_RADIUS = 0.005
// Exhale (A) and Inhale (B) gates spawn together every interval, 10 units
// apart (SPAWN_Z to GATE_B_Z) and alternate at a steady 10-unit spacing
// thereafter -- that's the standard real-gate-to-real-gate distance here
// (half of GatesC/D/E's 20, since this option has two gate types per cycle
// instead of one). Ties in the preview/trailing fixed-speed zones use this
// distance divided into TIES_PER_SEGMENT equal steps, scrolling at their
// owning gate's own speed rather than stretching toward a virtual anchor
// (which would cause a jerk whenever a gate spawns/despawns).
const TIE_SPACING = Math.abs(SPAWN_Z - GATE_B_Z) / TIES_PER_SEGMENT

// The exhale bars span the full X width (they only constrain Y), so the
// inhale pillars' inner (facing) edges are the narrower X constraint ties
// must clear -- inset by TIE_GAP so they just touch (not overlap) those edges.
const GATE_INNER_HALF_X = GATE_B_X - CUBE_ARGS[0] / 2
const TIE_WIDTH_X = 2 * (GATE_INNER_HALF_X - TIE_GAP)
const TIE_ARGS = [TIE_WIDTH_X, TIE_HEIGHT_Y, TIE_DEPTH_Z]

// Dynamic second-gate (Inhale Gate B) spawn z. Falls back to ratio 1.5 (the
// fixed GATE_B_Z/SPAWN_Z constant) outside Slowing Down's ramp. The Inhale
// target arrives `inhale` seconds after the Exhale target it spawns with --
// the time the user spends inhaling between them. (GatesA's copy uses
// `exhale` here, which swaps the two phases on an asymmetric pace like 4-6.)
function computeGateBZ(inhaleSecondsRef, exhaleSecondsRef, spawnIntervalRef) {
  const inhale = inhaleSecondsRef?.current
  const exhale = exhaleSecondsRef?.current
  const P = spawnIntervalRef.current
  const ratio = (inhale != null && exhale != null && P > 0) ? 1 + inhale / P : 1.5
  return SPAWN_Z * ratio
}

// missElapsed: null until the target is judged a miss at z=0 (see gateReactionsB).
function makeSlotA() {
  return { z: 0, speed: 0, active: false, fadeElapsed: 0, hasTriggeredNext: false, missElapsed: null, kind: 'cube' }
}
function makeSlotB() {
  return { z: 0, speed: 0, active: false, fadeElapsed: 0, hasTriggeredNext: false, missElapsed: null, kind: 'cube' }
}

function createTieMaterial(color) {
  return new THREE.MeshStandardMaterial({
    color: new THREE.Color(color),
    roughness: 0.5,
    metalness: 0.1,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  })
}

function makeTieRefArray() {
  return Array.from({ length: TIES_PER_SEGMENT }, () => null)
}

export default function GatesB({ gatesEnabledRef, spawnIntervalRef, gateColor, emissiveColor, breathPhaseRef, inhaleSecondsRef, exhaleSecondsRef, rightVal, livePaletteRef, paceProgressRef, startOnInhale = false, landscapeIndexRef = null }) {
  const slotsA = useRef(Array.from({ length: POOL_A }, makeSlotA))
  const groupRefsA = useRef(Array.from({ length: POOL_A }, () => null))
  // Cube Morph material per target cube (Exhale look until the pulse -- see cubeMaterialB).
  const matsTopA = useMemo(() => Array.from({ length: POOL_A }, () => createCubeMorphMaterial(gateColor, emissiveColor)), [gateColor, emissiveColor])
  const matsBotA = useMemo(() => Array.from({ length: POOL_A }, () => createCubeMorphMaterial(gateColor, emissiveColor)), [gateColor, emissiveColor])
  const meshTopRefsA = useRef(Array.from({ length: POOL_A }, () => null))
  const meshBotRefsA = useRef(Array.from({ length: POOL_A }, () => null))

  const slotsB = useRef(Array.from({ length: POOL_B }, makeSlotB))
  const groupRefsB = useRef(Array.from({ length: POOL_B }, () => null))
  // Cube Morph material per target cube (Exhale look until the pulse -- see cubeMaterialB).
  const matsLeftB = useMemo(() => Array.from({ length: POOL_B }, () => createCubeMorphMaterial(gateColor, emissiveColor)), [gateColor, emissiveColor])
  const matsRightB = useMemo(() => Array.from({ length: POOL_B }, () => createCubeMorphMaterial(gateColor, emissiveColor)), [gateColor, emissiveColor])
  const meshLeftRefsB = useRef(Array.from({ length: POOL_B }, () => null))
  const meshRightRefsB = useRef(Array.from({ length: POOL_B }, () => null))

  // Success/miss reactions as each target reaches the Morph.
  const gateBurst = useGateBurstB(emissiveColor)
  const judge = (slot, type, now) => {
    if (rightVal && isSuccess(type, rightVal.current)) gateBurst.burst(type, slot.z, now)
    else slot.missElapsed = 0
    startPaceRamp(type, now)
  }

  // Paced breath progress for the 5-breath count (paceProgressRef, 0 exhale
  // -> 1 inhale): 1 as each Inhale target passes, 0 as each Exhale target
  // passes, ramping between them over the next opposite target's exact
  // arrival time, so it follows Slowing Down's changing pace.
  const paceRampRef = useRef({ from: 0, to: 0, start: 0, dur: 1 })
  const startPaceRamp = (type, now) => {
    const from = type === 'inhale' ? 1 : 0
    const others = (type === 'inhale' ? slotsA : slotsB).current
    let next = null
    others.forEach((o) => { if (o.active && o.z < 0 && (!next || o.z > next.z)) next = o })
    paceRampRef.current = next
      ? { from, to: 1 - from, start: now, dur: Math.max(0.05, -next.z / next.speed) }
      : { from, to: from, start: now, dur: 1 }
  }

  // Preview ties: the 6 ties (including the at-gate tie) ahead of the
  // frontmost real checkpoint (whichever of A/B is currently furthest
  // ahead), toward where the next gate will eventually spawn. Scroll at
  // that checkpoint's own speed, fixed spacing.
  const previewMaterials = useMemo(
    () => Array.from({ length: TIES_PER_SEGMENT }, () => createTieMaterial(emissiveColor)),
    [emissiveColor]
  )
  const previewRefs = useRef(makeTieRefArray())

  // Trailing-filler ties: continue past the backmost real checkpoint at the
  // same fixed spacing/speed, purely for visual continuity toward DESPAWN_Z.
  const trailingMaterials = useMemo(
    () => Array.from({ length: TIES_PER_SEGMENT }, () => createTieMaterial(emissiveColor)),
    [emissiveColor]
  )
  const trailingRefs = useRef(makeTieRefArray())

  // Real-gate-to-real-gate segments: the dynamic "6 evenly spaced between two
  // gates" behavior, applied between every consecutive pair of real gates
  // regardless of whether they're A (exhale) or B (inhale) type.
  const lerpMaterials = useMemo(
    () => Array.from({ length: LERP_SEGMENTS_MAX }, () => Array.from({ length: TIES_PER_SEGMENT }, () => createTieMaterial(emissiveColor))),
    [emissiveColor]
  )
  const lerpRefs = useRef(Array.from({ length: LERP_SEGMENTS_MAX }, makeTieRefArray))

  // Checkpoints track every gate spawn (both A and B) independently of the
  // gate-mesh pools above, in one combined list sorted by z regardless of
  // type, so ties fill evenly between whichever two real gates are adjacent.
  const checkpoints = useRef([])

  const wasEnabled = useRef(false)
  const preSeedRef = useRef({ elapsed: 0, needsInitial: true })

  const kindBaseRef = useRef(null)   // first targets are cubes (gateKindFor)
  useFrame((state, delta) => {
    const now = state.clock.elapsedTime
    const live = livePaletteRef && livePaletteRef.current
    const spawnB = (speed, z) => {
      const gateBZ = z ?? computeGateBZ(inhaleSecondsRef, exhaleSecondsRef, spawnIntervalRef)
      checkpoints.current.push({ z: gateBZ, speed, fadeElapsed: 0 })

      const slot = slotsB.current.find(s => !s.active)
      if (!slot) return
      Object.assign(slot, makeSlotB())
      slot.z = gateBZ
      slot.speed = speed
      slot.active = true
      slot.kind = gateKindFor(landscapeIndexRef, kindBaseRef)   // the shape follows the landscape (gateShapesB)
    }

    const spawnA = () => {
      const speed = Math.abs(SPAWN_Z) / spawnIntervalRef.current
      checkpoints.current.push({ z: SPAWN_Z, speed, fadeElapsed: 0 })

      const slot = slotsA.current.find(s => !s.active)
      if (!slot) return
      Object.assign(slot, makeSlotA())
      slot.z = SPAWN_Z
      slot.speed = speed
      slot.active = true
      slot.kind = gateKindFor(landscapeIndexRef, kindBaseRef)
      spawnB(speed)
    }

    if (!wasEnabled.current) {
      const pre = preSeedRef.current
      if (pre.needsInitial) {
        pre.needsInitial = false
        const speed = Math.abs(SPAWN_Z) / spawnIntervalRef.current
        checkpoints.current.push({ z: SPAWN_Z, speed, fadeElapsed: 0 })
        checkpoints.current.push({ z: computeGateBZ(inhaleSecondsRef, exhaleSecondsRef, spawnIntervalRef), speed, fadeElapsed: 0 })
      } else {
        pre.elapsed += delta
        if (pre.elapsed >= spawnIntervalRef.current) {
          pre.elapsed -= spawnIntervalRef.current
          const speed = Math.abs(SPAWN_Z) / spawnIntervalRef.current
          checkpoints.current.push({ z: SPAWN_Z, speed, fadeElapsed: 0 })
          checkpoints.current.push({ z: computeGateBZ(inhaleSecondsRef, exhaleSecondsRef, spawnIntervalRef), speed, fadeElapsed: 0 })
        }
      }
    }

    if (gatesEnabledRef.current && !wasEnabled.current) {
      wasEnabled.current = true
      checkpoints.current = []
      spawnA()
      if (startOnInhale) {
        // Slowing Down: the paced cycle begins right on an Inhale (the
        // sliders are at the bottom), with an extra Inhale target placed to
        // arrive exactly inhaleSeconds later; the regular Exhale target
        // then arrives at one full interval.
        if (breathPhaseRef) breathPhaseRef.current = 'inhale'
        const P = spawnIntervalRef.current
        const inhale = inhaleSecondsRef?.current ?? P / 2
        spawnB(Math.abs(SPAWN_Z) / P, SPAWN_Z * (inhale / P))
        startPaceRamp('exhale', now)
      }
    }
    if (!gatesEnabledRef.current) wasEnabled.current = false

    slotsA.current.forEach((slot, i) => {
      const group = groupRefsA.current[i]
      if (!group) return
      if (!slot.active) { group.visible = false; return }

      slot.fadeElapsed += delta
      if (slot.missElapsed != null) slot.missElapsed += delta
      const miss = missFactor(slot.missElapsed)
      setGateKind(meshTopRefsA.current[i], slot.kind)
      setGateKind(meshBotRefsA.current[i], slot.kind)
      applyMissScale(meshTopRefsA.current[i], miss)
      applyMissScale(meshBotRefsA.current[i], miss)
      const emissive = calcEmissive(slot.z) * (1 - miss)
      const fadeIn = smoothstep(Math.min(slot.fadeElapsed / FADE_DURATION, 1))
      const lookT = gateLookT(slot.z)
      applyGateLook(matsTopA[i], lookT, fadeIn, emissive, live)
      applyGateLook(matsBotA[i], lookT, fadeIn, emissive, live)

      slot.z += slot.speed * delta

      if (slot.z >= 0 && !slot.hasTriggeredNext) {
        slot.hasTriggeredNext = true
        if (breathPhaseRef) breathPhaseRef.current = 'inhale'   // the phase to breathe next
        judge(slot, 'exhale', now)
        spawnA()
      }

      if (slot.z > DESPAWN_Z) { slot.active = false; group.visible = false; return }

      group.position.z = slot.z
      group.visible = true
    })

    slotsB.current.forEach((slot, i) => {
      const group = groupRefsB.current[i]
      if (!group) return
      if (!slot.active) { group.visible = false; return }

      slot.z += slot.speed * delta

      if (slot.z >= 0 && !slot.hasTriggeredNext) {
        slot.hasTriggeredNext = true
        if (breathPhaseRef) breathPhaseRef.current = 'exhale'   // the phase to breathe next
        judge(slot, 'inhale', now)
      }

      if (slot.z > DESPAWN_Z) { slot.active = false; group.visible = false; return }

      group.position.z = slot.z

      if (slot.z < GATE_B_FADE_Z) { group.visible = false; return }

      slot.fadeElapsed += delta
      if (slot.missElapsed != null) slot.missElapsed += delta
      const miss = missFactor(slot.missElapsed)
      setGateKind(meshLeftRefsB.current[i], slot.kind)
      setGateKind(meshRightRefsB.current[i], slot.kind)
      applyMissScale(meshLeftRefsB.current[i], miss)
      applyMissScale(meshRightRefsB.current[i], miss)
      const emissive = calcEmissive(slot.z) * (1 - miss)
      const fadeIn = smoothstep(Math.min(slot.fadeElapsed / FADE_DURATION, 1))
      const lookT = gateLookT(slot.z)
      applyGateLook(matsLeftB[i], lookT, fadeIn, emissive, live)
      applyGateLook(matsRightB[i], lookT, fadeIn, emissive, live)
      group.visible = true
    })

    // Advance every checkpoint and drop any that have scrolled past the
    // screen-bottom cutoff (DESPAWN_Z).
    checkpoints.current.forEach(cp => {
      cp.z += cp.speed * delta
      cp.fadeElapsed += delta
    })
    checkpoints.current = checkpoints.current.filter(cp => cp.z <= DESPAWN_Z)
    checkpoints.current.sort((a, b) => a.z - b.z)

    const cps = checkpoints.current
    const frontmost = cps[0]
    const backmost = cps[cps.length - 1]

    // Preview: ties ahead of the frontmost gate, fixed spacing, scrolling at
    // its speed -- includes the at-gate tie (i=0).
    for (let i = 0; i < TIES_PER_SEGMENT; i++) {
      const mesh = previewRefs.current[i]
      if (!mesh) continue
      if (!frontmost) { mesh.visible = false; continue }
      mesh.position.z = frontmost.z - i * TIE_SPACING
      mesh.visible = SHOW_TIES
      previewMaterials[i].opacity = TIE_ALPHA * smoothstep(Math.min(frontmost.fadeElapsed / FADE_DURATION, 1))
    }

    // Trailing filler: continues past the backmost gate at the same fixed
    // spacing/speed. Skip its own i=0 (at-gate) tie when it's also the
    // frontmost (only one checkpoint alive) since preview already drew it.
    const trailingStart = cps.length <= 1 ? 1 : 0
    for (let i = 0; i < TIES_PER_SEGMENT; i++) {
      const mesh = trailingRefs.current[i]
      if (!mesh) continue
      const z = backmost ? backmost.z + i * TIE_SPACING : 0
      if (!backmost || i < trailingStart || z > DESPAWN_Z) { mesh.visible = false; continue }
      mesh.position.z = z
      mesh.visible = SHOW_TIES
      trailingMaterials[i].opacity = TIE_ALPHA * smoothstep(Math.min(backmost.fadeElapsed / FADE_DURATION, 1))
    }

    // Real-to-real: the dynamic "fill the gap with 6 evenly spaced ties"
    // behavior, applied only between two already-spawned (real) gates.
    for (let s = 0; s < LERP_SEGMENTS_MAX; s++) {
      const a = cps[s]
      const b = cps[s + 1]
      const depth = a && b ? b.z - a.z : 0
      const fadeIn = a && b ? Math.min(
        smoothstep(Math.min(a.fadeElapsed / FADE_DURATION, 1)),
        smoothstep(Math.min(b.fadeElapsed / FADE_DURATION, 1))
      ) : 0

      for (let i = 0; i < TIES_PER_SEGMENT; i++) {
        const mesh = lerpRefs.current[s][i]
        if (!mesh) continue
        if (!a || !b) { mesh.visible = false; continue }

        mesh.position.z = a.z + (i / TIES_PER_SEGMENT) * depth
        mesh.visible = SHOW_TIES
        lerpMaterials[s][i].opacity = TIE_ALPHA * fadeIn
      }
    }

    if (paceProgressRef) {
      const r = paceRampRef.current
      paceProgressRef.current = THREE.MathUtils.lerp(r.from, r.to, Math.min(1, (now - r.start) / r.dur))
    }

    gateBurst.tick(now, livePaletteRef)

    // Follow the app-wide breath-cycle palette (App.jsx owns the lerp):
    // ties primary (targets follow it in applyGateLook).
    if (live) {
      previewMaterials.forEach((m) => m.color.copy(live.primary))
      trailingMaterials.forEach((m) => m.color.copy(live.primary))
      lerpMaterials.forEach((seg) => seg.forEach((m) => m.color.copy(live.primary)))
    }
  })

  return (
    <>
      {gateBurst.points}
      {Array.from({ length: POOL_A }, (_, i) => (
        <group key={`a${i}`} ref={el => { groupRefsA.current[i] = el }} visible={false}>
          <GateShapeB ref={el => { meshTopRefsA.current[i] = el }} position={[0, GATE_A_TOP_Y, 0]} material={matsTopA[i].material} />
          <GateShapeB ref={el => { meshBotRefsA.current[i] = el }} position={[0, GATE_A_BOT_Y, 0]} material={matsBotA[i].material} />
        </group>
      ))}
      {Array.from({ length: POOL_B }, (_, i) => (
        <group key={`b${i}`} ref={el => { groupRefsB.current[i] = el }} visible={false}>
          <GateShapeB ref={el => { meshLeftRefsB.current[i] = el }} position={[-GATE_B_X, GATE_B_Y, 0]} material={matsLeftB[i].material} />
          <GateShapeB ref={el => { meshRightRefsB.current[i] = el }} position={[GATE_B_X, GATE_B_Y, 0]} material={matsRightB[i].material} />
        </group>
      ))}
      {Array.from({ length: TIES_PER_SEGMENT }, (_, i) => (
        <RoundedBox key={`preview-${i}`}
          ref={el => { previewRefs.current[i] = el }}
          position={[0, GATE_B_Y, 0]} args={TIE_ARGS} radius={TIE_RADIUS} smoothness={2}
          visible={false}>
          <primitive object={previewMaterials[i]} attach="material" />
        </RoundedBox>
      ))}
      {Array.from({ length: TIES_PER_SEGMENT }, (_, i) => (
        <RoundedBox key={`trailing-${i}`}
          ref={el => { trailingRefs.current[i] = el }}
          position={[0, GATE_B_Y, 0]} args={TIE_ARGS} radius={TIE_RADIUS} smoothness={2}
          visible={false}>
          <primitive object={trailingMaterials[i]} attach="material" />
        </RoundedBox>
      ))}
      {Array.from({ length: LERP_SEGMENTS_MAX }, (_, s) => (
        Array.from({ length: TIES_PER_SEGMENT }, (_, i) => (
          <RoundedBox key={`lerp-${s}-${i}`}
            ref={el => { lerpRefs.current[s][i] = el }}
            position={[0, GATE_B_Y, 0]} args={TIE_ARGS} radius={TIE_RADIUS} smoothness={2}
            visible={false}>
            <primitive object={lerpMaterials[s][i]} attach="material" />
          </RoundedBox>
        ))
      ))}
    </>
  )
}
