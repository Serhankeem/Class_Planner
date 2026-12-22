import { type Data, type Rule, type Unit } from './planner.ts'

export function localDate(date = new Date()) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, '0'),
    String(date.getDate()).padStart(2, '0')].join('-')
}

export function addDays(date: string, offset: number) {
  const parsed = new Date(date + 'T12:00:00')
  parsed.setDate(parsed.getDate() + offset)
  return localDate(parsed)
}

export function demo(kind: 'workshop' | 'bakery', day: string): Data {
  const baking = kind === 'bakery'
  const item = (id: string, name: string, unit: Unit, stock: string, pack: string) =>
    ({ id, name, unit, stock, pack, kind: 'material' as const })
  const tool = (id: string, name: string, stock: string) =>
    ({ id, name, unit: '개' as const, stock, pack: '1', kind: 'tool' as const })
  const rule = (itemId: string, amount: string, unit: Unit, basis: Rule['basis'] = 'person', size = 1, buffer = '0'): Rule =>
    ({ itemId, amount, unit, basis, size, buffer })
  return {
    items: baking ? [
      item('m1', '밀가루', 'g', '1500', '1000'), item('m2', '무염 버터', 'g', '600', '450'),
      item('m3', '설탕', 'g', '2000', '1000'), item('m4', '달걀', '개', '12', '10'),
      item('m5', '생크림', 'ml', '400', '500'), tool('t1', '전자 저울', '2'),
      tool('t2', '믹싱 볼', '6'), tool('t3', '오븐 팬', '3'),
    ] : [
      item('m1', '석고 분말', 'g', '1200', '1000'), item('m2', '향료', 'ml', '150', '100'),
      item('m3', '안료', 'g', '60', '30'), item('m4', '포장 상자', '개', '12', '10'),
      item('m5', '코팅액', 'ml', '400', '500'), tool('t1', '전자 저울', '2'),
      tool('t2', '혼합 용기', '6'), tool('t3', '실리콘 몰드', '3'),
    ],
    classes: [
      { id: 'c1', name: baking ? '버터 쿠키 클래스' : '석고 방향제 클래스', cleanup: 20, rules: [
        rule('m1', baking ? '0.12' : '0.15', 'kg', 'person', 1, '10'),
        rule('m2', baking ? '65' : '8', baking ? 'g' : 'ml'), rule('m3', baking ? '45' : '3', 'g'),
        rule('m4', '1', '개'), rule('t1', '1', '개', 'group', 4), rule('t2', '1', '개', 'group', 3),
        rule('t3', '1', '개', 'batch', 5),
      ] },
      { id: 'c2', name: baking ? '생크림 스콘 클래스' : '테라조 트레이 클래스', cleanup: 15, rules: [
        rule('m1', baking ? '380' : '410', 'g', 'batch', 4, '5'),
        rule('m2', baking ? '160' : '12', baking ? 'g' : 'ml', 'batch', 4),
        rule('m5', '250', 'ml', 'session'), rule('t1', '1', '개', 'group', 4),
        rule('t2', '1', '개', 'group', 3), rule('t3', '1', '개', 'batch', 4),
      ] },
    ],
    sessions: [
      { id: 's1', classId: 'c1', date: day, start: '10:00', end: '11:30', people: 10, canceled: false },
      { id: 's2', classId: 'c2', date: day, start: '11:15', end: '12:45', people: 8, canceled: false },
      { id: 's3', classId: 'c2', date: addDays(day, 2), start: '14:00', end: '15:30', people: 6, canceled: false },
    ],
    checked: [],
  }
}
