// Levels mode: in-world cues instead of instructions.
//   LevelHint  -- the "do this" cue for Touch the Screen and Tilt Your Phone
//                 (the sliders draw their own comet, see SlidersDiagonal).
//   LevelBadge -- a quiet row of level dots under the mode caption, with the
//                 level's name fading in under them as each level starts.

const HINT_FADE_S = 0.6
const PRIMARY = 'rgb(var(--live-primary-rgb, 141, 177, 161))'
const GLOW = 'rgba(var(--live-primary-rgb, 141, 177, 161), 0.5)'

// Each direction has its own always-running loop, and switching direction
// (or showing / hiding) crossfades between them, so a change never restarts
// an animation mid-move. Each loop fades itself in at its start and out at its
// end, so the jump back to the start is never seen.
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
// bottom: px from the screen's bottom to the cue's center (App centers it in
// the gap between the two slider tracks; it may overlap them).
const BOX = 150
const RING = 110
const PHONE_W = 56
const PHONE_H = 100

function Ring({ which }) {
  return (
    <div style={{
      width: RING, height: RING, borderRadius: '50%',
      border: `3px solid ${PRIMARY}`, boxShadow: `0 0 16px ${GLOW}, inset 0 0 16px ${GLOW}`,
      animation: `level-press-${which} ${PRESS_S}s ease-in-out infinite`,
    }} />
  )
}

function Phone({ which }) {
  // A phone rocking from flat (foreshortened) up to facing you (inhale), or back down (exhale).
  return (
    <div style={{ perspective: 320 }}>
      <div style={{
        width: PHONE_W, height: PHONE_H, borderRadius: 11,
        border: `3px solid ${PRIMARY}`, boxShadow: `0 0 14px ${GLOW}`,
        transformOrigin: '50% 100%',
        animation: `level-tilt-${which} ${TILT_S}s ease-in-out infinite`,
        position: 'relative', willChange: 'transform, opacity',
      }}>
        <div style={{ position: 'absolute', bottom: 7, left: '50%', width: 14, height: 3, marginLeft: -7, borderRadius: 2, background: PRIMARY }} />
      </div>
    </div>
  )
}

export function LevelHint({ kind, dir, bottom }) {
  const Glyph = kind === 'touch' ? Ring : kind === 'tilt' ? Phone : null
  if (!Glyph) return null
  return (
    <div style={{
      position: 'absolute', bottom, left: '50%', transform: 'translate(-50%, 50%)',
      width: BOX, height: BOX, pointerEvents: 'none', zIndex: 99,
    }}>
      <style>{css}</style>
      {['up', 'down'].map((which) => (
        <div key={which} style={{
          position: 'absolute', inset: 0,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          opacity: dir === which ? 1 : 0, transition: `opacity ${HINT_FADE_S}s ease`,
        }}>
          <Glyph which={which} />
        </div>
      ))}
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
      <div style={{
        color: 'var(--live-text-color, rgba(255,255,255,0.7))', fontSize: 22,
        letterSpacing: '0.2em', textTransform: 'uppercase',
        opacity: nameVisible ? 0.85 : 0, transition: 'opacity 1.5s ease',
      }}>
        {name}
      </div>
    </div>
  )
}
