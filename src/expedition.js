// Четыре отрезка по пять арен: знакомство, смешанные составы, давление, финал.
// У каждого отрезка своя расстановка и ведущий противник; итог каждой пятёрки — титан.
export const tours = [
  ['Соль и лазурь', 'salt', 'ward', null, ['parade', 'pincer', 'rampart', 'wreath']],
  ['Песчаный клин', 'forge', 'lance', null, ['rampart', 'wedge', 'columns', 'pincer']],
  ['Хор осколков', 'violet', 'weaver', null, ['parade', 'terraces', 'wreath', 'columns']],
  ['Медный жар', 'forge', 'ward', 'embers', ['parade', 'columns', 'terraces', 'pinwheel']],
  ['Мост прилива', 'salt', 'lance', 'halo', ['pincer', 'rampart', 'pinwheel', 'wreath']],
  ['Зелёный купол', 'grove', 'weaver', null, ['terraces', 'wedge', 'rampart', 'parade']],
  ['Малое затмение', 'eclipse', 'ward', 'halo', ['wedge', 'pinwheel', 'columns', 'terraces']],
  ['Живой мрамор', 'violet', 'lance', 'embers', ['columns', 'terraces', 'pincer', 'rampart']],
  ['Сад комет', 'grove', 'weaver', 'embers', ['wreath', 'pinwheel', 'parade', 'columns']],
  ['Северная грань', 'salt', 'ward', 'halo', ['terraces', 'wreath', 'wedge', 'pincer']],
  ['Янтарная нить', 'forge', 'lance', 'embers', ['parade', 'pincer', 'pinwheel', 'terraces']],
  ['Час граната', 'eclipse', 'weaver', 'halo', ['columns', 'wedge', 'rampart', 'wreath']],
  ['Око шторма', 'violet', 'lance', 'both', ['pincer', 'parade', 'wreath', 'pinwheel']],
  ['Глас корней', 'grove', 'ward', 'embers', ['rampart', 'columns', 'wedge', 'terraces']],
  ['Край небес', 'salt', 'weaver', 'both', ['wedge', 'terraces', 'pinwheel', 'pincer']],
  ['Ночное солнце', 'eclipse', 'ward', 'both', ['pinwheel', 'rampart', 'terraces', 'columns']],
  ['Новый рассвет', 'forge', 'lance', 'both', ['wreath', 'pincer', 'pinwheel', 'wedge']],
]
export const TOUR_SIZE = 20
const beats = {
  parade: { aspect: 1, pair: 'guard', radius: 19, shift: 0.1 },
  pincer: { aspect: 0.85, pair: 'wing', radius: 21, shift: -0.45 },
  rampart: { aspect: 0.94, pair: 'ward', radius: 20, shift: 0.31 },
  wreath: { aspect: 1, pair: 'seer', radius: 21, shift: -0.28 },
  wedge: { aspect: 0.78, pair: 'lance', radius: 21, shift: 0.18 },
  columns: { aspect: 0.89, pair: 'weaver', radius: 20, shift: -0.57 },
  terraces: { aspect: 0.83, pair: 'guard', radius: 19, shift: 0.51 },
  pinwheel: { aspect: 0.95, pair: 'wing', radius: 20, shift: 0.76 },
}
const tau = Math.PI * 2
export function expedition(index) {
  const chapter = Math.floor(index / TOUR_SIZE)
  const slot = index % TOUR_SIZE,
    beat = Math.floor(slot / 5),
    leg = slot % 5
  const [, theme, lead, weather, set] = tours[chapter]
  const layout = set[beat],
    plan = beats[layout]
  // В начале главы опасность показывается без смешанного состава. Затем её надо обходить в бою.
  const hazard = weather === 'both' ? (beat % 2 ? 'halo' : 'embers') : weather
  return {
    ...plan,
    chapter,
    theme,
    lead,
    hazard,
    layout,
    beat,
    leg,
    finale: leg === 4,
    waves: (chapter >= 11 && (leg === 4 || beat === 3) ? 4 : 3) - Number(chapter < 3 && leg === 0),
    // Угол закреплён за ареной, поэтому поворот игрока больше не поворачивает всю схему противников.
    rotation: ((chapter * 7 + slot * 3) % 31) * (tau / 31),
  }
}

export function formation(plan, wave, i, count, jitter) {
  const fraction = (i + 0.4) / count
  const turn = wave === 1 ? 0 : plan.rotation + wave * 0.71
  // Верхний полукруг для первого контакта; подкрепления заходят разными группами.
  const initial = wave === 1,
    row = Math.floor(i / 2)
  let angle, depth
  switch (plan.layout) {
    case 'parade':
      angle = (fraction - 0.5) * (initial ? 2.2 : 3.6)
      depth = 0.48 + 0.13 * (i % 3)
      break
    case 'pincer':
      angle = (i % 2 ? -1 : 1) * (1.13 + row * 0.14)
      depth = 0.6 + 0.09 * (row % 3)
      break
    case 'rampart':
      angle = (fraction - 0.5) * (initial ? 2.6 : 4.9)
      depth = i % 2 ? 0.75 : 0.44
      break
    case 'wreath':
      angle = (fraction - 0.5) * (initial ? Math.PI : tau)
      depth = 0.69 + 0.15 * (i % 2)
      break
    case 'wedge':
      angle = (i % 2 ? -1 : 1) * (0.17 + row * 0.22)
      depth = 0.34 + (i / count) * 0.54
      break
    case 'columns':
      angle = ((i % 3) - 1) * 0.98 + (row % 3) * 0.12
      depth = 0.31 + Math.floor(i / 3) * 0.14
      break
    case 'terraces':
      angle = (fraction - 0.5) * (initial ? 2.8 : 5.4)
      depth = i % 3 === 0 ? 0.37 : 0.8 - fraction * 0.18
      break
    case 'pinwheel':
      angle = (i % 3) * ((initial ? 2.8 : tau) / 3) - (initial ? 0.95 : 0) + fraction * 0.56
      depth = 0.31 + fraction * 0.61
      break
  }
  const phi = angle + turn + plan.shift + (jitter - 0.5) * 0.14
  return {
    x: Math.sin(phi) * depth * plan.radius,
    z: -Math.cos(phi) * depth * plan.radius * plan.aspect,
  }
}

export function opponent(plan, wave, i) {
  if (i === 0) return plan.lead
  if (i === 2 && wave > 1 && (plan.leg > 0 || plan.beat > 0)) {
    if (plan.chapter >= 3 || ['wing', 'seer', 'guard', plan.lead].includes(plan.pair)) return plan.pair
  }
  if (i === 3 && wave > 1 && plan.beat > 0 && plan.chapter >= 6) {
    return ['ward', 'lance', 'weaver'][(plan.chapter + wave + plan.leg) % 3]
  }
  if ((i + plan.leg) % 5 === 3) return wave > 1 || plan.beat ? 'seer' : 'guard'
  return (i + plan.leg + wave) % (plan.chapter >= 8 ? 3 : 4) === 2 ? 'wing' : 'guard'
}
