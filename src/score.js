import { chapter, chapters, LEVELS, random } from './campaign.js'

// Палитры глав: лад, опорная нота, сетка, пульс, интонация и маршрут гармонии.
// Это вымышленная музыкальная традиция храмов Sunrift, а не цитаты или записи.
const styles = [
  ['dorian', 50, 16, 94, [0, 2, 4, 3, 5, 2], [0, 3, 4, 2]], // Врата рассвета
  ['minor', 48, 14, 99, [2, 1, 0, 3, 2, -1], [0, 5, 3, 4]],
  ['major', 52, 16, 102, [0, 4, 3, 5, 2, 4], [0, 3, 1, 4]],
  ['lydian', 50, 12, 88, [1, 4, 5, 3, 2, 3], [0, 2, 5, 3]],
  ['harmonic', 46, 16, 110, [0, 1, 4, 3, 6, 4], [0, 4, 2, 5]],
  ['phrygian', 49, 14, 106, [1, 0, -1, 2, 4, 1], [0, 1, 3, 2]],
  ['dorian', 52, 20, 88, [0, 3, 1, 5, 4, 2], [0, 4, 6, 3]],
  ['lydian', 55, 16, 97, [2, 4, 6, 5, 3, 4], [0, 5, 1, 3]],
  ['harmonic', 45, 14, 113, [0, -1, 2, 5, 4, -1], [0, 4, 5, 3]],
  ['minor', 50, 20, 91, [0, 2, 5, 6, 3, 1], [0, 3, 6, 4]],
  ['lydian', 52, 12, 101, [0, 3, 4, 6, 4, 2], [0, 2, 1, 3]], // Соль и лазурь
  ['phrygian', 47, 14, 112, [0, 1, 3, 2, -1, 2], [0, 1, 5, 4]],
  ['dorian', 50, 20, 92, [3, 5, 2, 4, 1, 3], [0, 2, 3, 6]],
  ['harmonic', 48, 16, 114, [0, 4, 2, 1, 6, 3], [0, 5, 2, 4]],
  ['major', 52, 14, 95, [0, 2, 4, 1, 3, 5], [0, 1, 4, 5]],
  ['major', 49, 12, 88, [2, 0, 3, 5, 3, 1], [0, 5, 3, 4]],
  ['minor', 47, 20, 101, [1, -1, 3, 4, 6, 2], [0, 6, 5, 3]],
  ['dorian', 51, 16, 104, [0, 5, 3, 1, 4, 3], [0, 2, 4, 3]],
  ['lydian', 54, 14, 109, [0, 4, 6, 3, 5, 2], [0, 3, 5, 1]],
  ['major', 51, 20, 90, [3, 1, 5, 4, 6, 2], [0, 1, 3, 4]],
  ['phrygian', 46, 16, 107, [0, 2, 1, -1, 3, 4], [0, 4, 1, 3]],
  ['harmonic', 51, 12, 97, [0, 3, 5, 2, 6, 4], [0, 2, 5, 4]],
  ['minor', 48, 14, 116, [0, 1, 4, 2, 5, 3], [0, 6, 4, 3]],
  ['dorian', 53, 16, 88, [2, 3, 0, 4, 1, 5], [0, 2, 3, 5]],
  ['lydian', 55, 20, 104, [1, 4, 6, 5, 2, 3], [0, 5, 1, 2]],
  ['phrygian', 44, 14, 111, [0, -1, 1, 4, 2, 3], [0, 1, 3, 4]],
  ['harmonic', 50, 16, 106, [0, 3, 2, 6, 4, 5], [0, 4, 2, 3]], // Новый рассвет
]
const scales = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  harmonic: [0, 2, 3, 5, 7, 8, 11],
}
// Ритмы в шестнадцатых. Шесть атак, но разные начала, паузы и разрешения.
const rhythms = [
  [0, 2, 5, 8, 11, 14],
  [0, 3, 6, 7, 10, 13],
  [1, 4, 6, 9, 12, 14],
  [0, 3, 5, 9, 11, 14],
  [0, 2, 6, 9, 12, 15],
  [1, 3, 6, 8, 11, 13],
  [0, 4, 5, 8, 12, 14],
  [0, 2, 4, 7, 10, 13],
  [1, 4, 7, 10, 12, 15],
  [0, 3, 7, 8, 11, 15],
  [0, 2, 5, 8, 12, 15],
  [1, 3, 6, 9, 13, 15],
]
const contours = [
  [0, 0, 0, 0, 0, 0],
  [0, 1, -1, 0, 1, -1],
  [0, -1, 1, 1, -1, 0],
  [0, 2, 0, -1, 0, -1],
  [0, -2, 1, 0, -1, 1],
  [0, 1, 2, -1, -1, 0],
  [0, -1, -1, 2, 0, 1],
  [0, 0, -2, 1, 2, -1],
]
const cadence = [
  [0, 0, -1, 0, 2, 0],
  [0, 1, -2, 0, 1, 0],
  [0, -1, 0, 1, -1, 0],
  [0, 2, -1, -1, 1, 0],
  [0, -2, 1, -1, -2, 0],
]
const stable = (i, n) => ((i % n) + n) % n
const degreeOf = (root, scale, d) => root + scale[stable(d, 7)] + 12 * Math.floor(d / 7)

export function compileScore(level) {
  if (!Number.isInteger(level) || level < 1 || level > LEVELS) throw new RangeError('arena score')
  const chapterId = chapter(level)
  const [mode, root, barSlots, pulse, theme, harmony] = styles[chapterId]
  const local = level - chapters[chapterId].first
  const bpm = pulse + (local % 5) * 2 - 4,
    slotSeconds = 15 / bpm
  // Отдельный локальный PRNG, не поток случайных чисел симуляции.
  const roll = random(level * 67 + 797),
    pick = (n) => Math.floor(roll() * n)
  const scale = scales[mode]
  const pitchAt = (degree) => degreeOf(root + 12, scale, degree)
  const phrase = [],
    rhythm = [],
    slots = Array.from({ length: barSlots * 4 }, () => [])
  const add = (slot, layer, tone) => slots[slot].push(Object.freeze({ layer, tone: Object.freeze(tone) }))
  const place = (slot) => Math.floor((slot * barSlots) / 16)
  for (let bar = 0; bar < 4; ++bar) {
    const start = bar * barSlots
    const attacks =
      rhythms[(local * (bar + 1) + chapterId * 3 + bar * 2 + pick(12)) % rhythms.length].map(place)
    // Короткое вступление: начало каждой фразы слышно даже в быстро выигранной арене.
    const positions = attacks.map((n, i) => (i ? Math.max(n, attacks[i - 1] + 1) : n))
    rhythm.push(positions)
    const chord = harmony[bar] - Number(harmony[bar] >= 5) * 7
    const ornament = contours[(local + pick(8) + bar * 2) % contours.length]
    const ending = cadence[(local + chapterId + pick(5)) % cadence.length]
    for (let i = 0; i < positions.length; ++i) {
      const slot = positions[i]
      const degree =
        bar === 3 && i > 2
          ? ending[i]
          : Math.min(
              9,
              Math.max(
                -4,
                theme[(bar === 2 ? 5 - i : i + Number(bar === 1)) % 6] + ornament[i] + Math.round(chord / 2)
              )
            )
      const length = Math.min(4, (positions[i + 1] ?? barSlots) - slot)
      const pitch = pitchAt(degree)
      phrase.push(Object.freeze({ slot: start + slot, degree, pitch, length }))
      add(start + slot, 'lead', [
        mode === 'major' || mode === 'lydian' ? 'sine' : 'triangle',
        pitch,
        slotSeconds * (length * 0.77 + 0.38),
        i === 0 || i === 3 ? 0.073 : 0.052,
      ])
      if (i === 1 || i === 4) {
        const response = pitchAt(degree + 3 + Number(i === 4))
        add(start + slot, 'wave', ['sine', response, slotSeconds * 2.8, 0.047, slotSeconds * 0.32])
      }
      if (i === 2 || i === 5)
        add(start + slot, 'rest', ['sine', pitch + 12, slotSeconds * 3.9, 0.042, 0.02, pitch + 12, 0.13])
    }
    const bass = degreeOf(root - 12, scale, chord)
    const upper = degreeOf(root, scale, chord + 4)
    for (let half = 0; half < 2; ++half) {
      const at = start + (half ? barSlots / 2 : 0)
      add(at, 'air', ['sine', bass + 12, slotSeconds * (barSlots / 2 + 1), 0.055, 0, bass + 12, 0.21])
      if (half === 0)
        add(at, 'air', ['triangle', upper, slotSeconds * (barSlots + 1), 0.026, 0.046, upper, 0.32])
    }
    const knocks = [
      [0, 6, 10, 14],
      [0, 3, 9, 12],
      [0, 5, 8, 13],
      [0, 4, 11, 15],
    ][(bar + local + chapterId) % 4]
    for (const [i, beat] of knocks.entries()) {
      add(start + place(beat), 'battle', ['sine', bass + 5, 0.18, i === 0 ? 0.088 : 0.058, 0, bass])
      const bossOffset = i === 0 ? 0 : (beat + (i % 2 ? 1 : -2)) % 16
      add(start + place(bossOffset), 'boss', ['triangle', bass + 1, 0.29, i % 2 ? 0.077 : 0.09, 0, bass - 4])
    }
  }
  // Вторая четвёрка тактов: опора и пульс остаются, новые ноты вступают
  // после доли. Раскрываем обращённый мотив, затем разрешаем его в тонику.
  // Не строим новые массивы на звуковом тике и не расходуем RNG симуляции.
  const replySlots = slots.map((rows) =>
    rows.filter(({ layer }) => layer === 'air' || layer === 'boss' || layer === 'battle')
  )
  for (let bar = 0; bar < 4; bar++) {
    const response = [
      [1, 4, 8, 11, 14],
      [0, 3, 7, 11, 15],
      [2, 5, 7, 10, 13],
      [0, 4, 6, 9, 12],
    ][(local + chapterId + bar) % 4].map(place)
    const direction = bar === 1 || bar === 2 ? -1 : 1
    const anchor = [4, 2, 4, 0][bar]
    for (const [i, slot] of response.entries()) {
      const source = phrase[bar * 6 + (bar === 3 ? i : 5 - i)]
      const degree =
        bar === 3 && i >= 3
          ? i === 3
            ? 1
            : 0
          : Math.max(-4, Math.min(8, anchor + direction * (source.degree - 2)))
      const pitch = pitchAt(degree)
      const length = (response[i + 1] ?? barSlots) - slot
      const at = bar * barSlots + slot
      const addReply = (layer, tone) =>
        replySlots[at].push(Object.freeze({ layer, tone: Object.freeze(tone) }))
      const timbre = i === 0 || i === 3 ? 'triangle' : 'sine'
      addReply('lead', [
        timbre,
        pitch,
        (length + 0.16) * slotSeconds,
        i === 0 || i === 3 ? 0.068 : 0.054,
        0,
        pitch,
        0.046,
      ])
      if (i === 0 || i === 3)
        addReply('wave', ['sine', pitchAt(degree + 2), slotSeconds * 2.3, 0.042, slotSeconds * 0.55])
      if (i === 1 || i === 4)
        addReply('rest', ['sine', pitch + 12, slotSeconds * 3.6, 0.039, 0.04, pitch + 12, 0.15])
    }
  }
  return Object.freeze({
    replySlots: Object.freeze(replySlots.map(Object.freeze)),
    level,
    chapter: chapterId,
    bpm,
    slotSeconds,
    barSlots,
    phrase: Object.freeze(phrase),
    rhythm: Object.freeze(rhythm.map(Object.freeze)),
    slots: Object.freeze(slots.map(Object.freeze)),
  })
}

export const SCORE_CACHE_LIMIT = 4
export function createScoreCache(compile = compileScore) {
  const recent = new Map()
  return {
    get(level) {
      let score = recent.get(level)
      // Повторный вход переносим в конец Map: удаляется давно не звучавшая, а не самая ранняя арена.
      if (score) recent.delete(level)
      else score = compile(level)
      recent.set(level, score)
      if (recent.size > SCORE_CACHE_LIMIT) recent.delete(recent.keys().next().value)
      return score
    },
    get size() {
      return recent.size
    },
  }
}
