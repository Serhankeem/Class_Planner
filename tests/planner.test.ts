import { test } from 'node:test'
import assert from 'node:assert/strict'
import { empty, plan, validate, type Data, type Rule, type Session } from '../src/planner.ts'

const day = '2026-06-17'
const session: Session = { id: 's1', classId: 'c', date: day, start: '10:00', end: '11:00', people: 7, canceled: false }
const material: Rule = { itemId: 'm', amount: '100', unit: 'g', basis: 'person', size: 1, buffer: '0' }
const tool: Rule = { itemId: 't', amount: '2', unit: '개', basis: 'session', size: 1, buffer: '0' }

function fixture(rules = [material, tool]): Data {
  return {
    ...empty(),
    items: [
      { id: 'm', name: '밀가루', kind: 'material', unit: 'g', stock: '0', pack: '250' },
      { id: 't', name: '저울', kind: 'tool', unit: '개', stock: '1', pack: '1' },
    ],
    classes: [{ id: 'c', name: '베이킹', cleanup: 0, rules }],
    sessions: [{ ...session }],
  }
}
function run(data: Data) {
  validate(data)
  return plan(data, day, day)
}
function required(rule: Partial<Rule>) {
  return run(fixture([{ ...material, ...rule }])).materials[0].needed
}
function add(data: Data, overrides: Partial<Session> = {}) {
  data.sessions.push({ ...session, id: 's2', ...overrides })
}
test('01 인원별', () => assert.equal(required({}), '700'))
test('02 조별 올림', () => assert.equal(required({ basis: 'group', size: 3 }), '300'))
test('03 회차 고정', () => assert.equal(required({ basis: 'session' }), '100'))
test('04 배치별 올림', () => assert.equal(required({ basis: 'batch', size: 4 }), '200'))
test('05 소수 여유분', () => assert.equal(required({ buffer: '12.5' }), '787.5'))
test('06 여러 클래스의 동일 ID 합산', () => {
  const data = fixture()
  data.classes.push({ id: 'd', name: '제빵', cleanup: 0, rules: [material] })
  add(data, { classId: 'd' })
  assert.equal(run(data).materials[0].needed, '1400')
})
test('07 동명이지만 다른 재료 ID는 분리', () => {
  const data = fixture()
  data.items.push({ ...data.items[0], id: 'm2' })
  data.classes[0].rules.push({ ...material, itemId: 'm2' })
  assert.equal(run(data).materials.length, 2)
})
test('08 재고 차감 및 포장 올림', () => {
  const data = fixture()
  data.items[0].stock = '300'
  const [{ shortage, buy, packs }] = run(data).materials
  assert.deepEqual([shortage, buy, packs], ['400', '500', '2'])
})
test('09 재고가 충분하면 구매 없음', () => {
  const data = fixture()
  data.items[0].stock = '701'
  assert.equal(run(data).materials[0].buy, '0')
})
test('10 정확히 떨어지는 소수 포장', () => {
  const data = fixture([{ ...material, amount: '0.3', basis: 'session' }])
  data.items[0].stock = '0.1'
  data.items[0].pack = '0.1'
  const [{ buy, packs }] = run(data).materials
  assert.deepEqual([buy, packs], ['0.2', '2'])
})
test('11 kg에서 g로 환산', () => assert.equal(required({ unit: 'kg', amount: '0.125' }), '875'))
test('12 ml에서 L로 환산', () => {
  const data = fixture([{ ...material, unit: 'ml', amount: '50' }])
  data.items[0].unit = 'L'
  assert.equal(run(data).materials[0].needed, '0.35')
})
test('13 개 단위 처리', () => {
  const data = fixture([{ ...material, unit: '개', amount: '2' }])
  data.items[0].unit = '개'
  assert.equal(run(data).materials[0].needed, '14')
})
test('14 순차 수업의 동일 도구 재사용', () => {
  const data = fixture()
  add(data, { start: '11:00', end: '12:00' })
  assert.equal(run(data).tools[0].needed, '2')
})
test('15 중첩 수업 도구 피크 및 부족량', () => {
  const data = fixture()
  add(data, { start: '10:30', end: '11:30' })
  const [{ needed, shortage }] = run(data).tools
  assert.deepEqual([needed, shortage], ['4', '3'])
})
test('16 정리 시간 동안 재사용 불가', () => {
  const data = fixture()
  data.classes[0].cleanup = 15
  add(data, { start: '11:14', end: '12:00' })
  assert.equal(run(data).tools[0].needed, '4')
  data.sessions[1].start = '11:15'
  assert.equal(run(data).tools[0].needed, '2')
})
test('17 전날 수업 정리 시간의 이월', () => {
  const data = fixture()
  data.classes[0].cleanup = 30
  data.sessions[0].start = '00:01'
  add(data, { date: '2026-06-16', start: '23:00', end: '23:50' })
  assert.equal(run(data).tools[0].needed, '4')
  assert.equal(run(data).materials[0].needed, '700')
})
test('18 취소 일정 제외', () => {
  const data = fixture()
  add(data, { canceled: true })
  const result = run(data)
  assert.deepEqual([result.sessions.length, result.active.length, result.people, result.materials[0].needed], [2, 1, 7, '700'])
})
test('19 예약 변경 및 0명 재료·도구 제외', () => {
  const data = fixture([{ ...material, basis: 'session' }, material, tool])
  data.sessions[0].people = 2
  assert.equal(run(data).materials[0].needed, '300')
  data.sessions[0].people = 0
  const result = run(data)
  assert.equal(result.sessions.length, 1)
  assert.deepEqual([result.materials, result.tools], [[], []])
})
test('20 호환되지 않는 단위 차단', () => assert.throws(() => required({ unit: 'L' }), /호환/))
test('21 음수 차단', () => assert.throws(() => required({ amount: '-1' }), /이상/))
test('22 잘못된 시간 범위와 날짜 차단', () => {
  const data = fixture()
  data.sessions[0].end = '09:00'
  assert.throws(() => run(data), /종료/)
  assert.throws(() => plan(data, '2026-02-30', day), /기간/)
})
test('23 0 또는 음수 포장량 차단', () => {
  const data = fixture()
  for (const value of ['0', '-1']) {
    data.items[0].pack = value
    assert.throws(() => run(data))
  }
})
test('24 도구 조별·배치별 정수 수량 및 기간 필터', () => {
  const data = fixture([{ ...tool, basis: 'group', size: 3 }, { ...tool, basis: 'batch', size: 4 }])
  add(data, { date: '2026-06-18', people: 200 })
  assert.equal(run(data).tools[0].needed, '10')
})

test('25 개수 재료는 여유분 포함 합계를 올림한 뒤 재고와 포장량 계산', () => {
  const data = fixture([{ ...material, unit: '개', amount: '1', basis: 'session', buffer: '10' }])
  data.items[0] = { ...data.items[0], unit: '개', stock: '1', pack: '2' }
  add(data)
  const [{ needed, shortage, buy, packs }] = run(data).materials
  assert.deepEqual([needed, shortage, buy, packs], ['3', '2', '2', '1'])
})
for (const [field, label] of [['stock', '재고'], ['pack', '구매 포장량']] as const) {
  test('개수 재료 정수 검증 — ' + label, () => {
    const data = fixture([{ ...material, unit: '개' }])
    data.items[0] = { ...data.items[0], unit: '개', stock: '1', pack: '2' }
    assert.doesNotThrow(() => validate(data))
    data.items[0][field] = '1.5'
    assert.throws(() => validate(data), /정수/)
  })
}
