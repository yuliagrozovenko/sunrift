// Это отдельный маршрут, не продолжение экспедиции глав 11–27.
// В профиль не записываем ни комплект, ни номер этапа, ни результат.
export const ROUTE = [2, 9, 10]
export const CHAIN_RANGE = 8
export const CHAIN_POWER = 2
export const KITS = {
  aegis: {
    name: 'Оплот',
    style: 'Защита',
    ready: 'Щит',
    tally: 'Ударов отбито',
    tip: 'Импульс даёт щит на один удар. Любая печать снова готовит импульс.',
    emblem: 'M12 2 21 6V12Q21 18 12 22Q3 18 3 12V6ZM12 6V17M7 10H17',
  },
  spark: {
    name: 'Искра',
    style: 'Быстрая атака',
    ready: 'Цепь',
    tally: 'Доп. попаданий',
    tip:
      'После рывка первое попадание лучом задевает до двух соседей цели. За три цели разом луч получает ×2 на ' +
      CHAIN_POWER +
      ' с.',
    emblem: 'M14 2 4 14H11L10 22 20 9H13Z',
  },
}

export function equip(level, kit) {
  if (!ROUTE.includes(level) || !Object.hasOwn(KITS, kit))
    throw new RangeError('Неизвестный маршрут или набор')
  return { kit, ready: false, tally: 0 }
}

export function neighbors(s, target) {
  const gap = (e) => Math.hypot(e.x - target.x, e.z - target.z)
  return s.enemies
    .filter((e) => e !== target && e.hp > 0 && gap(e) <= CHAIN_RANGE)
    .sort((a, b) => gap(a) - gap(b) || a.id - b.id)
    .slice(0, 2)
}

export function kitStatus(relics) {
  const kit = KITS[relics.kit]
  return kit.name + (relics.ready ? ' · ' + kit.ready : '')
}

export function kitChoices(button) {
  const cards = Object.entries(KITS)
    .map(([key, kit]) =>
      button(
        key,
        `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="${kit.emblem}"/></svg>
     <b>${kit.name} · ${kit.style}</b><span>${kit.tip}</span>`,
        'kit ' + key
      )
    )
    .join('')
  return `<p class="trail">Арены ${ROUTE.join(' → ')} · В финале титан</p>
    <p>Выберите набор на три боя. Каждый начнётся со 100 здоровья.</p>
    ${cards}
    <p>Кампания на паузе. Без звёзд и осколков. Выход или перезагрузка завершат вылазку.</p>`
}
