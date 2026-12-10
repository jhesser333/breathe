import { useRef, useMemo } from 'react'
import * as THREE from 'three'
import { HALO_RING_Z, RING_Y, BASE_RADIUS, BASE_TUBE, GATE_SCALE } from './BackgroundRingsD'

// Shape D's paced ring rig, shared by Box Breathing (GatesBoxBreathingD) and
// Slowing Down (SlowingDownPaceRingsD) so both modes play identical visuals:
//   - Pulse/Hold ring (inner): at a steady brightness, grows from its middle
//     (Y = RING_Y) out to its top and bottom across Inhale, pulses through
//     Hold-in, then closes with a hard edge from top and bottom back to the
//     middle across Exhale; off during Hold-out.
//   - Pulse/Hold Exhale ring (outer): the mirror image -- fades in across
//     Exhale, pulses through Hold-out, fades out across Inhale, off during Hold-in.
//   - Count rings (thin, X-scaling): one per second of the hold, travelling
//     from the outer ring in to the inner ring on the Inhale side, and from
//     the inner ring out to the outer ring on the Exhale side.
// Exposed as a hook (not a child component) so the caller drives update()
// from inside its own useFrame -- avoids a one-frame lag between a parent's
// and a child's useFrame callbacks.

const PULSE_RING_TUBE = 0.015 * 3   // matches MorphC's breath-count ring tube thickness
const COUNT_RING_TUBE = PULSE_RING_TUBE / 4   // count rings: a quarter of the inner pulse ring's line weight
const EXHALE_RING_TUBE = PULSE_RING_TUBE / 2  // Pulse/Hold Exhale ring: half the inner pulse ring's line weight
const INNER_EDGE_FACTOR = (BASE_RADIUS - BASE_TUBE) / BASE_RADIUS   // 0.94: the sparkle ring's own inner edge
const PULSE_RING_SCALE = GATE_SCALE.map(v => v * INNER_EDGE_FACTOR)
const PULSE_TORUS_ARGS = [BASE_RADIUS, PULSE_RING_TUBE, 16, 64]
const COUNT_TORUS_ARGS = [BASE_RADIUS, COUNT_RING_TUBE, 16, 64]
const EXHALE_TORUS_ARGS = [BASE_RADIUS, EXHALE_RING_TUBE, 16, 64]

const PULSE_DURATION = 1.0   // seconds per pulse, one pulse per second of hold
const PULSE_ALPHA_MIN = 0.5    // hold pulse floor -- same as the end-of-movement level, so nothing jumps
const PULSE_ALPHA_MAX = 1
const PULSE_EMISSIVE_MIN = 1
const PULSE_EMISSIVE_MAX = 1.25
const PULSE_MOVE_ALPHA_TARGET = 0.5    // Inhale/Exhale: pulse rings' own alpha ramp target
const PULSE_MOVE_EMISSIVE_TARGET = 1   // Inhale/Exhale: pulse rings' own emissive-intensity ramp target
// Every ring's glow x this, so the palette's secondary tint shows through the
// pale text-color base (the Hot Air Balloon clouds glow at 4, cloudShapeF).
const PACE_GLOW_MULT = 4
const EXHALE_RING_EMISSIVE_MULT = 3    // the Pulse/Hold Exhale ring's emissive x this (inner ring x1)
const EXHALE_RING_PULSE_MULT = 2       // ...and its glow pulses (hold + phase start) rise this much more than the inner ring's

const COUNT_RING_ALPHA_TARGET = 0.5      // count rings fade 0 -> this across their travel
const COUNT_RING_EMISSIVE_START = 1      // count rings' emissive ramps start -> target across their travel
const COUNT_RING_EMISSIVE_TARGET = 4
const COUNT_RING_POOL_SIZE = 16      // generous cap; only the first numCountRings are ever shown
const COUNT_RING_X_SCALE_MULT = 1.5    // max X scale is 1.5x the count ring's own resting (min) X scale

// A torus's inner/outer tube edges at any revolve angle theta are just
// scalar multiples of each other -- (R-tube)*(cos,sin) vs (R+tube)*(cos,sin)
// -- independent of theta, so this ratio survives the elliptical per-axis
// scale untouched. Scaling a ring's whole per-axis scale by such a factor
// therefore makes one ring's inner edge land exactly on another's outer
// edge, at every angle around the ellipse -- no per-axis tuning needed.
// Layout scale that places the Exhale ring (and the count rings' Y fade
// bands): a thin ring just outside the Pulse/Hold ring, X-stretched by
// COUNT_RING_X_SCALE_MULT, with the Exhale ring just outside that.
const LAYOUT_MIN_SCALE = PULSE_RING_SCALE.map(v => v * (BASE_RADIUS + PULSE_RING_TUBE) / (BASE_RADIUS - COUNT_RING_TUBE))
const LAYOUT_MAX_X = LAYOUT_MIN_SCALE[0] * COUNT_RING_X_SCALE_MULT
const EXHALE_RING_SCALE = [LAYOUT_MAX_X, LAYOUT_MIN_SCALE[1], LAYOUT_MIN_SCALE[2]]
  .map(v => v * (BASE_RADIUS + COUNT_RING_TUBE) / (BASE_RADIUS - EXHALE_RING_TUBE))
// Count rings overlap the pulse rings at each end of their travel:
// min (Inhale end): count ring's outer edge on the Pulse/Hold ring's outer edge.
const COUNT_RING_MIN_SCALE = PULSE_RING_SCALE.map(v => v * (BASE_RADIUS + PULSE_RING_TUBE) / (BASE_RADIUS + COUNT_RING_TUBE))
// max (Exhale end, X only): count ring's inner edge on the Exhale ring's inner edge.
const COUNT_RING_MAX_X = EXHALE_RING_SCALE[0] * (BASE_RADIUS - EXHALE_RING_TUBE) / (BASE_RADIUS - COUNT_RING_TUBE)

// Fade start/end expressed as a fraction of the count ring's own middle-to-
// top/bottom distance (its outer Y extent), so they scale automatically with
// COUNT_RING_MIN_SCALE/BASE_TUBE instead of being hand-picked absolute numbers.
const COUNT_RING_MAX_Y = LAYOUT_MIN_SCALE[1] * (BASE_RADIUS + BASE_TUBE)
const COUNT_RING_FADE_START_FRAC = 0.25   // fade begins 25% of the way from middle to top/bottom
const COUNT_RING_FADE_END_FRAC = 0.75     // opacity reaches 0 at 75% of the way from middle to top/bottom
const COUNT_RING_FADE_START_Y = COUNT_RING_MAX_Y * COUNT_RING_FADE_START_FRAC
const COUNT_RING_FADE_END_Y = COUNT_RING_MAX_Y * COUNT_RING_FADE_END_FRAC
// Exhale ring: fade band pulled in toward the middle so its visible portion is half as tall.
// Count rings' own fade band animates between their full size (touching the
// inner Pulse/Hold ring) and this same half-height band (touching the Exhale ring).
const EXHALE_RING_FADE_SCALE = 0.5
const EXHALE_RING_FADE_START_Y = COUNT_RING_FADE_START_Y * EXHALE_RING_FADE_SCALE
const EXHALE_RING_FADE_END_Y = COUNT_RING_FADE_END_Y * EXHALE_RING_FADE_SCALE

function smoothstep(t) {
  const c = Math.max(0, Math.min(1, t))
  return c * c * (3 - 2 * c)
}

function lerp(a, b, t) {
  return a + (b - a) * t
}

// Immediate step up to peak at the start of each pulse, then a single eased
// ramp back down across the whole PULSE_DURATION (smoothstep is flat at both
// ends, so the descent itself still eases in and out).
function pulseEnvelope(tInPulse, duration = PULSE_DURATION) {
  return 1 - smoothstep(tInPulse / duration)
}

// Count rings and the Exhale ring need a per-fragment world-space Y fade
// (top/bottom taper, symmetric about RING_Y) that plain meshStandardMaterial
// can't express, so these are built by hand with an onBeforeCompile
// injection -- same technique as the Fresnel glow in MorphA/MorphB.
function makeYFadeMaterial(color, emissive, fadeStartY, fadeEndY) {
  const mat = new THREE.MeshStandardMaterial({
    color,
    emissive,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    opacity: 0,
  })
  // Uniform objects live on userData so update() can animate the fade band per frame.
  mat.userData.uFadeStartY = { value: fadeStartY }
  mat.userData.uFadeEndY = { value: fadeEndY }
  mat.customProgramCacheKey = () => 'pace-ring-yfade'
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uFadeCenterY = { value: RING_Y }
    shader.uniforms.uFadeStartY = mat.userData.uFadeStartY
    shader.uniforms.uFadeEndY = mat.userData.uFadeEndY

    shader.vertexShader = 'varying float vFadeWorldY;\n' + shader.vertexShader
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vFadeWorldY = (modelMatrix * vec4(position, 1.0)).y;`
    )

    shader.fragmentShader =
      `varying float vFadeWorldY;
uniform float uFadeCenterY;
uniform float uFadeStartY;
uniform float uFadeEndY;\n` + shader.fragmentShader

    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      {
        float distFromCenterY = abs(vFadeWorldY - uFadeCenterY);
        float yFade = 1.0 - smoothstep(uFadeStartY, uFadeEndY, distFromCenterY);
        diffuseColor.a *= yFade;
      }`
    )
  }
  return mat
}

// Pulse/Hold ring: shows where |worldY - RING_Y| is under uRevealY, with a
// soft edge REVEAL_EDGE_SOFT of its half-height wide, so it can grow from its
// middle and close back to it.
const INNER_HALF_HEIGHT = PULSE_RING_SCALE[1] * (BASE_RADIUS + PULSE_RING_TUBE) * 1.01
const REVEAL_EDGE_SOFT = 0.25
const REVEAL_BAND = REVEAL_EDGE_SOFT * INNER_HALF_HEIGHT
// reveal 0-1 -> uRevealY: 0 = fully hidden, 1 = the whole ring at full alpha.
const revealY = (reveal) => reveal * (INNER_HALF_HEIGHT + REVEAL_BAND)
function makeYRevealMaterial(color, emissive) {
  const mat = new THREE.MeshStandardMaterial({
    color,
    emissive,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    opacity: 0,
  })
  mat.userData.uRevealY = { value: 0 }
  mat.customProgramCacheKey = () => 'pace-ring-yreveal'
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uRevealCenterY = { value: RING_Y }
    shader.uniforms.uRevealY = mat.userData.uRevealY
    shader.uniforms.uRevealBand = { value: REVEAL_BAND }
    shader.vertexShader = 'varying float vRevealWorldY;\n' + shader.vertexShader
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      vRevealWorldY = (modelMatrix * vec4(position, 1.0)).y;`
    )
    shader.fragmentShader =
      `varying float vRevealWorldY;
uniform float uRevealCenterY;
uniform float uRevealY;
uniform float uRevealBand;
` + shader.fragmentShader
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      diffuseColor.a *= 1.0 - smoothstep(uRevealY - uRevealBand, uRevealY, abs(vRevealWorldY - uRevealCenterY));`
    )
  }
  return mat
}

export function usePaceRings({ gateColor, emissiveColor }) {
  const ringMeshRef = useRef()
  const exhaleMeshRef = useRef()
  const countMeshesRef = useRef(Array(COUNT_RING_POOL_SIZE).fill(null))

  const innerMat = useMemo(() => makeYRevealMaterial(gateColor, emissiveColor), [gateColor, emissiveColor])
  const exhaleMat = useMemo(() => makeYFadeMaterial(gateColor, emissiveColor, EXHALE_RING_FADE_START_Y, EXHALE_RING_FADE_END_Y), [gateColor, emissiveColor])
  const countMats = useMemo(
    () => Array.from({ length: COUNT_RING_POOL_SIZE }, () => makeYFadeMaterial(gateColor, emissiveColor, COUNT_RING_FADE_START_Y, COUNT_RING_FADE_END_Y)),
    [gateColor, emissiveColor]
  )

  // side: 'inhale' (Inhale movement + Hold-in) or 'exhale' (Exhale movement
  // + Hold-out). sideElapsed runs continuously across the movement and the
  // hold that follows it. holdDuration 0 = no hold (Slowing Down).
  // fade: 0-1 overall multiplier (startup fade-in when the paced art first appears).
  // holdExhaleRing: pin the Exhale ring at its movement target (x fade) instead
  // of its normal ramp -- Slowing Down's first breath, so the ring fades in with
  // the first Inhale and stays through the first Exhale rather than flashing.
  // phaseStartPulse (Slowing Down only; no holds): one hold-style pulse on the
  // ring the breath just arrived at, over the first PULSE_DURATION of each
  // side -- the "other" ring, which starts the side at its movement target.
  // countStep: seconds between count rings and between hold pulses (Box
  // Breathing: one step / BOX_COUNTS).
  function update({ enabled, side, sideElapsed, moveDuration, holdDuration, numCountRings, countStep = PULSE_DURATION, live, fade = 1, holdExhaleRing = false, phaseStartPulse = false }) {
    const inner = innerMat
    // Pace art in the Hot Air Balloon clouds' colors (text, glowing
    // secondary: cloudShapeF), apart from the user's sphere (primary/tertiary).
    if (live) {
      if (inner) { inner.color.copy(live.text); inner.emissive.copy(live.secondary) }
      exhaleMat.color.copy(live.text); exhaleMat.emissive.copy(live.secondary)
      countMats.forEach((mat) => { mat.color.copy(live.text); mat.emissive.copy(live.secondary) })
    }

    if (!enabled) {
      if (ringMeshRef.current) ringMeshRef.current.visible = false
      if (exhaleMeshRef.current) exhaleMeshRef.current.visible = false
      countMeshesRef.current.forEach((m) => { if (m) m.visible = false })
      return
    }

    const move = Math.max(0.05, moveDuration)
    const inHold = holdDuration > 0 && sideElapsed >= move
    const moveT = smoothstep(sideElapsed / move)
    const pulse = inHold ? pulseEnvelope((sideElapsed - move) % countStep, countStep) : 0

    // "Own" ring = the one whose side this is (inner on Inhale, outer on
    // Exhale): ramps 0 -> target across the movement, then pulses through the
    // hold. "Other" ring ramps target -> 0 across the movement (the own
    // curve reversed), then stays off through the hold.
    const ownAlpha = fade * (inHold ? lerp(PULSE_ALPHA_MIN, PULSE_ALPHA_MAX, pulse) : lerp(0, PULSE_MOVE_ALPHA_TARGET, moveT))
    const ownEmissive = fade * (inHold ? lerp(PULSE_EMISSIVE_MIN, PULSE_EMISSIVE_MAX, pulse) : lerp(0, PULSE_MOVE_EMISSIVE_TARGET, moveT))
    const startPulse = phaseStartPulse && holdDuration === 0 && sideElapsed < PULSE_DURATION ? pulseEnvelope(sideElapsed) : 0
    const otherAlpha = fade * (inHold ? 0 : lerp(PULSE_MOVE_ALPHA_TARGET, 0, moveT) + (PULSE_ALPHA_MAX - PULSE_ALPHA_MIN) * startPulse)
    const otherEmissive = fade * (inHold ? 0 : lerp(PULSE_MOVE_EMISSIVE_TARGET, 0, moveT) + (PULSE_EMISSIVE_MAX - PULSE_EMISSIVE_MIN) * startPulse)

    // Exhale ring: same curves, but its glow pulses rise EXHALE_RING_PULSE_MULT x as far.
    const pulseRise = (PULSE_EMISSIVE_MAX - PULSE_EMISSIVE_MIN) * EXHALE_RING_PULSE_MULT
    const exhaleOwnEmissive = fade * (inHold ? PULSE_EMISSIVE_MIN + pulseRise * pulse : lerp(0, PULSE_MOVE_EMISSIVE_TARGET, moveT))
    const exhaleOtherEmissive = fade * (inHold ? 0 : lerp(PULSE_MOVE_EMISSIVE_TARGET, 0, moveT) + pulseRise * startPulse)

    const innerIsOwn = side === 'inhale'
    if (ringMeshRef.current) ringMeshRef.current.visible = true
    if (exhaleMeshRef.current) exhaleMeshRef.current.visible = true
    // Pulse/Hold ring: steady at the movement target while its hard edge
    // grows from the middle (Inhale) and closes back to it (Exhale); the
    // Exhale-start pulse plays on top. Full ring with pulses in Hold-in.
    if (inner) {
      const startPulseAlpha = (PULSE_ALPHA_MAX - PULSE_ALPHA_MIN) * startPulse
      const startPulseEmissive = (PULSE_EMISSIVE_MAX - PULSE_EMISSIVE_MIN) * startPulse
      if (innerIsOwn) {
        inner.opacity = inHold ? ownAlpha : fade * PULSE_MOVE_ALPHA_TARGET
        inner.emissiveIntensity = PACE_GLOW_MULT * (inHold ? ownEmissive : fade * PULSE_MOVE_EMISSIVE_TARGET)
        inner.userData.uRevealY.value = revealY(inHold ? 1 : moveT)
      } else {
        inner.opacity = inHold ? 0 : fade * (PULSE_MOVE_ALPHA_TARGET + startPulseAlpha)
        inner.emissiveIntensity = inHold ? 0 : PACE_GLOW_MULT * fade * (PULSE_MOVE_EMISSIVE_TARGET + startPulseEmissive)
        inner.userData.uRevealY.value = revealY(inHold ? 0 : 1 - moveT)
      }
    }
    exhaleMat.opacity = holdExhaleRing ? fade * PULSE_MOVE_ALPHA_TARGET : innerIsOwn ? otherAlpha : ownAlpha
    exhaleMat.emissiveIntensity = PACE_GLOW_MULT * EXHALE_RING_EMISSIVE_MULT * (holdExhaleRing ? fade * PULSE_MOVE_EMISSIVE_TARGET : innerIsOwn ? exhaleOtherEmissive : exhaleOwnEmissive)

    // Staggered count rings: instance i starts i counts (countStep) into the side and
    // travels for one movement's length -- inward (max X -> min X) on the
    // Inhale side, outward (min X -> max X) on the Exhale side -- fading in
    // as it goes, then disappearing as it reaches the destination ring.
    const count = Math.min(COUNT_RING_POOL_SIZE, numCountRings)
    for (let i = 0; i < COUNT_RING_POOL_SIZE; i++) {
      const mesh = countMeshesRef.current[i]
      const mat = countMats[i]
      if (!mesh) continue
      const tLocal = sideElapsed - i * countStep
      if (i >= count || tLocal < 0 || tLocal >= move) {
        mesh.visible = false
        mat.opacity = 0
        mat.emissiveIntensity = 0
        continue
      }
      const progress = smoothstep(tLocal / move)
      const x = innerIsOwn
        ? lerp(COUNT_RING_MAX_X, COUNT_RING_MIN_SCALE[0], progress)
        : lerp(COUNT_RING_MIN_SCALE[0], COUNT_RING_MAX_X, progress)
      mesh.scale.set(x, COUNT_RING_MIN_SCALE[1], COUNT_RING_MIN_SCALE[2])
      // Fade band tracks X position: full size at the inner ring, the Exhale
      // ring's half-height band at the outer ring.
      const xFrac = (x - COUNT_RING_MIN_SCALE[0]) / (COUNT_RING_MAX_X - COUNT_RING_MIN_SCALE[0])
      const fadeScale = lerp(1, EXHALE_RING_FADE_SCALE, xFrac)
      mat.userData.uFadeStartY.value = COUNT_RING_FADE_START_Y * fadeScale
      mat.userData.uFadeEndY.value = COUNT_RING_FADE_END_Y * fadeScale
      mat.opacity = fade * lerp(0, COUNT_RING_ALPHA_TARGET, progress)
      mat.emissiveIntensity = PACE_GLOW_MULT * fade * lerp(COUNT_RING_EMISSIVE_START, COUNT_RING_EMISSIVE_TARGET, progress)
      mesh.visible = true
    }
  }

  const elements = (
    <>
      <mesh ref={ringMeshRef} position={[0, RING_Y, HALO_RING_Z]} scale={PULSE_RING_SCALE} visible={false} renderOrder={1}>
        <torusGeometry args={PULSE_TORUS_ARGS} />
        <primitive object={innerMat} attach="material" />
      </mesh>
      <mesh ref={exhaleMeshRef} position={[0, RING_Y, HALO_RING_Z]} scale={EXHALE_RING_SCALE} visible={false} renderOrder={1}>
        <torusGeometry args={EXHALE_TORUS_ARGS} />
        <primitive object={exhaleMat} attach="material" />
      </mesh>
      {countMats.map((mat, i) => (
        <mesh key={i}
          ref={(m) => { countMeshesRef.current[i] = m }}
          position={[0, RING_Y, HALO_RING_Z]}
          visible={false}
          renderOrder={1}
        >
          <torusGeometry args={COUNT_TORUS_ARGS} />
          <primitive object={mat} attach="material" />
        </mesh>
      ))}
    </>
  )

  return { elements, update }
}
