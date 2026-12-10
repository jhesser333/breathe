import { useEffect, useRef, useState } from 'react'
import { UI_EDGE, UI_INTERIOR, UI_FILL, UI_THUMB, UI_THUMB_GLOW } from './uiColors'
import { TRACK_THICKNESS, THUMB_SIZE } from './diagonalCurveGeometry'
import { SHIP_SLIDER_BOTTOM, SHIP_SLIDER_H, SHIP_SLIDER_SIDE, SHIP_SLIDER_MIN_W } from './spaceshipJ'
import { Comet, cometCss } from './SlidersDiagonal'
import { Stream, rippleCss } from './LevelHint'

// Space Ship on the mic: a short horizontal slider centered just above
// Home/Restart (hidden during the mic check). Holding it (thumb or track) lets
// the mic hear the blow (useBreathControl's blowHeldRef); sliding it steers
// the ship (MorphJ reads shipSliderRef.x, -1 at the left end .. 1 at the
// right, null = centered). Let go, the thumb glides back to the center
// (lastX keeps the last held steer for the exit side; MorphJ clears both per ship).
// Cues (the Levels Touch ripples):
//   touch   -- the ship waits for the blow ('ready') and the slider isn't
//              held: ripples gather onto the thumb, and the Levels comets run
//              out from it both ways.
//   release -- the inhale ('inhale' / 'docking') while it's still held:
//              ripples spread out from the thumb.
// Each fades in and out over CUE_FADE_S.

const RING = 120             // the ripple ring (Levels' is 165): its smallest step meets the thumb
const CUE_BOX = 180
const CUE_FADE_S = 1         // = the Levels cue's opacity fade
const CUE_REST_S = 1         // hidden at least this long: the ripples restart from the first copy
const GLIDE_S = 0.15         // the thumb's ease back to center (time constant)
const sliderWidth = () => Math.max(SHIP_SLIDER_MIN_W, window.innerWidth - 2 * SHIP_SLIDER_SIDE)

// One cue's show/hide: back after a full fade-out and rest, its ripples
// restart from their first copy (a new run key).
function makeCueLatch() {
  return { shown: null, hiddenAt: -Infinity }
}
function stepCue(latch, show, now, setShown, setRun) {
  if (show === latch.shown) return
  if (show && now - latch.hiddenAt >= (CUE_FADE_S + CUE_REST_S) * 1000) setRun((n) => n + 1)
  if (!show) latch.hiddenAt = now
  latch.shown = show
  setShown(show)
}

export default function ShipSlider({ shipSliderRef, shipPaceRef }) {
  const boxRef = useRef(null)
  const [width, setWidth] = useState(sliderWidth)
  const [thumbPx, setThumbPx] = useState(null)   // thumb center, px from the box's left
  const [held, setHeld] = useState(false)
  const [touchShown, setTouchShown] = useState(false)
  const [touchRun, setTouchRun] = useState(0)
  const [releaseShown, setReleaseShown] = useState(false)
  const [releaseRun, setReleaseRun] = useState(0)
  const widthRef = useRef(width)
  widthRef.current = width

  useEffect(() => {
    const onResize = () => setWidth(sliderWidth())
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  // Thumb center range: half a track thickness in from each end.
  const minX = TRACK_THICKNESS / 2
  const maxX = width - TRACK_THICKNESS / 2

  // Touch: grab anywhere on the slider, the thumb jumps under the finger and follows it.
  const pointerRef = useRef(null)
  const setFromClient = (clientX) => {
    const r = boxRef.current.getBoundingClientRect()
    const w = widthRef.current
    const lo = TRACK_THICKNESS / 2, hi = w - TRACK_THICKNESS / 2
    const px = Math.min(hi, Math.max(lo, clientX - r.left))
    const x = ((px - lo) / Math.max(1, hi - lo)) * 2 - 1
    shipSliderRef.current.x = x
    shipSliderRef.current.lastX = x
  }
  const onDown = (e) => {
    if (pointerRef.current !== null) return
    pointerRef.current = e.pointerId
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* ignore */ }
    shipSliderRef.current.held = true
    setHeld(true)
    setFromClient(e.clientX)
  }
  const onMove = (e) => { if (e.pointerId === pointerRef.current) setFromClient(e.clientX) }
  const onUp = (e) => {
    if (e.pointerId !== pointerRef.current) return
    pointerRef.current = null
    shipSliderRef.current.held = false
    shipSliderRef.current.x = null   // the thumb glides back to the center
    setHeld(false)
  }

  // Each frame: draw the thumb from the ref (easing back to the center when
  // it's let go of and re-centered), and show the cue while waiting for the blow.
  useEffect(() => {
    let raf = 0
    let last = performance.now()
    let px = null
    const touchLatch = makeCueLatch()
    const releaseLatch = makeCueLatch()
    const tick = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      const w = widthRef.current
      const lo = TRACK_THICKNESS / 2, hi = w - TRACK_THICKNESS / 2
      const sl = shipSliderRef.current
      const target = lo + ((sl.x ?? 0) + 1) / 2 * (hi - lo)
      if (px === null || sl.held) px = target
      else px += (target - px) * (1 - Math.exp(-dt / GLIDE_S))
      setThumbPx((prev) => (prev === null || Math.abs(prev - px) > 0.3 ? px : prev))
      const phase = shipPaceRef.current.phase
      stepCue(touchLatch, phase === 'ready' && !sl.held, now, setTouchShown, setTouchRun)
      stepCue(releaseLatch, (phase === 'inhale' || phase === 'docking') && sl.held, now, setReleaseShown, setReleaseRun)
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [shipSliderRef, shipPaceRef])

  const tx = thumbPx ?? width / 2
  const cy = SHIP_SLIDER_H / 2
  const trackD = `M ${minX} ${cy} H ${maxX}`
  // The comets: from the thumb out to each end.
  const leftD = `M ${tx} ${cy} H ${minX}`
  const rightD = `M ${tx} ${cy} H ${maxX}`
  const fade = (on) => ({ opacity: on ? 1 : 0, transition: `opacity ${CUE_FADE_S}s ease-in-out` })
  const rippleBox = (on) => ({
    position: 'absolute', left: tx, top: cy, width: CUE_BOX, height: CUE_BOX,
    transform: 'translate(-50%, -50%)', pointerEvents: 'none', ...fade(on),
  })

  return (
    <div
      ref={boxRef}
      onPointerDown={onDown}
      onPointerMove={onMove}
      onPointerUp={onUp}
      onPointerCancel={onUp}
      style={{
        position: 'absolute',
        bottom: SHIP_SLIDER_BOTTOM,
        left: '50%', marginLeft: -width / 2,
        width, height: SHIP_SLIDER_H,
        touchAction: 'none', userSelect: 'none', cursor: 'pointer',
        pointerEvents: 'auto',
      }}
    >
      <style>{cometCss + rippleCss}</style>
      <svg width={width} height={SHIP_SLIDER_H} viewBox={`0 0 ${width} ${SHIP_SLIDER_H}`}
           style={{ position: 'absolute', inset: 0, overflow: 'visible', pointerEvents: 'none' }}>
        {/* Edge: a stroke 1px wider on each side, the track masked out of it (as the diagonal tracks). */}
        <defs>
          <mask id="ship-slider-edge" maskUnits="userSpaceOnUse" x={-width} y={-SHIP_SLIDER_H} width={width * 3} height={SHIP_SLIDER_H * 3}>
            <rect x={-width} y={-SHIP_SLIDER_H} width={width * 3} height={SHIP_SLIDER_H * 3} fill="white" />
            <path d={trackD} stroke="black" strokeWidth={TRACK_THICKNESS} strokeLinecap="round" fill="none" />
          </mask>
        </defs>
        <path d={trackD} style={{ stroke: UI_EDGE }} strokeWidth={TRACK_THICKNESS + 2}
              strokeLinecap="round" fill="none" mask="url(#ship-slider-edge)" />
        <path d={trackD} style={{ stroke: held ? UI_FILL : UI_INTERIOR, transition: 'stroke 0.15s ease' }} strokeWidth={TRACK_THICKNESS}
              strokeLinecap="round" fill="none" />
        <g style={fade(touchShown)}>
          {tx - minX > 1 && <Comet key="left" pathD={leftD} dir="up" />}
          {maxX - tx > 1 && <Comet key="right" pathD={rightD} dir="up" />}
        </g>
      </svg>
      {/* Touch: ripples gathering onto the thumb ("press here"). */}
      <div style={rippleBox(touchShown)}>
        <Stream key={touchRun} kind="touch" which="up" shown start={0} ring={RING} />
      </div>
      {/* Release: ripples spreading out from the thumb ("let go"). */}
      <div style={rippleBox(releaseShown)}>
        <Stream key={releaseRun} kind="touch" which="down" shown start={0} ring={RING} />
      </div>
      <div style={{
        position: 'absolute', left: tx, top: cy,
        transform: 'translate(-50%, -50%)',
        width: THUMB_SIZE, height: THUMB_SIZE, borderRadius: '50%',
        background: UI_THUMB,
        boxShadow: held ? `0 0 18px ${UI_THUMB_GLOW}` : `0 0 8px ${UI_THUMB_GLOW}`,
        transition: 'box-shadow 0.15s ease',
        pointerEvents: 'none',
      }} />
    </div>
  )
}
