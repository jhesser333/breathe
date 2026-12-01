// Guided Breathing: Levels (mode 'levels'). Each level teaches one idea
// inside the world; the next grows out of it with no cover screen or
// Continue button. Wake and Count are built; after Count the session breathes
// freely with the count on (Listen and Slow come next). See docs/modes.md.
export const LEVELS = [
  { id: 'wake', name: 'Wake' },     // your input is your breath: the world lights up
  { id: 'count', name: 'Count' },   // breaths build something (5-breath cycle)
  { id: 'listen', name: 'Listen' }, // the bell and pace rings keep time
  { id: 'slow', name: 'Slow' },     // the pace eases to the target
]

// Wake
// Touch / Tilt cue: its center sits this far above the slider box's bottom
// (box px from the top = 80, in the gap between the tracks; see LevelHint).
export const HINT_GAP_BOTTOM = 136
export const WAKE_BREATHS = 3          // breaths to wake the world (Blow on the Mic: the mic check's 3 blows)
export const WAKE_CUE_BREATHS = 2     // Inhale/Exhale words and the quick cue last this many breaths
export const WAKE_STROKE = 0.25        // a breath = an inhale then an exhale each at least this far (0-1)
export const WAKE_TILT_STROKE_DEG = 10 // Tilt: the same, in degrees of raw tilt (works before the range is learned)
export const WAKE_DIM_BG = '#05050d'   // the background before it blooms to the palette's
export const WAKE_PROGRESS_CAP = 0.9   // the bloom stops here until the level is done
export const WAKE_BLOOM_S = 2.5        // done: the rest of the bloom and the sound fade up over this
export const WAKE_NEXT_MS = 3000       // done -> next level starts this long after
// Tilt range learning: each breath's lowest and highest tilt, averaged; the
// range used is pulled in by TILT_MARGIN of its span at each end.
export const TILT_MARGIN = 0.1
export const TILT_MIN_SPAN_DEG = 15    // smaller learned spans are ignored (keeps the old range)

// Count
export const COUNT_CYCLES = 2          // 5-breath cycles to complete the level (10 breaths)
export const COUNT_NEXT_MS = 4000      // last cycle's fall starts -> the next level's dot lights

// All levels
export const LEVEL_NAME_SHOW_MS = 3500 // the level's name shows this long under the dots
export const HINT_PAUSE_MS = 600       // Wake's first WAKE_CUE_BREATHS breaths: the cue shows after this long still
export const HINT_IDLE_MS = 5000       // later: the cue comes back after this long still
export const TILT_MOVE_DEG = 4         // Tilt: a change this big counts as moving (hides the cue)
