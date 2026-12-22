import { useState } from 'react'
import { displayDate } from './schedule.tsx'
import { type plan, type Session } from './planner.ts'

export function BookingCount({ session, save }: { session: Session; save: (session: Session) => Promise<void> }) {
  const [people, setPeople] = useState(String(session.people))
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return <form className="booking-count" onSubmit={async e => {
    e.preventDefault()
    if (busy || people === String(session.people)) return
    setBusy(true)
    setError('')
    try { await save({ ...session, people: Number(people) }) }
    catch (error) { setError((error as Error).message) }
    finally { setBusy(false) }
  }}>
    <label>예약 인원<input type="number" min={0} max={1_000_000} value={people} required onChange={e => setPeople(e.target.value)} /></label>
    <button disabled={busy || people === String(session.people)}>인원 저장</button>
    {error && <p className="error" role="alert">{error}</p>}
  </form>
}

export function PreparationDetails({ title, session, result }: { title: string; session?: Session; result: ReturnType<typeof plan> }) {
  const rows = [
    ...result.materials.map(row => ({ ...row, type: '재료', buying: row.buy })),
    ...result.tools.map(row => ({ ...row, type: '도구', buying: '—' })),
  ]
  return <>
    <div className="section-head"><h2>{title}</h2>
      {session && <span>{displayDate(session.date)} · {session.start}–{session.end}{session.canceled ? ' · 취소' : ''}</span>}
    </div>
    {rows.length ? <div className="table-scroll" role="region" aria-label="선택 준비 계획" tabIndex={0}>
      <table><thead><tr>{['준비 항목', '필요량', '현재 재고', '부족량', '권장 구매량'].map(label => <th key={label}>{label}</th>)}</tr></thead>
        <tbody>{rows.map(row => <tr key={row.item.id}><th scope="row">{row.item.name} <small>{row.type} · {row.item.unit}</small></th>
          <td>{row.needed}</td><td>{row.stock}</td><td className={row.shortage === '0' ? '' : 'shortage'}>{row.shortage}</td>
          <td>{row.buying}</td></tr>)}</tbody>
      </table>
    </div> : <p className="empty-panel">준비할 재료나 도구가 없습니다.</p>}
  </>
}
