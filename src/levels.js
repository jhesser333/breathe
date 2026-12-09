// Guided Breathing: Levels (mode 'levels'). Each level teaches one idea
// inside the world; the next grows out of it with no cover screen or
// Continue button. See docs/modes.md.
export const LEVELS = [
  { id: 'wake', name: 'Breathe' },  // your input is your breath: the world lights up (id 'wake' kept in code)
  { id: 'count', name: 'Count' },   // breaths build something (5-breath cycle)
  { id: 'sync', name: 'Sync' },     // the bell and pace rings keep time at 6-6
]

// Wake
// Touch / Tilt cue: its center sits this far above the slider box's bottom
// (box px from the top = 80, in the gap between the tracks; see LevelHint).
export const HINT_GAP_BOTTOM = 212   // 136 + ~2 cm (76 CSS px) higher
export const WAKE_BREATHS = 2          // breaths to wake the world (Blow on the Mic: the mic check's own blows)
// The Inhale/Exhale words' level for each Breathe breath (0 after the list).
// Repeat rounds (back from Sync): words on the first breath only. Being still
// (the cue's reminder) brings them back with the cue.
export const WAKE_WORD_LEVELS = [1, 0.5, 0.1]
export const WAKE_WORD_LEVELS_REPEAT = [1]
export const WAKE_LEVEL_BREATHS = 5    // Breathe ends after this many breaths (the bloom is done after WAKE_BREATHS)
export const WAKE_LEVEL_BREATHS_REPEAT = 3   // ...on repeat rounds (back from Sync)
// The words (Breathe; Sync uses the fades): a word is triggered when the breath
// reaches the end (WORD_END_HIGH / LOW) or turns back from it, shows
// WORD_DELAY_MS later, eases in over WORD_FADE_IN_S, and once in and the
// breath has left that end, eases out over WORD_FADE_OUT_S.
export const WORD_END_HIGH = 0.95
export const WORD_END_LOW = 0.05
export const WORD_DELAY_MS = 1000
export const WORD_FADE_IN_S = 1
export const WORD_FADE_OUT_S = 3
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
// Tilt starting up (breath >= TILT_SETTLE_ABOVE at the first reading, i.e.
// anywhere but flat): an
// Exhale step first, nothing counted. It ends at CUE_FLIP_LOW, or once the
// phone has tilted down WAKE_TILT_STROKE_DEG and turns back up this far.
export const TILT_SETTLE_ABOVE = 0.05   // = CUE_FLIP_LOW
export const SETTLE_TURN_DEG = 3

// Count
export const COUNT_CYCLES = 1          // 5-breath cycles to complete the level (5 breaths)
// (Count's last cycleDone, breath 5's Exhale, starts Sync at once: its header
// shows over that exhale and the next inhale is Sync's piece 1.)

// Sync: the bell and pace rings at 6 s in / 6 s out, starting on the
// user's next inhale (a turnaround past PACE_DEADBAND). The 3D scene loses
// its color (HueSaturation post-process) while the breath is out of step with
// the pace and gets it back in step
// while the breath tracks the pace; it carries on with no end.
export const PACE_DEADBAND = 0.08
export const SYNC_INHALE_S = 6
export const SYNC_EXHALE_S = 6
// In step = the breath is near where the pace is, or was / will be within
// SYNC_TIME_SLOP_S (early or late is fine). Within SYNC_VALUE_SLOP counts as
// exact; past it, sync falls to 0 over SYNC_TOLERANCE more.
export const SYNC_TIME_SLOP_S = 1.5
export const SYNC_TIME_SAMPLES = 7     // pace positions sampled across that window
export const SYNC_VALUE_SLOP = 0.15
export const SYNC_TOLERANCE = 0.5
export const SYNC_SMOOTH_S = 1         // syncRef follows the moment's sync with this time constant
export const SYNC_DESAT_MAX = 0.8      // out of step: the scene this much desaturated (0-1)
export const SYNC_DRAIN_S = 5          // out of step: the color drains with this time constant (slow to decide)
export const SYNC_RECOVER_S = 1.5      // back in step: the color returns with this one (quick to forgive)
export const SYNC_WORD_BREATHS = 2     // "Inhale" / "Exhale" with the bells for this many paced breaths
export const SYNC_WORD_SHOW_FRAC = 0.5 // each word starts its 3 s fade-out at this fraction of its phase (gone by the next bell)

// Sync starts once the user is exhaling: its dot, header and resting pace
// rings fade in together (the rings over SYNC_ART_FADE_S, the header's 1.5 s),
// and the pace's first bell and "Inhale" come on the inhale that follows.
export const SYNC_ART_FADE_S = 1.5
// Sync ends after SYNC_CYCLES 5-breath cycles: no next set shows, and the
// pace's next Exhale carries the new round in. Over that exhale the pace
// rings fade out, the world dims (smootherstep) and the sound fades; Breathe
// starts OUTRO_END_EARLY_MS before it ends (so no Inhale bell rings), in the
// next palette and sound group, and its breaths bloom it again. (In Levels the
// palette and sound change only there, not every 5 breaths.)
export const SYNC_CYCLES = 1
export const OUTRO_END_EARLY_MS = 100
// Each new round moves to the next art (Levels always starts on the first);
// the palette changes only when the cycle comes back to the first art.
export const LEVEL_ART_CYCLE = ['d', 'b', 'f']   // Morphing Sphere, Morphing Cube, Hot Air Balloon
// The art swap is veiled: the art fades out (to the background) over
// ART_FADE_OUT_S ending as the swap happens, and the new one fades in over
// ART_FADE_IN_S while the camera glides.
export const ART_FADE_OUT_S = 1
export const ART_FADE_IN_S = 3   // the camera glide's length

// All levels
export const LEVEL_NAME_SHOW_MS = 3500 // the level's name shows this long under the dots
// The control cue (Touch ring, Tilt phone, slider comet): full as Breathe
// starts (and through Tilt's Exhale-first step), then every inhale start after
// the first lowers it 1 / (Breathe's breaths - 1), so it's gone as Breathe's
// last breath begins, before Count. Still for CUE_REMIND_MS while it's below full (any
// level, Sync too) brings it back at full; moving again, it fades out over
// CUE_RETURN_BREATHS inhale starts.
export const CUE_RETURN_BREATHS = 2
export const CUE_REMIND_MS = 3000
export const CUE_DEADBAND = 0.08       // inhale-start detection for the cue's breath count
// The cue flips at the ends: toward Exhale once the breath reaches CUE_FLIP_HIGH,
// back toward Inhale at CUE_FLIP_LOW (the slider comet's next run starts then).
export const CUE_FLIP_HIGH = 0.95
export const CUE_FLIP_LOW = 0.05
// Touch / Tilt cue streams: as the cue flips, the old direction fades out over
// CUE_SWAP_S, the cue rests CUE_GAP_S, then the new one fades in over CUE_SWAP_S.
export const CUE_SWAP_S = 0.75
export const CUE_GAP_S = 1
export const TILT_MOVE_DEG = 4         // Tilt: a change this big counts as moving (hides the cue)
