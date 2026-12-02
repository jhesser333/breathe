import { useEffect, useRef, useState } from 'react'
import { OUTLINE_SHADOW } from './TutorialText'

// Levels mode: in-world cues instead of instructions.
//   LevelHint  -- the "do this" cue for Touch the Screen and Tilt Your Phone
//                 (the sliders draw their own comet, see SlidersDiagonal).
//   LevelBadge -- a quiet row of level dots under the mode caption, with the
//                 level's name fading in under them as each level starts.

const NAME_SIZE = 30   // = App's TEXT_SIZE_TUTORIAL (the Inhale / Exhale words)
const OPACITY_FADE_S = 1   // the schedule's opacity steps ease over this (App, CUE_* in levels.js)
const PRIMARY = 'rgb(var(--live-primary-rgb, 141, 177, 161))'
const GLOW = 'rgba(var(--live-primary-rgb, 141, 177, 161), 0.5)'

// A started loop always plays to its end: a new direction (or hiding) is
// taken only at the loop's end, where it has faded itself out, and the next
// loop starts from its beginning (its own fade-in). The overall opacity
// follows the cue's schedule.
const css = `
@keyframes level-press-up {
  0% { transform: scale(0.6); opacity: 0; }
  25% { opacity: 0.9; }
  75% { opacity: 0.9; }
  100% { transform: scale(1.2); opacity: 0; }
}
@keyframes level-press-down {
  0% { transform: scale(1.2); opacity: 0; }
  25% { opacity: 0.9; }
  75% { opacity: 0.9; }
  100% { transform: scale(0.6); opacity: 0; }
}
@keyframes level-tilt-up {
  0% { transform: rotateX(70deg); opacity: 0; }
  15% { transform: rotateX(70deg); opacity: 1; }
  70% { transform: rotateX(0deg); opacity: 1; }
  85% { transform: rotateX(0deg); opacity: 1; }
  100% { transform: rotateX(0deg); opacity: 0; }
}
@keyframes level-tilt-down {
  0% { transform: rotateX(0deg); opacity: 0; }
  15% { transform: rotateX(0deg); opacity: 1; }
  70% { transform: rotateX(70deg); opacity: 1; }
  85% { transform: rotateX(70deg); opacity: 1; }
  100% { transform: rotateX(70deg); opacity: 0; }
}
`
const PRESS_S = 2
const TILT_S = 3

// kind: 'touch' | 'tilt'. dir: 'up' (inhale) | 'down' (exhale) | null = hidden.
// opacity: the schedule's step (0-1). bottom: px from the screen's bottom to
// the cue's center (App centers it in the gap between the two slider tracks;
// it may overlap them).
const BOX = 225
const RING = 165
const PHONE_W = 84
const PHONE_H = 150
const BORDER = 4

function Ring({ which }) {
  return (
    <div style={{
      width: RING, height: RING, borderRadius: '50%',
      border: `${BORDER}px solid ${PRIMARY}`, boxShadow: `0 0 24px ${GLOW}, inset 0 0 24px ${GLOW}`,
      animation: `level-press-${which} ${PRESS_S}s ease-in-out infinite`,
    }} />
  )
}

function Phone({ which }) {
  // A phone rocking from flat (foreshortened) up to facing you (inhale), or back down (exhale).
  return (
    <div style={{ perspective: 480 }}>
      <div style={{
        width: PHONE_W, height: PHONE_H, borderRadius: 16,
        border: `${BORDER}px solid ${PRIMARY}`, boxShadow: `0 0 21px ${GLOW}`,
        transformOrigin: '50% 100%',
        animation: `level-tilt-${which} ${TILT_S}s ease-in-out infinite`,
        position: 'relative', willChange: 'transform, opacity',
      }}>
        <div style={{ position: 'absolute', bottom: 10, left: '50%', width: 21, height: 4, marginLeft: -10.5, borderRadius: 2, background: PRIMARY }} />
      </div>
    </div>
  )
}

// The direction shown, latched: it changes only at a loop's end.
// (Exported for SlidersDiagonal's comet.)
export function useLoopLatch(dir) {
  const [shown, setShown] = useState(dir)
  const dirRef = useRef(dir)
  dirRef.current = dir
  // Nothing playing: start straight away.
  useEffect(() => { if (shown === null && dir !== null) setShown(dir) }, [dir, shown])
  const onLoopEnd = () => { if (dirRef.current !== shown) setShown(dirRef.current) }
  return [shown, onLoopEnd]
}

export function LevelHint({ kind, dir, opacity = 1, bottom }) {
  const [shown, onLoopEnd] = useLoopLatch(dir)
  // Back from fully faded out: the loop starts again from its beginning.
  const [run, setRun] = useState(0)
  const zeroAtRef = useRef(opacity > 0 ? null : performance.now())
  useEffect(() => {
    if (opacity <= 0) { if (zeroAtRef.current === null) zeroAtRef.current = performance.now() }
    else {
      if (zeroAtRef.current !== null && performance.now() - zeroAtRef.current >= OPACITY_FADE_S * 1000) setRun((r) => r + 1)
      zeroAtRef.current = null
    }
  }, [opacity])
  const Glyph = kind === 'touch' ? Ring : kind === 'tilt' ? Phone : null
  if (!Glyph) return null
  return (
    <div style={{
      position: 'absolute', bottom, left: '50%', transform: 'translate(-50%, 50%)',
      width: BOX, height: BOX, pointerEvents: 'none', zIndex: 99,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      opacity, transition: `opacity ${OPACITY_FADE_S}s ease-in-out`,
    }} onAnimationIteration={onLoopEnd}>
      <style>{css}</style>
      {shown && <Glyph key={`${shown}-${run}`} which={shown} />}
    </div>
  )
}

// count: number of levels; index: current (0-based, -1 = none). nameVisible
// fades the name in and out.
export function LevelBadge({ count, index, name, nameVisible, top }) {
  if (index < 0) return null
  return (
    <div style={{
      position: 'absolute', top, left: '50%', transform: 'translateX(-50%)',
      display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10,
      pointerEvents: 'none', fontFamily: 'sans-serif',
    }}>
      <div style={{ display: 'flex', gap: 8 }}>
        {Array.from({ length: count }, (_, i) => (
          <div key={i} style={{
            width: 7, height: 7, borderRadius: '50%',
            background: i <= index ? PRIMARY : 'transparent',
            border: `1px solid ${PRIMARY}`,
            opacity: i === index ? 1 : i < index ? 0.6 : 0.35,
            boxShadow: i === index ? `0 0 8px ${GLOW}` : 'none',
            transition: 'all 1.5s ease',
          }} />
        ))}
      </div>
      {/* The same look as the Inhale / Exhale words (TutorialText). */}
      <div style={{
        color: 'var(--live-text-color, rgba(255,255,255,0.9))', fontSize: NAME_SIZE,
        fontWeight: 700, lineHeight: 1.2, textShadow: OUTLINE_SHADOW,
        opacity: nameVisible ? 1 : 0, transition: 'opacity 1.5s ease',
      }}>
        {name}
      </div>
    </div>
  )
}
