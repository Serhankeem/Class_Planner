import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { bases, basisNames, compatible, units, type Course, type Data, type Item, type Rule, type Session, type Unit } from './planner.ts'

export type Editor = { kind: 'item'; row: Item; stockOnly?: boolean } | { kind: 'course'; row: Course; duplicate?: boolean } | { kind: 'session'; row: Session }

export function Modal({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    dialog.current?.showModal()
    return () => dialog.current?.close()
  }, [])
  return <dialog ref={dialog} aria-labelledby="dialog-title" onCancel={(event) => { event.preventDefault(); close() }}>
    <div className="dialog-head"><h2 id="dialog-title">{title}</h2><button type="button" className="quiet" aria-label="닫기" onClick={close}>×</button></div>
    {children}
  </dialog>
}

const decimalPattern = '[0-9]{1,12}([.][0-9]{1,6})?'

export function EditForm({ editor, data, save, close, remove, inline, saveAndSchedule, onDraft }: {
  editor: Editor; data: Data; save: (editor: Editor) => Promise<void>; close: () => void; remove?: () => void; inline?: boolean; saveAndSchedule?: (editor: Editor) => Promise<void>; onDraft?: (editor: Editor) => void
}) {
  const [draft, setDraft] = useState(editor)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const kind = draft.kind
  const name = kind === 'item' ? '재고' : kind === 'course' ? '클래스' : '일정'
  const stockOnly = draft.kind === 'item' && draft.stockOnly
  const existing = data.items.some(x => x.id === draft.row.id) || data.classes.some(x => x.id === draft.row.id) ||
    data.sessions.some(x => x.id === draft.row.id)

  function update(next: Editor) {
    setDraft(next)
    onDraft?.(next)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setBusy(true)
    setError('')
    try {
      if (saveAndSchedule && (event.nativeEvent as SubmitEvent).submitter?.getAttribute('value') === 'schedule') {
        await saveAndSchedule(draft)
      } else { await save(draft); close() }
    }
    catch (err) { setError(err instanceof Error ? err.message : '저장하지 못했습니다.') }
    finally { setBusy(false) }
  }

  const title = stockOnly ? '보유량 수정' : name + (existing ? ' 수정' : ' 추가')
  const form = <form aria-label={title} onSubmit={submit}>
      <div className="dialog-body">
        {kind === 'item' && (stockOnly ? <div className="fields">
          <label className="full">{draft.row.name} · 보유량 ({draft.row.unit})
            <input autoFocus required inputMode="decimal" pattern={decimalPattern} value={draft.row.stock}
              onChange={e => update({ ...draft, row: { ...draft.row, stock: e.target.value } })} />
          </label>
        </div> : <ItemFields item={draft.row} existing={existing} change={(row) => update({ kind, row })} />)}
        {kind === 'course' && <CourseFields course={draft.row} items={data.items} change={(row) => update({ ...draft, row })} />}
        {kind === 'session' && <SessionFields session={draft.row} courses={data.classes} change={(row) => update({ kind, row })} />}
        {error && <p className="error" role="alert">{error}</p>}
      </div>
      <div className="dialog-foot">{remove && <button type="button" className="danger dialog-delete" disabled={busy} onClick={remove}>일정 삭제</button>}<button type="button" disabled={busy} onClick={close}>닫기</button><button className="primary" disabled={busy}>저장</button>
        {saveAndSchedule && <button type="submit" value="schedule" disabled={busy}>저장 후 일정 추가</button>}</div>
    </form>
  if (inline) return <section className="inline-editor" aria-label={title}>
    <div className="dialog-head"><h2>{title}</h2></div>{form}
  </section>
  return <Modal title={title} close={() => { if (!busy) close() }}>{form}</Modal>
}

function ItemFields({ item, existing, change }: { item: Item; existing: boolean; change: (item: Item) => void }) {
  return <div className="fields">
    <label className="full">이름<input required maxLength={120} value={item.name} onChange={e => change({ ...item, name: e.target.value })} /></label>
    <label>유형<select aria-label="유형" value={item.kind} onChange={e => change({ ...item, kind: e.target.value as Item['kind'], unit: e.target.value === 'tool' ? '개' : item.unit })}>
      <option value="material">재료</option><option value="tool" disabled={existing && item.unit !== '개'}>도구</option>
    </select></label>
    <label>단위<select aria-label="단위" disabled={existing || item.kind === 'tool'} value={item.unit} onChange={e => change({ ...item, unit: e.target.value as Unit })}>
      {units.map(unit => <option key={unit}>{unit}</option>)}
    </select></label>
    {existing && <small className="full">등록된 재고의 단위는 변경할 수 없습니다.</small>}
    <label>보유량<input required inputMode="decimal" pattern={item.kind === 'tool' ? '[0-9]{1,12}' : decimalPattern} value={item.stock} onChange={e => change({ ...item, stock: e.target.value })} /></label>
    {item.kind === 'material' && <label>구매 포장량<input required inputMode="decimal" pattern={decimalPattern} value={item.pack} onChange={e => change({ ...item, pack: e.target.value })} /></label>}
  </div>
}

function CourseFields({ course, items, change }: { course: Course; items: Item[]; change: (course: Course) => void }) {
  function setRule(index: number, rule: Rule) {
    change({ ...course, rules: course.rules.map((existing, i) => i === index ? rule : existing) })
  }
  return <>
    <div className="fields">
      <label>클래스 이름<input required maxLength={120} value={course.name} onChange={e => change({ ...course, name: e.target.value })} /></label>
      <label>도구 정리 시간 (분)<input type="number" required min={0} max={1440} value={Number.isNaN(course.cleanup) ? '' : course.cleanup} onChange={e => change({ ...course, cleanup: e.target.valueAsNumber })} /></label>
    </div>
    <div className="rule-heading"><h3>재료 및 도구</h3><button type="button" disabled={!items.length} onClick={() => change({
      ...course, rules: [...course.rules, { itemId: items[0].id, unit: items[0].unit, amount: '1', basis: 'person', size: 1, buffer: '0' }],
    })}>+ 소요량 추가</button></div>
    {!items.length && <p className="muted">재고 관리에서 재료나 도구를 먼저 등록하세요.</p>}
    {course.rules.map((rule, index) => {
      const item = items.find(row => row.id === rule.itemId)
      return <div className="rule fields" key={index}>
        <label>재고 항목<select aria-label="재고 항목" value={rule.itemId} onChange={e => {
          const selected = items.find(row => row.id === e.target.value)!
          setRule(index, { ...rule, itemId: selected.id, unit: selected.unit, buffer: selected.kind === 'tool' ? '0' : rule.buffer })
        }}>{items.map(row => <option value={row.id} key={row.id}>{row.name} · {row.kind === 'tool' ? '도구' : row.unit}</option>)}</select></label>
        <label>계산 기준<select aria-label="계산 기준" value={rule.basis} onChange={e => setRule(index, { ...rule, basis: e.target.value as Rule['basis'], size: rule.size || 1 })}>
          {bases.map(basis => <option key={basis} value={basis}>{basisNames[basis]}</option>)}
        </select></label>
        <label>소요량<input value={rule.amount} required inputMode="decimal" pattern={item?.kind === 'tool' ? '[0-9]{1,12}' : decimalPattern} onChange={e => setRule(index, { ...rule, amount: e.target.value })} /></label>
        <label>소요량 단위<select aria-label="소요량 단위" value={rule.unit} onChange={e => setRule(index, { ...rule, unit: e.target.value as Unit })}>
          {units.filter(unit => item && compatible(unit, item.unit)).map(unit => <option key={unit}>{unit}</option>)}
        </select></label>
        {(rule.basis === 'group' || rule.basis === 'batch') && <label>{rule.basis === 'group' ? '조당 인원' : '배치당 인원'}
          <input type="number" min={1} max={1000000} required value={Number.isNaN(rule.size) ? '' : rule.size} onChange={e => setRule(index, { ...rule, size: e.target.valueAsNumber })} /></label>}
        {item?.kind === 'material' && <label>여유분 (%)<input required inputMode="decimal" pattern={decimalPattern} value={rule.buffer} onChange={e => setRule(index, { ...rule, buffer: e.target.value })} /></label>}
        <button className="danger rule-remove" type="button" onClick={() => change({ ...course, rules: course.rules.filter((_, i) => i !== index) })}>소요량 삭제</button>
      </div>
    })}
  </>
}

function SessionFields({ session, courses, change }: { session: Session; courses: Course[]; change: (session: Session) => void }) {
  return <div className="fields">
    <label className="full">클래스<select aria-label="클래스" required value={session.classId} onChange={e => change({ ...session, classId: e.target.value })}>
      <option value="">선택하세요</option>{courses.map(course => <option key={course.id} value={course.id}>{course.name}</option>)}
    </select></label>
    <label>수업 날짜<input type="date" required value={session.date} onChange={e => change({ ...session, date: e.target.value })} /></label>
    <label>예약 인원<input type="number" required min={0} max={1000000} value={Number.isNaN(session.people) ? '' : session.people} onChange={e => change({ ...session, people: e.target.valueAsNumber })} /></label>
    <label>시작 시간<input type="time" required value={session.start} onChange={e => change({ ...session, start: e.target.value })} /></label>
    <label>종료 시간<input type="time" required value={session.end} onChange={e => change({ ...session, end: e.target.value })} /></label>
    <label className="check full"><input type="checkbox" checked={session.canceled} onChange={e => change({ ...session, canceled: e.target.checked })} /> 취소된 수업</label>
  </div>
}
