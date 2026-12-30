import { useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { CalendarDays, ChevronDown, House, LockKeyhole, TrendingUp } from 'lucide-react'
import BuyerSheetShell from '../components/buyer-mobile/BuyerSheetShell'
import { requestSellerCrm } from '../services/sellerCrmApi'
import { publicAsset } from '../utils/publicAsset'
import { boostPlanDetails, boostPrices } from '../utils/listingBoost'
import './SellerPromotion.css'

const plans = Object.keys(boostPrices).map(Number)
const stages = [
  ['select', House],
  ['duration', CalendarDays],
  ['rise', TrendingUp],
]

export default function SellerPromotion({ studio, needsLogin, signIn }) {
  const { t, i18n } = useTranslation()
  const { properties, getToken, highlight, data, Photo, nav, lang } = studio
  const [query, setQuery] = useSearchParams()
  const session = query.get('boost_session')
  const cancelled = Number(query.get('boost_cancel'))
  const [open, setOpen] = useState(plans.includes(cancelled))
  const [selected, setSelected] = useState(highlight)
  const [days, setDays] = useState(plans.includes(cancelled) ? cancelled : plans[0])
  const [summary, setSummary] = useState(null)
  const [status, setStatus] = useState('')
  const [retry, setRetry] = useState(0)
  const [paying, setPaying] = useState(false)
  const [checkoutError, setCheckoutError] = useState(false)
  const submitting = useRef(false)
  const copy = (key, values) => t('sellerStudio.promo.' + key, values)
  const price = (length) => studio.money(boostPrices[length] / 100, 'EUR', lang)
  const number = (value) => value.toLocaleString(i18n.language, { maximumFractionDigits: 1 })

  useEffect(() => {
    if (needsLogin || !data.sellerId) return
    const controller = new AbortController()
    const { signal } = controller
    async function refresh() {
      if (session) {
        setStatus('checking')
        try {
          await requestSellerCrm('/promotion/confirm', {
            getToken,
            signal,
            method: 'POST',
            body: { id: session },
          })
          if (signal.aborted) return
          setStatus('paid')
          const next = new URLSearchParams(query)
          next.delete('boost_session')
          setQuery(next, { replace: true })
          return
        } catch {
          if (!signal.aborted) setStatus('pending')
          return
        }
      }
      try {
        const result = await requestSellerCrm('/promotion', { getToken, signal })
        if (!signal.aborted) {
          setSummary(result)
          setStatus((s) => (s === 'paid' ? s : ''))
        }
      } catch {
        if (!signal.aborted) setStatus('failed')
      }
    }
    refresh()
    return () => controller.abort()
  }, [getToken, data, needsLogin, query, retry, session, setQuery])

  useEffect(() => {
    const reset = () => {
      submitting.current = false
      setPaying(false)
    }
    window.addEventListener('pageshow', reset)
    return () => window.removeEventListener('pageshow', reset)
  }, [])

  const ranks = new Map(summary?.positions?.map((entry) => [entry.key, entry]))
  const eligible = properties.filter((p) => ranks.has(p.key))
  const listing = eligible.find((p) => p.key === selected) || eligible[0]
  const current = ranks.get(listing?.key)
  const activeUntil = current?.until && new Date(current.until).toLocaleDateString(lang)
  const loading = !summary && !needsLogin && (!status || status === 'paid' || status === 'checking')

  const problem = status === 'pending' || status === 'failed'

  function choosePlan(length) {
    setDays(length)
    setCheckoutError(false)
  }

  async function checkout() {
    if (!listing || submitting.current) return
    submitting.current = true
    setPaying(true)
    setCheckoutError(false)
    try {
      const result = await requestSellerCrm('/promotion/checkout', {
        getToken,
        method: 'POST',
        body: { propertyKey: listing.key, days },
      })
      const url = new URL(result.url)
      if (url.origin !== 'https://checkout.stripe.com') throw new Error('Invalid Checkout URL')
      window.location.assign(url.href)
    } catch {
      submitting.current = false
      setPaying(false)
      setCheckoutError(true)
    }
  }

  return (
    <article className="sb-page sy-tool">
      <img className="sy-tool__hero" src={publicAsset('images/seller-studio/promotion-hero.webp')} width="840" height="672" alt="" />
      <section className="sb-position" aria-live="polite">
        <h1>{copy('average')}</h1>
        <strong>{summary?.average != null ? number(summary.average) : '—'}</strong>
        <p>{copy(needsLogin ? 'signInRank' : summary && !eligible.length ? 'empty' : 'scope')}</p>
      </section>
      <section className="sb-guide">
        <h2>{copy('how')}</h2>
        <ol>
          {stages.map(([key, Icon]) => (
            <li key={key}>
              <span aria-hidden="true"><Icon size={22} /></span>
              <div>
                <h3>{copy(key)}</h3>
                <p>{copy(key + 'Text', { shortPrice: price(15), longPrice: price(45) })}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>
      {status && (
        <p className="sb-message" role="status">
          {copy(status)}
        </p>
      )}
      <button
        type="button"
        className="sy-tool__primary"
        aria-haspopup={problem ? undefined : 'dialog'}
        disabled={status === 'checking'}
        onClick={() => {
          if (problem) {
            setStatus('')
            setRetry((n) => n + 1)
            return
          }
          setCheckoutError(false)
          setOpen(true)
        }}
      >
        {problem ? t('ownerCrm.actions.retry') : copy('cta')}
      </button>
      <BuyerSheetShell
        isOpen={open}
        onClose={() => setOpen(false)}
        titleId="sb-title"
        className="sb-sheet"
        dismissible={!paying}
      >
        <h2 id="sb-title">{t('sellerStudio.promotion')}</h2>
        {loading ? (
          <p>{t('sellerStudio.loading')}</p>
        ) : problem ? (
          <button className="sb-pay" onClick={() => setRetry((n) => n + 1)}>
            {t('ownerCrm.actions.retry')}
          </button>
        ) : !listing && !needsLogin ? (
          <>
            <p>{copy('empty')}</p>
            <button
              type="button"
              className="sb-pay"
              onClick={() => nav(properties.length ? 'portfolio' : 'add')}
            >
              {studio.label(properties.length ? 'portfolio' : 'add')}
            </button>
          </>
        ) : (
          <>
            <p className="sb-intro">{copy('intro')}</p>
            <fieldset className="sb-period" disabled={paying}>
              <legend>{copy('period')}</legend>
              <div>
                {plans.map((length) => (
                  <button type="button" key={length} aria-pressed={days === length} onClick={() => choosePlan(length)}>
                    {copy('days', { days: length })}
                  </button>
                ))}
              </div>
            </fieldset>
            <fieldset className="sb-budgets" disabled={paying}>
              <legend>{copy('budget')}</legend>
              {plans.slice().reverse().map((length) => {
                const { daily, comparison, discount } = boostPlanDetails(length)
                const art = length === plans[0] ? 'plane' : 'rocket'
                return (
                  <label key={length}>
                    <input
                      type="radio"
                      name="boost-days"
                      value={length}
                      checked={days === length}
                      onChange={() => choosePlan(length)}
                    />
                    {discount > 0 && <span className="sb-saving">−{discount}%</span>}
                    <strong>
                      {price(length)}
                      {discount > 0 && <span className="sb-duration">{copy('days', { days: length })}</span>}
                    </strong>
                    <span className="sb-terms">
                      {discount > 0 && <s>{studio.money(comparison / 100, 'EUR', lang)}</s>}
                      {discount > 0 && ' ' + (length / plans[0]) + ' × '}
                      {copy('days', { days: discount > 0 ? plans[0] : length })}
                    </span>
                    <span className="sb-daily">{copy('daily')}</span>
                    <b>{studio.money(daily / 100, 'EUR', lang)}</b>
                    <img alt="" src={publicAsset('images/seller-studio/boost-' + art + '.svg')} />
                  </label>
                )
              })}
            </fieldset>
            {needsLogin ? (
              <p>{copy('signIn')}</p>
            ) : (
              <>
                <div className="sb-choice">
                  <Photo p={listing} />
                  <div>
                    <strong>{listing.title || '#' + listing.id}</strong>
                    <small>{copy('rank', { rank: current.rank })}</small>
                  </div>
                  <ChevronDown size={20} aria-hidden="true" />
                  <select
                    id="sb-listing"
                    aria-label={t('ownerCrm.labels.property')}
                    disabled={paying}
                    value={listing.key}
                    onChange={(e) => {
                      setSelected(e.target.value)
                      setCheckoutError(false)
                    }}
                  >
                    {eligible.map((p) => (
                      <option key={p.key} value={p.key}>
                        {[p.title || '#' + p.id, p.location, copy('rank', { rank: ranks.get(p.key).rank })]
                          .filter(Boolean)
                          .join(' · ')}
                      </option>
                    ))}
                  </select>
                </div>
                {activeUntil && <small>{copy('active', { date: activeUntil })}</small>}
              </>
            )}
            {checkoutError && <p role="alert">{copy('paymentError')}</p>}
            <button
              type="button"
              disabled={paying}
              className="sb-pay"
              onClick={
                needsLogin
                  ? () => {
                      setOpen(false)
                      signIn()
                    }
                  : checkout
              }
            >
              <LockKeyhole size={16} />
              {needsLogin
                ? t('ownerValuation.signIn')
                : paying
                  ? copy('opening')
                  : copy('pay', { price: price(days) })}
            </button>
          </>
        )}
      </BuyerSheetShell>
    </article>
  )
}
