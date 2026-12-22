import { bases, compatible, plan, units, validate, type Basis, type Data, type Item, type Unit } from './planner.ts'

export type Material = {
  id: string; name: string; unit: Unit; amount: string; stock: string
  basis: Basis; size: string; buffer: string; pack: string
  actualNeeded: string; actualBuy: string; inventoryId: string
}
export type Draft = { name: string; people: string; materials: Material[] }
export type Template = Draft & { id: string }

export const emptyDraft = (): Draft => ({ name: '', people: '', materials: [] })

export function blankMaterial(): Material {
  return {
    id: crypto.randomUUID(), name: '', unit: 'g', amount: '', stock: '0',
    basis: 'person', size: '2', buffer: '0', pack: '1', actualNeeded: '', actualBuy: '', inventoryId: '',
  }
}

const date = '2000-01-01'
const amountPattern = /^\d{1,12}(\.\d{1,6})?$/

function calculate(material: Material, people: number, override?: string) {
  const item = {
    id: material.id, kind: 'material' as const, name: material.name.trim(), unit: material.unit,
    stock: material.stock, pack: material.pack,
  }
  const basis = override === undefined ? material.basis : 'session'
  if ((basis === 'group' || basis === 'batch') && !/^\d{1,7}$/.test(material.size)) {
    throw new Error('조·배치당 인원은 양의 정수로 입력하세요.')
  }
  const data: Data = {
    items: [item],
    classes: [{ id: 'quick', name: 'Quick preparation', cleanup: 0, rules: [{
      itemId: item.id, unit: item.unit, basis,
      size: basis === 'group' || basis === 'batch' ? Number(material.size) : 1,
      amount: override ?? material.amount, buffer: override === undefined ? material.buffer : '0',
    }] }],
    sessions: [{ id: 'session', classId: 'quick', date, start: '09:00', end: '10:00', people, canceled: false }],
    checked: [],
  }
  validate(data)
  const [result] = plan(data, date, date).materials
  return result ?? { item, needed: '0', stock: material.stock, shortage: '0', buy: '0', packs: '0' }
}

function quantityOverride(value: string, unit: Unit) {
  if (!amountPattern.test(value) || (unit === '개' && !/^\d+(\.0+)?$/.test(value))) {
    throw new Error(unit === '개' ? '수동 수량은 0 이상의 정수로 입력하세요.' : '수동 수량은 소수 6자리까지 입력할 수 있습니다.')
  }
}

// Compare decimal strings exactly, including the engine's buffered values.
function lessThan(left: string, right: string) {
  const [l, lf = ''] = left.split('.')
  const [r, rf = ''] = right.split('.')
  const width = Math.max(lf.length, rf.length)
  return BigInt(l + lf.padEnd(width, '0')) < BigInt(r + rf.padEnd(width, '0'))
}

export function calculateDraft(draft: Draft) {
  const people = /^\d{1,7}$/.test(draft.people) && Number(draft.people) >= 1 && Number(draft.people) <= 1_000_000
    ? Number(draft.people) : null
  const rows = draft.materials.map(material => {
    if (!people || !material.name.trim() || !material.amount) return { material }
    let automatic
    try { automatic = calculate(material, people) }
    catch (error) { return { material, error: (error as Error).message } }
    try {
      if (material.actualNeeded !== '') quantityOverride(material.actualNeeded, material.unit)
      if (material.actualBuy !== '') quantityOverride(material.actualBuy, material.unit)
      const effective = material.actualNeeded === '' ? automatic : /^0+(\.0+)?$/.test(material.actualNeeded)
        ? { needed: '0', shortage: '0', buy: '0' } : calculate(material, people, material.actualNeeded)
      const buying = material.actualBuy === '' ? effective.buy : material.actualBuy
      return { material, automatic, effective, buying, under: lessThan(buying, effective.shortage) }
    } catch (error) { return { material, automatic, error: (error as Error).message } }
  })
  const ready = people !== null && rows.length > 0 && rows.every(row => row.effective)
  return { people, rows, ready }
}

export function createTemplate(draft: Draft): Template {
  return {
    ...draft, id: crypto.randomUUID(), name: draft.name.trim(),
    materials: draft.materials.map(material => ({ ...material, stock: '0', actualNeeded: '', actualBuy: '' })),
  }
}

export function draftFromTemplate(template: Template, items: Item[]): Draft {
  return {
    name: template.name, people: template.people,
    materials: template.materials.map(material => {
      const match = items.find(item => item.id === material.inventoryId && item.kind === 'material' && compatible(item.unit, material.unit))
      // A changed stock unit must never reinterpret a template quantity.
      return match?.unit === material.unit
        ? { ...material, stock: match.stock }
        : { ...material, inventoryId: '' }
    }),
  }
}

export function validateTemplates(templates: unknown) {
  if (templates === undefined) return
  if (!Array.isArray(templates)) throw new Error('클래스 템플릿 형식이 잘못되었습니다.')
  const ids = new Set<string>()
  for (const template of templates) {
    if (!template || typeof template.id !== 'string' || !template.id || ids.has(template.id) ||
      typeof template.name !== 'string' || !template.name.trim() || template.name.length > 120 ||
      typeof template.people !== 'string' || !Array.isArray(template.materials)) {
      throw new Error('클래스 템플릿 형식이 잘못되었습니다.')
    }
    ids.add(template.id)
    const materials = new Set<string>()
    const inventory = new Set<string>()
    for (const row of template.materials) {
      if (!row || typeof row.id !== 'string' || !row.id || materials.has(row.id) ||
        typeof row.name !== 'string' || typeof row.size !== 'string' || !units.includes(row.unit) || !bases.includes(row.basis) ||
        !['amount', 'buffer', 'pack', 'stock', 'actualNeeded', 'actualBuy', 'inventoryId'].every(key => typeof row[key] === 'string') ||
        (row.inventoryId && inventory.has(row.inventoryId))) {
        throw new Error('템플릿 재료 형식이 잘못되었습니다.')
      }
      materials.add(row.id)
      if (row.inventoryId) inventory.add(row.inventoryId)
    }
    if (!calculateDraft(template).ready) throw new Error('템플릿 재료의 수량을 확인하세요.')
  }
}
