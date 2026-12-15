import { kitStatus, KITS } from './sortie.js'
import { activeShrine, SHRINE, WARNING } from './game.js'

export const BOONS = [
  { title: 'Лечение', tip: 'Восстановит до ' + SHRINE.heal + ' здоровья.' },
  { title: 'Импульс', tip: 'Сразу снимет перезарядку импульса.' },
  { title: 'Усиление', tip: 'Двойной урон лучом не менее ' + SHRINE.power + ' с.' },
]

const opponents = {
  titan: ['Титан', 'После потери половины здоровья выпускает три сферы. Уходите вбок.'],
  ward: ['Страж со щитом', 'Сбейте щит попаданиями или сразу снимите его импульсом.'],
  lance: ['Копейщик', 'Уйдите с размеченной дорожки; импульс вблизи прерывает рывок.'],
  weaver: ['Прядильщик', 'Выпускает две сферы под углом. Импульс гасит их обе.'],
  seer: ['Провидец', 'Стреляет красной сферой. Сместитесь с её пути или дайте импульс.'],
  wing: ['Летун', 'Быстро сокращает расстояние. Не стойте на месте.'],
  guard: ['Страж', 'Бьёт вблизи. Разрывайте дистанцию.'],
}
const seconds = (value) => String(value).replace('.', ',')
const hazards = {
  storm: ['Буря', 'Уйдите из красного круга за ' + seconds(WARNING.storm) + ' с.'],
  embers: ['Огненные пятна', 'Покиньте все подсвеченные участки за ' + seconds(WARNING.expedition) + ' с.'],
  halo: [
    'Огненное кольцо',
    'За ' + seconds(WARNING.expedition) + ' с уйдите за кольцо или в его свободный центр.',
  ],
}

// Только снимок для чтения: не трогаем RNG, таймеры, награды и состояние врагов.
export function fieldGuide(s) {
  const glyph = s.nextShrine ?? activeShrine(s) ?? (s.shrine.used ? s.shrine : null)
  const kinds = new Set(s.enemies.filter((e) => e.hp > 0).map((e) => e.type))
  const hazard = s.hazard?.kind ?? s.plan?.hazard ?? (s.storm ? 'storm' : null)
  return {
    ...(s.relics ? { relics: { ...s.relics } } : {}),
    level: s.level,
    wave: s.wave,
    waves: s.waves,
    seals: s.seals,
    goal: s.sealGoal,
    pulse: Math.ceil(s.pulse),
    power: Math.ceil(s.power),
    shrine: glyph && {
      boon: glyph.boon,
      status: s.nextShrine ? 'next' : glyph.used ? 'claimed' : 'active',
      charge: Math.floor(glyph.charge * 100),
    },
    hazards: hazard ? [hazard] : [],
    enemies: Object.keys(opponents).filter((key) => kinds.has(key)),
  }
}

export function guideContent(info) {
  const shrine = info.shrine
  const relics = info.relics
  const kit = relics && KITS[relics.kit]
  const boon = shrine && BOONS[shrine.boon]
  const hold = seconds((1 / SHRINE.rate).toFixed(2))
  const shrineStatus = {
    next: 'Предвестие · заряд начнётся с новой волной.',
    claimed: 'Печать на этой волне уже получена.',
    active: 'Заряд ' + (shrine?.charge ?? 0) + '% · задержитесь в круге примерно на ' + hold + ' с.',
  }
  const threats = [...info.hazards.map((id) => hazards[id]), ...info.enemies.map((id) => opponents[id])]
  return `<div class="arena-guide">
    <p class="guide-kicker">Арена ${info.level} <span>Волна ${info.wave} / ${info.waves}</span></p>
    ${kit ? '<p class="trail">' + kitStatus(relics) + ' · ' + kit.tally + ': ' + relics.tally + '</p><p>' + kit.tip + '</p>' : ''}
    <section class="guide-shrine${shrine?.status === 'next' ? ' forecast' : ''}" aria-labelledby="guide-shrine">
      <h3 id="guide-shrine">Святилище</h3>
      ${boon ? '<strong>' + boon.title + '</strong><p>' + boon.tip + '</p><p class="guide-hint">' + shrineStatus[shrine.status] + '</p>' : '<p>На этой волне зарядить святилище уже нельзя.</p>'}
    </section>
    <dl class="guide-gear">
      <div><dt>Печати</dt><dd>${info.seals}${kit ? '' : ' · цель ' + info.goal}</dd></div>
      <div><dt>Импульс</dt><dd>${info.pulse ? 'Ещё ' + info.pulse + ' с' : 'Готов'}</dd></div>
      <div><dt>Луч</dt><dd>${info.power ? 'Урон ×2 · ' + info.power + ' с' : 'Обычный'}</dd></div>
    </dl>
    <section aria-labelledby="guide-threats">
      <h3 id="guide-threats">Угрозы арены</h3>
      ${threats.length ? '<ul>' + threats.map(([name, text]) => '<li><strong>' + name + '</strong><p>' + text + '</p></li>').join('') + '</ul>' : '<p>Новых противников пока не видно.</p>'}
    </section>
    <details>
      <summary>Все эффекты святилища</summary>
      <ul>${BOONS.map((effect) => '<li><strong>' + effect.title + '</strong><p>' + effect.tip + '</p></li>').join('')}</ul>
    </details>
  </div>`
}
