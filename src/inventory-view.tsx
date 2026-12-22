import { useEffect, useRef, useState, type FormEvent } from 'react'
import { units, type Data, type Item, type Unit } from './planner.ts'

type SaveItem = (row: Item) => Promise<void>
type StockSeed = Pick<Item, 'name' | 'unit' | 'stock' | 'pack'>

export function StockAdd({ kind, seed, save, close, repeat = false }: {
  kind: Item['kind']; seed?: StockSeed; save: SaveItem; close: () => void; repeat?: boolean
}) {
  const initial = (): StockSeed => seed ?? { name: '', unit: kind === 'tool' ? '개' : 'g', stock: '0', pack: '1' }
  const [row, setRow] = useState(initial)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const name = useRef<HTMLInputElement>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (saving) return
    setSaving(true)
    setError('')
    try {
      await save({ ...row, kind, name: row.name.trim(), id: crypto.randomUUID() })
      if (repeat) {
        setRow(initial())
        name.current?.focus()
      }
    } catch (error) { setError((error as Error).message) }
    finally { setSaving(false) }
  }

  return <form className="stock-add" aria-label="신규 재고 등록" onSubmit={submit}>
    <div className="stock-entry">
      <label>이름<input autoFocus ref={name} value={row.name} required maxLength={120} onChange={e => setRow({ ...row, name: e.target.value })} /></label>
      <label>단위<select aria-label="단위" value={row.unit} disabled={kind === 'tool'} onChange={e => setRow({ ...row, unit: e.target.value as Unit })}>
        {units.map(unit => <option key={unit}>{unit}</option>)}
      </select></label>
      <label>보유량<input inputMode="decimal" value={row.stock} required onChange={e => setRow({ ...row, stock: e.target.value })} /></label>
      {kind === 'material' && <label>구매 포장량<input inputMode="decimal" value={row.pack} required onChange={e => setRow({ ...row, pack: e.target.value })} /></label>}
      <div className="header-actions"><button className="primary" disabled={saving}>{repeat ? '등록' : '재고에 저장'}</button>
        <button type="button" className="quiet" disabled={saving} onClick={close}>닫기</button></div>
    </div>
    {error && <p className="error" role="alert">{error}</p>}
  </form>
}

export function InventoryView({ data, kind, onKind, query, onQuery, save, edit, remove }: {
  data: Data; kind: Item['kind']; onKind: (kind: Item['kind']) => void
  query: string; onQuery: (query: string) => void
  save: SaveItem; edit: (item: Item) => void; remove: (item: Item) => void
}) {
  const [adding, setAdding] = useState(false)
  const formArea = useRef<HTMLDivElement>(null)
  const shown = data.items.filter(item => item.kind === kind && item.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
  function openAdd() {
    setAdding(true)
    requestAnimationFrame(() => formArea.current?.querySelector('input')?.focus())
  }

  return <section>
    <div className="inventory-tools">
      <div className="segmented" aria-label="재고 유형">
        <button aria-pressed={kind === 'material'} onClick={() => onKind('material')}>재료</button>
        <button aria-pressed={kind === 'tool'} onClick={() => onKind('tool')}>공용 도구</button>
      </div>
      <div className="header-actions">
        <label className="search-label"><span className="sr-only">재고 검색</span><input type="search" value={query} onChange={event => onQuery(event.target.value)} placeholder="재고 검색" /></label>
        <button className="primary" onClick={openAdd}>+ 재고 추가</button>
      </div>
    </div>
    <div className="table-scroll inventory-table" role="region" tabIndex={0} aria-label="재고 표">
      <table><thead><tr>{['이름', '단위', '보유량', '구매 포장량', '연결된 클래스', '관리'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
        <tbody>{shown.map(item => <StockRow key={item.id} item={item}
          links={data.classes.filter(course => course.rules.some(rule => rule.itemId === item.id)).map(course => course.name).join(', ')}
          save={save} edit={() => edit(item)} remove={() => remove(item)} />)}
        {!shown.length && <tr><td className="empty" colSpan={6}>{query.trim() ? '검색 결과가 없습니다.' : '등록된 재고가 없습니다.'}</td></tr>}</tbody>
      </table>
    </div>
    <div className="inventory-add-row" ref={formArea}>{adding
      ? <StockAdd key={kind} kind={kind} save={save} repeat close={() => setAdding(false)} />
      : <button className="quiet" onClick={openAdd}>+ 목록에 재고 추가</button>}</div>
  </section>
}

function StockRow({ item, links, save, edit, remove }: { item: Item; links: string; save: SaveItem; edit: () => void; remove: () => void }) {
  const [stock, setStock] = useState(item.stock)
  const [pack, setPack] = useState(item.pack)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  useEffect(() => { setStock(item.stock); setPack(item.pack) }, [item.stock, item.pack])
  const changed = stock !== item.stock || pack !== item.pack
  const form = 'stock-' + item.id

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!changed || saving) return
    setSaving(true)
    setError('')
    try { await save({ ...item, stock, pack }); setSaved(true) }
    catch (error) { setError((error as Error).message) }
    finally { setSaving(false) }
  }

  return <tr>
    <th scope="row">{item.name}</th><td>{item.unit}</td>
    <td><input className="inline-qty" form={form} aria-label={item.name + ' 보유량'} inputMode="decimal" value={stock}
      onChange={e => { setStock(e.target.value); setSaved(false) }} readOnly={saving} required /></td>
    <td>{item.kind === 'material' ? <input className="inline-qty" form={form} aria-label={item.name + ' 구매 포장량'} inputMode="decimal"
      value={pack} onChange={e => { setPack(e.target.value); setSaved(false) }} readOnly={saving} required /> : '—'}</td>
    <td className="wrap-cell">{links || '—'}</td>
    <td><form id={form} onSubmit={submit} className="row-actions">
      <button className="quiet" disabled={!changed || saving}>{saved && !changed ? '저장됨' : '저장'}</button>
      <button type="button" className="quiet" onClick={edit}>수정</button>
      <button type="button" className="quiet danger" onClick={remove}>삭제</button>
    </form>{error && <p className="error row-error" role="alert">{error}</p>}</td>
  </tr>
}
