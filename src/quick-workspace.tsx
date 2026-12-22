import { useRef, useState } from 'react'
import { basisNames, bases, units, type Item, type Unit } from './planner.ts'
import { blankMaterial, type Draft, type Material, type calculateDraft } from './quick-plan.ts'
import { csv, download } from './storage.ts'

type Calculation = ReturnType<typeof calculateDraft>
const quantityFields = { type: 'text', inputMode: 'decimal' } as const
const display = (value?: string) => value === undefined ? '—' : value

export function QuickWorkspace({ draft, calculation, items, templateCount, change, save, templates, exported }: {
  draft: Draft; calculation: Calculation; items: Item[]; templateCount: number
  change: (draft: Draft) => void; save: () => Promise<void>; templates: () => void; exported: () => void
}) {
  const [table, setTable] = useState(false)
  const [collapsed, setCollapsed] = useState<string[]>([])
  const [feedback, setFeedback] = useState('')
  const [saving, setSaving] = useState(false)
  const focusNext = useRef('')
  const addButton = useRef<HTMLButtonElement>(null)
  const available = items.filter(item => item.kind === 'material')
  const { rows, ready, people } = calculation

  function update(material: Material) {
    change({ ...draft, materials: draft.materials.map(row => row.id === material.id ? material : row) })
  }

  function add() {
    const material = blankMaterial()
    focusNext.current = material.id
    setTable(false)
    change({ ...draft, materials: [...draft.materials, material] })
  }

  function remove(id: string) {
    change({ ...draft, materials: draft.materials.filter(row => row.id !== id) })
    addButton.current?.focus()
  }

  function open(id: string) {
    focusNext.current = id
    setCollapsed(current => current.filter(key => key !== id))
    setTable(false)
  }

  const buyingRows = rows.filter(row => row.buying !== undefined)
  const buyingTable = [
    ['재료', '단위', '자동 필요량', '현재 보유량', '자동 부족량', '자동 권장 구매량', '실제 필요량', '조정 후 부족량', '실제 구매 예정량'],
    ...buyingRows.map(row => [row.material.name.trim(), row.material.unit, row.automatic!.needed, row.material.stock,
      row.automatic!.shortage, row.automatic!.buy, row.effective!.needed, row.effective!.shortage, row.buying!]),
  ]

  function exportList() {
    if (!ready) return
    download('class-planner-preparation.csv', csv(buyingTable), 'text/csv;charset=utf-8')
    exported()
    setFeedback('CSV 다운로드를 시작했습니다.')
  }

  async function copy() {
    if (!ready) return
    const lines = buyingRows.filter(row => /[1-9]/.test(row.buying!))
      .map(row => row.material.name.trim() + '\t' + row.buying + ' ' + row.material.unit)
    const text = lines.length ? ['재료\t구매 예정량', ...lines].join('\n') : '구매 예정 재료가 없습니다.'
    try {
      await navigator.clipboard.writeText(text)
      setFeedback('구매 목록을 복사했습니다.')
    } catch { setFeedback('클립보드에 복사할 수 없습니다. CSV로 내보낼 수 있습니다.') }
  }

  return <div className="quick-workspace">
    <div className="quick-context">
      <label>클래스명<input maxLength={120} placeholder="예: 버터 쿠키 클래스" value={draft.name}
        onChange={e => change({ ...draft, name: e.target.value })} /></label>
      <label>참여 인원<input inputMode="numeric" placeholder="예: 8" value={draft.people}
        aria-invalid={!!draft.people && !people} onChange={e => change({ ...draft, people: e.target.value })} /></label>
    </div>
    {draft.people && !people && <p className="error" role="alert">참여 인원은 1~1,000,000 사이의 정수로 입력하세요.</p>}
    <section className="quick-list" aria-labelledby="quick-list-title">
      <div className="section-head">
        <h2 id="quick-list-title">준비 목록</h2>
        {rows.length > 0 && <div className="segmented quick-view" aria-label="준비 목록 보기">
          <button aria-pressed={!table} onClick={() => setTable(false)}>입력 보기</button>
          <button aria-pressed={table} onClick={() => setTable(true)}>테이블 보기</button>
        </div>}
      </div>
      {!rows.length && <div className="quick-empty"><p>아직 준비할 재료가 없습니다.</p></div>}
      {table && rows.length > 0 ? <div className="table-scroll" tabIndex={0} role="region" aria-label="준비 목록 표">
        <table><thead><tr>{['재료', '자동 필요량', '적용 부족량', '자동 권장 구매량', '실제 필요량', '구매 예정량', '관리'].map(text =>
          <th key={text} scope="col">{text}</th>)}</tr></thead><tbody>
          {rows.map((row, index) => <tr key={row.material.id}>
            <th scope="row">{row.material.name || '재료 ' + (index + 1)} <small>{row.material.unit}</small></th>
            <td>{display(row.automatic?.needed)}</td><td>{display(row.effective?.shortage)}</td><td>{display(row.automatic?.buy)}</td>
            <td>{display(row.effective?.needed)} {row.material.actualNeeded !== '' && <small>조정됨</small>}</td>
            <td className={row.under ? 'shortage' : ''}>{display(row.buying)} {row.under ? <small>부족</small> : row.material.actualBuy !== '' && <small>조정됨</small>}</td>
            <td><button className="quiet" onClick={() => open(row.material.id)}>수정</button>
              <button className="quiet danger" onClick={() => remove(row.material.id)}>삭제</button></td>
          </tr>)}
        </tbody></table>
      </div> : rows.map((row, index) => {
        const material = row.material
        const label = material.name.trim() || '재료 ' + (index + 1)
        const hidden = collapsed.includes(material.id)
        const unitLabel = ' (' + material.unit + ')'
        const basisLabel = { person: '1인 소요량', group: '1조 소요량', session: '1회 소요량', batch: '1배치 소요량' }[material.basis]
        return <section className="quick-material" aria-label={label} key={material.id}>
          <div className="quick-row-title"><h3>{label}</h3>
            <div className="header-actions">
              {hidden && row.buying !== undefined && <span className={row.under ? 'shortage' : 'muted'}>구매 예정 {row.buying}{unitLabel}{row.under ? ' · 부족' : ''}</span>}
              <button className="quiet" aria-expanded={!hidden} onClick={() => hidden ? open(material.id) :
                setCollapsed(current => [...current, material.id])}>{hidden ? '펼치기' : '접기'}</button>
              <button className="quiet danger" onClick={() => remove(material.id)}>삭제</button>
            </div>
          </div>
          {!hidden && <>
            {available.length > 0 && <label className="quick-stock-source">기존 재고에서 값 가져오기<select
              value={available.some(item => item.id === material.inventoryId) ? material.inventoryId : ''}
              onChange={e => {
                const item = available.find(candidate => candidate.id === e.target.value)
                update(item ? { ...material, inventoryId: item.id, name: item.name, unit: item.unit, stock: item.stock,
                  pack: item.pack, ...(item.unit !== material.unit ? { amount: '', actualNeeded: '', actualBuy: '' } : {}) }
                  : { ...material, inventoryId: '' })
              }}>
              <option value="">직접 입력</option>{available.map(item => <option key={item.id} value={item.id}
                disabled={draft.materials.some(candidate => candidate.id !== material.id && candidate.inventoryId === item.id)}>
                {item.name} · {item.stock} {item.unit}</option>)}
            </select></label>}
            <div className="quick-fields">
              <label>재료명<input ref={node => {
                if (node && focusNext.current === material.id) { node.focus(); focusNext.current = '' }
              }} maxLength={120} value={material.name} onChange={e => update({ ...material, name: e.target.value })} /></label>
              <label htmlFor={'unit-' + material.id}>단위<select aria-label="단위" id={'unit-' + material.id} value={material.unit}
                disabled={!!material.inventoryId && available.some(item => item.id === material.inventoryId)}
                onChange={e => update({ ...material, unit: e.target.value as Unit })}>
                {units.map(unit => <option key={unit}>{unit}</option>)}
              </select></label>
              <label>{basisLabel}<input {...quantityFields} value={material.amount} onChange={e => update({ ...material, amount: e.target.value })} /></label>
              <label>현재 보유량<input {...quantityFields} value={material.stock} onChange={e => update({ ...material, stock: e.target.value })} /></label>
            </div>
            <details className="quick-options">
              <summary>세부 설정 <small>{basisNames[material.basis]} · 여유 {material.buffer || '—'}% · 포장 {material.pack || '—'} {material.unit}</small></summary>
              <div className="quick-fields">
                <label>계산 기준<select aria-label="계산 기준" value={material.basis}
                  onChange={e => update({ ...material, basis: e.target.value as Material['basis'] })}>
                  {bases.map(basis => <option key={basis} value={basis}>{basisNames[basis]}</option>)}
                </select></label>
                {(material.basis === 'group' || material.basis === 'batch') && <label>{material.basis === 'group' ? '조당 인원' : '배치당 인원'}
                  <input inputMode="numeric" value={material.size} onChange={e => update({ ...material, size: e.target.value })} /></label>}
                <label>여유분 (%)<input {...quantityFields} value={material.buffer} onChange={e => update({ ...material, buffer: e.target.value })} /></label>
                <label>구매 포장 단위{unitLabel}<input {...quantityFields} value={material.pack} onChange={e => update({ ...material, pack: e.target.value })} /></label>
              </div>
            </details>
            <dl className="quick-totals" aria-label="자동 계산 결과" aria-live="polite">
              <div><dt>전체 필요량</dt><dd data-total="need">{display(row.automatic?.needed)} <small>{material.unit}</small></dd></div>
              <div><dt>부족량</dt><dd data-total="shortage" className={row.automatic && row.automatic.shortage !== '0' ? 'shortage' : ''}>
                {display(row.automatic?.shortage)} <small>{material.unit}</small></dd></div>
              <div><dt>권장 구매량</dt><dd data-total="buy">{display(row.automatic?.buy)} <small>{material.unit}</small></dd></div>
            </dl>
            <div className="quick-adjust">
              <label>실제 필요량{unitLabel}<input {...quantityFields} value={material.actualNeeded} placeholder={row.automatic?.needed ?? '자동값 사용'}
                onChange={e => update({ ...material, actualNeeded: e.target.value })} />
                {material.actualNeeded !== '' && <small>수동 조정됨</small>}</label>
              <label>실제 구매 예정량{unitLabel}<input {...quantityFields} value={material.actualBuy} placeholder={row.effective?.buy ?? '자동값 사용'}
                onChange={e => update({ ...material, actualBuy: e.target.value })} />
                {material.actualBuy !== '' && <small>수동 조정됨</small>}</label>
            </div>
            {material.actualNeeded !== '' && row.effective && <p className="muted adjusted-note">조정 후 부족량 {row.effective.shortage} {material.unit} · 권장 구매량 {row.effective.buy} {material.unit}</p>}
            {row.under && <p className="error" role="status">구매 예정량이 부족량({row.effective?.shortage} {material.unit})보다 적습니다.</p>}
            {row.error && <p className="error" role="alert">{row.error}</p>}
          </>}
        </section>
      })}
      <div className="quick-add"><button ref={addButton} className={rows.length ? '' : 'primary'} onClick={add}>+ 재료 추가</button></div>
    </section>
    {(rows.length > 0 || templateCount > 0) && <div className="quick-footer">
      {rows.length > 0 && <>
        <div className="header-actions">
          <button disabled={!ready} onClick={() => void copy()}>구매 목록 복사</button>
          <button disabled={!ready} onClick={exportList}>CSV 내보내기</button>
        </div>
        <div className="header-actions">
          <button disabled={!ready || !draft.name.trim() || saving} onClick={async () => {
            setSaving(true)
            try { await save(); setFeedback('클래스 템플릿을 저장했습니다.') }
            catch (error) { setFeedback((error as Error).message) }
            finally { setSaving(false) }
          }}>클래스 템플릿 저장</button>
          {templateCount > 0 && <button className="quiet" onClick={templates}>저장된 템플릿</button>}
        </div>
      </>}
      {!rows.length && templateCount > 0 && <button onClick={templates}>저장된 템플릿</button>}
      {rows.length > 0 && !ready && <p className="muted quick-feedback">참여 인원과 모든 재료의 이름 및 소요량을 입력하면 구매 목록을 내보낼 수 있습니다.</p>}
      {ready && <p className="muted quick-feedback">템플릿에는 재료 기준만 저장합니다. 임시 보유량과 수동 조정값은 작성 중인 목록에 유지됩니다.</p>}
      {feedback && <p className="quick-feedback" role="status">{feedback}</p>}
    </div>}
  </div>
}
