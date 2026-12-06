import { useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import { usePaceRings } from './PaceRingsD'
import { computePhaseDurations } from './BackgroundRingsD'
import { SYNC_ART_FADE_S } from './levels'

// Slowing Down's Shape D pace rings: the same Pulse/Hold ring, Pulse/Hold
// Exhale ring and count rings as Box Breathing (see PaceRingsD), driven by
// the paced breath cycle. Slowing Down has no holds, so each side is just
// its movement phase -- lasting the live (possibly ramping, possibly
// asymmetric) inhaleSecondsRef/exhaleSecondsRef -- with only the first count
// ring instance playing. breathPhaseRef follows BackgroundRingsD's own
// convention ('inhale' = the inhale movement phase), keeping these in sync
// with the pace ring and sparkles.
const START_FADE_FRAC = 0.9   // art fades in over the first 90% of the first Inhale, matching the "Inhale" caption

// Levels' Sync: previewRef (true) shows the rings at rest at the Exhale end
// before the pace starts, fading in over SYNC_ART_FADE_S with the level name;
// the pace then carries on from that fade. outRef (1 -> 0) fades them out as
// Sync ends.
export default function SlowingDownPaceRingsD({ gatesEnabledRef, breathPhaseRef, spawnIntervalRef, inhaleSecondsRef, exhaleSecondsRef, gateColor, emissiveColor, livePaletteRef, paceArtFadeRef, previewRef = null, outRef = null }) {
  const { elements, update } = usePaceRings({ gateColor, emissiveColor })
  const prevPhaseRef = useRef(null)
  const phaseElapsedRef = useRef(0)
  const sinceEnableRef = useRef(0)
  // First-breath tracking for holdExhaleRing: 'pre' (before the first Inhale
  // lands) -> 'inhale' -> 'exhale' -> 'done' (from the second Inhale on).
  const firstBreathRef = useRef('pre')
  const previewTRef = useRef(0)    // preview's fade-in progress (0-1)
  const carriedRef = useRef(0)     // the preview's fade, carried into the pace's start

  useFrame((state, delta) => {
    const live = livePaletteRef && livePaletteRef.current
    const enabled = gatesEnabledRef?.current ?? false
    const out = outRef ? outRef.current : 1
    if (!enabled) {
      prevPhaseRef.current = null
      sinceEnableRef.current = 0
      firstBreathRef.current = 'pre'
      if (previewRef?.current) {
        const { exhaleDuration } = computePhaseDurations(spawnIntervalRef, inhaleSecondsRef, exhaleSecondsRef)
        previewTRef.current = Math.min(1, previewTRef.current + delta / SYNC_ART_FADE_S)
        const t = previewTRef.current
        carriedRef.current = t * t * (3 - 2 * t)
        const fade = carriedRef.current * out
        if (paceArtFadeRef) paceArtFadeRef.current = fade
        update({
          enabled: true, side: 'exhale', sideElapsed: exhaleDuration, moveDuration: exhaleDuration,
          holdDuration: 0, numCountRings: 0, live, fade, holdExhaleRing: true, phaseStartPulse: false,
        })
        return
      }
      previewTRef.current = 0
      carriedRef.current = 0
      if (paceArtFadeRef) paceArtFadeRef.current = 0
      update({ enabled: false, live })
      return
    }

    const phase = breathPhaseRef?.current === 'inhale' ? 'inhale' : 'exhale'
    if (phase !== prevPhaseRef.current) {
      prevPhaseRef.current = phase
      phaseElapsedRef.current = 0
      const fb = firstBreathRef.current
      if (phase === 'inhale') firstBreathRef.current = fb === 'pre' ? 'inhale' : 'done'
      else if (fb === 'inhale') firstBreathRef.current = 'exhale'
    }
    phaseElapsedRef.current += delta

    const { inhaleDuration, exhaleDuration } = computePhaseDurations(spawnIntervalRef, inhaleSecondsRef, exhaleSecondsRef)
    sinceEnableRef.current += delta
    const t = Math.min(1, sinceEnableRef.current / Math.max(0.05, START_FADE_FRAC * inhaleDuration))
    const base = carriedRef.current
    const fade = (base + (1 - base) * t * t * (3 - 2 * t)) * out
    if (paceArtFadeRef) paceArtFadeRef.current = fade
    update({
      enabled: true,
      side: phase,
      sideElapsed: phaseElapsedRef.current,
      moveDuration: phase === 'inhale' ? inhaleDuration : exhaleDuration,
      holdDuration: 0,
      numCountRings: 1,
      live,
      fade,
      holdExhaleRing: firstBreathRef.current === 'inhale' || firstBreathRef.current === 'exhale',
      phaseStartPulse: true,
    })
  })

  return elements
}
