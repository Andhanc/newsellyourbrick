import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useAuth } from '@clerk/clerk-react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import {
  ArrowLeft, ArrowUpRight, BriefcaseBusiness, Building2, CalendarDays,
  Check, ChevronRight, CircleCheck, Clock3, ContactRound, Copy, Globe2,
  Link2, ListTodo, Phone, Plus, Search, SlidersHorizontal, X,
} from 'lucide-react'
import { requestSellerCrm } from '../services/sellerCrmApi'
import { applyPropertyImageFallback, getPropertyCardImage } from '../utils/propertyImage'
import { scrollOwnerCabinetToTop } from '../utils/ownerTestNav'
import { dateFromDay, localDay } from '../utils/ownerCrmCalendar'
import { buildCrmDealView, crmSaleChannels } from '../utils/ownerCrmDeals'
import { buildCrmPropertyTimeline, crmTimelineBuyerReference, filterCrmPropertyTimeline } from '../utils/ownerCrmPropertyTimeline'
import { countryCodeForStoredCountry, flagEmojiFromAlpha2 } from '../utils/countryFlagFromStored'
import { OwnerCrmPropertyHistory, OwnerCrmPropertyTimeline } from './OwnerCrmPropertyTimeline'
import OwnerCrmWeekSchedule, { crmScheduleKinds } from './OwnerCrmWeekSchedule'
import './OwnerCrmPage.css'

const tabs = [
  { key: 'today', icon: ListTodo },
  { key: 'deals', icon: BriefcaseBusiness },
  { key: 'contacts', icon: ContactRound },
  { key: 'properties', icon: Building2 },
]
const stages = ['new', 'working', 'viewing', 'negotiation', 'reserved', 'won', 'lost']
const activityIcons = { task: CircleCheck, call: Phone, viewing: CalendarDays }
const currencies = ['EUR', 'USD', 'GBP', 'PLN', 'SEK']
const scheduledBookingStatuses = new Set(['pending', 'paid', 'approved', 'completed'])
const knownIntakeStatuses = new Set([
  'pending', 'paid', 'approved', 'processing', 'confirmed', 'completed', 'cancelled', 'rejected', 'declined',
  'leading_bid', 'bid_placed', 'pending_deposit', 'reserve_paid', 'reserve_held', 'expired', 'forfeited',
])

function toLocalInput(date) {
  const hhmm = date.toTimeString().slice(0, 5)
  return `${localDay(date)}T${hhmm}`
}

function formatPrice(property, language) {
  if (property.price == null) return ''
  const code = property.currency?.toUpperCase()
  const currency = /^[A-Z]{3}$/.test(code || '') ? code : 'EUR'
  return new Intl.NumberFormat(language, { style: 'currency', currency, minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(property.price)
}

function searchMatch(value, ...parts) {
  const needle = value.trim().toLowerCase()
  return parts.some((part) => String(part ?? '').toLowerCase().includes(needle))
}

function Button({ icon: Icon, children, variant = 'secondary', ...props }) {
  return (
    <button type="button" className={`ocr-button ocr-button--${variant}`} {...props}>
      {Icon && <Icon size={18} aria-hidden="true" />}
      {children}
    </button>
  )
}

function Surface({ title, count, action, children }) {
  return (
    <section className="ocr-surface">
      <div className="ocr-section-head">
        <h2>{title}{count != null && <span className="ocr-count">{count}</span>}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}

function Empty({ icon: Icon = CircleCheck, title, description, action }) {
  return (
    <div className="ocr-empty">
      <span className="ocr-empty-icon"><Icon size={23} aria-hidden="true" /></span>
      <div><strong>{title}</strong>{description && <p>{description}</p>}</div>
      {action}
    </div>
  )
}

function PropertyThumb({ property }) {
  if (!property?.photos) return <span className="ocr-thumb ocr-thumb--placeholder"><Building2 size={21} aria-hidden="true" /></span>
  return (
    <img className="ocr-thumb" src={getPropertyCardImage(property)} alt="" loading="lazy" onError={applyPropertyImageFallback} />
  )
}

function eventLabel(event, t) {
  if (event.kind === 'booking') return t('ownerCrm.status.booking')
  if (event.kind === 'reservation') return t('ownerCrm.status.reservation')
  return t(`ownerCrm.event.${event.kind}`)
}

function Status({ event, t }) {
  const state = knownIntakeStatuses.has(event.status) ? event.status : 'unknown'
  return <span className={`ocr-intake-status ocr-intake-status--${state}`}>{t(`ownerCrm.status.${state}`)}</span>
}

function eventAmount(event, language, t) {
  const total = formatPrice({ price: event.amount, currency: event.currency }, language)
  if (!event.quantity) return total
  return [t('ownerCrm.labels.shareQuantity', { quantity: event.quantity }), total].filter(Boolean).join(' · ')
}

function IntakeRow({ event, property, buyerText, language, t, onOpen, busy }) {
  return (
    <button type="button" className="ocr-row ocr-row--button" disabled={busy} onClick={onOpen}>
      <PropertyThumb property={property} />
      <span className="ocr-row-copy">
        <strong>{eventLabel(event, t)}</strong>
        <span>{[buyerText, event.title].filter(Boolean).join(' · ')}</span>
        {event.amount != null && <span>{eventAmount(event, language, t)}</span>}
      </span>
      <Status event={event} t={t} />
      <ChevronRight className="ocr-row-chevron" size={17} aria-hidden="true" />
    </button>
  )
}

function DealRow({ row, property, buyerText, task, formatTaskTime, language, t, onClick }) {
  const event = row.platform?.event
  const details = event && [!event.quantity && t(`ownerCrm.channel.${event.channel}`), eventAmount(event, language, t)]
    .filter(Boolean).join(' · ')
  return (
    <button type="button" className="ocr-row ocr-row--button ocr-deal-row" onClick={onClick}>
      <PropertyThumb property={property} />
      <span className="ocr-row-copy">
        <strong>{row.title}</strong>
        {buyerText && <span>{buyerText}</span>}
        {details && <span className="ocr-deal-value">{details}</span>}
        {task && <span className="ocr-deal-task">{formatTaskTime(task.due_at)} · {task.title}</span>}
      </span>
      <span className="ocr-deal-labels">
        <span className="ocr-stage" data-stage={row.stage}>{t(`ownerCrm.stage.${row.stage}`)}</span>
        {event && !(row.stage === 'won' && event.status === 'completed') && <Status event={event} t={t} />}
      </span>
      <ChevronRight className="ocr-row-chevron" size={17} aria-hidden="true" />
    </button>
  )
}

function ActivityRow({ activity, context, time, t, onComplete, onEdit, busy, overdue }) {
  const Icon = activityIcons[activity.kind] || Clock3
  return (
    <div className={`ocr-row ocr-activity${activity.completed_at ? ' ocr-activity--done' : ''}`}>
      <span className="ocr-activity-icon"><Icon size={18} aria-hidden="true" /></span>
      <button type="button" className="ocr-row-copy ocr-row-action" disabled={busy} onClick={onEdit}>
        <strong>{activity.title}</strong>
        <span>{context || t(`ownerCrm.activity.${activity.kind}`)}</span>
      </button>
      {time && <time className={overdue ? 'ocr-overdue' : undefined} dateTime={activity.due_at}>{time}</time>}
      <button
        type="button"
        className="ocr-check"
        aria-label={t(activity.completed_at ? 'ownerCrm.actions.reopen' : 'ownerCrm.actions.complete', { title: activity.title })}
        aria-pressed={Boolean(activity.completed_at)}
        disabled={busy}
        onClick={onComplete}
      >
        <Check size={17} aria-hidden="true" />
      </button>
    </div>
  )
}

function SearchBox({ value, onChange, t }) {
  return (
    <label className="ocr-search">
      <Search size={19} aria-hidden="true" />
      <input type="search" aria-label={t('ownerCrm.labels.search')} placeholder={t('ownerCrm.labels.search')} value={value} onChange={(event) => onChange(event.target.value)} />
    </label>
  )
}

function ReferralLink({ sellerId, t }) {
  const input = useRef(null)
  const [status, setStatus] = useState(null)
  const { origin, pathname, protocol } = window.location
  const publicOrigin = /^https?:$/.test(protocol) && !pathname.includes('/www.bundle/')
    ? origin : 'https://sellyourbrick.com'
  const url = new URL('/', publicOrigin)
  url.searchParams.set('ref', String(sellerId))
  const href = url.href

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(href)
      setStatus('copied')
    } catch {
      input.current?.focus()
      input.current?.select()
      setStatus('copyManually')
    }
  }

  return (
    <div className="ocr-form">
      <input ref={input} aria-label={t('ownerCrm.referral.title')} readOnly value={href} onFocus={(event) => event.currentTarget.select()} />
      <Button variant="black" icon={Copy} onClick={copyLink}>{t('ownerCrm.referral.copy')}</Button>
      {status && <p className="ocr-detail-meta" role="status">{t(`ownerCrm.referral.${status}`)}</p>}
    </div>
  )
}

function Sheet({ title, close, t, children, propertyHistory, scheduleTask, closing, onClosed }) {
  const ref = useRef(null)
  const labelId = useId()
  useEffect(() => {
    const dialog = ref.current
    const previousOverflow = document.body.style.overflow
    dialog.showModal()
    document.body.style.overflow = 'hidden'
    return () => {
      dialog.close()
      document.body.style.overflow = previousOverflow
    }
  }, [])
  const className = ['ocr-sheet', propertyHistory && 'ocr-sheet--property-history', scheduleTask && 'ocr-sheet--schedule-task']
    .filter(Boolean).join(' ')
  return (
    <dialog ref={ref} className={className} data-closing={closing || undefined}
      aria-labelledby={labelId} onCancel={(event) => { event.preventDefault(); close() }}
      onAnimationEnd={closing ? (event) => {
        if (event.target === event.currentTarget && event.animationName === 'ocr-schedule-task-out') onClosed()
      } : undefined}>
      <header className="ocr-sheet-head">
        <h2 id={labelId}>{title}</h2>
        <button type="button" className="ocr-icon-button" onClick={close} aria-label={t('ownerCrm.actions.close')}><X size={22} aria-hidden="true" /></button>
      </header>
      <div className="ocr-sheet-body">{children}</div>
    </dialog>
  )
}

function Editor({ mode, entity, data, prefill, day, busy, error, onSave, t, contactText }) {
  const editingProperty = mode === 'propertyForm' ? prefill?.property : null
  const currentTime = new Date()
  const nextHour = new Date(currentTime)
  nextHour.setHours(nextHour.getHours() + 1, 0, 0, 0)
  const defaultDate = day === localDay(currentTime) ? nextHour : new Date(`${day}T10:00:00`)
  const date = prefill?.dueAt || defaultDate
  function submit(event) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    const get = (key) => String(values.get(key) || '').trim()
    switch (mode) {
      case 'contactForm':
        return onSave('/contacts', {
          name: get('name'), email: get('email'), phone: get('phone'),
        })
      case 'propertyForm':
        return onSave(editingProperty ? `/properties/${editingProperty.id}` : '/properties', {
          title: get('title'), location: get('location'), currency: get('currency'),
          price: get('price') ? Number(get('price')) : null,
        }, editingProperty ? 'PATCH' : 'POST')
      case 'dealForm':
        return onSave('/deals', {
          title: get('title'), contact_id: Number(get('contact_id')), property_key: get('property_key') || null, stage: get('stage'),
        })
      case 'noteForm':
        return onSave('/activities', { deal_id: prefill.dealId, kind: 'note', title: get('title') })
      case 'reschedule':
        return onSave(`/activities/${entity.id}`, { due_at: new Date(get('due_at')).toISOString() }, 'PATCH')
      default:
        return onSave('/activities', {
          deal_id: Number(get('deal_id')) || null, kind: get('kind'), title: get('title'),
          due_at: new Date(get('due_at')).toISOString(),
        })
    }
  }
  const titleField = mode === 'noteForm'
    ? <label>{t('ownerCrm.labels.note')}<textarea name="title" required maxLength={1600} rows={4} /></label>
    : <label>{t('ownerCrm.labels.title')}<input name="title" required maxLength={180} defaultValue={editingProperty?.title || prefill?.title || ''} /></label>
  const dateField = <label>{t('ownerCrm.labels.dateTime')}<input type="datetime-local" name="due_at" required defaultValue={toLocalInput(date)} /></label>
  return (
    <form className="ocr-form" onSubmit={submit}>
      {mode === 'contactForm' && (
        <>
          <label>{t('ownerCrm.labels.name')}<input name="name" autoComplete="name" required maxLength={180} /></label>
          <label>{t('ownerCrm.labels.email')}<input name="email" type="email" autoComplete="email" maxLength={180} /></label>
          <label>{t('ownerCrm.labels.phone')}<input name="phone" type="tel" autoComplete="tel" maxLength={40} /></label>
        </>
      )}
      {mode === 'propertyForm' && (
        <>
          {titleField}
          <label>{t('ownerCrm.labels.location')}<input name="location" maxLength={180} defaultValue={editingProperty?.location || ''} /></label>
          <div className="ocr-form-pair">
            <label>{t('ownerCrm.labels.price')}<input name="price" type="number" min="0" max="1000000000000" step="0.01" defaultValue={editingProperty?.price ?? ''} /></label>
            <label>{t('ownerCrm.labels.currency')}<select name="currency" defaultValue={editingProperty?.currency || 'EUR'}>{currencies.map((currency) => <option key={currency}>{currency}</option>)}</select></label>
          </div>
        </>
      )}
      {mode === 'dealForm' && (
        <>
          {titleField}
          <label>{t('ownerCrm.tabs.contacts')}
            <select name="contact_id" required defaultValue={prefill?.contactId || ''}>
              <option value="" disabled>{t('ownerCrm.labels.choose')}</option>
              {data.contacts.map((item) => <option key={item.id} value={item.id}>{contactText(item)}</option>)}
            </select>
          </label>
          <label>{t('ownerCrm.labels.property')}
            <select name="property_key" defaultValue={prefill?.propertyKey || ''}>
              <option value="">{t('ownerCrm.labels.optional')}</option>
              {data.properties.map((item) => <option key={item.key} value={item.key}>{item.title}</option>)}
            </select>
          </label>
          <label>{t('ownerCrm.labels.stage')}<select name="stage">{stages.map((stage) => <option key={stage} value={stage}>{t(`ownerCrm.stage.${stage}`)}</option>)}</select></label>
        </>
      )}
      {mode === 'activityForm' && (
        <>
          {titleField}
          <label>{t('ownerCrm.labels.kind')}<select name="kind">{Object.keys(activityIcons).map((kind) => <option key={kind} value={kind}>{t(`ownerCrm.activity.${kind}`)}</option>)}</select></label>
          {dateField}
          <label>{t('ownerCrm.labels.deal')}
            <select name="deal_id" defaultValue={prefill?.dealId || ''}>
              <option value="">{t('ownerCrm.labels.optional')}</option>
              {data.deals.map((deal) => <option key={deal.id} value={deal.id}>{deal.title}</option>)}
            </select>
          </label>
        </>
      )}
      {mode === 'noteForm' && titleField}
      {mode === 'reschedule' && dateField}
      {error && <p role="alert" className="ocr-error">{t('ownerCrm.errors.save')}</p>}
      <Button type="submit" variant="primary" disabled={busy}>{t(busy ? 'ownerCrm.actions.saving' : 'ownerCrm.actions.save')}</Button>
    </form>
  )
}

export default function OwnerCrmPage() {
  const { getToken, isLoaded, userId } = useAuth()
  const { t, i18n } = useTranslation()
  const language = i18n.resolvedLanguage || i18n.language || 'en'
  const [data, setData] = useState(null)
  const [loadError, setLoadError] = useState(0)
  const [saveError, setSaveError] = useState(false)
  const [notice, setNotice] = useState(false)
  const [busy, setBusy] = useState(false)
  const pending = useRef(false)
  const [tab, setTab] = useState('today')
  const [filter, setFilter] = useState('all')
  const [propertyFilter, setPropertyFilter] = useState('')
  const [channelFilter, setChannelFilter] = useState('')
  const [search, setSearch] = useState('')
  const today = localDay(new Date())
  const [agendaDay, setAgendaDay] = useState(today)
  const [completedExamples, setCompletedExamples] = useState(() => new Set())
  const [overlay, setOverlay] = useState(null)
  const [intakeExpanded, setIntakeExpanded] = useState(false)
  const request = useCallback((path, options) => requestSellerCrm(path, { ...options, getToken }), [getToken])

  const load = useCallback(async (signal) => {
    setLoadError(0)
    try {
      const result = await request('', { signal })
      if (!signal?.aborted) setData(result)
    } catch (error) {
      if (!signal?.aborted) {
        const status = error.status || 500
        if (status === 401 || status === 403) setData(null)
        setLoadError(status)
      }
    }
  }, [request])

  useEffect(() => {
    if (!isLoaded) return undefined
    const controller = new AbortController()
    setData(null)
    void load(controller.signal)
    return () => controller.abort()
  }, [isLoaded, load, userId])

  const by = useMemo(() => ({
    property: new Map(data?.properties.map((item) => [item.key, item])),
    contact: new Map(data?.contacts.map((item) => [item.id, item])),
    deal: new Map(data?.deals.map((item) => [item.id, item])),
  }), [data])

  const dealView = useMemo(() => buildCrmDealView(data || {}), [data])
  const propertyTimeline = useMemo(() => buildCrmPropertyTimeline(dealView.listings, by.property, data?.activities || []),
    [dealView, by.property, data])
  const regions = useMemo(() => new Intl.DisplayNames(language, { type: 'region' }), [language])

  function buyerReferenceText(event, contact) {
    const { id, country } = crmTimelineBuyerReference(event, contact)
    const accountId = event?.buyerId ?? contact?.buyer_id
    const knownCountry = accountId == null ? null : dealView.buyers.get(`buyer:${accountId}`)?.country
    return [id != null && t('ownerCrm.timeline.buyerId', { id }), buyerCountryText(country || knownCountry)]
      .filter(Boolean).join(' · ')
  }

  function buyerCountryText(country) {
    const code = countryCodeForStoredCountry(country)
    return code ? `${flagEmojiFromAlpha2(code)} ${regions.of(code)}` : ''
  }

  const dateLong = (date) => new Intl.DateTimeFormat(language, { weekday: 'long', day: 'numeric', month: 'long' }).format(date)
  const timeShort = (date) => new Intl.DateTimeFormat(language, { hour: 'numeric', minute: '2-digit' }).format(date)
  const stamp = (value) => {
    const date = new Date(value)
    return Number.isNaN(date.getTime()) ? '' : new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' }).format(date)
  }

  function selectTab(next) {
    setTab(next)
    setSearch('')
    scrollOwnerCabinetToTop()
  }

  function show(type, detail = {}) {
    setSaveError(false)
    setOverlay({ type, ...detail })
  }

  async function change(path, body, method, onSaved) {
    if (pending.current) return
    pending.current = true
    setBusy(true)
    setNotice(false)
    setSaveError(false)
    try {
      const result = await request(path, { method, body })
      await load()
      onSaved?.(result)
      setNotice(true)
    } catch {
      setSaveError(true)
    } finally {
      pending.current = false
      setBusy(false)
    }
  }

  const createDeal = (prefill) => {
    if (!data.contacts.length) {
      show('contactForm', { startDeal: true, ...prefill })
    } else {
      show('dealForm', prefill)
    }
  }

  const showDeal = (id, back) => show('deal', { id, back })
  const openEvent = (event, back) => show('inbound', { event, back })
  function updateActivity(activity, onSaved) {
    const completed = !activity.completed_at
    return change(`/activities/${activity.id}`, { completed }, 'PATCH', () => {
      // Keep the confirmed change when the refresh after PATCH could not fetch the new snapshot.
      setData((current) => current && ({
        ...current,
        activities: current.activities.map((item) => item.id !== activity.id || Boolean(item.completed_at) === completed
          ? item : { ...item, completed_at: completed ? new Date().toISOString() : null }),
      }))
      onSaved?.()
    })
  }
  const activityDay = (item) => localDay(new Date(item.due_at))
  const activityItems = (data?.activities || []).filter((item) => item.due_at)
    .sort((a, b) => Date.parse(a.due_at) - Date.parse(b.due_at))
  const due = activityItems.filter((item) => !item.completed_at && activityDay(item) <= today)
  const calendarBookings = (data?.inbound || []).filter((event) =>
    event.kind === 'booking' && scheduledBookingStatuses.has(event.status))
  const weekEvents = [
    ...activityItems.map((item) => {
      const day = activityDay(item)
      return {
        id: `activity:${item.id}`, kind: item.kind, title: item.title, start: day, end: day,
        dateTime: item.due_at, order: Date.parse(item.due_at), completed: Boolean(item.completed_at), activity: item,
      }
    }),
    ...calendarBookings.map((event) => ({
      id: `booking:${event.id}`, kind: 'booking', title: event.title, start: event.date, end: event.endDate,
      completed: event.status === 'completed', booking: event,
    })),
  ]
  const nextTaskByDeal = new Map()
  for (const item of activityItems) {
    if (!item.completed_at && item.deal_id && !nextTaskByDeal.has(item.deal_id)) nextTaskByDeal.set(item.deal_id, item)
  }
  const inbox = (data?.inbound || []).filter((event) => !event.dealId && (
    ['reservation', 'winner'].includes(event.kind)
      ? ['new', 'working', 'reserved'].includes(event.stage)
      : event.kind === 'booking' && ['pending', 'paid', 'approved'].includes(event.status) && event.endDate >= today
  ))

  function renderActivity(item, showDate = false) {
    const deal = by.deal.get(item.deal_id)
    return (
      <ActivityRow key={item.id} activity={item} context={deal?.title} t={t} busy={busy}
        time={showDate
          ? new Intl.DateTimeFormat(language, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(item.due_at))
          : timeShort(new Date(item.due_at))}
        overdue={!item.completed_at && Date.parse(item.due_at) < Date.now()}
        onComplete={() => void updateActivity(item)}
        onEdit={() => show('activity', { id: item.id })}
      />
    )
  }

  function renderDeal(row, back) {
    return (
      <DealRow key={row.id} row={row} buyerText={buyerReferenceText(row.platform?.event, row.contact)} t={t} language={language} formatTaskTime={stamp}
        task={nextTaskByDeal.get(row.deal?.id)} property={by.property.get(row.propertyKey)}
        onClick={() => row.deal ? showDeal(row.deal.id, back) : show('platformDeal', { id: row.platform.id, back })} />
    )
  }

  function renderEvent(event, back) {
    return <IntakeRow key={event.key || `${event.kind}:${event.id}`} event={event} t={t} language={language} busy={busy}
      buyerText={buyerReferenceText(event)} property={by.property.get(event.propertyKey)} onOpen={() => openEvent(event, back)} />
  }

  function platformSummary(platform) {
    const { event } = platform
    return (
      <div className="ocr-platform-summary">
        <div className="ocr-platform-summary-head">
          <strong>{t(`ownerCrm.channel.${event.channel}`)}</strong>
          <Status event={event} t={t} />
        </div>
        {event.amount != null && <p>{eventAmount(event, language, t)}</p>}
      </div>
    )
  }

  function renderToday() {
    return (
      <>
        <OwnerCrmWeekSchedule
          events={weekEvents} completedExamples={completedExamples} selectedDay={agendaDay} today={today}
          language={language} t={t} onSelectDay={setAgendaDay}
          onOpen={(event) => event.booking ? openEvent(event.booking) : show('scheduleTask', { id: event.activity?.id, event })}
        />
        <div className="ocr-today-grid">
          {due.length > 0 && (
            <Surface title={t('ownerCrm.sections.queue')} count={due.length}>
              {due.map((item) => renderActivity(item, activityDay(item) < today))}
            </Surface>
          )}
          {inbox.length > 0 && (
            <Surface title={t('ownerCrm.sections.inbox')} count={inbox.length}
              action={inbox.length > 4 && (
                <button type="button" className="ocr-text-button" onClick={() => setIntakeExpanded(!intakeExpanded)}>
                  {t(intakeExpanded ? 'ownerCrm.actions.collapse' : 'ownerCrm.actions.showAll')}
                </button>
              )}>
              {(intakeExpanded ? inbox : inbox.slice(0, 4)).map((event) => renderEvent(event))}
            </Surface>
          )}
        </div>
      </>
    )
  }

  function describeTimelineEvent({ source, kind, item, row }) {
    if (source === 'platform') {
      const category = eventLabel(item, t)
      const channel = t(`ownerCrm.channel.${item.channel}`)
      const title = item.channel === 'buy_now' ? `${category} · ${channel}` : category
      const booking = item.date && [item.date, item.endDate].filter(Boolean)
        .map((day) => dateLong(dateFromDay(day))).join(' — ')
      const status = knownIntakeStatuses.has(item.status) && !(item.stage === 'won' && item.status === 'completed')
        ? t(`ownerCrm.status.${item.status}`) : null
      return {
        category: title, title,
        subtitle: [buyerReferenceText(item, row.contact), eventAmount(item, language, t)].filter(Boolean).join(' · '),
        stage: t(`ownerCrm.stage.${item.stage || row.stage}`),
        context: [item.channel !== 'buy_now' && item.channel !== 'test_drive' && channel, status, booking].filter(Boolean).join(' · '),
      }
    }
    if (source === 'deal') {
      const category = t('ownerCrm.timeline.manualDeal')
      return { category, title: category, subtitle: buyerReferenceText(null, row.contact), stage: t(`ownerCrm.stage.${row.stage}`) }
    }
    const category = t(kind === 'note' ? 'ownerCrm.labels.note' : `ownerCrm.activity.${kind}`)
    return {
      category, title: item.title, subtitle: [category, buyerReferenceText(row.platform?.event, row.contact)].filter(Boolean).join(' · '),
      context: item.completed_at && kind !== 'note' ? t('ownerCrm.status.completed') : null,
    }
  }

  function renderDeals() {
    const matching = new Set(dealView.listings.filter((row) =>
      (filter === 'all' || row.stage === filter) &&
      (!propertyFilter || row.propertyKey === propertyFilter) &&
      (!channelFilter || row.channels.includes(channelFilter)) &&
      searchMatch(search, row.title, by.property.get(row.propertyKey)?.title, buyerReferenceText(null, row.contact),
        ...(row.platform?.events.map((event) => buyerReferenceText(event)) || []))).map((row) => row.id))
    const groups = filterCrmPropertyTimeline(propertyTimeline, (event) => matching.has(event.row.id) &&
      (!channelFilter || event.source !== 'platform' || event.item.channel === channelFilter))
    const filters = (
      <details className="ocr-timeline-filters">
        <summary><SlidersHorizontal size={16} aria-hidden="true" />{t('ownerCrm.timeline.filters')}
          {(filter !== 'all' || propertyFilter || channelFilter || search) && <i aria-hidden="true" />}
        </summary>
        <div className="ocr-stack">
          <SearchBox value={search} onChange={setSearch} t={t} />
          <div className="ocr-deal-filters">
            <select aria-label={t('ownerCrm.labels.property')} value={propertyFilter} onChange={(event) => setPropertyFilter(event.target.value)}>
              <option value="">{t('ownerCrm.labels.allProperties')}</option>
              {data.properties.map((item) => <option key={item.key} value={item.key}>{item.title}</option>)}
            </select>
            <select aria-label={t('ownerCrm.labels.channel')} value={channelFilter} onChange={(event) => setChannelFilter(event.target.value)}>
              <option value="">{t('ownerCrm.labels.allChannels')}</option>
              {crmSaleChannels.map((channel) => <option key={channel} value={channel}>{t(`ownerCrm.channel.${channel}`)}</option>)}
            </select>
          </div>
          <div className="ocr-filters" role="group" aria-label={t('ownerCrm.labels.stage')}>
            {['all', ...stages].map((stage) => (
              <button key={stage} type="button" aria-pressed={filter === stage} onClick={() => setFilter(stage)}>
                {t(`ownerCrm.stage.${stage}`)}
              </button>
            ))}
          </div>
        </div>
      </details>
    )
    return (
      <OwnerCrmPropertyTimeline groups={groups} language={language} today={today} t={t} Thumb={PropertyThumb} filters={filters}
        describe={describeTimelineEvent} onOpen={(key) => show('propertyEvents', { key })}
        empty={(day) => <Empty icon={BriefcaseBusiness} title={t(day ? 'ownerCrm.timeline.emptyDay' : 'ownerCrm.empty.deals')} />} />
    )
  }

  function renderContacts() {
    const buyers = [...dealView.buyers.values()].map(({ key, id, country }) => {
      const code = countryCodeForStoredCountry(country)
      return { key, code, idText: t('ownerCrm.timeline.buyerId', { id }), countryName: code && regions.of(code) }
    }).filter(({ idText, countryName, code }) => searchMatch(search, idText, countryName, code))
    return (
      <div className="ocr-stack">
        <SearchBox value={search} onChange={setSearch} t={t} />
        {buyers.length ? (
          <ul className="ocr-buyer-cards" aria-label={t('ownerCrm.sections.contactList')}>
            {buyers.map(({ key, idText, code, countryName }) => (
              <li key={key}>
                <button type="button" className="ocr-buyer-card" aria-haspopup="dialog" onClick={() => show('buyer', { key })}>
                  <span className="ocr-buyer-flag" aria-hidden="true">{code ? flagEmojiFromAlpha2(code) : <Globe2 size={19} />}</span>
                  <span className="ocr-buyer-card-text">
                    <strong>{idText}</strong>
                    <span>{countryName || t('ownerCrm.labels.countryUnknown')}</span>
                  </span>
                  <ChevronRight size={17} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        ) : <Empty icon={ContactRound} title={t('ownerCrm.empty.contacts')} />}
      </div>
    )
  }

  function renderProperties() {
    const matching = data.properties.filter((property) => searchMatch(search, property.title, property.location))
    return (
      <div className="ocr-stack">
        <SearchBox value={search} onChange={setSearch} t={t} />
        <Surface title={t('ownerCrm.sections.propertyList')} count={matching.length}>
          {matching.length ? matching.map((property) => (
            <button key={property.key} type="button" className="ocr-row ocr-row--button" onClick={() => show('property', { key: property.key })}>
              <PropertyThumb property={property} />
              <span className="ocr-row-copy"><strong>{property.title}</strong><span>{property.location}</span></span>
              <span className="ocr-price">{formatPrice(property, language)}</span>
              <ChevronRight className="ocr-row-chevron" size={17} aria-hidden="true" />
            </button>
          )) : <Empty icon={Building2} title={t('ownerCrm.empty.properties')} />}
        </Surface>
      </div>
    )
  }

  function renderOverlay() {
    if (!overlay || !data) return null
    const scheduleTask = overlay.type === 'scheduleTask'
    const closeNow = () => setOverlay(overlay.back || null)
    const beginClose = () => setOverlay({ ...overlay, closing: true })
    const close = () => {
      if (busy || overlay.closing) return
      if (scheduleTask) beginClose()
      else closeNow()
    }
    const deal = by.deal.get(overlay.id)
    const property = by.property.get(overlay.key)
    const activity = data.activities.find((item) => item.id === overlay.id)
    const labels = { contactForm: 'addContact', propertyForm: overlay.property ? 'editProperty' : 'addProperty', dealForm: 'addDeal', activityForm: 'addActivity', noteForm: 'addNote', reschedule: 'reschedule' }
    const smallButton = (action, handler, icon = Plus) => <Button onClick={handler} icon={icon} disabled={busy || overlay.closing}>{t(`ownerCrm.actions.${action}`)}</Button>
    const linkedDeals = (deals) => (
      <Surface title={t('ownerCrm.sections.dealList')} count={deals.length}>
        {deals.length ? deals.map((row) => renderDeal(row, overlay)) : <Empty icon={BriefcaseBusiness} title={t('ownerCrm.empty.deals')} />}
      </Surface>
    )
    let title
    let content
    switch (overlay.type) {
      case 'scheduleTask': {
        const event = overlay.event
        if (!event.example && !activity) return null
        const { icon: Icon, color, labelKey } = crmScheduleKinds[event.kind] ?? crmScheduleKinds.task
        const completed = event.example ? completedExamples.has(event.id) : Boolean(activity.completed_at)
        const date = activity?.due_at || event.dateTime
        const when = date ? stamp(date) : [event.start, event.end === event.start ? null : event.end]
          .filter(Boolean).map((day) => dateLong(dateFromDay(day))).join(' — ')
        const toggle = () => {
          if (event.example) {
            setCompletedExamples((previous) => {
              const next = new Set(previous)
              if (completed) next.delete(event.id)
              else next.add(event.id)
              return next
            })
            beginClose()
          } else {
            void updateActivity(activity, beginClose)
          }
        }
        title = activity?.title || event.title
        content = (
          <div className="ocr-schedule-task-content">
            <div className="ocr-schedule-task-detail" data-color={color} data-completed={completed || undefined}>
              <span className="ocr-schedule-task-icon"><Icon size={21} aria-hidden="true" /></span>
              <div><strong>{t(labelKey)}</strong><span>{when}</span></div>
              {completed && <span className="ocr-schedule-task-status"><Check size={14} aria-hidden="true" />{t('ownerCrm.week.done')}</span>}
            </div>
            <Button variant="primary" icon={Check} disabled={busy || overlay.closing} onClick={toggle}>
              {t(busy ? 'ownerCrm.actions.saving' : completed && !overlay.closing ? 'ownerCrm.actions.reopenAction' : 'ownerCrm.week.done')}
            </Button>
            {activity && (
              <div className="ocr-schedule-task-options">
                {smallButton('reschedule', () => show('reschedule', { id: activity.id, dueAt: new Date(activity.due_at), back: overlay }), Clock3)}
                {activity.deal_id && smallButton('openDeal', () => showDeal(activity.deal_id, overlay), BriefcaseBusiness)}
              </div>
            )}
          </div>
        )
        break
      }
      case 'referral':
        if (!data.sellerId) return null
        title = t('ownerCrm.referral.title')
        content = <ReferralLink sellerId={data.sellerId} t={t} />
        break
      case 'propertyEvents': {
        const group = propertyTimeline.find((item) => item.key === overlay.key)
        if (!group) return null
        title = group.title
        content = <OwnerCrmPropertyHistory group={group} language={language} t={t} Thumb={PropertyThumb}
          describe={describeTimelineEvent} stamp={stamp} onEvent={(event) => {
            if (event.source === 'platform') openEvent(event.item, overlay)
            if (event.source === 'deal') showDeal(event.item.id, overlay)
            if (event.source === 'activity') show('activity', { id: event.item.id, back: overlay })
          }} />
        break
      }
      case 'platformDeal': {
        const row = dealView.listings.find((item) => item.platform?.id === overlay.id)
        if (!row?.platform) return null
        const platform = row.platform
        const event = platform.event
        const linkedProperty = by.property.get(row.propertyKey)
        title = row.title
        content = (
          <div className="ocr-stack">
            {platformSummary(platform)}
            {dealView.buyers.has(row.buyerKey) && (
              <button type="button" className="ocr-detail-link" onClick={() => show('buyer', { key: row.buyerKey, back: overlay })}>
                <ContactRound size={20} aria-hidden="true" />{buyerReferenceText(event, row.contact)}<ChevronRight size={16} aria-hidden="true" />
              </button>
            )}
            {linkedProperty && (
              <button type="button" className="ocr-detail-link" onClick={() => show('property', { key: linkedProperty.key, back: overlay })}>
                <PropertyThumb property={linkedProperty} />{linkedProperty.title}<ChevronRight size={16} aria-hidden="true" />
              </button>
            )}
            <Button variant="primary" onClick={() => openEvent(event, overlay)}>{t('ownerCrm.actions.importDeal')}</Button>
            <Surface title={t('ownerCrm.sections.history')} count={platform.events.length}>
              {platform.events.map((item) => renderEvent(item, overlay))}
            </Surface>
          </div>
        )
        break
      }
      case 'buyer': {
        const buyer = dealView.buyers.get(overlay.key)
        if (!buyer) return null
        title = t('ownerCrm.timeline.buyerId', { id: buyer.id })
        content = (
          <div className="ocr-stack">
            <p className="ocr-detail-meta">{buyerCountryText(buyer.country) || t('ownerCrm.labels.countryUnknown')}</p>
            {linkedDeals(buyer.rows)}
          </div>
        )
        break
      }
      case 'deal': {
        if (!deal) return null
        title = deal.title
        const buyer = by.contact.get(deal.contact_id)
        const linkedProperty = by.property.get(deal.property_key)
        const timeline = data.activities.filter((item) => item.deal_id === deal.id)
        const platform = dealView.caseByDeal.get(deal.id)
        const buyerKey = dealView.listings.find((row) => row.deal?.id === deal.id)?.buyerKey
        const inbound = platform?.events || []
        content = (
          <div className="ocr-stack">
            {platform && platformSummary(platform)}
            <label className="ocr-field">
              {t(platform ? 'ownerCrm.labels.workStage' : 'ownerCrm.labels.stage')}
              <select value={deal.stage} disabled={busy}
                onChange={(event) => void change(`/deals/${deal.id}`, { stage: event.target.value }, 'PATCH')}>
                {stages.map((stage) => <option key={stage} value={stage}>{t(`ownerCrm.stage.${stage}`)}</option>)}
              </select>
            </label>
            {dealView.buyers.has(buyerKey) && (
              <button type="button" className="ocr-detail-link" onClick={() => show('buyer', { key: buyerKey, back: overlay })}>
                <ContactRound size={20} aria-hidden="true" />{buyerReferenceText(platform?.event, buyer)}<ChevronRight size={16} aria-hidden="true" />
              </button>
            )}
            {linkedProperty && (
              <button type="button" className="ocr-detail-link" onClick={() => show('property', { key: linkedProperty.key, back: overlay })}>
                <PropertyThumb property={linkedProperty} />{linkedProperty.title}<ChevronRight size={16} aria-hidden="true" />
              </button>
            )}
            <div className="ocr-contact-actions">
              {smallButton('addActivity', () => show('activityForm', { dealId: deal.id, back: overlay }))}
              {smallButton('addNote', () => show('noteForm', { dealId: deal.id, back: overlay }))}
            </div>
            <Surface title={t('ownerCrm.sections.history')}>
              {!timeline.length && !inbound.length && <Empty title={t('ownerCrm.empty.history')} />}
              {timeline.map((item) => item.kind === 'note' ? (
                <div className="ocr-row ocr-note" key={item.id}><span className="ocr-row-copy"><strong>{item.title}</strong><span>{stamp(item.created_at)}</span></span></div>
              ) : renderActivity(item, true))}
              {inbound.map((event) => renderEvent(event, overlay))}
            </Surface>
          </div>
        )
        break
      }
      case 'property':
        if (!property) return null
        title = property.title
        content = (
          <div className="ocr-stack">
            {property.photos && <img className="ocr-property-cover" src={getPropertyCardImage(property)} alt="" onError={applyPropertyImageFallback} />}
            <div className="ocr-property-facts"><span>{property.location}</span><strong>{formatPrice(property, language)}</strong></div>
            <div className="ocr-contact-actions">
              {smallButton('addDeal', () => createDeal({ propertyKey: property.key, title: property.title, back: overlay }))}
              {property.key.startsWith('crm:') && <Button onClick={() => show('propertyForm', { property, back: overlay })}>{t('ownerCrm.actions.editProperty')}</Button>}
            </div>
            {linkedDeals(dealView.listings.filter((row) => row.propertyKey === property.key))}
          </div>
        )
        break
      case 'activity':
        if (!activity) return null
        title = activity.title
        content = (
          <div className="ocr-stack">
            <p className="ocr-detail-meta">{stamp(activity.due_at)}</p>
            {activity.deal_id && <Button onClick={() => showDeal(activity.deal_id, overlay)}>{t('ownerCrm.actions.openDeal')}</Button>}
            {smallButton('reschedule', () => show('reschedule', { id: activity.id, dueAt: new Date(activity.due_at), back: overlay }), Clock3)}
            {smallButton(activity.completed_at ? 'reopenAction' : 'completeAction', () => void updateActivity(activity), Check)}
          </div>
        )
        break
      case 'inbound': {
        const event = data.inbound.find((item) => item.key === overlay.event.key) || overlay.event
        const linkableDeals = data.deals.filter((item) => !item.intake_key &&
          (!event.propertyKey || !item.property_key || event.propertyKey === item.property_key) &&
          (!event.buyerId || !by.contact.get(item.contact_id)?.buyer_id || by.contact.get(item.contact_id).buyer_id === event.buyerId))
        const importEvent = (body) =>
          void change(`/inbound/${event.kind}/${event.id}`, { propertyKey: event.propertyKey, ...body }, 'POST', (row) => showDeal(row.id, overlay.back))
        title = eventLabel(event, t)
        content = (
          <div className="ocr-stack">
            <div className="ocr-contact-header">
              <PropertyThumb property={by.property.get(event.propertyKey)} />
              <div><strong>{buyerReferenceText(event) || t('ownerCrm.labels.unnamedBuyer')}</strong><span>{event.title}</span></div>
            </div>
            {platformSummary({ event })}
            {event.createdAt && <p className="ocr-detail-meta">{stamp(event.createdAt)}</p>}
            {event.date && <p className="ocr-detail-meta">{dateLong(dateFromDay(event.date))} — {dateLong(dateFromDay(event.endDate))}</p>}
            {event.dealId ? (
              <Button variant="primary" onClick={() => showDeal(event.dealId, overlay)}>{t('ownerCrm.actions.openDeal')}</Button>
            ) : (
              <>
                <Button variant="primary" disabled={busy} onClick={() => importEvent({})}>{t('ownerCrm.actions.importDeal')}</Button>
                {linkableDeals.length > 0 && (
                  <form className="ocr-form" onSubmit={(submit) => {
                    submit.preventDefault()
                    const values = new FormData(submit.currentTarget)
                    importEvent({ dealId: Number(values.get('deal')) })
                  }}>
                    <label>{t('ownerCrm.actions.linkExisting')}
                      <select name="deal" defaultValue="" required>
                        <option value="" disabled>{t('ownerCrm.labels.choose')}</option>
                        {linkableDeals.map((item) => (
                          <option key={item.id} value={item.id}>{[item.title, buyerReferenceText(null, by.contact.get(item.contact_id))].filter(Boolean).join(' · ')}</option>
                        ))}
                      </select>
                    </label>
                    <Button type="submit" disabled={busy}>{t('ownerCrm.actions.linkDeal')}</Button>
                  </form>
                )}
              </>
            )}
            {event.kind === 'booking' && <Link className="ocr-source-link" to="/owner-test/test-drive">{t('ownerCrm.actions.openBooking')}<ArrowUpRight size={17} aria-hidden="true" /></Link>}
          </div>
        )
        break
      }
      default:
        title = t(`ownerCrm.actions.${labels[overlay.type]}`)
        content = <Editor mode={overlay.type} entity={activity} data={data} prefill={overlay}
          contactText={(item) => buyerReferenceText(null, item)}
          day={overlay.day ?? today} busy={busy} error={saveError} t={t}
          onSave={(path, body, method = 'POST') => void change(path, body, method, (row) => {
            if (overlay.type === 'contactForm' && overlay.startDeal) {
              show('dealForm', { contactId: row.id, propertyKey: overlay.propertyKey, title: overlay.title, back: overlay.back })
            } else {
              if (overlay.type === 'activityForm' && overlay.fromAgenda) {
                setAgendaDay(localDay(new Date(row.due_at)))
              }
              setOverlay(overlay.back || null)
            }
          })} />
    }
    return (
      <Sheet key={overlay.type} title={title} close={close} t={t} propertyHistory={overlay.type === 'propertyEvents'}
        scheduleTask={scheduleTask} closing={overlay.closing} onClosed={closeNow}>
        {content}
        {saveError && !labels[overlay.type] && <p role="alert" className="ocr-error">{t('ownerCrm.errors.save')}</p>}
      </Sheet>
    )
  }

  const content = { today: renderToday, deals: renderDeals, contacts: renderContacts, properties: renderProperties }[tab]
  const authError = loadError === 401 || loadError === 403
  const isToday = tab === 'today'

  return (
    <div className={`ocr ocr--${tab}`}>
      <header className="ocr-bar">
        <div className="ocr-bar-inner">
          <Link className="ocr-back" to="/owner-test" aria-label={t('ownerCrm.actions.back')}>
            <ArrowLeft size={20} aria-hidden="true" /><span>{t('ownerCrm.actions.back')}</span>
          </Link>
          <strong className="ocr-wordmark">{t('ownerCrm.nav')}<span aria-hidden="true" /></strong>
        </div>
      </header>
      <main className="ocr-main" id="owner-crm-main">
        {(!isToday || !data) && (
          <div className="ocr-heading">
            <h1>{t(`ownerCrm.tabs.${tab}`)}</h1>
          </div>
        )}
        {loadError !== 0 && (
          <div className="ocr-load-error" role="alert">
            <p>{t(authError ? 'ownerCrm.errors.access' : 'ownerCrm.errors.load')}</p>
            <Button onClick={() => void load()}>{t('ownerCrm.actions.retry')}</Button>
          </div>
        )}
        {!data && !loadError && <p className="ocr-loading" role="status">{t('ownerCrm.loading')}</p>}
        {notice && <span className="ocr-sr" role="status">{t('ownerCrm.actions.saved')}</span>}
        {saveError && !overlay && <p className="ocr-error" role="alert">{t('ownerCrm.errors.save')}</p>}
        {data && content()}
      </main>
      <div className="ocr-bottom">
        {isToday && data && (
          <div className="ocr-bottom-cta">
            <Button variant="black" icon={Plus} disabled={busy}
              onClick={() => show('activityForm', { day: agendaDay, fromAgenda: true })}>
              {t('ownerCrm.actions.addActivity')}
            </Button>
          </div>
        )}
        {tab === 'contacts' && data?.sellerId && (
          <div className="ocr-bottom-cta">
            <Button variant="black" icon={Link2} onClick={() => show('referral')}>{t('ownerCrm.referral.getLink')}</Button>
          </div>
        )}
        <nav className="ocr-tabs" aria-label={t('ownerCrm.nav')}
          style={{ '--ocr-tab-count': tabs.length, '--ocr-tab-index': tabs.findIndex(({ key }) => key === tab) }}>
          {tabs.map(({ key, icon: Icon }) => (
            <button type="button" key={key} aria-current={tab === key ? 'page' : undefined} onClick={() => selectTab(key)}>
              <span><Icon size={22} strokeWidth={1.8} aria-hidden="true" /></span>{t(`ownerCrm.tabs.${key}`)}
            </button>
          ))}
        </nav>
      </div>
      {renderOverlay()}
    </div>
  )
}
