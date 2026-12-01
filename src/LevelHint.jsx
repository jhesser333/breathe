// Levels mode: in-world cues instead of instructions.
//   LevelHint  -- the "do this" cue for Touch the Screen and Tilt Your Phone
//                 (the sliders draw their own comet, see SlidersDiagonal).
//   LevelBadge -- a quiet row of level dots under the mode caption, with the
//                 level's name fading in under them as each level starts.

const HINT_FADE_S = 0.6
const PRIMARY = 'rgb(var(--live-primary-rgb, 141, 177, 161))'
const GLOW = 'rgba(var(--live-primary-rgb, 141, 177, 161), 0.5)'

const css = `
@keyframes level-press { 0% { transform: scale(0.55); opacity: 0; } 30% { opacity: 0.9; } 100% { transform: scale(1.25); opacity: 0; } }
@keyframes level-tilt { 0%, 15% { transform: rotateX(72deg); } 65%, 100% { transform: rotateX(0deg); } }
`

// kind: 'touch' | 'tilt'. dir: 'up' (inhale) | 'down' (exhale) | null = hidden.
export function LevelHint({ kind, dir, top = '24%' }) {
  const on = !!dir
  const reverse = dir === 'down'
  return (
    <div style={{
      position: 'absolute', top, left: '50%', transform: 'translate(-50%, -50%)',
      width: 120, height: 120, pointerEvents: 'none', zIndex: 99,
      opacity: on ? 1 : 0, transition: `opacity ${HINT_FADE_S}s ease`,
      display: 'flex', alignItems: 'center', justifyContent: 'center',
    }}>
      <style>{css}</style>
      {kind === 'touch' && (
        // Inhale: a ring blooms outward (press and hold). Exhale: it gathers
        // inward (let go).
        <div style={{
          width: 96, height: 96, borderRadius: '50%',
          border: `3px solid ${PRIMARY}`, boxShadow: `0 0 16px ${GLOW}, inset 0 0 16px ${GLOW}`,
          animation: 'level-press 1.8s ease-out infinite',
          animationDirection: reverse ? 'reverse' : 'normal',
        }} />
      )}
      {kind === 'tilt' && (
        // A phone rocking from flat (foreshortened) to upright facing you
        // (inhale), or back down (exhale).
        <div style={{ perspective: 260 }}>
          <div style={{
            width: 46, height: 82, borderRadius: 10,
            border: `3px solid ${PRIMARY}`, boxShadow: `0 0 14px ${GLOW}`,
            transformOrigin: '50% 100%',
            animation: 'level-tilt 2.4s ease-in-out infinite',
            animationDirection: reverse ? 'reverse' : 'normal',
            position: 'relative',
          }}>
            <div style={{ position: 'absolute', bottom: 6, left: '50%', width: 12, height: 3, marginLeft: -6, borderRadius: 2, background: PRIMARY }} />
          </div>
        </div>
      )}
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
