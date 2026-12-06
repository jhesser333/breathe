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
@keyframes level-press-sync-up {
  0% { transform: scale(0.6); opacity: 0.9; }
  100% { transform: scale(1.2); opacity: 0.9; }
}
@keyframes level-press-sync-down {
  0% { transform: scale(1.2); opacity: 0.9; }
  100% { transform: scale(0.6); opacity: 0.9; }
}
@keyframes level-tilt-up {
  0% { transform: perspective(480px) rotateX(70deg); opacity: 0; }
  15% { transform: perspective(480px) rotateX(70deg); opacity: 1; }
  70% { transform: perspective(480px) rotateX(0deg); opacity: 1; }
  85% { transform: perspective(480px) rotateX(0deg); opacity: 1; }
  100% { transform: perspective(480px) rotateX(0deg); opacity: 0; }
}
@keyframes level-tilt-down {
  0% { transform: perspective(480px) rotateX(0deg); opacity: 0; }
  15% { transform: perspective(480px) rotateX(0deg); opacity: 1; }
  70% { transform: perspective(480px) rotateX(70deg); opacity: 1; }
  85% { transform: perspective(480px) rotateX(70deg); opacity: 1; }
  100% { transform: perspective(480px) rotateX(70deg); opacity: 0; }
}
@keyframes level-tilt-sync-up {
  0% { transform: perspective(480px) rotateX(70deg); }
  100% { transform: perspective(480px) rotateX(0deg); }
}
@keyframes level-tilt-sync-down {
  0% { transform: perspective(480px) rotateX(0deg); }
  100% { transform: perspective(480px) rotateX(70deg); }
}
`
const PRESS_S = 6   // one Breathe / Count loop (Sync: one move per bell, its phase's length)
const TILT_S = 6   // one Breathe / Count loop (Sync: one tilt per bell, its phase's length)

// kind: 'touch' | 'tilt'. dir: 'up' (inhale) | 'down' (exhale) | null = hidden.
// opacity: the schedule's step (0-1). bottom: px from the screen's bottom to
// the cue's center (App centers it in the gap between the two slider tracks;
// it may overlap them).
const BOX = 225
const RING = 165
const PHONE_W = 84
const PHONE_H = 150
const BORDER = 4

function RingBody({ animation }) {
  return (
    <div style={{
      width: RING, height: RING, borderRadius: '50%',
      border: `${BORDER}px solid ${PRIMARY}`, boxShadow: `0 0 24px ${GLOW}, inset 0 0 24px ${GLOW}`,
      animation,
    }} />
  )
}

function Ring({ which }) {
  return <RingBody animation={`level-press-${which} ${PRESS_S}s ease-in-out infinite`} />
}

// Sync: one bloom (inhale) or gather (exhale) per bell over its phase, no fades.
function BeatRing({ which, seconds }) {
  return <RingBody animation={`level-press-sync-${which} ${seconds}s ease-in-out 1 forwards`} />
}

// A phone rocking from flat (foreshortened) up to facing you (inhale), or back
// down (exhale). The perspective is part of the transform itself (not the
// parent's), so the reclined pose looks the same at both ends of every loop.
function PhoneBody({ animation }) {
  return (
    <div style={{
      width: PHONE_W, height: PHONE_H, borderRadius: 16,
      border: `${BORDER}px solid ${PRIMARY}`, boxShadow: `0 0 21px ${GLOW}`,
      transformOrigin: '50% 100%', animation,
      position: 'relative', willChange: 'transform, opacity',
    }}>
      <div style={{ position: 'absolute', bottom: 10, left: '50%', width: 21, height: 4, marginLeft: -10.5, borderRadius: 2, background: PRIMARY }} />
    </div>
  )
}

function Phone({ which }) {
  return <PhoneBody animation={`level-tilt-${which} ${TILT_S}s ease-in-out infinite`} />
}

// Sync: one tilt per bell over its phase, no fades, so the phone rocks up and
// down in step with the pace (keyed by the beat, like SlidersDiagonal's BeatComet).
function BeatPhone({ which, seconds }) {
  return <PhoneBody animation={`level-tilt-sync-${which} ${seconds}s ease-in-out 1 forwards`} />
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

export function LevelHint({ kind, dir, opacity = 1, bottom, beat = null, beatS = TILT_S }) {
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
      {beat != null
        ? (dir && (kind === 'touch'
          ? <BeatRing key={`beat-${beat}`} which={dir} seconds={beatS} />
          : <BeatPhone key={`beat-${beat}`} which={dir} seconds={beatS} />))
        : shown && <Glyph key={`${shown}-${run}`} which={shown} />}
    </div>
  )
}

// count: number of levels; index: current (0-based, -1 = none); names: each
// level's name. nameVisible fades the big name in and out. top: px of the dot
// row. wordTop: CSS top of the Inhale / Exhale line's center (the big name
// sits directly above it, in front of the Morph). wordSize: the words' size.
const DOT_COL_PX = 72        // each dot's column (dot centers this far apart)
const DOT_LABEL_SIZE = 13    // = the Home / Restart buttons' text
const TEXT_COLOR = 'var(--live-text-color, rgba(255,255,255,0.9))'
export function LevelBadge({ count, index, names, nameVisible, top, wordTop, nameSize = NAME_SIZE, wordSize = NAME_SIZE }) {
  // Center-to-center: half the name's line plus half the words' line.
  const offset = (nameSize * 1.2 + wordSize * 1.2) / 2
  if (index < 0) return null
  return (
    <>
      <div style={{
        position: 'absolute', top, left: '50%', transform: 'translateX(-50%)',
        display: 'flex', pointerEvents: 'none', fontFamily: 'sans-serif',
      }}>
        {Array.from({ length: count }, (_, i) => (
          <div key={i} style={{ width: DOT_COL_PX, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
            <div style={{
              width: 7, height: 7, borderRadius: '50%',
              background: i <= index ? PRIMARY : 'transparent',
              border: `1px solid ${PRIMARY}`,
              opacity: i === index ? 1 : i < index ? 0.6 : 0.35,
              boxShadow: i === index ? `0 0 8px ${GLOW}` : 'none',
              transition: 'all 1.5s ease',
            }} />
            {/* The current level's name stays under its dot until the next level's fades in. */}
            <div style={{
              color: PRIMARY, fontSize: DOT_LABEL_SIZE, fontWeight: 700,
              letterSpacing: '0.03em', whiteSpace: 'nowrap',
              opacity: i === index ? 1 : 0, transition: 'opacity 1.5s ease',
            }}>
              {names[i]}
            </div>
          </div>
        ))}
      </div>
      {/* The big name: larger than the Inhale / Exhale words, in the live
          text color (the words take the primary), directly above them. */}
      <div style={{
        position: 'absolute', top: wordTop, left: 0, right: 0,
        transform: `translateY(calc(-50% - ${offset}px))`,
        textAlign: 'center', pointerEvents: 'none', zIndex: 100, fontFamily: 'sans-serif',
        color: TEXT_COLOR, fontSize: nameSize,
        fontWeight: 700, lineHeight: 1.2, textShadow: OUTLINE_SHADOW,
        opacity: nameVisible ? 1 : 0, transition: 'opacity 1.5s ease',
      }}>
        {names[index]}
      </div>
    </>
  )
}

// Levels' Inhale / Exhale words: both stacked in one spot, so one can ease
// out while the other eases in. words: { inhale: { op, s, ease }, exhale: ... }
// -- each word's target opacity and the transition to it (set at events by
// App, never per frame). top: CSS top of the line's center. In the primary
// (the level name takes the text color).
export function LevelWords({ words, top, size, inhaleText, exhaleText }) {
  const style = (w) => ({
    gridArea: '1 / 1', textAlign: 'center',
    color: PRIMARY, fontSize: size,
    fontWeight: 700, lineHeight: 1.2, textShadow: OUTLINE_SHADOW,
    opacity: w.op, transition: `opacity ${w.s}s ${w.ease}`,
  })
  return (
    <div style={{
      position: 'absolute', top, left: 0, right: 0, transform: 'translateY(-50%)',
      display: 'grid', justifyItems: 'center', pointerEvents: 'none', zIndex: 100, fontFamily: 'sans-serif',
    }}>
      <div style={style(words.inhale)}>{inhaleText}</div>
      <div style={style(words.exhale)}>{exhaleText}</div>
    </div>
  )
}
