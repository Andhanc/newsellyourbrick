import { useMemo, useState } from 'react'
import { Calculator, ChartPie, ChevronDown, CircleHelp, Gavel, KeyRound, ScrollText, ShoppingBag, Wallet } from 'lucide-react'
import { localDate } from '../utils/sellerStudio'
import { publicAsset } from '../utils/publicAsset'
import SellerRevenueDownload from './SellerRevenueDownload'
import { sellerRevenue } from '../utils/sellerRevenue'
import './SellerRevenue.css'

const categories = {
  auction: [Gavel, '#006270'],
  buy_now: [ShoppingBag, '#059eaa'],
  shares: [ChartPie, '#36d1c3'],
  debt: [ScrollText, '#63bbd0'],
  test_drive: [KeyRound, '#eab45a'],
}

function Distribution({ groups }) {
  let end = 0
  const stops = groups.filter(g => g.amount).map(({ channel, fraction }) => {
    const start = end
    end += fraction * 100
    return categories[channel][1] + ' ' + start + '% ' + end + '%'
  })
  return (
    <div className="sr-ring" aria-hidden="true" style={{ background: stops.length ? 'conic-gradient(' + stops.join(',') + ')' : undefined }}>
      <Wallet size={23} />
    </div>
  )
}

export default function SellerRevenue({ studio, children }) {
  const { property, data, choose, properties, t, lang, money } = studio
  const reports = useMemo(() => sellerRevenue(data.inbound, property), [data.inbound, property])
  const [showNote, setShowNote] = useState(false)
  const [selected, setSelected] = useState('')
  const report = reports.find(r => r.currency === selected) || reports[0]
  const { total, currency, groups } = report
  const formatted = value => money(value, currency, lang)
  const label = key => t('sellerStudio.revenue.' + key)

  return (
    <section className="sy-tool sr-revenue">
      <img className="sy-tool__hero" src={publicAsset('images/seller-studio/revenue-hero.webp')} width="840" height="672" alt="" />
      <div className="sr-filters">
        {properties.length > 0 && choose}
        {reports.length > 1 && (
          <select aria-label={t('ownerExcel_colCurrency')} value={currency} onChange={e => setSelected(e.target.value)}>
            {reports.map(r => <option key={r.currency}>{r.currency}</option>)}
          </select>
        )}
      </div>
      <div className="sr-total">
        <div>
          <h1>
            <button type="button" aria-expanded={showNote} onClick={() => setShowNote(!showNote)}>
              {label('total')} <CircleHelp size={16} />
            </button>
          </h1>
          <strong>{formatted(total)}</strong>
          <small>{label('period')}</small>
        </div>
        <Distribution groups={groups} />
      </div>
      {showNote && <p className="sr-note">{label('note')}</p>}
      {!total && <p className="sr-note">{label('empty')}</p>}
      <div className="sr-groups" key={currency}>
        {groups.map(({ channel, amount, fraction, items }) => {
          const [Icon, color] = categories[channel]
          const name = t('ownerCrm.channel.' + channel)
          const line = (
            <>
              <span className="sr-icon"><Icon size={19} /></span>
              <span className="sr-name">{name}<span className="sr-track"><i style={{ width: fraction * 100 + '%' }} /></span></span>
              <span className="sr-amount">
                {formatted(amount)}
                {!!amount && <small>{fraction.toLocaleString(lang, { style: 'percent', maximumFractionDigits: 2 })}</small>}
              </span>
              {!!amount && <ChevronDown size={16} />}
            </>
          )
          return items.length ? (
            <details className="sr-group" key={channel} style={{ '--sr-color': color }}>
              <summary>{line}</summary>
              <ul>
                {items.map((item, index) => (
                  <li key={index}>
                    <span>{item.title}<small>{Number.isFinite(Date.parse(item.date)) && localDate(item.date).toLocaleDateString(lang)}</small></span>
                    <b>{formatted(item.cents / 100)}</b>
                  </li>
                ))}
              </ul>
            </details>
          ) : <div className="sr-group sr-zero" key={channel} style={{ '--sr-color': color }}>{line}</div>
        })}
      </div>
      <SellerRevenueDownload studio={studio} report={report} className="sy-tool__primary" />
      <details className="sr-calculator">
        <summary><Calculator size={19} />{label('calculator')}<ChevronDown size={17} /></summary>
        <div>{children}</div>
      </details>
    </section>
  )
}
