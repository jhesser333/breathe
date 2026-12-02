// Guided Breathing: Levels (mode 'levels'). Each level teaches one idea
// inside the world; the next grows out of it with no cover screen or
// Continue button. Wake, Count and Listen are built; after Listen the pace
// carries on at the user's own pace (Slow comes next). See docs/modes.md.
export const LEVELS = [
  { id: 'wake', name: 'Wake' },     // your input is your breath: the world lights up
  { id: 'count', name: 'Count' },   // breaths build something (5-breath cycle)
  { id: 'listen', name: 'Listen' }, // the bell and pace rings keep time
  { id: 'slow', name: 'Slow' },     // the pace eases to the target
]

// Wake
// Touch / Tilt cue: its center sits this far above the slider box's bottom
// (box px from the top = 80, in the gap between the tracks; see LevelHint).
export const HINT_GAP_BOTTOM = 174   // 136 + ~1 cm (38 CSS px) higher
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

// Listen: the bell and pace rings start at the user's own pace, measured
// from their breath turnarounds in Wake and Count (median of the last
// PACE_SAMPLES inhales / exhales, each clamped to PACE_MIN_S..PACE_MAX_S; 4 s
// if there aren't enough), on their next inhale. A paced breath is "in sync"
// when the breath tracked the pace closely enough on average over it.
export const PACE_DEADBAND = 0.08
export const PACE_SAMPLES = 4
export const PACE_MIN_S = 2
export const PACE_MAX_S = 10
export const PACE_FALLBACK_S = 4
export const SYNC_TOLERANCE = 0.35     // |breath - pace| at which the moment's sync reaches 0 (1 = exact)
export const SYNC_SMOOTH_S = 0.6       // the shimmer follows sync with this time constant
export const SYNC_BREATH_MIN = 0.6     // a paced breath with average sync at least this counts as in sync
export const LISTEN_SYNC_BREATHS = 5   // in-sync breaths to complete Listen
export const LISTEN_WORD_BREATHS = 2   // "Inhale" / "Exhale" with the bells for this many paced breaths
export const LISTEN_WORD_FADE_MS = 800
export const LISTEN_WORD_SHOW_FRAC = 0.7   // each word fades out at this fraction of its phase
export const LISTEN_NEXT_MS = 2000     // Listen complete -> the next level's dot lights

// All levels
export const LEVEL_NAME_SHOW_MS = 3500 // the level's name shows this long under the dots
// The control cue (Touch ring, Tilt phone, slider comet): it plays
// nonstop from Wake through Count's first CUE_FULL_COUNT_BREATHS breaths,
// then each breath (inhale start) lowers it CUE_FADE_STEP until it's gone.
// Still for CUE_REMIND_MS while it's below full brings it back at full for
// one breath, then it fades by the same steps. A started loop always plays
// to its end (LevelHint, SlidersDiagonal).
export const CUE_FULL_COUNT_BREATHS = 5
export const CUE_FADE_STEP = 0.25
export const CUE_REMIND_MS = 3000
export const CUE_DEADBAND = 0.08       // inhale-start detection for the cue's breath count
export const TILT_MOVE_DEG = 4         // Tilt: a change this big counts as moving (hides the cue)
