// Breath audio: two looping crossfade pairs, played with the Web Audio API.
//
// Files live in public/audio and are named <pair>_<group><a|b>.wav:
//   pair  = 'slider' (driven by the left slider) or 'pace' (driven by the
//           app's paced breath)
//   group = 1, 2, 3... -- the audio moves to the next group with each
//           5-breath cycle, like the palettes and landscapes
//   a     = exhale / default, b = inhale
// The list of files is found at build time (vite.config.js, __AUDIO_FILES__).
//
// Each file loops sample-accurately (AudioBufferSourceNode.loop), and each
// pair layers them: a plays at full level all the time, and b fades in with
// the Inhale (0 -> 1) and back out with the Exhale.

/* global __AUDIO_FILES__ */
const AUDIO_FILES = typeof __AUDIO_FILES__ !== 'undefined' ? __AUDIO_FILES__ : []
const AUDIO_DIR = '/audio/'

const SMOOTHING_S = 0.03          // time constant for per-frame gain changes (no zipper noise)
const GROUP_FADE_S = 2            // crossfade between groups
const PACE_FADE_S = 2             // paced pair fades in/out when the pace starts/stops
const STOP_FADE_S = 0.5
// TEMP (testing): false = the slider pair (left slider) is silent. Set true to restore.
const SLIDER_PAIR_ENABLED = true
// false = the paced pair is off (only the slider pair plays). Set true to restore.
const PACE_PAIR_ENABLED = false
// Per-file volume (1 = as exported). Lets a file be balanced without
// re-exporting it. Names are case-insensitive.
const FILE_GAIN = {
  'slider_1a.wav': 3,      // ~twice as loud to the ear (+9.5 dB)
  'slider_3a.wav': 0.32,   // ~half as loud to the ear (-10 dB)
  'slider_3b.wav': 0.24,   // was 0.75; ~half as loud again (-10 dB)
}
const fileGain = (f) => FILE_GAIN[f.toLowerCase()] ?? 1
// Home screen: this slider group loops with both sides at full level (the
// app's full-Inhale sound), so people can set their volume before starting.
const HOME_GROUP = 3
const HOME_FADE_S = 1
const RESUME_CHECK_MS = 300      // still not running this long after resume() -> rebuild the context
// One-shot bells at the start of each paced phase (Box Breathing, Slowing Down).
export const BELL_INHALE_EXHALE = 'bellkick_3s_a.wav'
export const BELL_HOLD = 'bell_4s_a.wav'
const BELL_GAIN = 0.25            // a quarter of the exported level (-12 dB), both bells and the Test Bell
export const BELL_INHALE_GAIN = 0.25  // Inhale-start bell is a quarter as loud as the Exhale one
const BELL_CUT_FADE_S = 0.1       // a bell cut off by the next one fades this fast (no click)

// { slider: [1, 2, ...], pace: [1, ...] } -- only groups with both a and b.
function findGroups() {
  const found = { slider: {}, pace: {} }
  for (const f of AUDIO_FILES) {
    const m = /^(slider|pace)_(\d+)([ab])\.wav$/i.exec(f)
    if (!m) continue
    const pair = m[1].toLowerCase()
    const g = Number(m[2])
    found[pair][g] = found[pair][g] || {}
    found[pair][g][m[3].toLowerCase()] = f
  }
  const out = {}
  for (const pair of ['slider', 'pace']) {
    out[pair] = Object.keys(found[pair])
      .map(Number)
      .filter((g) => found[pair][g].a && found[pair][g].b)
      .sort((x, y) => x - y)
      .map((g) => ({ group: g, a: found[pair][g].a, b: found[pair][g].b }))
  }
  return out
}

const smoothstep = (t) => { t = Math.min(1, Math.max(0, t)); return t * t * (3 - 2 * t) }

export function createAudioEngine() {
  const groups = findGroups()
  let ctx = null
  let master = null
  const buffers = {}        // file name -> Promise<AudioBuffer>
  let running = false
  let sliderV = 0           // 0 exhale -> 1 inhale (eased)
  let paceV = 0
  let paceOn = false
  // Per pair: the currently audible voice set { group, level GainNode, a/b { src, gain } }.
  const current = { slider: null, pace: null }
  let home = null           // the home-screen loop's voices, or null
  let homeOn = false
  let lastCycleIndex = 0
  let resumeCheck = null
  let stale = false         // page was hidden since the context was made: rebuild on the next tap
  let muted = false         // setMuted: master faded to silence (Tutorial's text screens)
  let bell = null           // the ringing bell { src, gain }, or null
  let bellRequest = 0       // newest playBell call; a bell that loads late is skipped if superseded

  function cutBell(fadeS = BELL_CUT_FADE_S) {
    bellRequest++
    if (!bell || !ctx) { bell = null; return }
    const { src, gain } = bell
    bell = null
    const t = ctx.currentTime
    gain.gain.cancelScheduledValues(t)
    gain.gain.setValueAtTime(gain.gain.value, t)
    gain.gain.linearRampToValueAtTime(0, t + fadeS)
    try { src.stop(t + fadeS + 0.02) } catch { /* already stopped */ }
  }

  function load(file) {
    if (!buffers[file]) {
      buffers[file] = fetch(AUDIO_DIR + file)
        .then((r) => r.arrayBuffer())
        // Decoded AudioBuffers aren't tied to a context, so they survive a rebuild.
        .then((data) => new Promise((resolve, reject) => ctx.decodeAudioData(data, resolve, reject)))
        .catch((e) => { console.warn('Audio load failed:', file, e); delete buffers[file]; return null })
    }
    return buffers[file]
  }

  // Build one pair's voices for a group, starting silent and fading in.
  function makeVoices(pair, cycleIndex, fadeS, levelTarget) {
    if (pair === 'slider' && !SLIDER_PAIR_ENABLED) return null
    if (pair === 'pace' && !PACE_PAIR_ENABLED) return null
    const list = groups[pair]
    if (!list.length) return null
    const entry = list[cycleIndex % list.length]
    const level = ctx.createGain()
    level.gain.value = 0
    level.connect(master)
    const voices = { group: entry.group, level, a: null, b: null, dead: false }
    const t = ctx.currentTime
    level.gain.setValueAtTime(0, t)
    level.gain.linearRampToValueAtTime(levelTarget, t + fadeS)
    for (const side of ['a', 'b']) {
      load(entry[side]).then((buf) => {
        if (!buf || voices.dead) return
        const src = ctx.createBufferSource()
        src.buffer = buf
        src.loop = true
        const gain = ctx.createGain()
        const trim = fileGain(entry[side])
        gain.gain.value = (side === 'a' ? crossA(pair) : crossB(pair)) * trim
        src.connect(gain).connect(level)
        src.start()
        voices[side] = { src, gain, trim }
      })
    }
    return voices
  }

  // The home loop: HOME_GROUP's a and b, both at full level (x their trims).
  function makeHomeVoices(fadeS) {
    const entry = groups.slider.find((e) => e.group === HOME_GROUP) || groups.slider[groups.slider.length - 1]
    if (!entry) return null
    const level = ctx.createGain()
    level.connect(master)
    const voices = { group: entry.group, level, a: null, b: null, dead: false }
    const t = ctx.currentTime
    level.gain.setValueAtTime(0, t)
    level.gain.linearRampToValueAtTime(1, t + fadeS)
    for (const side of ['a', 'b']) {
      load(entry[side]).then((buf) => {
        if (!buf || voices.dead) return
        const src = ctx.createBufferSource()
        src.buffer = buf
        src.loop = true
        const gain = ctx.createGain()
        gain.gain.value = fileGain(entry[side])
        src.connect(gain).connect(level)
        src.start()
        voices[side] = { src, gain }
      })
    }
    return voices
  }

  function retire(voices, fadeS) {
    if (!voices) return
    voices.dead = true
    const t = ctx.currentTime
    voices.level.gain.cancelScheduledValues(t)
    voices.level.gain.setValueAtTime(voices.level.gain.value, t)
    voices.level.gain.linearRampToValueAtTime(0, t + fadeS)
    setTimeout(() => {
      for (const side of ['a', 'b']) {
        const v = voices[side]
        if (v) { try { v.src.stop() } catch { /* already stopped */ } v.src.disconnect() }
      }
      voices.level.disconnect()
    }, (fadeS + 0.1) * 1000)
  }

  const valueFor = (pair) => (pair === 'slider' ? sliderV : paceV)
  const crossA = () => 1                       // a: always on
  const crossB = (pair) => valueFor(pair)       // b: layered in with the breath (value already eased)

  function applyCross(pair) {
    const voices = current[pair]
    if (!ctx || !voices) return
    const t = ctx.currentTime
    if (voices.a) voices.a.gain.gain.setTargetAtTime(crossA(pair) * voices.a.trim, t, SMOOTHING_S)
    if (voices.b) voices.b.gain.gain.setTargetAtTime(crossB(pair) * voices.b.trim, t, SMOOTHING_S)
  }

  function setPaceLevel(on) {
    const voices = current.pace
    if (!voices) return
    const t = ctx.currentTime
    const g = voices.level.gain
    g.cancelScheduledValues(t)
    g.setValueAtTime(g.value, t)
    g.linearRampToValueAtTime(on ? 1 : 0, t + PACE_FADE_S)
  }

  function createContext() {
    const AC = window.AudioContext || window.webkitAudioContext
    if (!AC) return false
    ctx = new AC()
    master = ctx.createGain()
    master.gain.value = muted ? 0 : 1
    master.connect(ctx.destination)
    return true
  }

  // iOS puts the context in 'interrupted' (others: 'suspended') when the phone
  // locks or the tab is backgrounded; a long interruption can leave it unable
  // to resume, or 'closed'. Resume it, and if that doesn't take, start over
  // with a fresh context and restart whatever was playing.
  function ensureRunning() {
    // After the page was hidden (phone locked / app backgrounded), iOS can
    // leave the context reporting 'running' but silent -- rebuild it outright.
    if (stale && ctx) {
      stale = false
      clearTimeout(resumeCheck)
      try { ctx.close() } catch { /* ignore */ }
      if (!createContext()) return
      ctx.resume().catch(() => {})
      restartVoices()
      return
    }
    stale = false
    if (!ctx || ctx.state === 'closed') {
      if (!createContext()) return
      restartVoices()
      return
    }
    if (ctx.state === 'running') return
    ctx.resume().catch(() => {})
    clearTimeout(resumeCheck)
    resumeCheck = setTimeout(() => {
      if (!ctx || ctx.state === 'running') return
      try { ctx.close() } catch { /* ignore */ }
      if (!createContext()) return
      restartVoices()
    }, RESUME_CHECK_MS)
  }

  // Old voices belong to the dead context; just drop them and rebuild
  // whatever was playing (a mode's pairs and/or the home loop).
  function restartVoices() {
    home = homeOn ? makeHomeVoices(0.5) : null
    if (!running) return
    bell = null
    current.slider = null
    current.pace = null
    paceOn = false
    current.slider = makeVoices('slider', lastCycleIndex, 0.5, 1)
    current.pace = makeVoices('pace', lastCycleIndex, 0.5, 0)
  }

  // Any tap (a user gesture) while playing brings a stalled context back, so
  // touching a slider after returning to the phone restores the sound.
  if (typeof document !== 'undefined') {
    const onGesture = () => { if ((running || homeOn) && (stale || !ctx || ctx.state !== 'running')) ensureRunning() }
    for (const type of ['touchend', 'pointerup', 'keydown']) document.addEventListener(type, onGesture, { passive: true })
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') stale = true
      else if ((running || homeOn) && ctx && ctx.state !== 'running') ctx.resume().catch(() => {})
    })
    window.addEventListener('pagehide', () => { stale = true })
  }

  return {
    // Must run inside a tap handler (browser autoplay rules).
    unlock() {
      ensureRunning()
    },

    // Home screen loop on (idempotent; must first run inside a tap) / off.
    startHome(fadeS = HOME_FADE_S) {
      homeOn = true
      ensureRunning()
      if (!ctx || home) return
      home = makeHomeVoices(fadeS)
    },

    stopHome(fadeS = HOME_FADE_S) {
      homeOn = false
      if (!ctx || !home) return
      retire(home, fadeS)
      home = null
    },

    start(cycleIndex = 0) {
      this.stopHome(0.5)
      ensureRunning()
      if (!ctx) return
      this.stop(0.05)
      this.setMuted(false, 0.05)
      lastCycleIndex = cycleIndex
      running = true
      paceOn = false
      paceV = 0
      current.slider = makeVoices('slider', cycleIndex, 0.5, 1)
      current.pace = makeVoices('pace', cycleIndex, 0.5, 0)
      load(BELL_INHALE_EXHALE)
      load(BELL_HOLD)
    },

    stop(fadeS = STOP_FADE_S) {
      if (!ctx) return
      running = false
      cutBell(fadeS)
      retire(current.slider, fadeS)
      retire(current.pace, fadeS)
      current.slider = null
      current.pace = null
    },

    // v: raw left slider, 0 exhale -> 1 inhale.
    setSlider(v) {
      sliderV = smoothstep(v)
      applyCross('slider')
    },

    // v: paced breath 0 exhale -> 1 inhale (already eased), or null = silent.
    setPace(v) {
      if (!running) return
      const on = v !== null && v !== undefined
      if (on) { paceV = Math.min(1, Math.max(0, v)); applyCross('pace') }
      if (on !== paceOn) { paceOn = on; setPaceLevel(on) }
    },

    // Ring a one-shot bell, cutting off any bell still ringing.
    playBell(file, gainMult = 1) {
      if (!running || !ctx) return
      cutBell()
      const request = bellRequest
      load(file).then((buf) => {
        if (!buf || !running || request !== bellRequest) return
        const src = ctx.createBufferSource()
        src.buffer = buf
        const gain = ctx.createGain()
        gain.gain.value = BELL_GAIN * fileGain(file) * gainMult
        src.connect(gain).connect(master)
        src.start()
        const ringing = { src, gain }
        bell = ringing
        src.onended = () => { src.disconnect(); gain.disconnect(); if (bell === ringing) bell = null }
      })
    },

    // Test Bell (inside the tap; Tutorial Part 3 and the Box Breathing intro):
    // a bell at full level, restarting if it's still ringing. Skips the master gain, so
    // it plays while the Part screen has the rest of the audio muted.
    testBell(file = BELL_INHALE_EXHALE, gainMult = 1) {
      ensureRunning()
      if (!ctx) return
      cutBell()
      const request = bellRequest
      load(file).then((buf) => {
        if (!buf || request !== bellRequest) return
        const src = ctx.createBufferSource()
        src.buffer = buf
        const gain = ctx.createGain()
        gain.gain.value = BELL_GAIN * fileGain(file) * gainMult
        src.connect(gain).connect(ctx.destination)
        src.start()
        const ringing = { src, gain }
        bell = ringing
        src.onended = () => { src.disconnect(); gain.disconnect(); if (bell === ringing) bell = null }
      })
    },

    // Fade all audio out (true) or back in (false) over fadeS; voices keep running.
    setMuted(on, fadeS = 2) {
      muted = on
      if (!ctx || !master) return
      const t = ctx.currentTime
      master.gain.cancelScheduledValues(t)
      master.gain.setValueAtTime(master.gain.value, t)
      master.gain.linearRampToValueAtTime(on ? 0 : 1, t + fadeS)
    },

    // Levels (Wake): set the master level (0-1) directly, ramped over fadeS.
    setMasterLevel(level, fadeS = 0.3) {
      muted = level <= 0
      if (!ctx || !master) return
      const t = ctx.currentTime
      master.gain.cancelScheduledValues(t)
      master.gain.setValueAtTime(master.gain.value, t)
      master.gain.linearRampToValueAtTime(Math.min(1, Math.max(0, level)), t + fadeS)
    },

    stopBell(fadeS = BELL_CUT_FADE_S) {
      cutBell(fadeS)
    },

    // Next 5-breath cycle: move each pair to its group for this cycle.
    // fadeS: crossfade length (the Space Ship passes its inhale time).
    setCycle(cycleIndex, fadeS = GROUP_FADE_S) {
      if (!running) return
      lastCycleIndex = cycleIndex
      for (const pair of ['slider', 'pace']) {
        const list = groups[pair]
        if (!list.length || !current[pair]) continue
        const entry = list[cycleIndex % list.length]
        if (entry.group === current[pair].group) continue
        retire(current[pair], fadeS)
        current[pair] = makeVoices(pair, cycleIndex, fadeS, pair === 'pace' && !paceOn ? 0 : 1)
      }
    },
  }
}
