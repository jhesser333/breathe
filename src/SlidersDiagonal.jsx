import { useEffect, useMemo, useRef } from 'react'
import { useTouchSlider } from './useTouchSlider'
import { useLoopLatch } from './LevelHint'
import { UI_EDGE, UI_INTERIOR, UI_FILL, UI_THUMB, UI_THUMB_GLOW } from './uiColors'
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
// between Home and Restart on their bottom line (measured from the screen's
// bottom, so the layer's shiftUp is taken back out).
const STACK_EXHALE_BOTTOM = 16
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

// Levels hint (hint 'up' / 'down'): a soft comet of light runs along both
// tracks toward the end to move to, looping. pathLength 100 normalizes the dash.
const COMET_LEN = 18
const COMET_S = 3.6       // one run along the track (was 1.8: half as fast)
const COMET_GAP_S = 1     // a pause, off the track, between runs
const COMET_FADE_S = 0.5  // fades out over the end of each run, instead of popping off
const COMET_LOOP_S = COMET_S + COMET_GAP_S
const pct = (s) => (100 * s / COMET_LOOP_S).toFixed(2)
// One set of keyframes per direction (the run, then the pause), so the fade
// is always at the run's end. Opacity is stroke-opacity, leaving the element's
// opacity to the cue schedule.
const cometKeyframes = (name, from, to) => `@keyframes ${name} {
  0% { stroke-dashoffset: ${from}; stroke-opacity: 1; }
  ${pct(COMET_S - COMET_FADE_S)}% { stroke-opacity: 1; }
  ${pct(COMET_S)}% { stroke-dashoffset: ${to}; stroke-opacity: 0; }
  100% { stroke-dashoffset: ${to}; stroke-opacity: 0; }
}`
const HINT_FADE_S = 1   // the cue schedule's opacity steps (App, CUE_* in levels.js)
const cometCss = cometKeyframes('slider-comet-up', COMET_LEN, -100) + cometKeyframes('slider-comet-down', -100, COMET_LEN)

function DiagonalTrack({ sliderRef, value, side, labelsOnly, hint: hintDir, hintOpacity }) {
  // A started comet always runs to its end (off the track): a new direction
  // or hiding is taken only then.
  const [hint, onLoopEnd] = useLoopLatch(hintDir)
  const isLeft = side === 'left'
  const w = CURVE_BOX_W, h = CURVE_BOX_H

  const { totalLength } = useMemo(() => sampleCurve(side, w, h), [side])
  const pathD = useMemo(() => getPathD(side, w, h), [side])
  const edgeMaskId = `slider-edge-${side}`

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
          </defs>
          <path d={pathD} style={{ stroke: UI_EDGE }} strokeWidth={TRACK_THICKNESS + 2}
                strokeLinecap="round" fill="none" mask={`url(#${edgeMaskId})`} />
          <path d={pathD} style={{ stroke: UI_INTERIOR }} strokeWidth={TRACK_THICKNESS}
                strokeLinecap="round" fill="none" />
          <path d={pathD} style={{ stroke: UI_FILL }} strokeWidth={TRACK_THICKNESS}
                strokeLinecap="round" fill="none"
                strokeDasharray={`${dashLength} ${totalLength}`} strokeDashoffset={0} />
          <path d={pathD} pathLength={100} stroke={UI_THUMB} strokeWidth={TRACK_THICKNESS * 0.5}
                strokeLinecap="round" fill="none" strokeDasharray={`${COMET_LEN} 200`}
                style={{
                  opacity: hint ? 0.9 * hintOpacity : 0, transition: `opacity ${HINT_FADE_S}s ease-in-out`,
                  filter: `drop-shadow(0 0 6px ${UI_THUMB_GLOW})`,
                  // Starts from the beginning when shown or turned around (the latch switches at a loop's end).
                  animation: hint ? `slider-comet-${hint} ${COMET_LOOP_S}s ease-in-out infinite` : 'none',
                }} onAnimationIteration={onLoopEnd} />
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
// "inhale" over "exhale" stacked between Home and Restart.
// hint ('up' | 'down' | null): Levels' in-world cue, see DiagonalTrack.
export default function SlidersDiagonal({ onLeft, onRight, leftRawRef, rightRawRef, shiftUp = 0, disabledRef = null, drivenValue = null, labelsOnly = false, hint = null, hintOpacity = 1 }) {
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
      <DiagonalTrack sliderRef={leftRef} value={leftVal} side="left" labelsOnly={labelsOnly} hint={hint} hintOpacity={hintOpacity} />
      <DiagonalTrack sliderRef={rightRef} value={rightVal} side="right" labelsOnly={labelsOnly} hint={hint} hintOpacity={hintOpacity} />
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
