import OptionsNav from './OptionsNav'

function optionBtn(selected, palette) {
  return {
    width: '100%', maxWidth: 320,
    padding: '20px 24px',
    background: selected ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.05)',
    border: selected ? '1px solid rgba(255,255,255,0.55)' : '1px solid rgba(255,255,255,0.15)',
    borderRadius: 12,
    cursor: 'pointer', textAlign: 'left',
    color: palette.textColor, fontFamily: 'sans-serif',
  }
}

// Art Options cards. Space Ship is a Home mode now ("Mic Input: Space
// Ship"), not an art option; A, C and E stay hidden.
const SHAPES = [
  { id: 'b', label: 'Morphing Cube with Targets' },
  { id: 'd', label: 'Morphing Sphere that Disappears' },
  { id: 'f', label: 'Hot Air Balloon (in-progress)' },
  { id: 'g', label: 'Paper Airplane (in-progress)' },
  { id: 'h', label: 'Balloon (in-progress)' },
  { id: 'i', label: 'Input Test' },
]
// locked: the Space Ship mode is selected on Home (it has its own art), so
// every card is dimmed; the pick stays saved for the Guided modes.
const DISABLED_STYLE = { opacity: 0.4, cursor: 'default' }
export const SHIP_LOCK_NOTE = 'Mic Input: Space Ship uses its own art and the mic. Choose a Guided Breathing mode on Home to use these options.'

export default function PersonalizeScreen({ shapeOption, locked = false, onSelectShape, onSelectMode, onStart, onControlOptions, modeLabel, palette }) {
  return (
    <div style={{
      position: 'fixed', inset: 0,
      background: palette.background,
      display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'flex-start',
      gap: 16, padding: 32, paddingTop: 60, paddingBottom: 150,
      fontFamily: 'sans-serif',
    }}>
      <h1 style={{ color: palette.primaryColor, fontSize: 24, fontWeight: 300, letterSpacing: '0.1em', margin: '0 0 16px' }}>
        ART OPTIONS
      </h1>
      {locked && (
        <div style={{ maxWidth: 320, fontSize: 13, color: palette.primaryColor, textAlign: 'center' }}>{SHIP_LOCK_NOTE}</div>
      )}
      <div style={{
        width: '100%', maxWidth: 320,
        height: 380,
        overflowY: 'auto', WebkitOverflowScrolling: 'touch',
        display: 'flex', flexDirection: 'column', gap: 16,
      }}>
        {SHAPES.map(({ id, label }) => (
          <button key={id}
            style={{ ...optionBtn(shapeOption === id, palette), ...(locked ? DISABLED_STYLE : null) }}
            onClick={locked ? undefined : () => onSelectShape(id)}>
            <div style={{ fontSize: 17, fontWeight: 500 }}>{label} {shapeOption === id && '✓'}</div>
          </button>
        ))}
      </div>

      <OptionsNav
        onHome={onSelectMode}
        onStart={onStart}
        otherLabel="Control Options"
        onOther={onControlOptions}
        modeLabel={modeLabel}
        palette={palette}
      />
    </div>
  )
}
