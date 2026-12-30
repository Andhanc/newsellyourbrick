import { useMemo, useState } from 'react'
import {
  ArrowDownLeft, ArrowUpRight, BedDouble, ChartNoAxesCombined, ChevronDown, ChevronLeft,
  ChevronRight, Banknote, Gavel, HandCoins, Info, KeyRound, ShoppingBag, Wallet, X,
} from 'lucide-react'
import { sellerRevenue } from '../utils/sellerRevenue'
import { sellerPaymentDays, sellerPaymentMonths } from '../utils/sellerPaymentDays'
import { useBottomSheetDrag } from '../hooks/useBottomSheetDrag'
import SellerRevenueDownload from './SellerRevenueDownload'
import './SellerPayments.css'

function paymentFormat(lang, currency) {
  return new Intl.NumberFormat(lang, {
    style: 'currency', currency, maximumFractionDigits: 2, minimumFractionDigits: 2,
    trailingZeroDisplay: 'stripIfInteger',
  })
}

function PaymentTotal({ amount, lang, currency }) {
  if (!/^[a-z]{3}$/i.test(currency)) {
    return <strong className="spay-total">{amount.toLocaleString(lang)} {currency}</strong>
  }
  const format = paymentFormat(lang, currency)
  const parts = format.formatToParts(amount)
  const length = format.format(amount).length
  return (
    <strong className="spay-total" style={{ '--digits': Math.max(9, length) }}>
      {parts.map(({ type, value }, i) => <span key={i} data-part={type}>{value}</span>)}
    </strong>
  )
}

function PaymentMark({ stay }) {
  const Icon = stay ? KeyRound : Banknote
  return <i className={stay ? 'spay-stay' : 'spay-sale'} aria-hidden="true"><Icon size={15} /></i>
}

function PaymentChart({ studio, report }) {
  const { t, lang, now, money } = studio
  const [offset, setOffset] = useState(() => {
    const current = sellerPaymentDays(report.rows, now)
    return current.total ? 0 : current.previous ?? 0
  })
  const [selection, selectDay] = useState(null)
  const { days, total, previous, next } = sellerPaymentDays(report.rows, now, offset)
  const peak = Math.max(...days.map((day) => day.total))
  const mixed = days.findIndex((day) => day.stays && day.sales)
  const selected = selection ?? (mixed >= 0 ? mixed : peak ? days.findLastIndex((day) => day.total > 0) : 6)
  const currency = /^[a-z]{3}$/i.test(report.currency) ? paymentFormat(lang, report.currency) : null
  const format = (cents) => currency ? currency.format(cents / 100) : money(cents / 100, report.currency, lang)
  const date = (d) => d.toLocaleDateString(lang, { day: 'numeric', month: 'short' })
  const changeWeek = (week) => {
    setOffset(week)
    selectDay(null)
  }
  const weekNav = (week, direction, Icon) => (
    <button
      type="button"
      aria-label={t('sellerStudio.paymentChart.' + direction)}
      disabled={week == null}
      onClick={() => changeWeek(week)}
    >
      <Icon size={18} />
    </button>
  )
  const period = offset
    ? date(days[0].date) + ' – ' + date(days[6].date) + ' ' + days[6].date.getFullYear()
    : t('sellerStudio.paymentChart.week')
  return (
    <>
      <div className="spay-week">
        {weekNav(previous, 'previous', ChevronLeft)}
        <div aria-live="polite">
          <b>{format(total)}</b>
          <span>{offset > 0 && <span aria-hidden="true">· </span>}{period}</span>
        </div>
        {weekNav(next, 'next', ChevronRight)}
      </div>
      <div className="spay-plot" data-empty={!peak}>
        <div className="spay-bars" role="group" aria-label={period}>
          {days.map((d, index) => (
            <button
              type="button"
              key={d.date.getTime()}
              aria-pressed={!!peak && selected === index}
              aria-label={d.date.toLocaleDateString(lang, { dateStyle: 'long' }) + ', ' + format(d.total)}
              onClick={() => selectDay(index)}
              disabled={!peak}
              style={{ '--level': peak ? d.total / peak : 0 }}
            >
              <span className="spay-bar" data-paid={d.total > 0} />
              <span className="spay-marks">
                {d.sales > 0 && <PaymentMark />}
                {d.stays > 0 && <PaymentMark stay />}
              </span>
              <span className="spay-date">{d.date.getDate()}</span>
            </button>
          ))}
        </div>
      </div>
      {!peak && (
        <p className="spay-empty">
          {report.rows.length ? t('ownerTest_analyticsNoData') : t('sellerStudio.revenue.empty')}
        </p>
      )}
    </>
  )
}

function PaymentSummary({ studio, reports, report, setCurrency }) {
  const { t, lang } = studio
  const [note, setNote] = useState(false)
  return (
    <section className="spay-summary">
      <div className="spay-caption">
        <button type="button" aria-expanded={note} onClick={() => setNote(!note)}>
          {t('sellerStudio.paymentChart.total')} <Info size={15} />
        </button>
        {reports.length > 1 && (
          <label>
            {report.currency} <ChevronDown size={14} />
            <select
              aria-label={t('ownerExcel_colCurrency')}
              value={report.currency}
              onChange={(e) => setCurrency(e.target.value)}
            >
              {reports.map((r) => <option key={r.currency}>{r.currency}</option>)}
            </select>
          </label>
        )}
      </div>
      {note && <p className="spay-note">{t('sellerStudio.revenue.note')}</p>}
      <PaymentTotal amount={report.total} lang={lang} currency={report.currency} />
      <PaymentChart studio={studio} report={report} key={report.currency} />
    </section>
  )
}

function SharesIcon({ size }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path fill="var(--oc-tiffany, #0099a9)" d="M11 3a10 10 0 1 0 10 10H11Z" />
      <path fill="#c6cbd3" d="M13 1a10 10 0 0 1 10 10H13Z" />
    </svg>
  )
}

const sourceIcons = {
  auction: Gavel,
  buy_now: ShoppingBag,
  shares: SharesIcon,
  debt: HandCoins,
  test_drive: BedDouble,
}

function PaymentHistory({ studio, group, currency, close }) {
  const { Dialog, t, lang, property } = studio
  const drag = useBottomSheetDrag({ isOpen: true, visible: true, requestClose: close, dismissOnly: true })
  const title = t('ownerCrm.channel.' + group.channel)
  const Icon = sourceIcons[group.channel]
  const formatter = paymentFormat(lang, currency)
  const format = (cents) => formatter.format(cents / 100)
  const monthLabel = new Intl.DateTimeFormat(lang, { month: 'long', year: 'numeric' })
  const dayLabel = new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short' })
  return (
    <Dialog label={title + ' · ' + t('sellerStudio.ledger')} close={close} drag={drag}>
      <div className="spay-head">
        <div className="spay-source-title">
          <span className="spay-symbol"><Icon size={22} /></span>
          <h2>{title}</h2>
          <button type="button" className="sy-round" onClick={close} aria-label={t('ownerCrm.actions.close')}>
            <X size={20} />
          </button>
        </div>
        <PaymentTotal amount={group.amount} currency={currency} lang={lang} />
        <small>{property?.title || t('osa_allProperties')} · {t('sellerStudio.revenue.period')}</small>
      </div>
      <div className="spay-history">
        <h3>{t('sellerStudio.ledger')} <span>{group.items.length}</span></h3>
        {group.months.map((month) => (
          <section key={month.key}>
            <h4>
              <span>{month.date ? monthLabel.format(month.date) : t('buyerCabinet_historyDateUnknown')}</span>
              <b>{format(month.cents)}</b>
            </h4>
            <ul>
              {month.rows.map((row, i) => (
                <li key={i}>
                  <span className="spay-received"><ArrowDownLeft size={19} /></span>
                  <div>
                    <strong>{row.title || t('ownerExcel_colObject')}</strong>
                    {row.date && <small>{dayLabel.format(row.date)}</small>}
                  </div>
                  <b>+{format(row.cents)}</b>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Dialog>
  )
}

function IncomeSources({ studio, report }) {
  const { t, lang, now } = studio
  const [channel, select] = useState(null)
  const groups = useMemo(() => report.groups
    .filter((group) => group.items.length)
    .sort((a, b) => b.amount - a.amount)
    .map((group) => ({ ...group, months: sellerPaymentMonths(group.items) })), [report])
  const selected = groups.find((group) => group.channel === channel)
  if (!groups.length) return null
  const formatter = paymentFormat(lang, report.currency)
  const year = new Date(now).getFullYear()
  return (
    <section className="spay-group spay-sources">
      <div className="spay-source-title">
        <h2>{t('sellerStudio.paymentChart.sources')}</h2>
        <small>{t('sellerStudio.revenue.period')}</small>
      </div>
      {groups.map((group) => {
        const Icon = sourceIcons[group.channel]
        const latest = group.months[0].rows[0].date
        return (
          <button type="button" className="sy-card spay-source" key={group.channel}
            aria-haspopup="dialog" onClick={() => select(group.channel)}>
            <span
              className="spay-ring"
              aria-hidden="true"
              style={group.channel === 'shares' ? { background: 'none' } : { '--share': group.fraction * 100 + '%' }}
            >
              <span className="spay-symbol"><Icon size={21} /></span>
            </span>
            <span className="spay-source-detail">
              <span className="spay-source-line">
                <strong>{t('ownerCrm.channel.' + group.channel)}</strong>
                <b>{formatter.format(group.amount)}</b>
              </span>
              <small>
                {latest ? t('sellerStudio.paymentChart.latest', {
                  date: latest.toLocaleDateString(lang, latest.getFullYear() === year
                    ? { day: 'numeric', month: 'short' }
                    : { dateStyle: 'short' }),
                }) : t('buyerCabinet_historyDateUnknown')}
              </small>
            </span>
            <ChevronRight size={17} />
          </button>
        )
      })}
      {selected && (
        <PaymentHistory studio={studio} group={selected} currency={report.currency} close={() => select(null)} />
      )}
    </section>
  )
}

export default function SellerPayments({ studio }) {
  const { t, lang, data, property, money, date, deadlines, deadline, choose, nav, label } = studio
  const [currency, setCurrency] = useState('')
  const reports = useMemo(() => sellerRevenue(data.inbound, property), [data.inbound, property])
  if (!data.sellerId) return null
  const report = reports.find((r) => r.currency === currency) || reports[0]
  const due = deadlines.filter((d) => d.type === 'deposit' && (!property || d.p.key === property.key))
  const pending = data.inbound.filter((e) =>
    (!property || e.propertyKey === property.key) &&
    (e.stage === 'reserved' || (e.kind === 'winner' && e.stage === 'working' && !e.dueAt)),
  )
  const sections = [
    ['wallet', Wallet],
    ['forecast', ChartNoAxesCombined],
  ]
  return (
    <>
      <PaymentSummary studio={studio} reports={reports} report={report} setCurrency={setCurrency} />
      {studio.properties.length > 0 && choose}
      <IncomeSources studio={studio} report={report} key={report.currency} />
      {(due.length > 0 || pending.length > 0) && (
        <section className="spay-group">
          <h2>{t('sellerStudio.paymentChart.pending')}</h2>
          {due.map(deadline)}
          {pending.map((e) => (
            <article key={e.key} className="sy-card spay-entry">
              <small>{e.title} · {date(e.createdAt, false)}</small>
              <strong>{money(e.amount, e.currency, lang)}</strong>
              <small>{t('sellerStudio.amount')} · {t('ownerCrm.channel.' + e.channel)}</small>
              <b>{t('ownerCrm.status.' + e.status, { defaultValue: t('ownerCrm.stage.' + e.stage) })}</b>
            </article>
          ))}
        </section>
      )}
      <div className="spay-links">
        {sections.map(([key, Icon]) => (
          <button
            type="button"
            key={key}
            className="sy-card"
            onClick={() => nav(key, key === 'forecast' ? property?.key : undefined)}
          >
            <span><Icon size={21} /></span>
            <b>{label(key)}</b>
            <ArrowUpRight size={18} />
          </button>
        ))}
      </div>
      <SellerRevenueDownload studio={studio} report={report} className="sy-tool__primary spay-download" />
    </>
  )
}
