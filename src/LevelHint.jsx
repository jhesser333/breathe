import { useEffect, useRef, useState } from 'react'
import { OUTLINE_SHADOW } from './TutorialText'
import { CUE_SWAP_S, CUE_GAP_S } from './levels'

// Levels mode: in-world cues instead of instructions.
//   LevelHint  -- the "do this" cue for Touch the Screen and Tilt Your Phone
//                 (the sliders draw their own comet, see SlidersDiagonal).
//   LevelBadge -- a quiet row of level dots under the mode caption, with the
//                 level's name fading in under them as each level starts.

const NAME_SIZE = 30   // = App's TEXT_SIZE_TUTORIAL (the Inhale / Exhale words)
const OPACITY_FADE_S = 1   // the schedule's opacity steps ease over this (App, CUE_* in levels.js)
const PRIMARY = 'rgb(var(--live-primary-rgb, 141, 177, 161))'
const GLOW = 'rgba(var(--live-primary-rgb, 141, 177, 161), 0.5)'

// The Touch / Tilt cue is a continuous stream: STREAM_COPIES copies of the
// icon on one STREAM_S loop, each STREAM_S / STREAM_COPIES behind the next
// (negative delays, so the stream is already full whenever it shows). Each
// copy fades itself in and out inside its loop, so the stream never has to
// finish: both directions stay mounted. When the direction changes, the old
// stream fades all the way out (CUE_SWAP_S), the cue rests CUE_GAP_S, then the
// new one fades in; the whole cue fades with the schedule.
const STREAM_S = 6
const STREAM_COPIES = 3
// Touch: inhale (press) ripples gather in, big to small; exhale (lift) spread out.
// Tilt: the phones tip in place, pivoting on their bottom edge.
export const rippleCss = `
@keyframes level-ripple-up {
  0% { transform: scale(1.4); opacity: 0; }
  20% { opacity: 0.9; }
  55% { opacity: 0.9; }
  100% { transform: scale(0.5); opacity: 0; }
}
@keyframes level-ripple-down {
  0% { transform: scale(0.5); opacity: 0; }
  20% { opacity: 0.9; }
  55% { opacity: 0.9; }
  100% { transform: scale(1.4); opacity: 0; }
}
@keyframes level-parade-up {
  0% { transform: perspective(300px) rotateX(70deg); opacity: 0; }
  20% { opacity: 1; }
  80% { opacity: 1; }
  100% { transform: perspective(300px) rotateX(0deg); opacity: 0; }
}
@keyframes level-parade-down {
  0% { transform: perspective(300px) rotateX(0deg); opacity: 0; }
  20% { opacity: 1; }
  80% { opacity: 1; }
  100% { transform: perspective(300px) rotateX(70deg); opacity: 0; }
}
`

// kind: 'touch' | 'tilt'. dir: 'up' (inhale) | 'down' (exhale) | null = hidden.
// opacity: the schedule's step (0-1). bottom: px from the screen's bottom to
// the cue's center (App centers it in the gap between the two slider tracks;
// it may overlap them).
const BOX = 225
const RING = 165
const PHONE_W = 84
const PHONE_H = 150
const BORDER = 4

function RingBody({ animation, ring = RING }) {
  return (
    <div style={{
      position: 'absolute',
      width: ring, height: ring, borderRadius: '50%',
      border: `${BORDER}px solid ${PRIMARY}`, boxShadow: `0 0 24px ${GLOW}, inset 0 0 24px ${GLOW}`,
      animation, opacity: 0,
    }} />
  )
}

// A phone rocking from flat (foreshortened) up to facing you (inhale), or back
// down (exhale), pivoting on its bottom edge. The perspective is part of
// the transform itself (not the parent's), so the reclined pose looks the same
// at both ends of every loop.
function PhoneBody({ animation }) {   // (ring is ignored)
  return (
    <div style={{
      position: 'absolute',
      width: PHONE_W, height: PHONE_H, borderRadius: 16,
      border: `${BORDER}px solid ${PRIMARY}`, boxShadow: `0 0 21px ${GLOW}`,
      transformOrigin: '50% 100%', animation, opacity: 0,
      willChange: 'transform, opacity',
    }}>
      <div style={{ position: 'absolute', bottom: 10, left: '50%', width: 21, height: 4, marginLeft: -10.5, borderRadius: 2, background: PRIMARY }} />
    </div>
  )
}

// One direction's stream, (re)mounted each time it shows (LevelHint keys it
// by its run): the first copy starts from its start pose after `start` s and
// fades itself in as it begins to move; the others follow STREAM_S /
// STREAM_COPIES behind (waiting invisible at their 0% pose, fill backwards).
// Shown, the layer is on at once (the copies do the fading in); hidden, the
// whole stream fades out over CUE_SWAP_S, mid-motion.
// ring: the Touch ring's size (default RING; the Space Ship's slider uses a smaller one).
export function Stream({ kind, which, shown, start, ring }) {
  const Body = kind === 'touch' ? RingBody : PhoneBody
  const name = kind === 'touch' ? `level-ripple-${which}` : `level-parade-${which}`
  return (
    <div style={{
      position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
      opacity: shown ? 1 : 0,
      transition: shown ? 'none' : `opacity ${CUE_SWAP_S}s ease-in-out`,
    }}>
      {Array.from({ length: STREAM_COPIES }, (_, i) => (
        <Body key={i} ring={ring} animation={`${name} ${STREAM_S}s ease-in-out ${start + (i * STREAM_S) / STREAM_COPIES}s infinite backwards`} />
      ))}
    </div>
  )
}

// The direction shown, latched: it changes only at a loop's end.
// (Used by SlidersDiagonal's comet.)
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
  // Each direction's run (its stream's key) and start delay. A direction that
  // starts showing restarts from its first copy: straight away from hidden,
  // or on a swap (one direction straight to the other) once the old stream
  // has faded out and the cue has rested (CUE_SWAP_S + CUE_GAP_S).
  const prevDirRef = useRef(dir)
  const runRef = useRef({ up: { n: 0, start: 0 }, down: { n: 0, start: 0 } })
  if (dir !== prevDirRef.current) {
    if (dir !== null) runRef.current[dir] = { n: runRef.current[dir].n + 1, start: prevDirRef.current !== null ? CUE_SWAP_S + CUE_GAP_S : 0 }
    prevDirRef.current = dir
  }
  // Back from fully faded out (the schedule at 0 for its whole fade): restart too.
  const zeroAtRef = useRef(null)
  const now = performance.now()
  if (!(dir && opacity > 0)) { if (zeroAtRef.current === null) zeroAtRef.current = now }
  else {
    if (zeroAtRef.current !== null && now - zeroAtRef.current >= OPACITY_FADE_S * 1000 && prevDirRef.current === dir) {
      runRef.current[dir] = { n: runRef.current[dir].n + 1, start: 0 }
    }
    zeroAtRef.current = null
  }
  if (kind !== 'touch' && kind !== 'tilt') return null
  const runs = runRef.current
  return (
    <div style={{
      position: 'absolute', bottom, left: '50%', transform: 'translate(-50%, 50%)',
      width: BOX, height: BOX, pointerEvents: 'none', zIndex: 99,
      opacity: dir ? opacity : 0, transition: `opacity ${OPACITY_FADE_S}s ease-in-out`,
    }}>
      <style>{rippleCss}</style>
      <Stream key={`up-${runs.up.n}`} kind={kind} which="up" shown={dir === 'up'} start={runs.up.start} />
      <Stream key={`down-${runs.down.n}`} kind={kind} which="down" shown={dir === 'down'} start={runs.down.start} />
    </div>
  )
}

// count: number of levels; index: current (0-based, -1 = none); names: each
// level's name. nameVisible fades the big name in and out. top: px of the dot
// row. wordTop: CSS top of the Inhale / Exhale line's center (the big name
// sits directly above it, in front of the Morph). wordSize: the words' size.
const DOT_COL_PX = 104       // each dot's column (dot centers this far apart)
const DOT_LABEL_SIZE = 20    // 1.5x the Home / Restart buttons' text
const DOT_SIZE = 14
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
          <div key={i} style={{ width: DOT_COL_PX, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
            <div style={{
              width: DOT_SIZE, height: DOT_SIZE, borderRadius: '50%',
              background: i <= index ? PRIMARY : 'transparent',
              border: `1px solid ${PRIMARY}`,
              opacity: i === index ? 1 : i < index ? 0.6 : 0.35,
              boxShadow: i === index ? `0 0 16px ${GLOW}` : 'none',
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
