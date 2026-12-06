import { useState } from 'react'
import { ArrowUpRight, BarChart3, ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { addDays, dateFromDay, localDay, weekStart } from '../utils/ownerCrmCalendar'
import { countCrmTimelineCountries, filterCrmPropertyTimeline } from '../utils/ownerCrmPropertyTimeline'
import { countryCodeForStoredCountry, flagEmojiFromAlpha2 } from '../utils/countryFlagFromStored'
import './OwnerCrmPropertyTimeline.css'

const countryRows = (events) => countCrmTimelineCountries(events, countryCodeForStoredCountry)

function CountryFlags({ countries, language }) {
  if (!countries.length) return null
  const region = new Intl.DisplayNames(language, { type: 'region' })
  const visible = countries.slice(0, 5)
  return (
    <span className="ocr-timeline-flags" aria-label={countries.map(([code]) => region.of(code)).join(', ')} role="img">
      {visible.map(([code]) => <span aria-hidden="true" key={code} title={region.of(code)}>{flagEmojiFromAlpha2(code)}</span>)}
      {countries.length > visible.length && <span aria-hidden="true">+{countries.length - visible.length}</span>}
    </span>
  )
}

export function OwnerCrmPropertyTimeline({ groups, language, today, t, Thumb, filters, describe, onOpen, empty }) {
  const [selectedDay, setSelectedDay] = useState(null)
  const [week, setWeek] = useState(null)
  const [expandedKey, setExpandedKey] = useState(null)
  const firstDay = week || weekStart(dateFromDay(today))
  const days = Array.from({ length: 7 }, (_, index) => addDays(firstDay, index))
  const activeDays = new Set(groups.flatMap((group) => group.events.map((event) => event.day)))
  const shown = selectedDay ? filterCrmPropertyTimeline(groups, (event) => event.day === selectedDay) : groups
  const weekday = new Intl.DateTimeFormat(language, { weekday: 'short' })
  const fullDay = new Intl.DateTimeFormat(language, { dateStyle: 'full' })
  const shortDate = new Intl.DateTimeFormat(language, { day: 'numeric', month: 'short' })
  const month = new Intl.DateTimeFormat(language, { month: 'long', year: 'numeric' })

  function moveWeek(direction) {
    setWeek(addDays(firstDay, direction * 7))
    if (selectedDay) setSelectedDay(localDay(addDays(dateFromDay(selectedDay), direction * 7)))
    setExpandedKey(null)
  }

  return (
    <div className="ocr-deal-timeline">
      <div className="ocr-timeline-calendar">
        <div className="ocr-timeline-month">
          <strong>{month.format(days[3])}</strong>
          <div className="ocr-timeline-week-nav">
            <button type="button" className="ocr-icon-button" aria-label={t('ownerCrm.actions.prevWeek')} onClick={() => moveWeek(-1)}>
              <ChevronLeft size={18} aria-hidden="true" />
            </button>
            <button type="button" className="ocr-icon-button" aria-label={t('ownerCrm.actions.nextWeek')} onClick={() => moveWeek(1)}>
              <ChevronRight size={18} aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="ocr-timeline-days" role="group" aria-label={t('ownerCrm.timeline.days')}>
          {days.map((date) => {
            const day = localDay(date)
            return (
              <button type="button" key={day} aria-label={fullDay.format(date)}
                aria-pressed={day === selectedDay} aria-current={day === today ? 'date' : undefined}
                onClick={() => { setWeek(firstDay); setSelectedDay(day === selectedDay ? null : day); setExpandedKey(null) }}>
                <span>{weekday.format(date)}</span>
                <strong>{date.getDate()}</strong>
                {activeDays.has(day) && <i aria-hidden="true" />}
              </button>
            )
          })}
        </div>
        <div className="ocr-timeline-options">
          <button type="button" className="ocr-timeline-all-dates" aria-pressed={!selectedDay}
            onClick={() => { setSelectedDay(null); setWeek(null); setExpandedKey(null) }}>
            {t('ownerCrm.timeline.allDates')}
          </button>
          {filters}
        </div>
      </div>
      {shown.length ? (
        <ol className="ocr-timeline-list">
          {shown.map((group) => {
            const expanded = group.key === expandedKey
            const date = group.events[0].day
            return (
              <li key={group.key} data-expanded={expanded}>
                <button type="button" className="ocr-timeline-card" aria-expanded={expanded}
                  aria-haspopup={expanded ? 'dialog' : undefined}
                  onClick={() => expanded ? onOpen(group.key) : setExpandedKey(group.key)}>
                  <span className="ocr-timeline-card-head">
                    <Thumb property={group.property} />
                    <span className="ocr-timeline-card-copy">
                      <strong>{group.title}</strong>
                      {group.property?.location && <span>{group.property.location}</span>}
                    </span>
                    {date && <time dateTime={date}>{shortDate.format(dateFromDay(date))}</time>}
                  </span>
                  {expanded && (
                    <span className="ocr-timeline-preview">
                      {group.events.slice(0, 3).map((event) => {
                        const { title, subtitle, stage } = describe(event)
                        return (
                          <span key={event.id} className="ocr-timeline-preview-card">
                            <span className="ocr-timeline-preview-heading">
                              <strong>{title}</strong>{stage && <span>{stage}</span>}
                            </span>
                            {subtitle && <span>{subtitle}</span>}
                          </span>
                        )
                      })}
                    </span>
                  )}
                  <span className="ocr-timeline-card-foot">
                    <span className="ocr-timeline-card-count">{t('ownerCrm.timeline.eventCount', { quantity: group.events.length })}</span>
                    <CountryFlags countries={countryRows(group.events)} language={language} />
                    <span className="ocr-timeline-card-action">
                      {expanded ? <>{t('ownerCrm.timeline.openHistory')}<ArrowUpRight size={15} aria-hidden="true" /></>
                        : <ChevronDown size={17} aria-hidden="true" />}
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
        </ol>
      ) : empty(selectedDay)}
    </div>
  )
}

function HorizontalBars({ rows }) {
  const max = Math.max(...rows.map((row) => row.value))
  return (
    <ul className="ocr-timeline-bars">
      {rows.map(({ key, label, value, flag }) => (
        <li key={key}>
          <span>{flag && <span aria-hidden="true">{flag} </span>}{label}</span>
          <strong>{value}</strong>
          <span className="ocr-timeline-bar-track" aria-hidden="true">
            <span style={{ width: `${value / max * 100}%` }} />
          </span>
        </li>
      ))}
    </ul>
  )
}

export function OwnerCrmPropertyHistory({ group, language, t, Thumb, describe, stamp, onEvent }) {
  const types = new Map()
  const region = new Intl.DisplayNames(language, { type: 'region' })
  const history = group.events.map((event) => {
    const detail = describe(event)
    const current = types.get(detail.category)
    types.set(detail.category, (current || 0) + 1)
    return { event, ...detail }
  })
  const counts = (entries) => entries.map(([label, value]) => ({ key: label, label, value })).sort((a, b) => b.value - a.value)
  const buyersByCountry = countryRows(group.events)
  const countries = buyersByCountry.map(([code, value]) => ({
    key: code, label: region.of(code), flag: flagEmojiFromAlpha2(code), value,
  }))
  return (
    <div className="ocr-timeline-history">
      <div className="ocr-timeline-history-property">
        <Thumb property={group.property} />
        <div>
          {group.property?.location && <strong>{group.property.location}</strong>}
          <span>{t('ownerCrm.timeline.allTime')} · {t('ownerCrm.timeline.eventCount', { quantity: history.length })}</span>
        </div>
        <CountryFlags countries={buyersByCountry} language={language} />
      </div>
      <section className="ocr-timeline-chart">
        <h3><BarChart3 size={16} aria-hidden="true" />{t('ownerCrm.timeline.eventChart')}</h3>
        <HorizontalBars rows={counts([...types])} />
      </section>
      {countries.length > 0 && (
        <section className="ocr-timeline-chart ocr-timeline-chart--countries">
          <h3>{t('ownerCrm.timeline.countryChart')}</h3>
          <HorizontalBars rows={countries} />
        </section>
      )}
      <section className="ocr-timeline-history-log">
        <h3>{t('ownerCrm.timeline.history')}</h3>
        <ol>
          {history.map(({ event, title, subtitle, stage, context }) => {
            const copy = (
              <>
                <span className="ocr-timeline-event-title">
                  <strong>{title}</strong>
                  {event.day && <time dateTime={event.date}>{stamp(event.date)}</time>}
                </span>
                {subtitle && <span>{subtitle}</span>}
                {(context || stage) && <span className="ocr-timeline-event-context">{[context, stage].filter(Boolean).join(' · ')}</span>}
              </>
            )
            return (
              <li key={event.id}>
                {event.kind === 'note' ? <div className="ocr-timeline-event">{copy}</div> :
                  <button type="button" className="ocr-timeline-event" onClick={() => onEvent(event)}>
                    <span>{copy}</span><ChevronRight size={16} aria-hidden="true" />
                  </button>}
              </li>
            )
          })}
        </ol>
      </section>
    </div>
  )
}
