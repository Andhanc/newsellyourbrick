import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { localDay } from '../utils/ownerCrmCalendar'
import { sellerDriveMonth, upcomingSellerDrives } from '../utils/sellerDriveCalendar'
import './SellerDriveCalendar.css'

export default function SellerDriveCalendar({ ctx, bookings, status, onOpen }) {
  const { t, lang, date, now, Photo, properties } = ctx
  const { month = new Date(now), selection = '', range = 'month' } = ctx.driveView || {}
  const setSelection = (key) => ctx.setDriveView({ month, range, selection: key })
  const today = localDay(new Date(now))
  const listings = new Map(properties.map((p) => [p.key, p]))
  const { days, rows, offset } = sellerDriveMonth(bookings, month)
  const selected = days.find((d) => d.key === selection)
  const items = selected ? selected.stays
    : range === 'all' ? bookings
    : range === 'next' ? upcomingSellerDrives(bookings, today)
    : rows
  const move = (step) => {
    ctx.setDriveView({
      month: step === 0 ? new Date(now) : new Date(month.getFullYear(), month.getMonth() + step, 1, 12),
      selection: step === 0 ? today : '',
    })
  }
  const filters = {
    month: t('sellerStudio.driveMonth'),
    next: t('sellerStudio.upcoming'),
    all: t('ownerCrm.stage.all'),
  }
  const monthLabel = month.toLocaleDateString(lang, { month: 'long', year: 'numeric' })
  return (
    <>
      <section className="sd-calendar" aria-label={t('sellerStudio.drives')}>
        <div className="sd-heading">
          <h1>{t('sellerStudio.drives')}</h1>
          <button type="button" className="sy-pill" onClick={() => move(0)}>
            {t('ownerCrm.tabs.today')}
          </button>
        </div>
        <div className="sd-month">
          <button aria-label={t('testDriveCal_prevMonth')} onClick={() => move(-1)}>
            <ChevronLeft size={22} />
          </button>
          <h2 aria-live="polite">{monthLabel}</h2>
          <button aria-label={t('testDriveCal_nextMonth')} onClick={() => move(1)}>
            <ChevronRight size={22} />
          </button>
        </div>
        <div className="sd-weekdays" aria-hidden="true">
          {Array.from({ length: 7 }, (_, i) => (
            <span key={i}>{new Date(2024, 0, 1 + i).toLocaleDateString(lang, { weekday: 'short' })}</span>
          ))}
        </div>
        <div className="sd-grid">
          {days.map(({ key, date: day, stays, arrivals, joinsLeft, joinsRight }, i) => {
            const photos = arrivals.map((b) => listings.get(b.propertyKey)).filter(Boolean)
            const fullDate = day.toLocaleDateString(lang, { dateStyle: 'full' })
            return (
              <button
                type="button"
                key={key}
                className="sd-day"
                style={i === 0 ? { gridColumnStart: offset + 1 } : undefined}
                data-booked={stays.length > 0}
                data-left={joinsLeft}
                data-right={joinsRight}
                aria-label={[fullDate, ...stays.map((b) => b.title)].join(', ')}
                aria-pressed={key === selection}
                aria-current={key === today ? 'date' : undefined}
                aria-haspopup={stays.length === 1 ? 'dialog' : undefined}
                onClick={() => {
                  if (stays.length === 1) onOpen(stays[0].id)
                  else setSelection(selection === key ? '' : key)
                }}
              >
                <span className="sd-date">
                  {photos.length > 0 && (
                    <span className="sd-arrivals" aria-hidden="true">
                      {photos.slice(0, 2).map((p, index) => <Photo key={index} p={p} />)}
                    </span>
                  )}
                  <span className="sd-number">{day.getDate()}</span>
                  {photos.length > 2 && <span className="sd-more">+{photos.length - 2}</span>}
                </span>
              </button>
            )
          })}
        </div>
      </section>
      {selected ? (
        <div className="sd-selection">
          <h2>{selected.date.toLocaleDateString(lang, { day: 'numeric', month: 'long' })}</h2>
          <span className="sy-picker-count">{items.length}</span>
          <button className="sy-round" aria-label={t('ownerCrm.actions.close')} onClick={() => setSelection('')}>
            <X size={18} />
          </button>
        </div>
      ) : (
        <div className="sy-tabs sd-tabs">
          {Object.entries(filters).map(([id, title]) => (
            <button type="button" key={id} aria-pressed={range === id} onClick={() => ctx.setDriveView({ month, range: id })}>
              {title}
            </button>
          ))}
        </div>
      )}
      <div className="sd-list" aria-live="polite">
        {items.map((b) => {
          const listing = listings.get(b.propertyKey)
          return (
            <button key={b.key || b.id} className="sd-booking" aria-haspopup="dialog" onClick={() => onOpen(b.id)}>
              {listing && <Photo p={listing} />}
              <span className="sd-details">
                <small>{date(b.date, false)} – {date(b.endDate, false)}</small>
                <strong>{b.title}</strong>
                <small>
                  {status(b)}
                  {b.buyerId && ' · #' + b.buyerId}
                  {b.buyerCountry && ' · ' + b.buyerCountry}
                </small>
              </span>
              <ChevronRight size={17} aria-hidden="true" />
            </button>
          )
        })}
        {!items.length && <p className="sd-empty">{t('sellerStudio.driveEmpty')}</p>}
      </div>
    </>
  )
}
