import { useState } from 'react'
import { type Item } from './planner.ts'
import { type Material } from './quick-plan.ts'
import { StockAdd } from './inventory-view.tsx'

export function StockPicker({ material, available, used, select, save }: {
  material: Material; available: Item[]; used: string[]; select: (item?: Item) => void; save: (item: Item) => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [adding, setAdding] = useState(false)
  const [query, setQuery] = useState('')
  const linked = available.find(item => item.id === material.inventoryId)
  const matches = available.filter(item => item.name.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))

  return <div className="stock-picker">
    <div className="header-actions">
      <button type="button" className="quiet stock-pick" aria-expanded={open} onClick={() => setOpen(!open)}>재고에서 찾기</button>
      {linked && <><small>{linked.name}에서 가져옴</small><button className="quiet" onClick={() => select()}>연결 해제</button></>}
    </div>
    {open && <div className="stock-options">
      <div className="header-actions">
        <input aria-label="기존 재고 검색" type="search" autoFocus placeholder="재고 이름 검색" value={query} onChange={e => setQuery(e.target.value)}
          onKeyDown={event => {
            if (event.key === 'Enter') {
              const selectable = matches.filter(item => !used.includes(item.id))
              if (selectable.length === 1) { select(selectable[0]); setOpen(false) }
            }
          }} />
        <button className="quiet" onClick={() => setAdding(!adding)}>+ 새 재고 등록</button>
      </div>
      {adding ? <StockAdd kind="material" seed={{ name: query.trim() || material.name, unit: material.unit, stock: material.stock, pack: material.pack }}
        close={() => setAdding(false)} save={async item => {
          await save(item); select(item); setOpen(false); setAdding(false)
        }} />
        : <ul>{matches.length ? matches.map(item => <li key={item.id}>
          <button className="quiet" disabled={used.includes(item.id)} onClick={() => { select(item); setOpen(false) }}>
            <span>{item.name}</span><small>{item.stock} {item.unit}</small>
          </button>
        </li>) : <li className="muted">검색 결과가 없습니다.</li>}</ul>}
    </div>}
  </div>
}
