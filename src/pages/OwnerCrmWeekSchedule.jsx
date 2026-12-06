import { useMemo } from 'react'
import { CalendarDays, Check, Clock3, House, Phone } from 'lucide-react'
import { addDays, dateFromDay, layoutCrmWeek, localDay, weekStart } from '../utils/ownerCrmCalendar'
import './OwnerCrmWeekSchedule.css'

export const crmScheduleKinds = {
  task: { icon: Clock3, color: 'sand', labelKey: 'ownerCrm.activity.task' },
  call: { icon: Phone, color: 'blue', labelKey: 'ownerCrm.activity.call' },
  viewing: { icon: House, color: 'mint', labelKey: 'ownerCrm.activity.viewing' },
  booking: { icon: CalendarDays, color: 'lilac', labelKey: 'ownerCrm.status.booking' },
}

const examples = [
  ['villa', 'booking', 0, 1],
  ['brochure', 'task', 0, 0, 10, 0],
  ['photos', 'task', 0, 0, 15, 0],
  ['buyerCall', 'call', 1, 1, 11, 0],
  ['apartment', 'viewing', 2, 2, 9, 30],
  ['documents', 'task', 2, 2, 15, 0],
  ['reply', 'task', 3, 3, 9, 0],
  ['offer', 'call', 3, 3, 12, 0],
  ['house', 'viewing', 3, 3, 16, 30],
  ['budget', 'call', 3, 3, 18, 0],
  ['openHouse', 'viewing', 4, 5],
  ['weekend', 'booking', 4, 6],
  ['reserve', 'task', 4, 4, 13, 0],
  ['keys', 'task', 4, 4, 17, 0],
  ['followUp', 'call', 5, 5, 11, 30],
  ['nextWeek', 'task', 6, 6, 16, 0],
]

function exampleSchedule(monday, t) {
  return examples.map(([id, kind, first, last, hour, minute]) => {
    const date = addDays(monday, first)
    if (hour != null) date.setHours(hour, minute, 0, 0)
    return {
      id: `example:${localDay(monday)}:${id}`,
      example: true,
      kind,
      title: t(`ownerCrm.week.example.${id}`),
      start: localDay(date),
      end: localDay(addDays(monday, last)),
      order: hour == null ? 0 : date.getTime(),
      dateTime: hour == null ? undefined : date.toISOString(),
    }
  })
}

export default function OwnerCrmWeekSchedule({
  events, completedExamples, selectedDay, today, onSelectDay, onOpen, language, t,
}) {
  const monday = weekStart(dateFromDay(selectedDay))
  const weeks = [-14, -7, 0, 7, 14].map((offset) => addDays(monday, offset))
  const days = Array.from({ length: 7 }, (_, index) => addDays(monday, index))
  const dayKeys = days.map(localDay)
  const schedule = layoutCrmWeek(events, dayKeys)
  const showExample = !schedule.cards.length && dayKeys.includes(today)
  const { cards, laneCount } = showExample ? layoutCrmWeek(exampleSchedule(monday, t), dayKeys) : schedule
  const formats = useMemo(() => ({
    month: new Intl.DateTimeFormat(language, { month: 'long', year: 'numeric' }),
    monthShort: new Intl.DateTimeFormat(language, { month: 'short' }),
    date: new Intl.DateTimeFormat(language, { weekday: 'long', day: 'numeric', month: 'long' }),
    weekday: new Intl.DateTimeFormat(language, { weekday: 'short' }),
    time: new Intl.DateTimeFormat(language, { hour: 'numeric', minute: '2-digit' }),
  }), [language])

  function selectWeek(start, end) {
    onSelectDay(today >= localDay(start) && today <= localDay(end) ? today : localDay(start))
  }

  return (
    <section className="ocr-week-schedule" aria-label={t(showExample ? 'ownerCrm.week.exampleLabel' : 'ownerCrm.week.heading')}>
      <div className="ocr-schedule-controls">
        <div className="ocr-schedule-heading">
          <h1>{formats.month.format(dateFromDay(selectedDay))}</h1>
          <button type="button" className="ocr-schedule-reset" onClick={() => onSelectDay(today)}>{t('ownerCrm.tabs.today')}</button>
        </div>
        <div className="ocr-schedule-weeks" role="group" aria-label={t('ownerCrm.week.chooseWeek')}>
          {weeks.map((start, index) => {
            const end = addDays(start, 6)
            const selected = index === 2
            return (
              <button key={localDay(start)} type="button" aria-pressed={selected}
                aria-label={formats.date.formatRange(start, end)} onClick={() => selectWeek(start, end)}>
                <span>{formats.monthShort.format(start)}{start.getMonth() !== end.getMonth() && <> / {formats.monthShort.format(end)}</>}</span>
                <strong>{start.getDate()}–{end.getDate()}</strong>
              </button>
            )
          })}
        </div>
      </div>

      <div className="ocr-schedule-scroll">
        <div className="ocr-schedule-grid" style={{ '--ocr-schedule-lanes': Math.max(4, laneCount) }}>
          {days.map((date, index) => {
            const key = localDay(date)
            return (
              <div key={key} className="ocr-schedule-day" style={{ gridRow: index + 1 }}
                data-weekend={date.getDay() === 0 || date.getDay() === 6 ? 'true' : undefined}>
                <button type="button" aria-current={today === key ? 'date' : undefined} aria-pressed={selectedDay === key}
                  aria-label={formats.date.format(date)} onClick={() => onSelectDay(key)}>
                  <strong>{date.getDate()}</strong><span>{formats.weekday.format(date)}</span>
                </button>
              </div>
            )
          })}

          {cards.map(({ event, start, end, lane }) => {
            const { icon, color, labelKey } = crmScheduleKinds[event.kind] ?? crmScheduleKinds.task
            const completed = event.example ? completedExamples.has(event.id) : event.completed
            const Icon = completed ? Check : icon
            const date = event.dateTime ? new Date(event.dateTime) : null
            const timing = date
              ? formats.time.format(date)
              : event.start !== event.end ? `${dateFromDay(event.start).getDate()}–${dateFromDay(event.end).getDate()}` : ''
            const label = [event.title, formats.date.formatRange(dateFromDay(event.start), dateFromDay(event.end)),
              date && timing, completed && t('ownerCrm.week.done')].filter(Boolean).join(' · ')
            return (
              <button type="button" key={event.id} className="ocr-schedule-event" data-color={color}
                data-completed={completed || undefined} aria-haspopup="dialog" aria-label={label}
                style={{ gridColumn: lane + 2, gridRow: `${start + 1} / ${end + 2}` }} onClick={() => onOpen(event)}>
                <strong>{event.title}</strong>
                <span><Icon size={11} aria-hidden="true" />{timing || t(labelKey)}</span>
              </button>
            )
          })}
          {!cards.length && <p className="ocr-schedule-empty">{t('ownerCrm.week.empty')}</p>}
        </div>
      </div>
    </section>
  )
}
