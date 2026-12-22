import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import 'pretendard/dist/web/variable/pretendardvariable.css'
import './style.css'
import { addDays, demo, localDate } from './demo.ts'
import { EditForm, Modal, type Editor } from './editors.tsx'
import { basisNames, empty, plan, validDate, type Course, type Data, type Item, type Session } from './planner.ts'
import { csv, download, load, loadDraft, readBackup, saveDraft, write, type Snapshot, type Workspace } from './storage.ts'

import { applyConsent, checklistCompleted, consentKey, event as track, observeScreen, readConsent, type Consent } from './analytics.ts'
import { calendarRange, displayDate, Schedule, type CalendarView } from './schedule.tsx'

import { calculateDraft, createTemplate, draftFromTemplate, emptyDraft, type Draft, type Template } from './quick-plan.ts'
import { QuickWorkspace } from './quick-workspace.tsx'
import { InventoryView } from './inventory-view.tsx'
import { BookingCount, PreparationDetails } from './session-preparation.tsx'

const nav = { quick: '재료 준비', schedule: '수업 일정', classes: '저장된 클래스', inventory: '재고 관리', data: '설정' }
type Page = keyof typeof nav | 'plan'
const workspaces = { personal: '내 작업', workshop: '공방 예시', bakery: '베이킹 예시' }

function preference(key: string, value?: string) {
  try {
    if (value !== undefined) localStorage.setItem('class-planner-' + key, value)
    else return localStorage.getItem('class-planner-' + key)
  } catch { /* UI preferences are optional. */ }
}

function preparationChecklist(result: ReturnType<typeof plan>, from: string, to: string) {
  return [
    ...result.materials.map(row => ({ ...row, detail: row.buy === '0' ? num(row.needed) + ' ' + row.item.unit + ' 준비' : num(row.buy) + ' ' + row.item.unit + ' 구매' })),
    ...result.tools.map(row => ({ ...row, detail: row.shortage === '0' ? num(row.needed) + '개 준비' : num(row.shortage) + '개 추가 확보' })),
  ].map(row => ({ ...row, key: JSON.stringify([from, to, row.item.id, row.item.kind, row.item.unit, row.needed, row.stock, row.detail]) }))
}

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
  const [consent, setConsent] = useState(readConsent)
  const setupStarted = useRef(preference('personal-setup') === 'started')
  const [page, setPage] = useState<Page>(() => {
    const saved = preference('last-page')
    return saved && (saved === 'plan' || Object.hasOwn(nav, saved)) ? saved as Page : 'quick'
  })
  const [workspace, setWorkspace] = useState<Workspace>(() => {
    try {
      const saved = localStorage.getItem('class-planner-space')
      if (saved === 'bakery' || saved === 'workshop') return saved
    } catch { /* IndexedDB availability is surfaced on load. */ }
    return 'personal'
  })
  const [calendarView, setCalendarView] = useState<CalendarView>(() => preference('calendar-view') === 'month' ? 'month' : 'week')
  const [calendarDate, setCalendarDate] = useState(() => {
    const saved = preference('calendar-date')
    return saved && validDate(saved) ? saved : localDate()
  })
  const [selectedSession, setSelectedSession] = useState(() => preference('selected-session-' + workspace) ?? '')
  const [classPreparation, setClassPreparation] = useState('')
  const [classPeople, setClassPeople] = useState('1')
  const [search, setSearch] = useState(() => preference('inventory-query-' + workspace) ?? '')
  const detailPanel = useRef<HTMLElement>(null)
  const classPanel = useRef<HTMLElement>(null)
  const editPanel = useRef<HTMLDivElement>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [editor, setEditor] = useState<Editor | null>(null)
  const [confirm, setConfirm] = useState<{ text: string; label?: string; action: () => Promise<void> } | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const openingDemo = useRef(false)
  const [from, setFrom] = useState(() => preference('plan-from-' + workspace) || localDate())
  const [to, setTo] = useState(() => preference('plan-to-' + workspace) || addDays(localDate(), 6))
  const [inventoryKind, setInventoryKind] = useState<'material' | 'tool'>(() => preference('inventory-kind-' + workspace) === 'tool' ? 'tool' : 'material')
  const upload = useRef<HTMLInputElement>(null)

  useEffect(() => {
    applyConsent(readConsent())
    function syncConsent(event: StorageEvent) {
      if (event.key !== consentKey && event.key !== null) return
      const choice = readConsent()
      applyConsent(choice)
      setConsent(choice)
    }
    window.addEventListener('storage', syncConsent)
    return () => window.removeEventListener('storage', syncConsent)
  }, [])

  function chooseConsent(choice: Consent) {
    applyConsent(choice, true)
    setConsent(choice)
  }

  useEffect(() => {
    let current = true
    load(workspace).then((saved) => { if (current) setSnapshot(saved) })
      .catch(() => { if (current) setError('브라우저에서 저장소를 열 수 없습니다.') })
    loadDraft(workspace).then(saved => { if (current) setDraft(saved ?? emptyDraft()) })
      .catch(() => { if (current) setError('임시 준비 목록을 불러올 수 없습니다.') })
    return () => { current = false }
  }, [workspace])

  const data = snapshot?.data ?? empty()
  const calculation = useMemo(() => draft && page === 'quick' ? calculateDraft(draft) : null, [draft, page])
  const lookup = new Map(data.classes.map(course => [course.id, course]))
  const rangeValid = validDate(from) && validDate(to) && from <= to
  const result = page === 'plan' && rangeValid ? plan(data, from, to) : null
  const today = localDate()
  const upcomingEnd = addDays(today, 6)
  const [periodStart, periodEnd] = calendarRange(calendarDate, calendarView)
  const dashboard = page === 'schedule' ? plan(data, periodStart, periodEnd) : null
  const visibleSession = page === 'schedule' ? dashboard?.sessions.find(row => row.id === selectedSession) : undefined
  const savedCourse = page === 'classes' ? lookup.get(classPreparation) : undefined
  const trialPeople = /^\d{1,7}$/.test(classPeople) && Number(classPeople) <= 1_000_000 ? Number(classPeople) : null
  const trialSession: Session | undefined = savedCourse && trialPeople !== null
    ? { id: 'trial', classId: savedCourse.id, date: today, start: '10:00', end: '11:00', people: trialPeople, canceled: false } : undefined
  const selectedPlanSession = visibleSession ?? trialSession
  const selectionPlan = selectedPlanSession
    ? plan({ ...data, sessions: [selectedPlanSession] }, selectedPlanSession.date, selectedPlanSession.date) : null

  useEffect(() => { preference('last-page', page) }, [page])
  useEffect(() => { preference('calendar-date', calendarDate) }, [calendarDate])
  useEffect(() => { preference('selected-session-' + workspace, selectedSession) }, [selectedSession, workspace])
  useEffect(() => { preference('inventory-query-' + workspace, search) }, [search, workspace])
  useEffect(() => { preference('inventory-kind-' + workspace, inventoryKind) }, [inventoryKind, workspace])
  useEffect(() => {
    if (editor && (editor.kind === 'session' && page === 'schedule' || editor.kind === 'course' && page === 'classes')) {
      editPanel.current?.scrollIntoView({ block: 'nearest' })
      editPanel.current?.querySelector<HTMLInputElement>('input, select')?.focus({ preventScroll: true })
    }
  }, [editor?.row.id, page])

  useEffect(() => {
    if (rangeValid) {
      preference('plan-from-' + workspace, from)
      preference('plan-to-' + workspace, to)
    }
  }, [from, to, rangeValid, workspace])

  const validPrep = result && result.active.some(row => row.people > 0) &&
    (result.materials.length > 0 || result.tools.length > 0)
  const prepViewKey = workspace !== 'personal' ? null
    : calculation?.ready ? 'quick' : validPrep ? from + ':' + to
      : selectionPlan && selectedPlanSession && (selectionPlan.materials.length || selectionPlan.tools.length)
        ? 'selection:' + selectedPlanSession.id + ':' + selectedPlanSession.classId : null
  const loaded = snapshot !== null
  useEffect(() => {
    if (loaded && consent === 'granted') observeScreen(page, workspace, prepViewKey)
  }, [loaded, consent, page, workspace, prepViewKey])

  function updateDraft(next: Draft) {
    if (workspace === 'personal' && !setupStarted.current && preference('onboarded') !== 'yes' && next.materials.length) {
      setupStarted.current = true
      preference('personal-setup', 'started')
      track('onboarding_start', 'quick', 'personal')
    }
    setDraft(next)
    return saveDraft(workspace, next).then(() => {
      if (workspace === 'personal' && setupStarted.current && calculateDraft(next).ready) completeSetup('quick')
    }).catch(() => setError('준비 목록을 임시 저장할 수 없습니다.'))
  }

  function completeSetup(screen: Page) {
    setupStarted.current = false
    preference('personal-setup', 'completed')
    preference('onboarded', 'yes')
    track('onboarding_complete', screen, 'personal')
  }

  function useTemplate(template: Template) {
    const apply = async () => {
      await updateDraft(draftFromTemplate(template, data.items))
      setPage('quick')
    }
    if (draft?.materials.length || draft?.name || draft?.people) {
      setConfirm({ text: '작성 중인 준비 목록을 이 템플릿으로 바꿀까요?', action: apply })
    } else {
      void apply()
    }
  }

  function openPeriod(start: string, end: string) {
    setFrom(start)
    setTo(end)
    setPage('plan')
  }

  function selectSession(row: Session) {
    if (editor?.kind === 'session') setEditor(null)
    setSelectedSession(row.id)
    requestAnimationFrame(() => {
      detailPanel.current?.focus({ preventScroll: true })
      detailPanel.current?.scrollIntoView({ block: 'nearest' })
    })
  }

  async function persist(next: Data, space = workspace, published?: Snapshot, draftToSave?: Draft) {
    if (pending.current || (!snapshot && !published)) throw new Error('저장이 진행 중입니다. 잠시 후 다시 시도하세요.')
    pending.current = true
    setBusy(true)
    setError('')
    try {
      const saved = await write(space, published ?? snapshot!, next, draftToSave)
      if (space === workspace) setSnapshot(saved)
      return saved
    } finally { pending.current = false; setBusy(false) }
  }

  function switchSpace(space: Workspace) {
    if (space === workspace || pending.current) return
    setSnapshot(null)
    setDraft(null)
    setError('')
    setNotice('')
    setEditor(null)
    setWorkspace(space)
    setSelectedSession(preference('selected-session-' + space) ?? '')
    setClassPreparation('')
    setSearch(preference('inventory-query-' + space) ?? '')
    setInventoryKind(preference('inventory-kind-' + space) === 'tool' ? 'tool' : 'material')
    setFrom(preference('plan-from-' + space) || today)
    setTo(preference('plan-to-' + space) || upcomingEnd)
    try { localStorage.setItem('class-planner-space', space) } catch { /* Selection is optional. */ }
  }

  async function save(edit: Editor) {
    if (edit.kind === 'item') {
      const row = { ...edit.row, name: edit.row.name.trim() }
      const before = data.items.find(item => item.id === row.id)
      await persist({ ...data, items: upsert(data.items, row) })
      if (!before) track('inventory_create', page, workspace)
      else if (before.name !== row.name || before.kind !== row.kind || before.unit !== row.unit ||
        before.stock !== row.stock || before.pack !== row.pack) track('inventory_update', page, workspace)
    }
    if (edit.kind === 'course') {
      const existed = data.classes.some(course => course.id === edit.row.id)
      await persist({ ...data, classes: upsert(data.classes, { ...edit.row, name: edit.row.name.trim() }) })
      if (!existed) track(edit.duplicate ? 'class_duplicate' : 'class_create', page, workspace)
    }
    if (edit.kind === 'session') {
      const row = edit.row
      const before = data.sessions.find(session => session.id === row.id)
      await persist({ ...data, sessions: upsert(data.sessions, row) })
      if (!before) track('session_create', page, workspace)
      else if (before.classId !== row.classId || before.date !== row.date || before.start !== row.start ||
        before.end !== row.end || before.people !== row.people || before.canceled !== row.canceled) {
        track('session_update', page, workspace)
      }
      if (workspace === 'personal' && setupStarted.current && row.people > 0 && !row.canceled && lookup.get(row.classId)?.rules.length) {
        completeSetup(page)
      }
    }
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

  function addSession(date = today, classId?: string) {
    if (!data.classes.length && !classId) { setPage('classes'); addClass(); return }
    setPage('schedule')
    setCalendarDate(date)
    setEditor({ kind: 'session', row: {
      id: crypto.randomUUID(), classId: classId ?? data.classes[0].id, date,
      start: '10:00', end: '11:00', people: 1, canceled: false,
    } })
  }

  function duplicate(course: Course) {
    setEditor({ kind: 'course', duplicate: true, row: { ...course, id: crypto.randomUUID(), name: course.name.slice(0, 117) + ' 복사' } })
  }

  function quickStock(item: Item) {
    setEditor({ kind: 'item', row: item, stockOnly: true })
  }

  function editSession(row: Session) {
    setEditor({ kind: 'session', row })
  }

  async function openDemo(kind: 'workshop' | 'bakery') {
    if (openingDemo.current || pending.current) return
    openingDemo.current = true
    setError('')
    try {
      const saved = await load(kind)
      if (saved.revision === 0) await persist(demo(kind, localDate()), kind, saved)
      const entering = workspace !== kind
      if (entering) switchSpace(kind)
      const next = saved.data.sessions.filter(row => !row.canceled).map(row => row.date).sort()
      const start = next.length && !next.some(date => date >= today && date <= upcomingEnd)
        ? next.find(date => date >= today) ?? next[0] : today
      setFrom(start)
      setTo(addDays(start, 6))
      setCalendarDate(start)
      setPage('plan')
      if (entering) track('demo_open', 'plan', kind)
    } catch (err) { setError(String(err instanceof Error ? err.message : err)) }
    finally { openingDemo.current = false }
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
    if (workspace === 'personal') track('csv_export', page, workspace)
  }

  async function importFile(file?: File) {
    if (!file) return
    setError('')
    try {
      const next = readBackup(await file.text(), workspace)
      setConfirm({ text: '현재 공간의 데이터를 백업 파일로 교체할까요?', action: async () => {
        await persist(next)
        track('backup_restore', page, workspace)
        setNotice('백업을 복원했습니다.')
      } })
    } catch (err) { setError('복원할 수 없습니다. ' + (err instanceof Error ? err.message : '파일을 확인하세요.')) }
  }

  const checklist = result ? preparationChecklist(result, from, to) : []
  const checkedCount = checklist.filter(row => data.checked.includes(row.key)).length
  const dashboardChecklist = dashboard ? preparationChecklist(dashboard, periodStart, periodEnd) : []
  const dashboardChecked = dashboardChecklist.filter(row => data.checked.includes(row.key)).length
  const inlineEditor = !!editor && ((page === 'classes' && editor.kind === 'course') || (page === 'schedule' && editor.kind === 'session'))
  function editorForm(inline = false) {
    if (!editor) return null
    return <EditForm key={editor.row.id} editor={editor} data={data} save={async edit => {
      await save(edit)
      if (edit.kind === 'session') { setSelectedSession(edit.row.id); setCalendarDate(edit.row.date) }
    }} close={() => setEditor(null)} inline={inline} onDraft={inline ? setEditor : undefined} saveAndSchedule={editor.kind === 'course' && editor.duplicate ? async edit => {
      await save(edit)
      addSession(today, edit.row.id)
    } : undefined} remove={editor.kind === 'session' && data.sessions.some(row => row.id === editor.row.id) ? () => {
      setEditor(null)
      remove('sessions', editor.row.id, editor.row.date + ' ' + editor.row.start + ' 수업')
    } : undefined} />
  }

  return <div className="shell">
    <a className="skip-link" href="#content">본문으로 이동</a>
    <aside className="sidebar">
      <button className="brand" onClick={() => setPage('quick')}>클래스 플래너</button>
      <div className="space-picker"><label htmlFor="space">작업 공간</label><select id="space" aria-label="작업 공간" value={workspace} disabled={busy || !snapshot}
        onChange={event => {
          const space = event.target.value as Workspace
          if (space === 'personal') { switchSpace(space); setCalendarDate(today); setPage('quick') }
          else void openDemo(space)
        }}><option value="personal">내 작업</option>{workspace !== 'personal' && <option value={workspace}>{workspaces[workspace]}</option>}</select></div>
      <nav aria-label="주 메뉴">{(Object.keys(nav) as (keyof typeof nav)[]).map(key =>
        <button key={key} className={page === key || (page === 'plan' && key === 'schedule') ? 'selected' : ''} aria-current={page === key || (page === 'plan' && key === 'schedule') ? 'page' : undefined}
          onClick={() => { setPage(key); setError(''); setNotice('') }}>{nav[key]}</button>)}</nav>
      <div className="side-footer"><span>공개 데모</span><span>이 브라우저에 저장</span></div>
    </aside>
    <main id="content" tabIndex={-1}>
      <header className="page-header">
        <div><h1>{page === 'plan' ? '기간별 준비 계획' : nav[page]}</h1><span className={'context' + (workspace === 'personal' ? '' : ' sample')}>{workspace === 'personal' ? '내 작업 공간' : workspaces[workspace] + ' · 가상 데이터'}</span><span className="mobile-demo">공개 데모</span></div>
        <div className="header-actions">
          {page === 'plan' && <><button onClick={() => setPage('schedule')}>수업 일정으로</button><button disabled={!snapshot || !result} onClick={exportCsv}>CSV 내보내기</button></>}
          {page === 'schedule' && <button className="primary" disabled={!snapshot || busy} onClick={() => addSession(calendarDate)}>+ 일정 추가</button>}
          {page === 'classes' && <button className="primary" disabled={!snapshot || busy} onClick={addClass}>+ 클래스 추가</button>}
        </div>
      </header>
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="notice" role="status">{notice}</p>}
      {consent === null && <section className="analytics-consent" aria-labelledby="analytics-consent-title">
        <div><h2 id="analytics-consent-title">선택적 이용 분석</h2><p>동의하면 Google Analytics로 방문과 기능 이용을 측정합니다. 입력한 업무 데이터는 보내지 않습니다.</p></div>
        <div className="header-actions"><button onClick={() => chooseConsent('denied')}>거부</button><button onClick={() => chooseConsent('granted')}>분석에 동의</button></div>
      </section>}
      {!snapshot ? (!error && <p>불러오는 중…</p>) : <>
        {page === 'quick' && (draft && calculation ? <QuickWorkspace key={workspace}
          draft={draft} calculation={calculation} items={data.items} templateCount={data.templates?.length ?? 0}
          change={next => { void updateDraft(next) }} templates={() => setPage('classes')}
          save={async () => { await persist({ ...data, templates: [...(data.templates ?? []), createTemplate(draft)] }) }}
          saveStock={item => save({ kind: 'item', row: item })}
          exported={() => { if (workspace === 'personal') track('csv_export', 'quick', workspace) }} />
          : !error && <p>준비 목록을 불러오는 중…</p>)}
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
            <section>
              <div className="section-head"><h2>통합 구매 목록</h2><span>기간 전체 재료 · {result.materials.length}개 항목</span></div>
              <Table headers={['재료', '단위', '전체 필요량', '보유 재고', '부족량', '실제 구매량']} emptyText="이 기간에 준비할 재료가 없습니다.">
                {result.materials.map(row => <tr key={row.item.id}><th scope="row"><button className="quiet text-action" onClick={() => quickStock(row.item)} aria-label={row.item.name + ' 보유량 수정'} title="보유량 수정">{row.item.name}</button></th><td>{row.item.unit}</td>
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
              <div className="section-head"><h2>수업별 재료 준비량</h2><button className="quiet" onClick={() => { setCalendarDate(from); setPage('schedule') }}>일정 관리</button></div>
              <p className="muted section-note">수업별 필요량입니다. 재고 차감과 포장 수량은 통합 구매 목록에서 확인하세요.</p>
              {result.sessions.length ? <div className="session-prep">
                {result.sessions.map(row => <SessionMaterials key={row.id} data={data} session={row} course={lookup.get(row.classId)} />)}
              </div> : <p className="empty-panel">이 기간에 등록된 수업이 없습니다.</p>}
            </section>
            <section>
              <div className="section-head"><h2>준비 완료 체크리스트</h2><span>{checkedCount} / {checklist.length} 완료</span></div>
              {checklist.length ? <ul className="checklist">{checklist.map(row => <li key={row.key}>
                <label className="check"><input type="checkbox" checked={data.checked.includes(row.key)} disabled={busy} onChange={e => {
                  const checked = e.target.checked ? [...data.checked, row.key] : data.checked.filter(key => key !== row.key)
                  void persist({ ...data, checked }).then(() => {
                    if (checkedCount < checklist.length && checklist.every(item => checked.includes(item.key))) {
                      checklistCompleted(JSON.stringify(checklist.map(item => item.key).sort()), workspace)
                    }
                  }).catch(err => setError(err.message))
                }} /><strong>{row.item.name}</strong><span>{row.detail}</span></label>
              </li>)}</ul> : <p className="muted">재료나 도구가 필요한 수업을 등록하면 목록이 만들어집니다.</p>}
            </section>
          </>}
        </>}
        {page === 'classes' && <section>
          {inlineEditor && <div ref={editPanel} className="editor-location">{editorForm(true)}</div>}
          {savedCourse && <section ref={classPanel} tabIndex={-1} className="selection-panel">
            <div className="header-actions"><label>참여 인원 <input type="number" min={0} max={1_000_000} value={classPeople}
              onChange={e => setClassPeople(e.target.value)} /></label>
              <button onClick={() => addSession(today, savedCourse.id)}>일정 추가</button>
              <button className="quiet" onClick={() => setClassPreparation('')}>닫기</button></div>
            {selectionPlan ? <PreparationDetails title={savedCourse.name + ' 준비 계획'} result={selectionPlan} />
              : <p className="error" role="alert">참여 인원은 0~1,000,000 사이의 정수로 입력하세요.</p>}
          </section>}
          <div className="section-head"><h2>재료 준비 템플릿</h2></div>
          <Table headers={['템플릿', '참여 인원', '재료 수', '관리']} emptyText="재료 준비 화면에서 저장한 템플릿이 여기에 표시됩니다.">
            {(data.templates ?? []).map(template => <tr key={template.id}>
              <th scope="row">{template.name}</th><td>{num(template.people)}명</td><td>{template.materials.length}종</td>
              <td><div className="row-actions"><button onClick={() => useTemplate(template)} disabled={!draft || busy}>불러오기</button>
                <button className="quiet danger" onClick={() => setConfirm({
                  text: template.name + ' 템플릿을 삭제할까요?',
                  action: async () => { await persist({ ...data, templates: data.templates?.filter(row => row.id !== template.id) }) },
                })}>삭제</button></div></td>
            </tr>)}
          </Table>
          <div className="section-head registered-classes"><h2>일정에 사용하는 클래스</h2></div>
          <div className="workflow"><span>{data.items.length ? '클래스를 설정한 뒤 일정에 등록하세요.' : '수업에 사용할 재료와 도구를 먼저 등록하세요.'}</span>
            <button onClick={() => setPage(data.items.length ? 'schedule' : 'inventory')}>{data.items.length ? '수업 일정으로' : '재고 관리로'}</button></div>
          <Table headers={['클래스', '재료 및 도구', '정리 시간', '관리']} emptyText="등록된 클래스가 없습니다.">
            {data.classes.map(row => <tr key={row.id}><th scope="row">{row.name}</th><td className="wrap-cell">{row.rules.length ? row.rules.map((rule, index) => {
              const item = data.items.find(candidate => candidate.id === rule.itemId)
              return <span className="rule-line" key={index}>{item?.name} <small>{item?.kind === 'tool' ? '도구' : '재료'} · {basisNames[rule.basis]} {rule.amount}{rule.unit}{rule.basis === 'group' || rule.basis === 'batch' ? ' / ' + rule.size + '명' : ''}{rule.buffer !== '0' ? ' · 여유 ' + rule.buffer + '%' : ''}</small></span>
            }) : '—'}</td><td>{row.cleanup}분</td><td><RowActions edit={() => setEditor({ kind: 'course', row })} remove={() => remove('classes', row.id, row.name)} /><div className="row-actions"><button className="quiet" onClick={() => duplicate(row)}>복제</button>
              <button className="quiet" onClick={() => addSession(today, row.id)}>일정 추가</button>
              <button className="quiet" onClick={() => {
                setClassPeople('1'); setClassPreparation(row.id)
                requestAnimationFrame(() => {
                  classPanel.current?.focus({ preventScroll: true })
                  classPanel.current?.scrollIntoView({ block: 'nearest' })
                })
              }}>준비 계획</button></div></td></tr>)}
          </Table>
        </section>}
        {page === 'schedule' && dashboard && <>
          <dl className="period-ledger" aria-label="조회 기간 운영 현황">
            <div><dt>예정 수업</dt><dd>{num(dashboard.active.length)}회 <small>오늘 {dashboard.active.filter(row => row.date === today).length}회</small></dd></div>
            <div><dt>예약 인원</dt><dd>{num(dashboard.people)}명</dd></div>
            <div><dt>부족 재료</dt><dd>{dashboard.materials.filter(row => row.shortage !== '0').length}종</dd></div>
            <div><dt>부족 도구</dt><dd>{dashboard.tools.filter(row => row.shortage !== '0').length}종</dd></div>
            <div><dt>준비 체크리스트</dt><dd>{dashboardChecked} / {dashboardChecklist.length}</dd></div>
          </dl>
          {inlineEditor && <div ref={editPanel} className="editor-location">{editorForm(true)}</div>}
          <div className={'schedule-layout' + (visibleSession ? ' has-selection' : '')}>
            <Schedule sessions={data.sessions} courses={lookup} date={calendarDate} view={calendarView}
              onDate={setCalendarDate} onView={view => { setCalendarView(view); preference('calendar-view', view) }}
              add={addSession} select={selectSession} selected={visibleSession?.id} openPlan={openPeriod} />
            {visibleSession && selectionPlan && <section ref={detailPanel} tabIndex={-1} className="selection-panel schedule-panel">
              <div className="section-head"><span>선택한 수업</span><div className="header-actions">
                <button className="quiet" onClick={() => editSession(visibleSession)}>일정 수정</button>
                <button className="quiet" onClick={() => setSelectedSession('')}>닫기</button>
              </div></div>
              <PreparationDetails title={(lookup.get(visibleSession.classId)?.name ?? '수업') + ' 준비 계획'}
                session={visibleSession} result={selectionPlan} />
              <BookingCount key={visibleSession.id + ':' + visibleSession.people} session={visibleSession} save={row => save({ kind: 'session', row })} />
            </section>}
          </div>
          <details className="operations-detail">
            <summary>조회 기간 부족 재료 및 도구</summary>
            <ul className="short-list">{[...dashboard.materials, ...dashboard.tools].filter(row => row.shortage !== '0').map(row =>
              <li key={row.item.id}><span>{row.item.name}</span><strong className="shortage">{num(row.shortage)} {row.item.unit} 부족</strong></li>)}</ul>
            {dashboard.materials.every(row => row.shortage === '0') && dashboard.tools.every(row => row.shortage === '0') &&
              <p className="muted">조회 기간에 부족한 재료나 도구가 없습니다.</p>}
            <button onClick={() => openPeriod(periodStart, periodEnd)}>구매 목록 및 체크리스트</button>
          </details>
        </>}
        <div hidden={page !== 'inventory'}><InventoryView key={workspace} data={data} kind={inventoryKind} onKind={setInventoryKind}
          query={search} onQuery={setSearch} save={row => save({ kind: 'item', row })}
          edit={row => setEditor({ kind: 'item', row })} remove={row => remove('items', row.id, row.name)} /></div>
        {page === 'data' && <>
          <section className="data-section"><h2>브라우저 저장</h2><p>데이터는 현재 브라우저에 저장되며 다른 기기와 동기화되지 않습니다. 브라우저 데이터를 지우기 전에 JSON 백업을 내려받으세요.</p></section>
          <section className="data-section"><h2>개인정보 및 이용 분석</h2>
            <p>업무 데이터는 이 브라우저의 IndexedDB에 저장됩니다. 선택적으로 동의하면 Google Analytics가 방문, 화면 전환, 기능 이용과 유입 범주를 측정하며 재방문을 구분하는 쿠키를 사용할 수 있습니다. 클래스명, 수량, 일정, 연락처와 백업 내용은 분석에 보내지 않습니다.</p>
            <p>현재 분석 선택은 {consent === 'granted' ? '동의' : consent === 'denied' ? '거부' : '미선택'}입니다. 설정에서 언제든 바꿀 수 있습니다.</p>
            {consent === 'granted'
              ? <button onClick={() => chooseConsent('denied')}>분석 동의 철회</button>
              : <button onClick={() => chooseConsent('granted')}>이용 분석 허용</button>}
          </section>
          <section className="data-section"><h2>백업 및 복원</h2><p>현재 공간의 재고, 클래스, 일정, 체크리스트와 저장한 템플릿을 JSON 파일로 백업합니다. 작성 중인 임시 목록은 이 브라우저에 따로 저장됩니다.</p>
            <div className="header-actions"><button onClick={() => {
              download('class-planner-' + workspace + '-' + localDate() + '.json',
                JSON.stringify({ version: 1, workspace, data }, null, 2), 'application/json')
              track('backup_export', page, workspace)
            }}>JSON 백업</button>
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
          {workspace === 'personal' && <section className="data-section"><h2>내 작업 초기화</h2><p>내 작업의 재고, 클래스, 일정, 체크리스트, 템플릿과 임시 준비 목록을 지웁니다.</p>
            <button className="danger" disabled={busy} onClick={() => setConfirm({
              text: '내 작업의 모든 데이터를 삭제할까요? 복원하려면 별도의 JSON 백업이 필요합니다.',
              label: '내 작업 데이터 삭제',
              action: async () => {
                const cleared = emptyDraft()
                await persist(empty(), workspace, undefined, cleared)
                setDraft(cleared)
                setNotice('내 작업을 초기화했습니다.')
              },
            })}>내 작업 초기화</button>
          </section>}
        </>}
      </>}
    </main>
    {editor?.kind === 'item' && editorForm()}
    {confirm && <Modal title="변경 확인" close={() => { if (!busy) setConfirm(null) }}>
      <div className="dialog-body"><p>{confirm.text}</p></div>
      <div className="dialog-foot"><button disabled={busy} onClick={() => setConfirm(null)}>닫기</button>
        <button className="primary" disabled={busy} onClick={async () => {
          try { await confirm.action() }
          catch (err) { setError(err instanceof Error ? err.message : '작업을 완료하지 못했습니다.') }
          finally { setConfirm(null) }
        }}>{confirm.label ?? '확인'}</button></div>
    </Modal>}
  </div>
}

function SessionMaterials({ data, session, course }: { data: Data; session: Session; course?: Course }) {
  const [expanded, setExpanded] = useState(false)
  const materials = expanded ? plan({ ...data, sessions: [session] }, session.date, session.date).materials : []
  return <details onToggle={event => setExpanded(event.currentTarget.open)}>
    <summary><strong>{course?.name}</strong><span>{displayDate(session.date)} · {session.start} · {num(session.people)}명{session.canceled ? ' · 취소' : ''}</span></summary>
    {expanded && <Table headers={['재료', '수업 필요량']} emptyText="이 수업에 준비할 재료가 없습니다.">
      {materials.map(row => <tr key={row.item.id}><th scope="row">{row.item.name}</th><td>{num(row.needed)} {row.item.unit}</td></tr>)}
    </Table>}
  </details>
}

createRoot(document.getElementById('root')!).render(<App />)
