// Оригинальные тембры Sunrift. Формат ноты: волна, MIDI, длина, уровень, сдвиг, конец глиссандо.
const fx = {
  start: [
    [
      ['triangle', 48, 0.19, 0.12],
      ['sine', 60, 0.36, 0.08, 0.12],
      ['sine', 67, 0.48, 0.055, 0.24],
    ],
  ],
  light: [
    [['triangle', 89, 0.069, 0.057, 0, 68]],
    [['triangle', 91, 0.073, 0.054, 0, 73]],
    [['sine', 94, 0.064, 0.062, 0, 68]],
  ],
  burst: [
    [
      ['triangle', 56, 0.18, 0.075, 0, 42],
      ['sine', 76, 0.16, 0.032, 0.025],
    ],
    [
      ['triangle', 61, 0.16, 0.073, 0, 49],
      ['sine', 81, 0.13, 0.029, 0.036],
    ],
  ],
  orb: [[['sine', 69, 0.14, 0.058, 0, 53]], [['triangle', 66, 0.14, 0.047, 0, 52]]],
  hurt: [[['triangle', 40, 0.21, 0.14, 0, 30]], [['sine', 38, 0.22, 0.15, 0, 28]]],
  dash: [[['triangle', 47, 0.13, 0.087, 0, 59]]],
  ward: [
    [
      ['triangle', 83, 0.13, 0.078],
      ['sine', 89, 0.22, 0.036, 0.032],
    ],
  ],
  warn: [
    [
      ['triangle', 49, 0.15, 0.12, 0, 44],
      ['triangle', 48, 0.18, 0.105, 0.18, 41],
    ],
  ],
  storm: [
    [
      ['triangle', 41, 0.36, 0.116, 0, 37],
      ['sine', 47, 0.46, 0.07, 0.17, 40],
    ],
  ],
  hazard: [
    [
      ['triangle', 45, 0.2, 0.11, 0, 36],
      ['triangle', 43, 0.21, 0.09, 0.2, 35],
    ],
  ],
  pulse: [
    [
      ['sine', 61, 0.42, 0.135, 0, 35],
      ['triangle', 74, 0.18, 0.08, 0, 57],
    ],
  ],
  heal: [
    [
      ['sine', 67, 0.31, 0.085],
      ['sine', 72, 0.37, 0.079, 0.105],
    ],
  ],
  power: [
    [
      ['triangle', 69, 0.16, 0.087, 0, 76],
      ['sine', 81, 0.44, 0.065, 0.125],
    ],
  ],
  seal0: [
    [
      ['sine', 62, 0.25, 0.1],
      ['sine', 69, 0.38, 0.083, 0.1],
      ['triangle', 74, 0.42, 0.069, 0.21],
    ],
  ],
  seal1: [
    [
      ['triangle', 64, 0.13, 0.1, 0, 71],
      ['sine', 76, 0.27, 0.09, 0.11],
      ['sine', 83, 0.38, 0.07, 0.2],
    ],
  ],
  seal2: [
    [
      ['triangle', 55, 0.36, 0.1, 0, 59],
      ['triangle', 67, 0.43, 0.073, 0.08],
      ['sine', 79, 0.57, 0.07, 0.23],
    ],
  ],
  next: [
    [
      ['sine', 72, 0.38, 0.078],
      ['sine', 64, 0.43, 0.065, 0.16],
    ],
  ],
  wave: [
    [
      ['triangle', 45, 0.25, 0.109],
      ['sine', 69, 0.36, 0.083, 0.13],
    ],
  ],
}
const urgent = new Set([
  'seal0',
  'seal1',
  'seal2',
  'warn',
  'storm',
  'hazard',
  'hurt',
  'start',
  'next',
  'wave',
])
export const FX_VOICES = 8
export const MUSIC_VOICES = 12
export const SLOT = 30 / 92
export const cueTones = (kind, variant = 0) => {
  const versions = fx[kind]
  return versions ? versions[variant % versions.length] : []
}
const mix = {
  battle: { air: 0.6, battle: 0.6, wave: 0.22, boss: 0, rest: 0 },
  wave: { air: 0.62, battle: 0.6, wave: 0.9, boss: 0, rest: 0 },
  boss: { air: 0.52, battle: 0.42, wave: 0.24, boss: 1, rest: 0 },
  rest: { air: 0.45, battle: 0, wave: 0, boss: 0, rest: 0.58 },
}
const chords = [
  [50, 57, 65],
  [46, 53, 60],
  [48, 55, 62],
  [45, 52, 60],
]
export const soundScene = (wait, boss, sinceWave) =>
  wait ? 'rest' : boss ? 'boss' : sinceWave < 3 ? 'wave' : 'battle'

export function scoreTones(step, mode) {
  const beat = step % 8
  const [root, fifth, high] = chords[Math.floor(step / 8) % chords.length]
  return [
    [
      'air',
      beat === 0
        ? [
            ['sine', root, 2.85, 0.081, 0, root, 0.46],
            ['triangle', fifth, 2.75, 0.042, 0.045, fifth, 0.68],
          ]
        : [],
    ],
    [
      'battle',
      [0, 3, 4, 7].includes(beat)
        ? [['sine', root - 12, 0.22, beat % 4 === 0 ? 0.087 : 0.04, 0, root - 18]]
        : [],
    ],
    [
      'wave',
      [1, 4, 6].includes(beat) ? [['triangle', beat === 4 ? fifth + 12 : high + 12, 0.43, 0.046]] : [],
    ],
    ['boss', [0, 2, 5, 6].includes(beat) ? [['triangle', root - 15, 0.38, 0.1, 0, root - 19]] : []],
    [
      'rest',
      [1, 5].includes(beat)
        ? [['sine', beat === 1 ? high + 12 : fifth + 12, 0.8, 0.056, 0, undefined, 0.15]]
        : [],
    ],
  ].flatMap(([layer, notes]) =>
    mix[mode][layer] ? notes.map((tone) => ({ layer, tone, level: mix[mode][layer] })) : []
  )
}

const hz = (note) => 440 * 2 ** ((note - 69) / 12)
export function scheduleTone(context, destination, tone, clock) {
  const [wave, note, duration, level, delay = 0, end = note, attack = 0.012] = tone
  const oscillator = context.createOscillator()
  const envelope = context.createGain()
  const time = clock + delay
  oscillator.type = wave
  oscillator.frequency.setValueAtTime(hz(note), time)
  if (end !== note) oscillator.frequency.exponentialRampToValueAtTime(hz(end), time + duration * 0.75)
  envelope.gain.setValueAtTime(0.0001, time)
  envelope.gain.linearRampToValueAtTime(level, time + attack)
  envelope.gain.exponentialRampToValueAtTime(0.0001, time + duration)
  oscillator.connect(envelope).connect(destination)
  oscillator.start(time)
  oscillator.stop(time + duration + 0.003)
  return {
    oscillator,
    disconnect() {
      oscillator.disconnect()
      envelope.disconnect()
    },
  }
}

export function createAudio(
  factory = () => {
    const Context = globalThis.AudioContext ?? globalThis.webkitAudioContext
    return Context ? new Context() : null
  }
) {
  let context,
    master,
    music,
    effects,
    layers,
    pending,
    gesture = false,
    missing = false,
    playing = false
  let prefs = {},
    wantsMusic = false,
    wantsEffects = false,
    wanted = false
  let mood = null,
    next = null,
    beat = 0
  const sounds = new Set(),
    score = new Set()
  const rotation = new Map()
  function stop(pool, voice) {
    pool.delete(voice)
    voice.oscillator.onended = null
    try {
      voice.oscillator.stop()
    } catch {}
    voice.disconnect()
  }
  function forget(pool) {
    for (const voice of pool) stop(pool, voice)
  }
  function voice(pool, max, destination, tone, now, priority = 0) {
    if (pool.size >= max) {
      let oldest
      for (const active of pool) if (!oldest || active.priority < oldest.priority) oldest = active
      if (oldest.priority > priority) return
      stop(pool, oldest)
    }
    const active = { ...scheduleTone(context, destination, tone, now), priority }
    pool.add(active)
    active.oscillator.onended = () => {
      active.disconnect()
      pool.delete(active)
    }
  }
  function gain(node, value, smooth = 0) {
    node.gain.cancelScheduledValues(context.currentTime)
    if (smooth) node.gain.setTargetAtTime(value, context.currentTime, smooth)
    else node.gain.setValueAtTime(value, context.currentTime)
  }
  function connect() {
    try {
      context = factory()
      if (!context) {
        missing = true
        return
      }
      master = context.createGain()
      master.gain.value = 0
      master.connect(context.destination)
      music = context.createGain()
      effects = context.createGain()
      music.connect(master)
      effects.connect(master)
      layers = Object.fromEntries(
        Object.keys(mix.battle).map((part) => {
          const channel = context.createGain()
          channel.gain.value = 0
          channel.connect(music)
          return [part, channel]
        })
      )
    } catch {
      context = null
      missing = true
    }
  }
  function settle() {
    if (!context || pending || context.state === 'closed') return
    const action = wanted ? context.state !== 'running' && 'resume' : context.state === 'running' && 'suspend'
    if (!action) return
    const intent = wanted
    try {
      pending = Promise.resolve(context[action]())
      pending.then(
        () => {
          pending = null
          if (wanted !== intent) settle()
        },
        () => {
          pending = null
          if (wanted !== intent) settle()
        }
      )
    } catch {
      pending = null
    }
  }
  function reset() {
    forget(score)
    forget(sounds)
    beat = 0
    next = null
    mood = null
    rotation.clear()
  }
  function sync(running, preferences) {
    playing = running
    prefs = preferences
    const a = !!(running && prefs.sound && prefs.music !== false)
    const b = !!(running && prefs.sound && prefs.effects !== false)
    const target = gesture && (a || b)
    const fresh = !context && target && !missing
    if (fresh) connect()
    if (!context) return
    if (target !== wanted || fresh) gain(master, target ? 0.72 : 0, target ? 0.022 : 0)
    if (a !== wantsMusic || fresh) {
      gain(music, a ? 0.74 : 0)
      if (!a) {
        forget(score)
        next = null
        beat -= beat % 8
      }
    }
    if (b !== wantsEffects || fresh) {
      gain(effects, b ? 0.89 : 0)
      if (!b) forget(sounds)
    }
    wanted = target
    wantsMusic = a
    wantsEffects = b
    settle()
  }
  function cue(kind) {
    if (!context || !wanted || !wantsEffects) return
    const variant = rotation.get(kind) || 0
    rotation.set(kind, variant + 1)
    for (const note of cueTones(kind, variant)) {
      voice(sounds, FX_VOICES, effects, note, context.currentTime + 0.008, urgent.has(kind) ? 2 : 1)
    }
  }
  function frame(mode) {
    if (!context || context.state !== 'running' || !wantsMusic || !wanted) return
    const now = context.currentTime
    if (mode !== mood) {
      mood = mode
      for (const [layer, amount] of Object.entries(mix[mode])) gain(layers[layer], amount, 0.12)
    }
    if (next === null || next < now - 0.09) next = now + 0.016
    while (next < now + 0.105) {
      for (const { layer, tone } of scoreTones(beat, mood))
        voice(score, MUSIC_VOICES, layers[layer], tone, next)
      next += SLOT
      beat++
    }
  }
  return {
    gesture() {
      gesture = true
      sync(playing, prefs)
    },
    sync,
    reset,
    cue,
    frame,
  }
}
