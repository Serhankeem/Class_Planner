import { useEffect, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import 'pretendard/dist/web/variable/pretendardvariable.css'
import './style.css'
import { addDays, demo, localDate } from './demo.ts'
import { EditForm, Modal, type Editor } from './editors.tsx'
import { basisNames, empty, plan, validDate, type Data } from './planner.ts'
import { csv, download, load, readBackup, write, type Snapshot, type Workspace } from './storage.ts'

const nav = { plan: '준비 계획', classes: '클래스 관리', schedule: '수업 일정', inventory: '재고 관리', data: '데이터 관리' }
type Page = keyof typeof nav
const workspaces = { personal: '내 작업', workshop: '공방 예시', bakery: '베이킹 예시' }

function num(value: string | number) {
  const [whole, fraction] = String(value).split('.')
  return whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (fraction ? '.' + fraction : '')
}

function Table({ headers, children, emptyText }: { headers: string[]; children: ReactNode[]; emptyText: string }) {
  return <div className="table-scroll" tabIndex={0} role="region" aria-label={headers[0] + ' 표'}>
    <table><thead><tr>{headers.map((label, index) => <th key={index} scope="col">{label}</th>)}</tr></thead>
      <tbody>{children.length ? children : <tr><td className="empty" colSpan={headers.length}>{emptyText}</td></tr>}</tbody>
    </table>
  </div>
}

function RowActions({ edit, remove }: { edit: () => void; remove: () => void }) {
  return <div className="row-actions"><button className="quiet" onClick={edit}>수정</button><button className="quiet danger" onClick={remove}>삭제</button></div>
}

function upsert<T extends { id: string }>(rows: T[], edited: T) {
  return rows.some(row => row.id === edited.id) ? rows.map(row => row.id === edited.id ? edited : row) : [...rows, edited]
}

function App() {
  const [page, setPage] = useState<Page>('plan')
  const [workspace, setWorkspace] = useState<Workspace>(() => {
    try {
      const saved = localStorage.getItem('class-planner-space')
      if (saved === 'bakery' || saved === 'workshop') return saved
    } catch { /* IndexedDB availability is surfaced on load. */ }
    return 'personal'
  })
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [editor, setEditor] = useState<Editor | null>(null)
  const [confirm, setConfirm] = useState<{ text: string; action: () => Promise<void> } | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const [from, setFrom] = useState(localDate)
  const [to, setTo] = useState(() => addDays(localDate(), 6))
  const [inventoryKind, setInventoryKind] = useState<'material' | 'tool'>('material')
  const upload = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let current = true
    load(workspace).then((saved) => { if (current) setSnapshot(saved) })
      .catch(() => { if (current) setError('브라우저에서 저장소를 열 수 없습니다.') })
    return () => { current = false }
  }, [workspace])

  const data = snapshot?.data ?? empty()
  const lookup = new Map(data.classes.map(course => [course.id, course]))
  const rangeValid = validDate(from) && validDate(to) && from <= to
  const result = rangeValid ? plan(data, from, to) : null

  async function persist(next: Data, space = workspace, published?: Snapshot) {
    if (pending.current || (!snapshot && !published)) throw new Error('저장이 진행 중입니다. 잠시 후 다시 시도하세요.')
    pending.current = true
    setBusy(true)
    setError('')
    try {
      const saved = await write(space, published ?? snapshot!, next)
      if (space === workspace) setSnapshot(saved)
      return saved
    } finally { pending.current = false; setBusy(false) }
  }

  function switchSpace(space: Workspace) {
    if (space === workspace || pending.current) return
    setSnapshot(null)
    setError('')
    setNotice('')
    setEditor(null)
    setWorkspace(space)
    try { localStorage.setItem('class-planner-space', space) } catch { /* Selection is optional. */ }
  }

  async function save(edit: Editor) {
    if (edit.kind === 'item') await persist({ ...data, items: upsert(data.items, { ...edit.row, name: edit.row.name.trim() }) })
    if (edit.kind === 'course') await persist({ ...data, classes: upsert(data.classes, { ...edit.row, name: edit.row.name.trim() }) })
    if (edit.kind === 'session') await persist({ ...data, sessions: upsert(data.sessions, edit.row) })
    setNotice('저장했습니다.')
  }

  function remove(field: 'items' | 'classes' | 'sessions', id: string, label: string) {
    setConfirm({ text: label + ' 항목을 삭제할까요?', action: async () => {
      await persist({ ...data, [field]: data[field].filter(row => row.id !== id) })
      setNotice('삭제했습니다.')
    } })
  }

  function addClass() {
    setEditor({ kind: 'course', row: { id: crypto.randomUUID(), name: '', cleanup: 0, rules: [] } })
  }

  function addSession() {
    if (!data.classes.length) { setPage('classes'); addClass(); return }
    setEditor({ kind: 'session', row: {
      id: crypto.randomUUID(), classId: data.classes[0].id, date: validDate(from) ? from : localDate(),
      start: '10:00', end: '11:00', people: 1, canceled: false,
    } })
  }

  function addItem() {
    setEditor({ kind: 'item', row: {
      id: crypto.randomUUID(), name: '', kind: inventoryKind, unit: inventoryKind === 'tool' ? '개' : 'g', stock: '0', pack: '1',
    } })
  }

  async function openDemo(kind: 'workshop' | 'bakery') {
    setError('')
    try {
      const saved = await load(kind)
      if (saved.revision === 0) await persist(demo(kind, localDate()), kind, saved)
      switchSpace(kind)
      setFrom(localDate())
      setTo(addDays(localDate(), 6))
      setPage('plan')
    } catch (err) { setError(String(err instanceof Error ? err.message : err)) }
  }

  function exportCsv() {
    if (!result) return
    const rows = [
      ['기간', from, to], ['수업', '날짜', '시작', '종료', '클래스', '예약 인원', '상태'],
      ...result.sessions.map(session => ['수업', session.date, session.start, session.end,
        lookup.get(session.classId)?.name ?? '', String(session.people), session.canceled ? '취소' : '예정']),
      [], ['유형', '이름', '단위', '필요량', '재고', '부족량', '구매량', '포장 수'],
      ...result.materials.map(row => ['재료', row.item.name, row.item.unit, row.needed, row.stock, row.shortage, row.buy, row.packs]),
      ...result.tools.map(row => ['도구', row.item.name, row.item.unit, row.needed, row.stock, row.shortage]),
    ]
    download('class-planner-' + workspace + '-' + from + '.csv', csv(rows), 'text/csv;charset=utf-8')
  }

  async function importFile(file?: File) {
    if (!file) return
    setError('')
    try {
      const next = readBackup(await file.text(), workspace)
      setConfirm({ text: '현재 공간의 데이터를 백업 파일로 교체할까요?', action: async () => {
        await persist(next)
        setNotice('백업을 복원했습니다.')
      } })
    } catch (err) { setError('복원할 수 없습니다. ' + (err instanceof Error ? err.message : '파일을 확인하세요.')) }
  }

  const shortageCount = result?.materials.filter(row => row.shortage !== '0').length ?? 0
  const toolCount = result?.tools.filter(row => row.shortage !== '0').length ?? 0
  const checklist = result ? [
    ...result.materials.map(row => ({ ...row, detail: row.buy === '0' ? num(row.needed) + ' ' + row.item.unit + ' 준비' : num(row.buy) + ' ' + row.item.unit + ' 구매' })),
    ...result.tools.map(row => ({ ...row, detail: row.shortage === '0' ? num(row.needed) + '개 준비' : num(row.shortage) + '개 추가 확보' })),
  ].map(row => ({ ...row, key: JSON.stringify([from, to, row.item.id, row.item.kind, row.item.unit, row.needed, row.stock, row.detail]) })) : []
  const checkedCount = checklist.filter(row => data.checked.includes(row.key)).length

  return <div className="shell">
    <aside className="sidebar">
      <button className="brand" onClick={() => setPage('plan')}>클래스 플래너</button>
      <div className="space-picker"><label htmlFor="space">작업 공간</label><select id="space" value={workspace} disabled={busy || !snapshot}
        onChange={event => {
          const space = event.target.value as Workspace
          if (space === 'personal') switchSpace(space)
          else void openDemo(space)
        }}><option value="personal">내 작업</option>{workspace !== 'personal' && <option value={workspace}>{workspaces[workspace]}</option>}</select></div>
      <nav aria-label="주 메뉴">{(Object.keys(nav) as Page[]).map(key =>
        <button key={key} className={page === key ? 'selected' : ''} aria-current={page === key ? 'page' : undefined}
          onClick={() => { setPage(key); setError(''); setNotice('') }}>{nav[key]}</button>)}</nav>
      <div className="side-footer"><span>공개 데모</span><span>이 브라우저에 저장</span></div>
    </aside>
    <main>
      <header className="page-header">
        <div><h1>{nav[page]}</h1><span className={'context' + (workspace === 'personal' ? '' : ' sample')}>{workspace === 'personal' ? '내 작업 공간' : workspaces[workspace] + ' · 가상 데이터'}</span><span className="mobile-demo">공개 데모</span></div>
        <div className="header-actions">
          {page === 'plan' && <><button disabled={!snapshot || !result} onClick={exportCsv}>CSV 내보내기</button><button className="primary" disabled={!snapshot || busy} onClick={addSession}>+ 일정 추가</button></>}
          {page === 'schedule' && <button className="primary" disabled={!snapshot || busy} onClick={addSession}>+ 일정 추가</button>}
          {page === 'classes' && <button className="primary" disabled={!snapshot || busy} onClick={addClass}>+ 클래스 추가</button>}
          {page === 'inventory' && <button className="primary" disabled={!snapshot || busy} onClick={addItem}>+ 재고 추가</button>}
        </div>
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <span className="sr-only" role="status">{notice}</span>}
      {!snapshot ? (!error && <p>불러오는 중…</p>) : <>
        {page === 'plan' && <>
          <div className="toolbar">
            <div className="date-fields">
              <label>시작일<input type="date" value={from} onChange={e => setFrom(e.target.value)} /></label>
              <span aria-hidden="true">–</span>
              <label>종료일<input type="date" value={to} onChange={e => setTo(e.target.value)} /></label>
            </div>
            <button onClick={() => { setFrom(localDate()); setTo(addDays(localDate(), 6)) }}>오늘부터 7일</button>
          </div>
          {!result ? <p className="error" role="alert">시작일과 종료일을 확인하세요.</p> : <>
            <dl className="metrics">
              <div><dt>예정 수업</dt><dd>{num(result.active.length)}<small> 회</small></dd></div>
              <div><dt>예약 인원</dt><dd>{num(result.people)}<small> 명</small></dd></div>
              <div><dt>구매 필요 재료</dt><dd>{num(shortageCount)}<small> 종</small></dd></div>
              <div><dt>부족한 도구</dt><dd>{num(toolCount)}<small> 종</small></dd></div>
            </dl>
            {!data.sessions.length && workspace === 'personal' && <div className="onboard"><span>첫 수업을 등록하거나 예시 데이터로 준비 계획을 확인하세요.</span><button onClick={() => setPage('data')}>예시 데이터 보기</button></div>}
            <section>
              <div className="section-head"><h2>재료 준비 및 구매</h2><span>{result.materials.length}개 항목</span></div>
              <Table headers={['재료', '단위', '전체 필요량', '보유 재고', '부족량', '실제 구매량']} emptyText="이 기간에 준비할 재료가 없습니다.">
                {result.materials.map(row => <tr key={row.item.id}><th scope="row">{row.item.name}</th><td>{row.item.unit}</td>
                  <td>{num(row.needed)}</td><td>{num(row.stock)}</td><td className={row.shortage !== '0' ? 'shortage' : ''}>{num(row.shortage)}</td>
                  <td className="purchase">{row.buy === '0' ? '—' : <>{num(row.buy)} <small>({num(row.packs)}포장)</small></>}</td></tr>)}
              </Table>
            </section>
            <section>
              <div className="section-head"><h2>공용 도구</h2><span>최대 동시 사용량 · 정리 시간 포함</span></div>
              <Table headers={['도구', '필요 수량', '보유 수량', '부족 수량']} emptyText="이 기간에 사용할 공용 도구가 없습니다.">
                {result.tools.map(row => <tr key={row.item.id}><th scope="row">{row.item.name}</th><td>{num(row.needed)}개</td>
                  <td>{num(row.stock)}개</td><td className={row.shortage !== '0' ? 'shortage' : ''}>{num(row.shortage)}개</td></tr>)}
              </Table>
            </section>
            <section>
              <div className="section-head"><h2>수업 현황</h2><button className="quiet" onClick={() => setPage('schedule')}>일정 관리</button></div>
              <Table headers={['클래스', '날짜', '시간', '예약 인원', '상태']} emptyText="이 기간에 등록된 수업이 없습니다.">
                {result.sessions.map(row => <tr key={row.id}><th scope="row">{lookup.get(row.classId)?.name}</th><td>{row.date}</td>
                  <td>{row.start}–{row.end}</td><td>{num(row.people)}명</td><td>{row.canceled ? '취소' : '예정'}</td></tr>)}
              </Table>
            </section>
            <section>
              <div className="section-head"><h2>준비 완료 체크리스트</h2><span>{checkedCount} / {checklist.length} 완료</span></div>
              {checklist.length ? <ul className="checklist">{checklist.map(row => <li key={row.key}>
                <label className="check"><input type="checkbox" checked={data.checked.includes(row.key)} disabled={busy} onChange={e => {
                  const checked = e.target.checked ? [...data.checked, row.key] : data.checked.filter(key => key !== row.key)
                  void persist({ ...data, checked }).catch(err => setError(err.message))
                }} /><strong>{row.item.name}</strong><span>{row.detail}</span></label>
              </li>)}</ul> : <p className="muted">재료나 도구가 필요한 수업을 등록하면 목록이 만들어집니다.</p>}
            </section>
          </>}
        </>}
        {page === 'classes' && <section>
          <Table headers={['클래스', '재료 및 도구', '정리 시간', '관리']} emptyText="등록된 클래스가 없습니다.">
            {data.classes.map(row => <tr key={row.id}><th scope="row">{row.name}</th><td className="wrap-cell">{row.rules.length ? row.rules.map(rule => {
              const item = data.items.find(candidate => candidate.id === rule.itemId)
              return item?.name + ' · ' + basisNames[rule.basis] + ' ' + rule.amount + rule.unit
            }).join(' / ') : '—'}</td><td>{row.cleanup}분</td><td><RowActions edit={() => setEditor({ kind: 'course', row })} remove={() => remove('classes', row.id, row.name)} /></td></tr>)}
          </Table>
        </section>}
        {page === 'schedule' && <section>
          <Table headers={['클래스', '날짜', '시간', '예약 인원', '상태', '관리']} emptyText="등록된 일정이 없습니다.">
            {[...data.sessions].sort((a, b) => (a.date + a.start).localeCompare(b.date + b.start)).map(row => <tr key={row.id}>
              <th scope="row">{lookup.get(row.classId)?.name}</th><td>{row.date}</td><td>{row.start}–{row.end}</td><td>{num(row.people)}명</td>
              <td>{row.canceled ? '취소' : '예정'}</td><td><RowActions edit={() => setEditor({ kind: 'session', row })} remove={() => remove('sessions', row.id, row.date + ' ' + row.start + ' 수업')} /></td></tr>)}
          </Table>
        </section>}
        {page === 'inventory' && <section>
          <div className="segmented" aria-label="재고 유형"><button aria-pressed={inventoryKind === 'material'} onClick={() => setInventoryKind('material')}>재료</button>
            <button aria-pressed={inventoryKind === 'tool'} onClick={() => setInventoryKind('tool')}>도구</button></div>
          <Table headers={['이름', '보유량', '구매 포장량', '연결된 클래스', '관리']} emptyText="등록된 재고가 없습니다.">
            {data.items.filter(row => row.kind === inventoryKind).map(row => <tr key={row.id}>
              <th scope="row">{row.name}</th><td>{num(row.stock)} {row.unit}</td><td>{row.kind === 'material' ? num(row.pack) + ' ' + row.unit : '—'}</td>
              <td>{data.classes.filter(course => course.rules.some(rule => rule.itemId === row.id)).map(course => course.name).join(', ') || '—'}</td>
              <td><RowActions edit={() => setEditor({ kind: 'item', row })} remove={() => remove('items', row.id, row.name)} /></td></tr>)}
          </Table>
        </section>}
        {page === 'data' && <>
          <section className="data-section"><h2>백업 및 복원</h2><p>현재 공간의 재고, 클래스, 일정, 체크리스트를 JSON 파일로 저장합니다.</p>
            <div className="header-actions"><button onClick={() => download('class-planner-' + workspace + '-' + localDate() + '.json',
              JSON.stringify({ version: 1, workspace, data }, null, 2), 'application/json')}>JSON 백업</button>
              <button disabled={busy} onClick={() => upload.current?.click()}>JSON 복원</button></div>
            <input ref={upload} type="file" accept=".json,application/json" aria-label="JSON 백업 파일" hidden onChange={e => {
              const file = e.target.files?.[0]
              e.target.value = ''
              void importFile(file)
            }} />
          </section>
          <section className="data-section"><h2>예시 데이터</h2><p>가상 예시는 내 작업과 별도의 공간에서 열립니다.</p>
            <div className="header-actions"><button disabled={busy} onClick={() => void openDemo('workshop')}>공방 예시 열기</button>
              <button disabled={busy} onClick={() => void openDemo('bakery')}>베이킹 예시 열기</button></div>
          </section>
        </>}
      </>}
    </main>
    {editor && <EditForm editor={editor} data={data} save={save} close={() => setEditor(null)} />}
    {confirm && <Modal title="변경 확인" close={() => { if (!busy) setConfirm(null) }}>
      <div className="dialog-body"><p>{confirm.text}</p></div>
      <div className="dialog-foot"><button disabled={busy} onClick={() => setConfirm(null)}>닫기</button>
        <button className="primary" disabled={busy} onClick={async () => {
          try { await confirm.action() }
          catch (err) { setError(err instanceof Error ? err.message : '작업을 완료하지 못했습니다.') }
          finally { setConfirm(null) }
        }}>확인</button></div>
    </Modal>}
  </div>
}

createRoot(document.getElementById('root')!).render(<App />)
