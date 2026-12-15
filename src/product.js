export const GAME = 'sunrift'
export const PRODUCT = 'sunfire'
export const EFFECT = 'void_crown'
export const BALANCE = 'credits'
export const UNIT = 'осколков'
export const catalog = Object.freeze({
  [PRODUCT]: { name: 'Сердце солнца', description: 'Особое оформление', amount: 0 },
  [EFFECT]: {
    name: 'Корона затмения',
    description: 'Спутники над ядром, фиолетовый след луча и затмение над ареной',
    amount: 0,
  },
  sunrift_100: { name: '100 осколков', amount: 100 },
  sunrift_500: { name: '500 осколков', amount: 500 },
})
export const ids = Object.keys(catalog)
