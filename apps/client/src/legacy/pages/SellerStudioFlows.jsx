import { TaskTimerBadge } from '../components/SellerTaskTimer'
import SellerRevenue from './SellerRevenue'
import SellerDriveCalendar from './SellerDriveCalendar'
import SellerDriveDrawer from './SellerDriveDrawer'
import { openOwnerManagerChat } from '../utils/ownerCabinetChat'
import { requestSellerCrm, sellerCabinetFetch } from '../services/sellerCrmApi'
import { useState, useEffect, useCallback } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import {
  Wallet as WalletIcon,
  UsersRound,
  Plug,
  LayoutGrid,
  Headphones,
  Play,
  ChevronRight,
  ChevronLeft,
  Check,
  Plus,
  ArrowUpRight,
  CalendarDays,
  Sparkle,
  Sparkles,
  X,
  UserRound,
  FileDown,
} from 'lucide-react'
import BookingConversation from '../components/BookingConversation'
import {
  respondOwnerTestDriveBooking,
  cancelOwnerTestDriveBooking,
  canOwnerConfirmBooking,
  canOwnerCancelBooking,
} from '../utils/ownerTestDriveList'
import { getLocalizedCountryName } from '../utils/localizeCountryName'
import { localDate, localInput, sellerCalendarRows } from '../utils/sellerStudio'

const stages = ['new', 'working', 'viewing', 'negotiation', 'reserved', 'won', 'lost']
const dayKey = (at) => (Number.isFinite(+localDate(at)) ? localInput(at).slice(0, 10) : '')
function Buyer({ event }) {
  return event?.buyerId ? (
    <span className="sf-buyer">
      <UserRound size={17} />#{event.buyerId} {event.buyerCountry}
    </span>
  ) : null
}
function Listing({ ctx, p, cover = false }) {
  const { Photo, nav, money, lang } = ctx
  return p ? (
    <button className={cover ? 'sf-cover' : 'sy-listing'} onClick={() => nav('property', p.key)}>
      <Photo p={p} />
      <span>
        <strong>{p.title}</strong>
        <small>{p.location}</small>
        <b>{money(p.price, p.currency, lang)}</b>
      </span>
    </button>
  ) : null
}
function Tabs({ ids, value, set, text }) {
  return (
    <div className="sy-tabs sf-tabs">
      {ids.map((k) => (
        <button key={k} aria-pressed={value === k} onClick={() => set(k)}>
          {text(k)}
        </button>
      ))}
    </div>
  )
}
function DealAction({ ctx, event }) {
  const { saving, save, t, nav } = ctx
  return (
    <button
      className="sy-pill black"
      disabled={saving}
      onClick={async () => {
        const id =
          event.dealId ||
          (await save('/inbound/' + event.kind + '/' + event.id, { propertyKey: event.propertyKey }))?.id
        if (id) nav('records', String(id))
      }}
    >
      {t(event.dealId ? 'ownerCrm.actions.openDeal' : 'ownerCrm.actions.importDeal')}
      <ArrowUpRight size={17} />
    </button>
  )
}
function Deals(ctx) {
  const { t, data, highlight, nav, action, save, saving, setTask, now, date, money, lang, noData, screen } =
    ctx
  const [stage, setStage] = useState('all')
  const [note, setNote] = useState('')
  const current = data.deals.find((d) => String(d.id) === highlight)
  const inbound = (d) => data.inbound.find((e) => e.dealId === d.id)
  const dealProperty = (d) => data.properties.find((p) => p.key === d.property_key)
  const notes = data.activities.filter((a) => a.kind === 'note' && (!current || current.id === a.deal_id))
  const journal = (
    <>
      <h2>{t('sellerStudio.timeline')}</h2>
      {current && (
        <form
          className="sy-card sf-fields"
          onSubmit={async (e) => {
            e.preventDefault()
            if (
              note.trim() &&
              (await save('/activities', { deal_id: current.id, kind: 'note', title: note.trim() }))
            )
              setNote('')
          }}
        >
          <textarea
            required
            value={note}
            maxLength={1600}
            placeholder={t('ownerCrm.labels.note')}
            onChange={(e) => setNote(e.target.value)}
          />
          <button className="sy-pill black" disabled={!note.trim() || saving}>
            {t('ownerCrm.actions.addNote')}
          </button>
        </form>
      )}
      {notes.length
        ? notes.map((a) => (
            <button key={a.id} className="sy-card sf-event" onClick={() => nav('records', String(a.deal_id))}>
              <small>
                {date(a.created_at)} · {data.deals.find((d) => d.id === a.deal_id)?.title}
              </small>
              <strong>{a.title}</strong>
            </button>
          ))
        : noData}
    </>
  )
  if (screen === 'timeline')
    return (
      <>
        {action('records')}
        {journal}
      </>
    )
  if (current) {
    const e = inbound(current)
    const p = dealProperty(current)
    return (
      <>
        <h1>{t('sellerStudio.room')}</h1>
        <Listing ctx={ctx} p={p} />
        <div className="sy-card sf-fields">
          <Buyer event={e} />
          {e?.amount != null && (
            <div className="sy-route">
              {t('sellerStudio.amount')}
              <strong>{money(e.amount, e.currency, lang)}</strong>
            </div>
          )}
          <label>
            {t('ownerCrm.labels.workStage')}
            <select
              disabled={saving}
              value={current.stage}
              onChange={(evt) => save('/deals/' + current.id, { stage: evt.target.value }, 'PATCH')}
            >
              {stages.map((s) => (
                <option key={s} value={s}>
                  {t('ownerCrm.stage.' + s)}
                </option>
              ))}
            </select>
          </label>
          {e?.kind === 'booking' && (
            <button className="sy-pill" onClick={() => nav('drive', String(e.id))}>
              {t('ownerCrm.actions.openBooking')}
            </button>
          )}
        </div>
        {p && (
          <button className="sf-tile sy-card" onClick={() => nav('forecast', p.key)}>
            <img alt="" src={ctx.assets + 'art39.webp'} />
            <strong>{ctx.label('forecast')}</strong>
            <ChevronRight />
          </button>
        )}
        <button
          className="sy-pill black"
          onClick={() => setTask({ at: now + 3600000, dealId: current.id, title: current.title })}
        >
          <Plus size={18} />
          {t('ownerCrm.actions.addActivity')}
        </button>
        {data.activities
          .filter((a) => a.kind !== 'note' && a.deal_id === current.id)
          .map((a) => (
            <button
              key={a.id}
              className="sy-card sy-route"
              onClick={() => setTask({ id: a.id, title: a.title, at: a.due_at })}
            >
              <span>
                <small>{date(a.due_at)}</small>
                {a.title}
                <TaskTimerBadge task={a} />
              </span>
              {a.completed_at ? <Check /> : <CalendarDays />}
            </button>
          ))}
        {journal}
      </>
    )
  }
  const list = data.deals.filter((d) => stage === 'all' || d.stage === stage)
  const pending = data.inbound.filter((e) => !e.dealId)
  const totals = new Map()
  for (const d of list) {
    const e = inbound(d)
    if (!e?.currency || e.amount == null || ['lost', 'won'].includes(d.stage)) continue
    totals.set(e.currency, (totals.get(e.currency) || 0) + Number(e.amount))
  }
  return (
    <>
      <h1>{t('ownerCrm.tabs.deals')}</h1>
      <div className="sy-card sf-night">
        <small>
          {t('ownerCrm.tabs.deals')} · {list.length}
        </small>
        {[...totals].map(([cur, n]) => (
          <h2 key={cur}>{money(n, cur, lang)}</h2>
        ))}
        <div className="sf-stripes">
          {stages.map((s) => (
            <i key={s} style={{ flex: list.filter((d) => d.stage === s).length }} />
          ))}
        </div>
        <button className="sy-pill" onClick={() => nav('timeline')}>
          {t('sellerStudio.timeline')}
          <ChevronRight size={16} />
        </button>
      </div>
      <Tabs ids={['all', ...stages]} value={stage} set={setStage} text={(s) => t('ownerCrm.stage.' + s)} />
      {list.map((d) => (
        <button key={d.id} className="sy-card sf-event" onClick={() => nav('records', String(d.id))}>
          <div className="sy-route">
            <small>{t('ownerCrm.stage.' + d.stage)}</small>
            <ArrowUpRight size={18} />
          </div>
          <strong>{dealProperty(d)?.title || d.title}</strong>
          <Buyer event={inbound(d)} />
        </button>
      ))}
      {!list.length && noData}
      {pending.length > 0 && (
        <h2>
          {t('ownerCrm.actions.showAll')} · {pending.length}
        </h2>
      )}
      {pending.map((e) => (
        <article key={e.key} className="sy-card sf-event">
          <small>
            {t('ownerCrm.channel.' + e.channel)} · {date(e.createdAt, false)}
          </small>
          <strong>{e.title}</strong>
          <Buyer event={e} />
          <DealAction ctx={ctx} event={e} />
        </article>
      ))}
      {action('calendar')}
    </>
  )
}

function Calendar(ctx) {
  const { data, now, lang, t, setTask, date, assets, deadline, deadlines, save, saving } = ctx
  const reduceMotion = useReducedMotion()
  const [picked, pick] = useState(() => new Date(now))
  const offset = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, 12)
  const week = Array.from({ length: 7 }, (_, i) => offset(picked, i - ((picked.getDay() + 6) % 7)))
  const rows = sellerCalendarRows(data.activities, deadlines)
  const on = (d) => rows.filter((r) => dayKey(r.at) === dayKey(d))
  const events = on(picked)
  const add = () => setTask({ at: dayKey(now) === dayKey(picked) ? now + 3600000 : +picked })
  return (
    <>
      <div className="sy-heading">
        <button
          className="sy-round"
          aria-label={t('ownerCrm.actions.prevWeek')}
          onClick={() => pick(offset(picked, -7))}
        >
          <ChevronLeft />
        </button>
        <h2>{picked.toLocaleDateString(lang, { month: 'long', year: 'numeric' })}</h2>
        <button
          className="sy-round"
          aria-label={t('ownerCrm.actions.nextWeek')}
          onClick={() => pick(offset(picked, 7))}
        >
          <ChevronRight />
        </button>
      </div>
      <div className="sy-card sf-week">
        {week.map((d) => (
          <button key={+d} aria-pressed={dayKey(d) === dayKey(picked)} onClick={() => pick(d)}>
            {d.toLocaleDateString(lang, { weekday: 'short' })}
            <b>{d.getDate()}</b>
            <i style={{ opacity: on(d).length ? 1 : 0 }} />
          </button>
        ))}
      </div>
      <div className="sy-heading">
        <h2>{dayKey(now) === dayKey(picked) ? t('ownerCrm.tabs.today') : date(picked, false)}</h2>
        <input
          aria-label={t('ownerCrm.labels.dateTime')}
          type="date"
          value={dayKey(picked)}
          onChange={(e) => e.target.value && pick(localDate(e.target.value))}
        />
      </div>
      {events.map((row) => {
        const { task, at } = row
        if (!task) return deadline(row)
        const done = Boolean(task.completed_at)
        return (
          <motion.article
            key={task.id}
            className="sy-card sf-event sf-calendar-task"
            data-done={done}
            layout={reduceMotion ? false : 'position'}
            transition={{ layout: { duration: 0.3, ease: [0.22, 1, 0.36, 1] } }}
          >
            <button
              type="button"
              className="sf-task-details"
              onClick={() => setTask({ at, title: task.title, id: task.id })}
            >
              <small>
                {date(at)} · {t('ownerCrm.activity.' + task.kind)}
              </small>
              <strong>{task.title}</strong>
              <TaskTimerBadge task={task} />
            </button>
            <button
              type="button"
              className="sf-task-toggle"
              role="checkbox"
              aria-checked={done}
              aria-label={t(done ? 'ownerCrm.actions.reopen' : 'ownerCrm.actions.complete', {
                title: task.title,
              })}
              disabled={saving}
              onClick={() => save('/activities/' + task.id, { completed: !done }, 'PATCH')}
            >
              <span aria-hidden="true">{done && <Check size={16} strokeWidth={3} />}</span>
            </button>
          </motion.article>
        )
      })}
      {!events.length && (
        <section className="sy-card sf-calendar-empty">
          <div className="sf-calendar-art" aria-hidden="true">
            <Sparkle size={17} />
            <img src={assets + 'tools/calendar.webp'} width="92" height="92" alt="" />
            <Sparkle size={12} />
          </div>
          <h3>{t('sellerStudio.calendarEmptyTitle')}</h3>
          <p>{t('sellerStudio.calendarEmptyDescription')}</p>
        </section>
      )}
      <button className="sy-pill black" onClick={add}>
        {t('ownerCrm.actions.addActivity')}
        <Plus size={18} />
      </button>
    </>
  )
}

function Drives(ctx) {
  const { data, highlight, t, nav, action, date, now, noData, screen } = ctx
  const [opened, setOpened] = useState(highlight)
  const [range, setRange] = useState('all')
  const bookings = data.inbound.filter(
    (e) => e.kind === 'booking' && (!ctx.property || e.propertyKey === ctx.property.key),
  )
  const rows =
    range === 'all'
      ? bookings
      : bookings.filter((e) => canOwnerCancelBooking(e.status) && dayKey(e.endDate) >= dayKey(now))
  const e = bookings.find((r) => String(r.id) === String(opened))
  const status = (r) =>
    t(
      ['pending', 'approved', 'paid', 'confirmed', 'rejected', 'cancelled', 'completed', 'declined'].includes(
        r.status,
      )
        ? 'ownerCrm.status.' + r.status
        : 'ownerCrm.status.unknown',
    )
  if (screen === 'drive')
    return (
      <>
        <SellerDriveCalendar ctx={ctx} bookings={bookings} status={status} onOpen={setOpened} />
        {e && (
          <DriveDetail key={e.id} ctx={ctx} e={e} status={status} close={() => setOpened(null)} />
        )}
      </>
    )
  if (!e)
    return (
      <>
        {action('calendar')}
        <h1>{ctx.label(screen)}</h1>
        <Tabs
          ids={['all', 'next']}
          value={range}
          set={setRange}
          text={(k) => t(k === 'all' ? 'ownerCrm.stage.all' : 'sellerStudio.upcoming')}
        />
        {rows.map((r) => (
          <button className="sy-card sf-event" key={r.key} onClick={() => nav(screen, String(r.id))}>
            <div className="sy-route">
              <small>
                {date(r.date, false)} — {date(r.endDate, false)}
              </small>
              <ArrowUpRight size={17} />
            </div>
            <strong>{r.title}</strong>
            <Buyer event={r} />
            <small>{status(r)}</small>
          </button>
        ))}
        {!rows.length && noData}
      </>
    )
  return <DriveDetail key={e.id} ctx={ctx} e={e} status={status} />
}

function DriveDetail({ ctx, e, status, close }) {
  const { data, t, action, date, money, lang, load, properties } = ctx
  const p = properties.find((listing) => listing.key === e.propertyKey)
  const [mode, setMode] = useState('')
  const [text, setText] = useState('')
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  const [extra, setExtra] = useState(undefined)
  useEffect(() => {
    let active = true
    sellerCabinetFetch('/test-drive-bookings/owner/' + data.sellerId)
      .then((r) => (r.ok ? r.json() : null))
      .then((r) => {
        if (active) setExtra(r?.data?.find((row) => String(row.id) === String(e.id)) || null)
      })
      .catch(() => {
        if (active) setExtra(null)
      })
    return () => {
      active = false
    }
  }, [data.sellerId, e?.id, e?.status])
  const submit = async (ev) => {
    ev.preventDefault()
    if (pending) return
    setPending(true)
    setFailed(false)
    try {
      if (mode === 'cancel') await cancelOwnerTestDriveBooking(data.sellerId, e.id, text.trim())
      else await respondOwnerTestDriveBooking(data.sellerId, e.id, mode, text.trim())
      setMode('')
      setText('')
      await load()
    } catch {
      setFailed(true)
    } finally {
      setPending(false)
    }
  }
  const controls = (
    <>
      {mode ? (
        <form className="sy-card sf-fields" onSubmit={submit}>
          {mode !== 'reject' && (
            <label>
              {t(mode === 'cancel' ? 'ownerTestDriveDetailCancelHint' : 'ownerTestDriveDetailConfirmHint')}
              <textarea
                required
                autoFocus
                value={text}
                maxLength={500}
                onChange={(ev) => setText(ev.target.value)}
              />
            </label>
          )}
          {failed && <p role="alert">{t('ownerTestDriveDetailActionFailed')}</p>}
          <button
            type="submit"
            className="sy-pill black"
            disabled={pending || (mode !== 'reject' && !text.trim())}
          >
            {t(
              mode === 'cancel'
                ? 'ownerTestDriveDetailCancelBooking'
                : mode === 'approve'
                  ? 'ownerTestDriveDetailConfirmSend'
                  : 'ownerTestDriveDetailReject',
            )}
          </button>
          <button
            className="sy-pill"
            type="button"
            disabled={pending}
            onClick={() => {
              setMode('')
              setText('')
              setFailed(false)
            }}
          >
            {t('ownerTestDriveDetailBack')}
          </button>
        </form>
      ) : canOwnerConfirmBooking(e.status) ? (
        <div className="sy-pair">
          <button className="sy-pill" onClick={() => setMode('reject')}>
            {t('ownerTestDriveDetailReject')}
          </button>
          <button className="sy-pill black" onClick={() => setMode('approve')}>
            {t('ownerTestDriveDetailConfirm')}
          </button>
        </div>
      ) : (
        canOwnerCancelBooking(e.status) && (
          <button className="sy-pill" onClick={() => setMode('cancel')}>
            {t('ownerTestDriveDetailCancelBooking')}
          </button>
        )
      )}
      <DealAction ctx={ctx} event={e} />
    </>
  )
  if (close)
    return (
      <SellerDriveDrawer
        ctx={ctx}
        booking={e}
        listing={p}
        extra={extra}
        status={status(e)}
        close={close}
      >
        {controls}
      </SellerDriveDrawer>
    )
  return (
    <>
      <Listing ctx={ctx} p={p} cover />
      <div className="sy-card sf-fields">
        <div className="sy-route">
          <Buyer event={e} />
          <small>{status(e)}</small>
        </div>
        <h2>
          {date(e.date, false)} → {date(e.endDate, false)}
        </h2>
        {extra?.paid_amount_cents != null && (
          <div className="sy-route">
            {t('ownerCrm.status.paid')}
            <strong>{money(extra.paid_amount_cents / 100, extra.paid_currency, lang)}</strong>
          </div>
        )}
        {extra?.insurance_deposit_amount != null && (
          <div className="sy-route">
            {t('ownerTestDriveDetailDeposit')}
            <strong>{money(extra.insurance_deposit_amount, extra.paid_currency, lang)}</strong>
          </div>
        )}
        {extra?.owner_comment && <small>{extra.owner_comment}</small>}
      </div>
      <BookingConversation bookingId={e.id} />
      {controls}
      {action('drive')}
    </>
  )
}

function PropertyTool(ctx) {
  const {
    property: p,
    data,
    screen,
    nav,
    label,
    t,
    money,
    lang,
    date,
    noData,
    properties,
    action,
  } = ctx
  const project = (kind) => data.projects?.find((r) => r.kind === kind && r.property_key === p?.key)?.content
  const forecast = project('forecast')
  const [price, setPrice] = useState(forecast?.price ?? p?.price ?? '')
  const [fee, setFee] = useState(forecast?.fee ?? 0)
  const [cost, setCost] = useState(forecast?.cost ?? 0)
  if (!p)
    return (
      <>
        {screen !== 'forecast' && <h1>{label(screen)}</h1>}
        {properties.map((q) => (
          <button className="sy-listing" key={q.key} onClick={() => ctx.selectForecast ? ctx.selectForecast(q.key) : nav(screen, q.key)}>
            <ctx.Photo p={q} />
            <span>
              <strong>{q.title}</strong>
              <small>{q.location}</small>
            </span>
            <ChevronRight />
          </button>
        ))}
        {action('add', 'sy-pill black')}
      </>
    )
  const bids = data.inbound
    .filter((e) => e.kind === 'bid' && e.propertyKey === p.key)
    .sort((a, b) => +localDate(b.createdAt) - localDate(a.createdAt))
  const max = Math.max(...bids.map((e) => Number(e.amount) || 0), 0)
  const result = Number(price) * (1 - Number(fee) / 100) - Number(cost)
  if (screen === 'forecast')
    return (
      <>
        <Listing ctx={ctx} p={p} />
        <div className="sy-card sf-teal">
          <small>{t('sellerStudio.net')}</small>
          <h1>{+fee > 100 || +fee < 0 || +price < 0 || +cost < 0 ? '—' : money(result, p.currency, lang)}</h1>
        </div>
        <div className="sy-card sf-fields">
          {[
            [t('sellerStudio.amount'), price, setPrice],
            [t('sellerStudio.expenses'), cost, setCost],
            [t('sellerStudio.fee'), fee, setFee],
          ].map(([k, v, set]) => (
            <label key={k}>
              {k}
              <input
                inputMode="decimal"
                type="number"
                step="0.01"
                min="0"
                value={v}
                onChange={(e) => set(e.target.value)}
              />
            </label>
          ))}
        </div>
        <SaveProject
          ctx={ctx}
          kind="forecast"
          content={{ price: +price, fee: +fee, cost: +cost }}
          disabled={
            price === '' || cost === '' || fee === '' || fee > 100 || fee < 0 || price < 0 || cost < 0
          }
        />
        {action('payments')}
      </>
    )
  return (
    <>
      <Listing ctx={ctx} p={p} />
      {ctx.deadlines.filter((r) => r.p.key === p.key).map(ctx.deadline)}
      <div className="sy-card sf-night">
        <small>
          {t('sellerStudio.bidding')} · {bids.length}
        </small>
        <h1>{max ? money(max, bids[0]?.currency || p.currency, lang) : '—'}</h1>
        {max > 0 && (
          <div className="sf-bars">
            {bids
              .slice(0, 12)
              .reverse()
              .map((e) => (
                <i key={e.key} style={{ height: (100 * e.amount) / max + '%' }} />
              ))}
          </div>
        )}
      </div>
      {bids.map((e) => (
        <div key={e.key} className="sy-card sf-fields">
          <div className="sy-route">
            <Buyer event={e} />
            <strong>{money(e.amount, e.currency, lang)}</strong>
          </div>
          <small>{date(e.createdAt)}</small>
          <DealAction ctx={ctx} event={e} />
        </div>
      ))}
      {!bids.length && noData}
      <button className="sy-pill black" onClick={() => nav('buyers', p.key)}>
        {label('buyers')}
      </button>
    </>
  )
}
function Report(ctx) {
  const { t, data, buyerOverview } = ctx
  function download() {
    const rows = [
      [
        'ID',
        t('ownerCrm.labels.property'),
        t('ownerCrm.labels.channel'),
        t('ownerCrm.labels.dateTime'),
        t('sellerStudio.amount'),
        t('ownerCrm.labels.currency'),
      ],
      ...data.inbound
        .filter((e) => !ctx.property || e.propertyKey === ctx.property.key)
        .map((e) => [
          e.buyerId,
          e.title,
          t('ownerCrm.channel.' + e.channel),
          e.createdAt,
          e.amount,
          e.currency,
        ]),
    ]
    const csv = rows
      .map((row) =>
        row
          .map((v) => {
            const s = String(v ?? '')
            return '"' + (/^[\s=+@-]/.test(s) ? "'" : '') + s.replaceAll('"', '""') + '"'
          })
          .join(';'),
      )
      .join('\r\n')
    const link = document.createElement('a')
    link.href = URL.createObjectURL(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }))
    link.download = 'sellyoubrick.csv'
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 30000)
  }
  return (
    <>
      <button className="sy-pill black" onClick={download}>
        <FileDown size={18} />
        {t('sellerStudio.exportCsv')}
      </button>
      {buyerOverview}
    </>
  )
}
function Profile({
  photo,
  fullName,
  profile,
  nav,
  assets,
  planName,
  pro,
  replay,
  t,
  label,
  lang,
  money,
  getToken,
  data,
}) {
  const [balance, setBalance] = useState(null)
  useEffect(() => {
    const c = new AbortController()
    requestSellerCrm('/wallet', { getToken, signal: c.signal })
      .then((w) => {
        if (!c.signal.aborted) setBalance(w.balance)
      })
      .catch(() => {})
    return () => c.abort()
  }, [getToken, data.sellerId])
  return (
    <>
      <div className="sp-person">
        {photo ? <img src={photo} alt="" /> : <UserRound />}
        <h2>{fullName || t('ownerTest_roleSeller')}</h2>
        <small>
          {[t('ownerTest_roleSeller'), profile?.city || getLocalizedCountryName(profile?.country, lang)]
            .filter(Boolean)
            .join(' · ')}
        </small>
      </div>
      <button className="sy-card sp-plan" onClick={() => nav('plans')}>
        <img alt="" src={assets + 'keys.webp'} />
        <small>
          {t('sellerStudio.myPlan')} · {planName}
        </small>
        <h2>{pro ? label('plans') : t('sellerStudio.upgrade')}</h2>
        <b>
          {t('ownerTest_adBuyerMore')} <ArrowUpRight size={18} />
        </b>
      </button>
      <div className="sy-card sp-links">
        {[
          [WalletIcon, 'payments', 'sellerStudio.cashflow'],
          [WalletIcon, 'wallet'],
          [UsersRound, 'buyers'],
          [Plug, 'plugins', 'sellerStudio.connections'],
          [LayoutGrid, 'tools'],
          [Headphones, 'support'],
        ].map(([Icon, id, key]) => (
          <button key={id} onClick={() => nav(id)}>
            <i>
              <Icon size={20} />
            </i>
            <span>
              {key ? t(key) : label(id)}
              {id === 'payments' && <small>{t('sellerStudio.payHint')}</small>}
            </span>
            {id === 'wallet' && balance != null ? (
              <b>{money(balance, 'EUR', lang)}</b>
            ) : (
              <ChevronRight size={17} />
            )}
          </button>
        ))}
      </div>
      <button className="sy-pill" onClick={replay}>
        <Play size={18} />
        {t('sellerStudio.replay')}
      </button>
    </>
  )
}
function RevenueCalculator({ studio }) {
  const [key, setKey] = useState('')
  const selected = studio.property || studio.properties.find(p => p.key === key)
  return (
    <>
      {key && <button className="sy-pill" onClick={() => setKey('')}>{studio.t('ownerTest_dashAll')}</button>}
      <PropertyTool {...studio} key={selected?.key} property={selected} selectForecast={setKey} />
    </>
  )
}

export default function SellerStudioFlows(ctx) {
  if (ctx.screen === 'forecast') {
    return (
      <SellerRevenue studio={ctx}>
        <RevenueCalculator studio={ctx} />
      </SellerRevenue>
    )
  }
  const Page = {
    support: Support,
    price: PriceReview,
    alerts: Alerts,
    wallet: Wallet,
    calendar: Calendar,
    records: Deals,
    timeline: Deals,
    drive: Drives,
    inbox: Drives,
    profile: Profile,
    bids: PropertyTool,
    report: Report,
  }[ctx.screen]
  return Page ? <Page {...ctx} /> : ctx.noData
}

export function SaveProject({ ctx, kind, content, disabled }) {
  const [saved, setSaved] = useState('')
  const signature = JSON.stringify(content)
  const ok = signature === saved
  return (
    <button
      className="sy-pill black"
      type="button"
      disabled={ctx.saving || disabled || ok}
      onClick={async () => {
        const result = await ctx.save('/projects', { kind, propertyKey: ctx.property.key, content })
        if (result) setSaved(signature)
      }}
    >
      {ok && <Check size={17} />}
      {ctx.t(ok ? 'ownerCrm.actions.saved' : 'ownerCrm.actions.save')}
    </button>
  )
}

function Wallet({ t, getToken, money, date, lang, action, data }) {
  const [wallet, setWallet] = useState(null)
  const [amount, change] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [problem, setProblem] = useState(false)
  const [busy, setBusy] = useState(false)
  const fetchWallet = useCallback(
    async (signal) => {
      setProblem(false)
      try {
        const w = await requestSellerCrm('/wallet', { getToken, signal })
        if (!signal?.aborted) setWallet(w)
      } catch {
        if (!signal?.aborted) setProblem(true)
      }
    },
    [getToken],
  )
  useEffect(() => {
    const c = new AbortController()
    fetchWallet(c.signal)
    return () => c.abort()
  }, [fetchWallet, data.sellerId])
  const mutate = async (id) => {
    setBusy(true)
    setProblem(false)
    try {
      await requestSellerCrm('/withdrawals' + (id ? '/' + id : ''), {
        getToken,
        method: id ? 'PATCH' : 'POST',
        body: id ? { status: 'cancelled' } : { cents: Math.round(Number(amount) * 100) },
      })
      change('')
      setConfirm(false)
      await fetchWallet()
    } catch {
      setProblem(true)
    } finally {
      setBusy(false)
    }
  }
  const eur = (n) => money(n, 'EUR', lang)
  const pending = wallet?.requests.find((r) => r.status === 'pending')
  const error = problem && (
    <div role="alert">
      {t('walletPage_withdrawError')}
      <button className="sy-pill" onClick={() => fetchWallet()}>
        {t('ownerCrm.actions.retry')}
      </button>
    </div>
  )
  if (!wallet) return error || <div role="status">{t('sellerStudio.loading')}</div>
  return (
    <>
      {error}
      <div className="sy-card sf-night">
        <small>{t('sellerStudio.depositBalance')}</small>
        <h1>{eur(wallet.balance)}</h1>
        {!pending && (
          <button className="sy-pill" disabled={wallet.balance <= 0} onClick={() => setConfirm(true)}>
            {t('sellerStudio.request')}
            <ArrowUpRight size={17} />
          </button>
        )}
      </div>
      {confirm && !pending && (
        <form
          className="sy-card sf-fields"
          onSubmit={(e) => {
            e.preventDefault()
            if (!busy) void mutate()
          }}
        >
          <label>
            {t('walletPage_withdrawPrompt')}
            <input
              type="number"
              step="0.01"
              required
              min="0.01"
              max={Math.min(21474836.47, wallet.balance)}
              value={amount}
              onChange={(e) => change(e.target.value)}
            />
          </label>
          <small>{t('sellerStudio.pendingReview')}</small>
          <button className="sy-pill black" disabled={busy || !(amount > 0)}>
            {t('ownerCrm.actions.save')} · {eur(+amount)}
          </button>
          <button type="button" className="sy-pill" disabled={busy} onClick={() => setConfirm(false)}>
            {t('oap_publishBack')}
          </button>
        </form>
      )}
      {wallet.requests.map((r) => (
        <article key={r.id} className="sy-card sf-fields">
          <small>
            {t('sellerStudio.request')} · {date(r.created_at)}
          </small>
          <strong>
            {eur(r.cents / 100)} · {t('ownerCrm.status.' + r.status)}
          </strong>
          {r.status === 'pending' && (
            <>
              <small>{t('sellerStudio.pendingReview')}</small>
              <button className="sy-pill" disabled={busy} onClick={() => mutate(r.id)}>
                {t('sellerStudio.cancelRequest')}
              </button>
            </>
          )}
        </article>
      ))}
      {action('payments')}
      <h2>{t('sellerStudio.ledger')}</h2>
      {wallet.history.length ? (
        wallet.history.map((r) => (
          <div className="sy-card sy-route" key={r.id}>
            <small>{date(r.created_at)}</small>
            <strong>{eur(r.amount)}</strong>
          </div>
        ))
      ) : (
        <div className="sy-card sy-empty">{t('walletPage_noTransactions')}</div>
      )}
    </>
  )
}

function Alerts({ data, date, nav, t, deadlines, deadline, noData }) {
  const key = 'seller-alerts-read:' + data.sellerId
  const [read, mark] = useState(() => Number(localStorage.getItem(key)) || 0)
  const items = [...data.inbound].sort((a, b) => +localDate(b.createdAt) - localDate(a.createdAt))
  return (
    <>
      <h1>{t('ownerTest_notificationsTitle')}</h1>
      {items.some((e) => +localDate(e.createdAt) > read) && (
        <button
          className="sy-pill black"
          onClick={() => {
            const now = Date.now()
            mark(now)
            localStorage.setItem(key, String(now))
          }}
        >
          {t('sellerStudio.read')}
        </button>
      )}
      {items.map((e) => (
        <button
          key={e.key}
          className="sy-card sf-event"
          onClick={() =>
            e.kind === 'booking'
              ? nav('drive', String(e.id))
              : e.dealId
                ? nav('records', String(e.dealId))
                : nav(e.kind === 'bid' ? 'bids' : 'property', e.propertyKey)
          }
        >
          <small>
            {+localDate(e.createdAt) > read && '● '}
            {date(e.createdAt)} · {t('ownerCrm.channel.' + e.channel)}
          </small>
          <strong>{e.title}</strong>
          <Buyer event={e} />
        </button>
      ))}
      {deadlines.map(deadline)}
      {!items.length && !deadlines.length && noData}
    </>
  )
}

function PriceReview(ctx) {
  const { t, property, deadlines, nav, assets, PropertyPicker } = ctx
  const reviews = deadlines
    .filter((row) => row.type === 'review' && !row.p.key.startsWith('crm:'))
    .map((row) => row.p)
  const p = property || reviews[0]
  if (!p)
    return (
      <section className="sf-price-review">
        <img className="sf-price-art" src={assets + 'price-review.webp'} alt="" />
        <div className="sf-price-copy">
          <h1>{t('sellerStudio.noPriceReviews')}</h1>
          <p>{t('sellerStudio.noPriceReviewsHint')}</p>
        </div>
        <button type="button" className="sy-pill wide black" onClick={() => nav('promotion')}>
          {t('ownerTest_planFeaturePro3')}
          <ArrowUpRight size={18} aria-hidden="true" />
        </button>
      </section>
    )
  // A direct link from a listing can still open its own editor, outside the review queue.
  const quiet = reviews.some((listing) => listing.key === p.key)
  return (
    <section className="sf-price-review">
      <img
        className="sf-price-art"
        src={assets + (quiet ? 'price-review.webp' : 'valuation-hero.webp')}
        alt=""
      />
      <div className="sf-price-copy">
        <h1>{t(quiet ? 'sellerStudio.lowerPrice' : 'sellerStudio.comparePrice')}</h1>
        <p>{t(quiet ? 'sellerStudio.quiet' : 'sellerStudio.comparePriceHint')}</p>
      </div>
      <PropertyPicker
        showPrice
        properties={quiet ? reviews : [p]}
        property={p}
        onChange={(key) => nav('price', key)}
      />
      <PriceActions key={p.key} ctx={ctx} p={p} />
    </section>
  )
}

function PriceActions({ ctx, p }) {
  const { t, nav, save, saving, data, Dialog, money, lang } = ctx
  const [price, setPrice] = useState(null)
  const [sent, setSent] = useState(false)
  const [failed, setFailed] = useState(false)
  const close = (event) => {
    if (saving) event?.preventDefault()
    else setPrice(null)
  }
  const editable =
    p.moderation_status === 'approved' &&
    !Number(p.is_auction) &&
    !p.debt &&
    !p.reserved_until &&
    !p.buy_now_completed_at &&
    p.price > 0 &&
    (!p.sale_type || ['buy_now', 'sale'].includes(p.sale_type)) &&
    !p.key.startsWith('properties:') &&
    !data.inbound.some((e) => e.propertyKey === p.key && ['reserved', 'won'].includes(e.stage))
  const pending = sent || p.editPending
  return (
    <>
      {pending ? (
        <div className="sf-price-status" role="status">
          <Check size={18} />
          {t('ownerTest_moderationPending')}
          {sent && ' · ' + money(+price, p.currency, lang)}
        </div>
      ) : editable ? (
        <button
          className="sy-pill wide black"
          onClick={() => {
            setFailed(false)
            setPrice(p.price)
          }}
        >
          {t('sellerStudio.changePrice')}
        </button>
      ) : (
        <small className="sf-price-lock">{t('sellerStudio.priceLock')}</small>
      )}
      <button className="sy-pill wide sf-price-estimate" onClick={() => nav('value', p.key)}>
        <Sparkles size={18} aria-hidden="true" />
        {t('sellerStudio.calculatePrice')}
      </button>
      {price !== null && editable && !pending && (
        <Dialog label={t('sellerStudio.changePrice')} close={close}>
          <form
            onSubmit={async (ev) => {
              ev.preventDefault()
              const result = await save('/price-review', {
                propertyKey: p.key,
                expectedPrice: p.price,
                price: +price,
              })
              if (result) setSent(true)
              else setFailed(true)
            }}
          >
            <header>
              <h2>{t('sellerStudio.changePrice')}</h2>
              <button
                type="button"
                className="sy-round"
                onClick={close}
                disabled={saving}
                aria-label={t('ownerCrm.actions.close')}
              >
                <X size={20} />
              </button>
            </header>
            <strong>{p.title}</strong>
            <label>
              {t('sellerStudio.newPrice')} · {p.currency}
              <input
                required
                type="number"
                step="0.01"
                min="0.01"
                max="1000000000000"
                inputMode="decimal"
                value={price}
                disabled={saving}
                onChange={(ev) => setPrice(ev.target.value)}
              />
            </label>
            <small>{t('sellerStudio.priceNote')}</small>
            {failed && <p role="alert">{t('ownerCrm.errors.save')}</p>}
            <button className="sy-pill wide black" disabled={saving || !(price > 0) || +price === +p.price}>
              {t('sellerStudio.submitPrice')}
            </button>
          </form>
        </Dialog>
      )}
    </>
  )
}

function Support({ assets, label, action }) {
  return (
    <>
      <button className="sy-card sf-tile sf-large" onClick={openOwnerManagerChat}>
        <img src={assets + 'keys.webp'} alt="" />
        <h2>{label('support')}</h2>
        <ArrowUpRight />
      </button>
      {action('assistant', 'sy-pill black')}
      {['settings', 'plans', 'payments', 'wallet', 'drive', 'plugins'].map((k) => (
        <div key={k}>{action(k, 'sy-route')}</div>
      ))}
    </>
  )
}
