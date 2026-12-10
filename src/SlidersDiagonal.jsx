import { useEffect, useMemo, useRef } from 'react'
import { useTouchSlider } from './useTouchSlider'
import { UI_EDGE, UI_INTERIOR, UI_FILL, UI_THUMB, UI_THUMB_GLOW, livePrimary } from './uiColors'
import { SHIP_SLIDER_BOTTOM, SHIP_SLIDER_H } from './spaceshipJ'
import {
  CURVE_BOX_W, CURVE_BOX_H, TRACK_THICKNESS, THUMB_SIZE,
  P0_FRAC, P2_FRAC, sampleCurve, getPathD, pointAtArcFrac,
} from './diagonalCurveGeometry'

const INNER_GAP = 20
const BOTTOM_INSET = 16
const INHALE_LABEL_GAP = 14 // label bottom to top of the thumb at the inhale end
const EXHALE_LABEL_GAP = 6  // bottom of the track caps to label top
const LABEL_SIZE = 22
const HOLD_LABEL_GAP = 4    // Box Breathing's "hold" labels: gap to their inhale partner
// The Hold-out "hold" sits between the tracks, above the exhale thumbs: its top
// at this y in the track box, where the gap between the tracks clears the
// label (~52 px wide) by about 8 px on each side.
const HOLD_OUT_TOP_Y = 94
// labelsOnly (Space Ship on the mic): one "inhale" over "exhale", stacked
// above the ship slider's center (ShipSlider; measured from the screen's
// bottom, so the layer's shiftUp is taken back out).
const STACK_SLIDER_GAP = 8
const STACK_EXHALE_BOTTOM = SHIP_SLIDER_BOTTOM + SHIP_SLIDER_H + STACK_SLIDER_GAP
const STACK_INHALE_BOTTOM = STACK_EXHALE_BOTTOM + LABEL_SIZE + HOLD_LABEL_GAP

const labelStyle = {
  position: 'absolute',
  color: 'var(--live-tertiary-color, #276d8c)',
  fontSize: LABEL_SIZE,
  lineHeight: 1,
  whiteSpace: 'nowrap',
  fontFamily: 'sans-serif',
  fontWeight: 700,
  letterSpacing: '0.06em',
  userSelect: 'none',
  pointerEvents: 'none',
}

// The inhale/exhale labels: tertiary, lit for the phase to breathe now (App's PaletteLerpDriver).
const inhaleLabelLook = {
  ...labelStyle,
  color: 'var(--inhale-label-color, var(--live-tertiary-color, #276d8c))',
  opacity: 'var(--inhale-label-opacity, 0.5)',
  textShadow: 'var(--inhale-label-glow, none)',
}
const exhaleLabelLook = {
  ...labelStyle,
  color: 'var(--exhale-label-color, var(--live-tertiary-color, #276d8c))',
  opacity: 'var(--exhale-label-opacity, 0.5)',
  textShadow: 'var(--exhale-label-glow, none)',
}

// Box Breathing's "hold" labels: the lit label look, opacity from App's PaletteLerpDriver.
const holdStyle = (key) => ({
  ...labelStyle,
  color: 'var(--live-text-color, #c2dafb)',
  opacity: `var(--hold-${key}-label-opacity, 0)`,
  textShadow: 'var(--hold-label-glow, none)',
})

// Levels hint (hint 'up' / 'down'): a comet runs along both tracks toward the
// end to move to, run after run. Its head takes the 6 s target pace (Sync's)
// from end to end, eased; its tail trails the head by COMET_TRAIL_S, so it's a
// dot at the slow start, stretches long mid-track and squeezes into the end
// (a speed stretch). pathLength 100 normalizes the dash. It's opaque and
// mid-value (between the empty and the filled track): light over the empty
// part, dark over the fill.
const COMET_TRAIL_S = 1.5     // the tail is where the head was this long ago
const COMET_SAMPLES = 60      // keyframes per run (the easing is baked in)
const COMET_TRAVEL_S = 6      // one run, end to end (the 6-6 target pace)
const COMET_FADE_IN_S = 0.5   // fades in over the start of each run...
const COMET_FADE_S = 0.5      // ...and out over its end, instead of popping on or off
const COMET_PRIMARY_ALPHA = 0.42   // over the background: between empty (0.25) and filled (~0.59)
// CSS ease-in-out, cubic-bezier(.42, 0, .58, 1): x(t) solved by bisection.
function easeInOut(x) {
  const bz = (t, a, b) => 3 * (1 - t) * (1 - t) * t * a + 3 * (1 - t) * t * t * b + t * t * t
  let lo = 0, hi = 1
  for (let i = 0; i < 30; i++) { const m = (lo + hi) / 2; if (bz(m, 0.42, 0.58) < x) lo = m; else hi = m }
  return bz((lo + hi) / 2, 0, 1)
}
// One move per direction (head and tail sampled, played linear), plus a
// separate linear fade. Opacity is stroke-opacity, leaving the element's
// opacity to the cue schedule.
// sync: Sync's per-bell run, whose tail's lag swells and shrinks back to 0
// (COMET_TRAIL_S x sin), so it's a dot at both ends and the next bell's run
// carries straight on from where this one stopped.
function cometMove(name, down, sync = false) {
  let k = `@keyframes ${name} {
`
  for (let i = 0; i <= COMET_SAMPLES; i++) {
    const t = (i / COMET_SAMPLES) * COMET_TRAVEL_S
    const head = 100 * easeInOut(t / COMET_TRAVEL_S)
    const lag = sync ? COMET_TRAIL_S * Math.sin(Math.PI * t / COMET_TRAVEL_S) : COMET_TRAIL_S
    const tail = 100 * easeInOut(Math.max(0, t - lag) / COMET_TRAVEL_S)
    const start = down ? 100 - head : tail
    k += `  ${(100 * i / COMET_SAMPLES).toFixed(2)}% { stroke-dasharray: ${(head - tail).toFixed(2)} 300; stroke-dashoffset: ${(-start).toFixed(2)}; }
`
  }
  return k + '}\n'
}
export const cometCss = cometMove('slider-comet-move-up', false) + cometMove('slider-comet-move-down', true)
  + cometMove('slider-comet-sync-up', false, true) + cometMove('slider-comet-sync-down', true, true) + `
@keyframes slider-comet-fade {
  0% { stroke-opacity: 0; }
  ${(100 * COMET_FADE_IN_S / COMET_TRAVEL_S).toFixed(2)}% { stroke-opacity: 1; }
  ${(100 * (COMET_TRAVEL_S - COMET_FADE_S) / COMET_TRAVEL_S).toFixed(2)}% { stroke-opacity: 1; }
  100% { stroke-opacity: 0; }
}`
const HINT_FADE_S = 1   // the cue schedule's opacity steps (App, CUE_* in levels.js)

// The free-running comet (before Sync): it follows hintDir directly and is
// keyed by it, so when the thumb reaches the end and the cue flips, the next
// run starts at once from the new start (the old one was already wiped by
// the thumb, see the wipe mask in DiagonalTrack).
export function Comet({ pathD, dir }) {
  if (!dir) return null
  const anim = `slider-comet-move-${dir} ${COMET_TRAVEL_S}s linear 0s infinite backwards, slider-comet-fade ${COMET_TRAVEL_S}s linear 0s infinite backwards`
  const common = {
    d: pathD, pathLength: 100, strokeWidth: TRACK_THICKNESS * 0.5,
    strokeLinecap: 'round', fill: 'none',
  }
  return (
    <g>
      <path {...common} style={{ stroke: 'var(--live-bg-color, #05050d)', animation: anim }} />
      <path {...common} style={{ stroke: livePrimary(COMET_PRIMARY_ALPHA), animation: anim }} />
    </g>
  )
}

// Sync (hintBeat set): one run per bell, keyed by the beat so it starts at
// the strike, in the pace's direction; no fades, so it runs back and forth
// nonstop in step with the pace (when the cue schedule shows it).
function BeatComet({ pathD, dir }) {
  if (!dir) return null
  const anim = `slider-comet-sync-${dir} ${COMET_TRAVEL_S}s linear 0s 1 both`
  const common = {
    d: pathD, pathLength: 100, strokeWidth: TRACK_THICKNESS * 0.5,
    strokeLinecap: 'round', fill: 'none',
  }
  return (
    <g>
      <path {...common} style={{ stroke: 'var(--live-bg-color, #05050d)', animation: anim }} />
      <path {...common} style={{ stroke: livePrimary(COMET_PRIMARY_ALPHA), animation: anim }} />
    </g>
  )
}

function DiagonalTrack({ sliderRef, value, side, labelsOnly, hint: hintDir, hintOpacity, hintBeat }) {
  const isLeft = side === 'left'
  const w = CURVE_BOX_W, h = CURVE_BOX_H

  const { totalLength } = useMemo(() => sampleCurve(side, w, h), [side])
  const pathD = useMemo(() => getPathD(side, w, h), [side])
  const edgeMaskId = `slider-edge-${side}`
  const wipeMaskId = `slider-comet-wipe-${side}`

  const rawArcFrac = isLeft ? value : 1 - value
  const thumb = pointAtArcFrac(side, rawArcFrac, w, h)
  const dashLength = rawArcFrac * totalLength

  const edgeStyle = isLeft
    ? { right: `calc(50% + ${INNER_GAP / 2}px)` }
    : { left: `calc(50% + ${INNER_GAP / 2}px)` }

  return (
    <div style={{
      position: 'absolute',
      bottom: BOTTOM_INSET,
      width: w, height: h,
      ...edgeStyle,
    }}>
      <span style={{
        ...inhaleLabelLook,
        display: labelsOnly ? 'none' : undefined,
        left: (isLeft ? P2_FRAC.x : 1 - P2_FRAC.x) * w,
        top: P2_FRAC.y * h - THUMB_SIZE / 2 - INHALE_LABEL_GAP,
        transform: 'translate(-50%, -100%)',
      }}>
        inhale
      </span>
      <span style={{
        ...holdStyle('in'),
        left: (isLeft ? P2_FRAC.x : 1 - P2_FRAC.x) * w,
        top: P2_FRAC.y * h - THUMB_SIZE / 2 - INHALE_LABEL_GAP - LABEL_SIZE - HOLD_LABEL_GAP,
        transform: 'translate(-50%, -100%)',
      }}>
        hold
      </span>
      <div
        ref={sliderRef}
        style={{ position: 'absolute', inset: 0, cursor: 'pointer', userSelect: 'none', touchAction: 'none', visibility: labelsOnly ? 'hidden' : 'visible' }}
      >
        <svg
          width={w} height={h} viewBox={`0 0 ${w} ${h}`}
          style={{ position: 'absolute', inset: 0, overflow: 'visible', pointerEvents: 'none' }}
        >
          {/* Edge = a stroke 1px wider on each side than the track, with the
              track itself masked out so the edge is only a thin outline (like
              the buttons' border) and never stacks under the interior. */}
          <defs>
            <mask id={edgeMaskId} maskUnits="userSpaceOnUse" x={-w} y={-h} width={w * 3} height={h * 3}>
              <rect x={-w} y={-h} width={w * 3} height={h * 3} fill="white" />
              <path d={pathD} stroke="black" strokeWidth={TRACK_THICKNESS} strokeLinecap="round" fill="none" />
            </mask>
            {/* The comet shows only ahead of the thumb (toward the end it's
                heading for): whatever the thumb passes is wiped away. */}
            <mask id={wipeMaskId} maskUnits="userSpaceOnUse" x={-w} y={-h} width={w * 3} height={h * 3}>
              <path d={pathD} pathLength={100} stroke="white" strokeWidth={TRACK_THICKNESS + 10} strokeLinecap="round" fill="none"
                    strokeDasharray={hintDir === 'down' ? `${100 * rawArcFrac} 300` : `${100 - 100 * rawArcFrac + 10} 300`}
                    strokeDashoffset={hintDir === 'down' ? 0 : -100 * rawArcFrac} />
            </mask>
          </defs>
          <path d={pathD} style={{ stroke: UI_EDGE }} strokeWidth={TRACK_THICKNESS + 2}
                strokeLinecap="round" fill="none" mask={`url(#${edgeMaskId})`} />
          <path d={pathD} style={{ stroke: UI_INTERIOR }} strokeWidth={TRACK_THICKNESS}
                strokeLinecap="round" fill="none" />
          <path d={pathD} style={{ stroke: UI_FILL }} strokeWidth={TRACK_THICKNESS}
                strokeLinecap="round" fill="none"
                strokeDasharray={`${dashLength} ${totalLength}`} strokeDashoffset={0} />
          <g mask={`url(#${wipeMaskId})`} style={{ opacity: hintOpacity, transition: `opacity ${HINT_FADE_S}s ease-in-out` }}>
            {hintBeat != null
              ? <BeatComet key={`beat-${hintBeat}`} pathD={pathD} dir={hintDir} />
              : <Comet key={`dir-${hintDir}`} pathD={pathD} dir={hintDir} />}
          </g>
        </svg>
        <div style={{
          position: 'absolute',
          left: thumb.x, top: thumb.y,
          transform: 'translate(-50%, -50%)',
          width: THUMB_SIZE, height: THUMB_SIZE,
          borderRadius: '50%',
          background: UI_THUMB,
          boxShadow: `0 0 8px ${UI_THUMB_GLOW}`,
          pointerEvents: 'none',
        }} />
      </div>
    </div>
  )
}

// drivenValue (0 exhale -> 1 inhale, or null): another Control Option is
// driving the breath, so the thumbs show it and the tracks ignore touches.
// labelsOnly (Space Ship on the mic): hide the tracks and thumbs; one
// "inhale" over "exhale" stacked above the ship slider (ShipSlider).
// hint ('up' | 'down' | null): Levels' in-world cue, see DiagonalTrack.
export default function SlidersDiagonal({ onLeft, onRight, leftRawRef, rightRawRef, shiftUp = 0, disabledRef = null, drivenValue = null, labelsOnly = false, hint = null, hintOpacity = 1, hintBeat = null }) {
  const driven = drivenValue !== null
  const drivenRef = useRef(driven)
  drivenRef.current = driven
  const touchDisabledRef = useMemo(() => ({ get current() { return drivenRef.current || !!disabledRef?.current } }), [disabledRef])
  const [leftRef, touchLeft] = useTouchSlider(0, leftRawRef, 'diagonal-left', touchDisabledRef)
  const [rightRef, touchRight] = useTouchSlider(1, rightRawRef, 'diagonal-right', touchDisabledRef)

  useEffect(() => { if (!drivenRef.current) onLeft(touchLeft) }, [touchLeft])
  useEffect(() => { if (!drivenRef.current) onRight(touchRight) }, [touchRight])

  const leftVal = driven ? drivenValue : touchLeft
  const rightVal = driven ? 1 - drivenValue : touchRight

  const exhaleLabelBottom = BOTTOM_INSET + (1 - P0_FRAC.y) * CURVE_BOX_H
    - TRACK_THICKNESS / 2 - EXHALE_LABEL_GAP

  return (
    <div style={{ position: 'absolute', inset: 0, transform: `translateY(-${shiftUp}px)` }}>
      <style>{cometCss}</style>
      <DiagonalTrack sliderRef={leftRef} value={leftVal} side="left" labelsOnly={labelsOnly} hint={hint} hintOpacity={hintOpacity} hintBeat={hintBeat} />
      <DiagonalTrack sliderRef={rightRef} value={rightVal} side="right" labelsOnly={labelsOnly} hint={hint} hintOpacity={hintOpacity} hintBeat={hintBeat} />
      {labelsOnly ? (
        <>
          <span style={{ ...inhaleLabelLook, bottom: STACK_INHALE_BOTTOM - shiftUp, left: '50%', transform: 'translateX(-50%)' }}>
            inhale
          </span>
          <span style={{ ...exhaleLabelLook, bottom: STACK_EXHALE_BOTTOM - shiftUp, left: '50%', transform: 'translateX(-50%)' }}>
            exhale
          </span>
        </>
      ) : (
        <span style={{ ...exhaleLabelLook, bottom: exhaleLabelBottom, left: '50%', transform: 'translate(-50%, 100%)' }}>
          exhale
        </span>
      )}
      <span style={{ ...holdStyle('out'), bottom: BOTTOM_INSET + CURVE_BOX_H - HOLD_OUT_TOP_Y - LABEL_SIZE, left: '50%', transform: 'translateX(-50%)' }}>
        hold
      </span>
    </div>
  )
}
