import test from 'node:test'
import assert from 'node:assert/strict'
import { blankMaterial, calculateDraft, createTemplate, draftFromTemplate, validateTemplates, type Draft } from '../src/quick-plan.ts'

const material = { ...blankMaterial(), name: '밀가루', amount: '100', stock: '100', pack: '250' }

test('수동 필요량과 구매량은 엔진의 자동값을 보존하고 적용 부족량과 비교한다', () => {
  const draft = { name: '', people: '4', materials: [{ ...material, actualNeeded: '700', actualBuy: '599.999999' }] }
  const { rows, ready } = calculateDraft(draft)
  assert.equal(ready, true)
  const [row] = rows
  assert.deepEqual([row.automatic?.needed, row.automatic?.buy], ['400', '500'])
  assert.deepEqual([row.effective?.needed, row.effective?.shortage, row.buying, row.under], ['700', '600', '599.999999', true])
  assert.equal(calculateDraft({ ...draft, materials: [{ ...draft.materials[0], actualNeeded: '0' }] }).rows[0].effective?.shortage, '0')
})

test('일부 재료가 미완성이면 전체 구매 목록을 내보낼 수 없다', () => {
  const result = calculateDraft({
    name: '', people: '4', materials: [material, { ...blankMaterial(), name: '상자', unit: '개', amount: '1', actualBuy: '0.5' }],
  })
  assert.equal(result.ready, false)
  assert.equal(result.rows[1].automatic?.needed, '4')
  assert.match(result.rows[1].error ?? '', /정수/)
})

test('템플릿은 기준을 보존하고 현재 재고를 새로 읽되 원본을 수정하지 않는다', () => {
  const draft: Draft = { name: '수업', people: '4', materials: [{ ...material, inventoryId: 'stock', actualNeeded: '600' }] }
  const item = { id: 'stock', name: '밀가루', kind: 'material' as const, unit: 'g' as const, stock: '300', pack: '100' }
  const template = createTemplate(draft)
  assert.doesNotThrow(() => validateTemplates([template]))
  const [loaded] = draftFromTemplate(template, [item]).materials
  assert.deepEqual([loaded.stock, loaded.pack, loaded.actualNeeded], ['300', '250', ''])
  assert.equal(draft.materials[0].actualNeeded, '600')
  assert.equal(item.pack, '100')
  assert.equal(draftFromTemplate(template, []).materials[0].inventoryId, '')
})
