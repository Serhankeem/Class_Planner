import { addDays, localDate } from './demo.ts'
import { type Course, type Session } from './planner.ts'

export type CalendarView = 'week' | 'month'
const weekdays = ['월', '화', '수', '목', '금', '토', '일']
const dayOfWeek = (date: string) => (new Date(date + 'T12:00:00').getDay() + 6) % 7

export function displayDate(date: string) {
  return new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', weekday: 'short' })
    .format(new Date(date + 'T12:00:00'))
}

export function calendarRange(date: string, view: CalendarView) {
  if (view === 'week') {
    const first = addDays(date, -dayOfWeek(date))
    return [first, addDays(first, 6)] as const
  }
  const first = date.slice(0, 7) + '-01'
  const next = new Date(first + 'T12:00:00')
  next.setMonth(next.getMonth() + 1)
  return [first, addDays(localDate(next), -1)] as const
}

export function Schedule({ sessions, courses, date, view, onDate, onView, add, select, selected, openPlan }: {
  sessions: Session[]; courses: Map<string, Course>; date: string; view: CalendarView
  onDate: (date: string) => void; onView: (view: CalendarView) => void
  add: (date: string) => void; select: (session: Session) => void; selected?: string; openPlan: (from: string, to: string) => void
}) {
  const today = localDate()
  const week = view === 'week'
  const monthStart = date.slice(0, 7) + '-01'
  const [year, month] = date.split('-').map(Number)
  const [first, last] = calendarRange(date, view)
  const days = week ? 7 : Math.ceil((dayOfWeek(first) + Number(last.slice(-2))) / 7) * 7
  const gridStart = week ? first : addDays(first, -dayOfWeek(first))
  const dates = Array.from({ length: days }, (_, index) => addDays(gridStart, index))
  const grouped = new Map<string, Session[]>()
  for (const session of sessions) {
    if (session.date < first || session.date > last) continue
    const day = grouped.get(session.date) ?? []
    day.push(session)
    grouped.set(session.date, day)
  }
  for (const day of grouped.values()) day.sort((a, b) => a.start.localeCompare(b.start))

  function move(direction: number) {
    if (week) onDate(addDays(date, direction * 7))
    else {
      const next = new Date(monthStart + 'T12:00:00')
      next.setMonth(next.getMonth() + direction)
      onDate(localDate(next))
    }
  }

  function sessionButton(session: Session) {
    return <button key={session.id} className={'calendar-session' + (session.canceled ? ' canceled' : '')} aria-pressed={selected === session.id} onClick={() => select(session)}>
      <span>{session.start}–{session.end} · {session.people}명{session.canceled ? ' · 취소' : ''}</span>
      <strong>{courses.get(session.classId)?.name}</strong>
    </button>
  }

  return <section>
    <div className="calendar-tools">
      <h2 aria-live="polite">{week ? displayDate(first) + ' – ' + displayDate(last) : year + '년 ' + month + '월'}</h2>
      <div className="header-actions">
        <button aria-label="이전 기간" onClick={() => move(-1)}>‹</button>
        <button onClick={() => onDate(today)}>오늘</button>
        <button aria-label="다음 기간" onClick={() => move(1)}>›</button>
        <button onClick={() => openPlan(first, last)}>이 기간의 준비 계획</button>
        <div className="segmented" aria-label="일정 보기">
          <button aria-pressed={week} onClick={() => onView('week')}>주간</button>
          <button aria-pressed={!week} onClick={() => onView('month')}>월간</button>
        </div>
      </div>
    </div>
    <div className={'calendar ' + (week ? 'week' : '')} aria-label="수업 캘린더">
      {weekdays.map(label => <div key={label} className="weekday">{label}</div>)}
      {dates.map(day => <div className={'calendar-day' + (day === today ? ' today' : '')} key={day}>
        {day >= first && day <= last && <>
          <button className="day-add quiet" aria-label={displayDate(day) + ' 수업 추가'} aria-current={day === today ? 'date' : undefined}
            onClick={() => add(day)}>{Number(day.slice(-2))}<span aria-hidden="true">+</span></button>
          {grouped.get(day)?.map(sessionButton)}
        </>}
      </div>)}
    </div>
    <div className="mobile-schedule" aria-label="수업 일정 목록">
      {!grouped.size && <p className="empty-panel">이 기간에 등록된 수업이 없습니다.</p>}
      {dates.filter(day => grouped.has(day)).map(day => <section key={day}>
        <div className="section-head"><h3>{displayDate(day)}{day === today ? ' · 오늘' : ''}</h3>
          <button className="quiet" aria-label={displayDate(day) + ' 수업 추가'} onClick={() => add(day)}>+ 추가</button></div>
        {grouped.get(day)?.map(sessionButton)}
      </section>)}
    </div>
  </section>
}
