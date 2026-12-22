import type { Template } from './quick-plan.ts'

export const units = ['g', 'kg', 'ml', 'L', '개'] as const
export type Unit = typeof units[number]
export const bases = ['person', 'group', 'session', 'batch'] as const
export type Basis = typeof bases[number]
export const basisNames: Record<Basis, string> = {
  person: '인원별', group: '조별', session: '회차별', batch: '배치별',
}

export type Item = {
  id: string; name: string; kind: 'material' | 'tool'; unit: Unit; stock: string; pack: string
}
export type Rule = { itemId: string; amount: string; unit: Unit; basis: Basis; size: number; buffer: string }
export type Course = { id: string; name: string; cleanup: number; rules: Rule[] }
export type Session = {
  id: string; classId: string; date: string; start: string; end: string; people: number; canceled: boolean
}
export type Data = { items: Item[]; classes: Course[]; sessions: Session[]; checked: string[]; templates?: Template[] }
export const empty = (): Data => ({ items: [], classes: [], sessions: [], checked: [] })

const scale = 1_000_000n
const percentScale = 100n * scale
const precision = scale * percentScale
const minute = 60_000
const factors: Record<Unit, bigint> = { g: 1n, kg: 1000n, ml: 1n, L: 1000n, 개: 1n }
const dimensions: Record<Unit, string> = { g: 'mass', kg: 'mass', ml: 'volume', L: 'volume', 개: 'count' }

function requireValid(test: unknown, message: string): asserts test {
  if (!test) throw new Error(message)
}

function decimal(value: string) {
  requireValid(typeof value === 'string' && /^\d{1,12}(\.\d{1,6})?$/.test(value),
    '수량은 0 이상의 숫자로 입력하세요. 정수 12자리, 소수 6자리까지 가능합니다.')
  const [whole, fraction = ''] = value.split('.')
  return BigInt(whole) * scale + BigInt(fraction.padEnd(6, '0'))
}

export function compatible(a: Unit, b: Unit) {
  return units.includes(a) && units.includes(b) && dimensions[a] === dimensions[b]
}

export function validDate(value: string) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false
  const date = new Date(value + 'T00:00:00Z')
  return !Number.isNaN(+date) && date.toISOString().slice(0, 10) === value
}

function timeValid(value: string) {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
}

function integer(value: number, min: number, max = 1_000_000) {
  return Number.isSafeInteger(value) && value >= min && value <= max
}

function nonempty(value: string) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 120
}

function byId<T extends { id: string }>(rows: T[]) {
  const index = new Map<string, T>()
  for (const row of rows) {
    requireValid(row && nonempty(row.id) && !index.has(row.id), '누락되거나 중복된 ID가 있습니다.')
    index.set(row.id, row)
  }
  return index
}

export function validate(data: Data) {
  requireValid(data && [data.items, data.classes, data.sessions, data.checked].every(Array.isArray),
    '클래스 플래너 백업 형식이 아닙니다.')
  const items = byId(data.items)
  const courses = byId(data.classes)
  byId(data.sessions)
  for (const item of data.items) {
    requireValid(nonempty(item.name), '재고 이름을 입력하세요.')
    requireValid(units.includes(item.unit) && (item.kind === 'material' || item.kind === 'tool'), '재고 유형 또는 단위가 잘못되었습니다.')
    const stock = decimal(item.stock)
    if (item.kind === 'tool') {
      requireValid(item.unit === '개' && stock % scale === 0n, '도구 재고는 정수 개수로 입력하세요.')
    } else {
      const pack = decimal(item.pack)
      requireValid(pack > 0n, '구매 포장량은 0보다 커야 합니다.')
      if (item.unit === '개') {
        requireValid(stock % scale === 0n, '개 단위 보유량은 정수로 입력하세요.')
        requireValid(pack % scale === 0n, '개 단위 구매 포장량은 정수로 입력하세요.')
      }
    }
  }
  for (const course of data.classes) {
    requireValid(nonempty(course.name), '클래스 이름을 입력하세요.')
    requireValid(integer(course.cleanup, 0, 1440) && Array.isArray(course.rules), '정리 시간은 0~1440분으로 입력하세요.')
    for (const rule of course.rules) {
      const item = items.get(rule.itemId)
      requireValid(item, '클래스에서 사용 중인 재료나 도구입니다. 연결을 먼저 해제하세요.')
      requireValid(compatible(rule.unit, item.unit), '재고 단위와 호환되는 단위를 선택하세요.')
      requireValid(bases.includes(rule.basis) && integer(rule.size, 1), '조·배치당 인원은 1명 이상이어야 합니다.')
      const amount = decimal(rule.amount)
      const buffer = decimal(rule.buffer)
      requireValid(amount > 0n, '소요량은 0보다 커야 합니다.')
      if (item.kind === 'tool') requireValid(amount % scale === 0n && buffer === 0n, '도구 소요량은 정수이며 여유분을 입력할 수 없습니다.')
    }
  }
  for (const session of data.sessions) {
    requireValid(courses.has(session.classId), '일정에 등록된 클래스입니다. 해당 일정을 먼저 삭제하세요.')
    requireValid(validDate(session.date) && timeValid(session.start) && timeValid(session.end) &&
      session.start < session.end, '유효한 날짜와 시작·종료 시간을 입력하세요. 종료는 시작보다 늦어야 합니다.')
    requireValid(integer(session.people, 0) && typeof session.canceled === 'boolean', '예약 인원과 일정 상태를 확인하세요.')
  }
  requireValid(data.checked.every((key) => typeof key === 'string' && key.length <= 1024), '체크리스트 형식이 잘못되었습니다.')
}

function quantity(raw: bigint, unit: Unit) {
  // Base units carry 14 decimal places. A kg/L display can require up to 17.
  const digits = factors[unit] === 1000n ? 17 : 14
  const padded = raw.toString().padStart(digits + 1, '0')
  const fraction = padded.slice(-digits).replace(/0+$/, '')
  return padded.slice(0, -digits) + (fraction ? '.' + fraction : '')
}

function count(rule: Rule, people: number) {
  if (rule.basis === 'session') return 1n
  if (rule.basis === 'person') return BigInt(people)
  return BigInt(Math.ceil(people / rule.size))
}

function stamp(date: string, time = '00:00') {
  return Date.parse(date + 'T' + time + ':00Z')
}

function ceil(value: bigint, step: bigint) {
  return (value + step - 1n) / step
}

export function plan(data: Data, from: string, to: string) {
  requireValid(validDate(from) && validDate(to) && from <= to, '조회 기간을 확인하세요.')
  const courses = new Map(data.classes.map((course) => [course.id, course]))
  const items = new Map(data.items.map((item) => [item.id, item]))
  const sessions = data.sessions.filter((s) => s.date >= from && s.date <= to)
    .sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start))
  const active = sessions.filter((s) => !s.canceled)
  const totals = new Map<string, bigint>()
  const events = new Map<string, Map<number, bigint>>()
  const first = stamp(from)
  const last = stamp(to) + 1440 * minute

  for (const session of data.sessions) {
    if (session.canceled || session.people === 0 || session.date > to) continue
    const course = courses.get(session.classId)!
    for (const rule of course.rules) {
      const item = items.get(rule.itemId)!
      const amount = decimal(rule.amount) * count(rule, session.people)
      if (amount === 0n) continue
      if (item.kind === 'material') {
        if (session.date < from) continue
        const required = amount * factors[rule.unit] * (percentScale + decimal(rule.buffer))
        totals.set(item.id, (totals.get(item.id) ?? 0n) + required)
      } else {
        const start = Math.max(first, stamp(session.date, session.start))
        const end = Math.min(last, stamp(session.date, session.end) + course.cleanup * minute)
        if (end <= start) continue
        const points = events.get(item.id) ?? new Map<number, bigint>()
        points.set(start, (points.get(start) ?? 0n) + (amount / scale))
        points.set(end, (points.get(end) ?? 0n) - (amount / scale))
        events.set(item.id, points)
      }
    }
  }

  const materials = [...totals].map(([id, total]) => {
    const item = items.get(id)!
    const { unit } = item
    const needed = unit === '개' ? ceil(total, precision) * precision : total
    const stock = decimal(item.stock) * factors[unit] * percentScale
    const pack = decimal(item.pack) * factors[unit] * percentScale
    const shortage = needed > stock ? needed - stock : 0n
    const packs = ceil(shortage, pack)
    return { item, needed: quantity(needed, unit), stock: quantity(stock, unit),
      shortage: quantity(shortage, unit), buy: quantity(pack * packs, unit), packs: String(packs) }
  })
  const tools = [...events].map(([id, points]) => {
    let running = 0n
    let peak = 0n
    for (const [, delta] of [...points].sort(([a], [b]) => a - b)) {
      running += delta
      if (running > peak) peak = running
    }
    const item = items.get(id)!
    const stock = decimal(item.stock) / scale
    return { item, needed: String(peak), stock: String(stock), shortage: String(peak > stock ? peak - stock : 0n) }
  })
  return {
    sessions, active, people: active.reduce((sum, s) => sum + s.people, 0), materials, tools,
  }
}
