import { chapter, chapters, LEVELS } from './campaign.js'
import { replayGoals, STAR_HEALTH } from './game.js'

// Профиль хранит только лучший результат, а не причину потери конкретной звезды.
export function atlas(data, filter = 'stars', from = data.level) {
  const signs = new Set(data.medals)
  const stars = []
  const medals = []
  let earned = 0
  for (const [index, count] of data.stars.entries()) {
    earned += count
    if (count < 3) stars.push(index + 1)
    if (!signs.has(index + 1)) medals.push(index + 1)
  }
  const route = filter === 'stars' ? stars : medals
  const summary = {
    victories: data.stars.length,
    earned,
    signs: signs.size,
    stars: stars.length,
    medals: medals.length,
    filter,
  }
  if (!route.length) return summary
  const start = route.findIndex((n) => n >= from)
  const index = start >= 0 ? start : 0
  const level = route[index]
  return {
    ...summary,
    level,
    title: chapters[chapter(level)].name,
    starsHere: data.stars[level - 1],
    signed: signs.has(level),
    goals: replayGoals(level),
    index: index + 1,
    total: route.length,
    previous: route[(index + route.length - 1) % route.length],
    next: route[(index + 1) % route.length],
  }
}

function constellation({ starsHere, signed }) {
  // Статичная форма и контраст остаются даже без анимации.
  const star = 'M0 -14 4 -5 14 -4 7 3 9 13 0 8 -9 13 -7 3 -14 -4 -4 -5Z'
  const points = [
    [29, 40],
    [93, 22],
    [159, 37],
    [231, 23],
  ]
  const symbols = points
    .map(([x, y], i) => {
      const sign = i === 3
      return `<g transform="translate(${x} ${y})"><path class="${(sign ? signed : i < starsHere) ? 'lit' : ''}" style="--delay:${i * 85}ms" d="${sign ? 'M0 -15 12 0 0 15 -12 0Z' : star}"/>${sign ? '<circle r="4" fill="#281936" stroke="#fff2b0"/>' : ''}</g>`
    })
    .join('')
  return `<svg class="constellation" aria-hidden="true" viewBox="0 0 260 65">
    <g fill="#ffefc2"><circle cx="7" cy="12" r="1.4"/><circle cx="55" cy="52" r="1.5"/><circle cx="74" cy="9" r="1"/>
    <circle cx="118" cy="24" r="1.1"/><circle cx="137" cy="8" r="1.5"/><circle cx="202" cy="50" r="1.7"/><circle cx="251" cy="34" r="1.3"/></g>
    <path class="thread" pathLength="1" d="M29 40 93 22 159 37 231 23"/>${symbols}</svg>`
}

export function atlasContent(info, action) {
  const { stars, medals, level, filter, goals } = info
  const tab = (id, name, n) =>
    `<button data-act="${id}" aria-pressed="${filter === id}">${name} · ${n}</button>`
  const empty = !info.victories
    ? 'Здесь появятся пройденные арены. Сначала одержите первую победу.'
    : !stars && !medals
      ? info.victories === LEVELS
        ? 'Все 500 арен пройдены на три звезды со знаком солнца!'
        : 'Все цели на пройденных аренах выполнены.'
      : filter === 'stars'
        ? 'На всех пройденных аренах уже по три звезды.'
        : 'На всех пройденных аренах уже есть знак солнца.'
  const body = !level
    ? `<p class="atlas-empty" role="status">${empty}</p>`
    : `<section class="atlas-card" aria-live="polite">
       <div class="atlas-nav">
       ${info.total > 1 ? '<button data-act="older" aria-label="Предыдущая цель">‹</button>' : ''}
       <div><h3>Арена ${level}</h3><span>${info.title} · ${info.index}/${info.total}</span></div>
       ${info.total > 1 ? '<button data-act="newer" aria-label="Следующая цель">›</button>' : ''}
       </div>
       ${constellation(info)}
       <p>Звёзды: ${info.starsHere}/3 · ${info.signed ? 'Знак получен' : 'Знак не получен'}</p>
       <p class="atlas-goal">${
         filter === 'stars'
           ? `Для трёх звёзд победите за ${goals.seconds} с или быстрее, сохранив не менее ${STAR_HEALTH} здоровья.`
           : `Для знака солнца соберите печати и победите. Нужно печатей: ${goals.seals}. Волн: ${goals.waves}. За волну доступна одна печать.`
       }</p>
     </section>`
  return `<div class="atlas">
      <p class="atlas-summary">Получено звёзд: ${info.earned} · Знаков: ${info.signs}</p>
      <h3>Что осталось на пройденных аренах</h3>
      <div class="atlas-filters">${tab('stars', 'Звёзды', stars)}${tab('medals', 'Знаки', medals)}</div>
      ${body}
      <div class="atlas-actions">${action}</div>
    </div>`
}
