import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Building2, ScanSearch } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { openSellerValuationLink } from '../services/sellerValuationApi'
import './SellerValuationResults.css'

function webUrl(value) {
  try {
    const url = new URL(value)
    return ['https:', 'http:'].includes(url.protocol) && !url.username && !url.password ? url.href : null
  } catch {
    return null
  }
}

function currencyAmount(locale, amount, currency) {
  if (!Number.isFinite(amount) || !/^[A-Z]{3}$/.test(currency || '')) return ''
  return new Intl.NumberFormat(locale, { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount)
}

export function SellerValuationPrice({ result }) {
  const { t, i18n } = useTranslation()
  if (!result?.estimate) {
    return result?.verifiedCount != null
      ? <div className="syb-valuation-price"><span>{t('ownerValuation.noEstimate')}</span></div>
      : null
  }
  const { mid, low, high, currency, expectedDealPrice, difference, negotiationPercent } = result.estimate
  const locale = i18n.resolvedLanguage || i18n.language
  const price = currencyAmount(locale, mid, currency)
  if (!price) return null

  return (
    <div className="syb-valuation-price">
      <span>{t('ownerValuation.market.ask')}</span>
      <strong>{price}</strong>
      {Number.isFinite(expectedDealPrice) && <>
        <span>{t('ownerValuation.market.deal')} · {currencyAmount(locale, expectedDealPrice, currency)}</span>
        <small>{t('ownerValuation.market.gap')} · {currencyAmount(locale, difference, currency)} · {new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(negotiationPercent / 100)}</small>
        <small>{t('ownerValuation.market.forecast')}</small>
      </>}
      <small>{t('ownerValuation.estimateRange', {
        low: currencyAmount(locale, low, currency), high: currencyAmount(locale, high, currency),
      })}</small>
    </div>
  )
}

export function SellerValuationSources({ sources }) {
  const { t } = useTranslation()
  const links = (sources || []).flatMap(({ url, title }) => {
    const href = webUrl(url)
    return href ? [{ href, title: title || new URL(href).hostname }] : []
  })
  if (!links.length) return null
  return (
    <details className="syb-valuation-sources">
      <summary>{t('ownerValuation.sourcesTitle')}</summary>
      <ul>
        {links.map(({ href, title }) => (
          <li key={href}>
            <a href={href} target="_blank" rel="noopener noreferrer" onClick={(event) => openSellerValuationLink(event, href)}>{title}</a>
          </li>
        ))}
      </ul>
    </details>
  )
}

function ActiveValuationTasks({ progress }) {
  const { t } = useTranslation()
  const [offset, setOffset] = useState(0)
  const running = (progress?.agents || []).filter(({ status }) => status === 'running')
  const count = running.length
  const activeTasks = count > 2 ? [running[offset % count], running[(offset + 1) % count]] : running

  useEffect(() => {
    if (count <= 2 || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
    const timer = window.setInterval(() => setOffset((current) => current + 1), 2200)
    return () => window.clearInterval(timer)
  }, [count])

  return (
    <div className="syb-valuation-tasks">
      <p className="syb-valuation-tasks__status" role="status">{t('ownerValuation.searchingListings')}</p>
      <ul className="syb-valuation-tasks__list">
        {activeTasks.map(({ id, task }) => (
          <li key={`${id}:${task}`}>
            <ScanSearch size={15} aria-hidden="true" />
            <span>{t(`ownerAssistantTeam.task.${task}`)}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}

function ValuationListing({ listing, href }) {
  const { t, i18n } = useTranslation()
  const [imageFailed, setImageFailed] = useState(false)
  const image = webUrl(listing.imageUrl)
  const price = currencyAmount(i18n.resolvedLanguage || i18n.language, listing.price, listing.currency)
  return (
    <a
      className="syb-valuation-listing"
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={[listing.title, price, t('ownerValuation.openOriginal')].filter(Boolean).join(', ')}
      onClick={(event) => openSellerValuationLink(event, href)}
    >
      {image && !imageFailed ? (
        <img src={image} alt="" draggable={false} referrerPolicy="no-referrer" onError={() => setImageFailed(true)} />
      ) : <Building2 className="syb-valuation-listing__placeholder" size={28} aria-hidden="true" />}
      <span className="syb-valuation-listing__price">{price}</span>
    </a>
  )
}

export function SellerValuationLoading({ progress, positionRef }) {
  const railRef = useRef(null)

  useLayoutEffect(() => {
    const rail = railRef.current
    const transcript = rail?.closest('.chat-widget__messages')
    if (!transcript) return

    const rememberPosition = () => {
      const bounds = transcript.getBoundingClientRect()
      const preview = rail.getBoundingClientRect()
      positionRef.current = preview.bottom > bounds.top && preview.top < bounds.bottom ? preview.top : null
    }
    transcript.addEventListener('scroll', rememberPosition, { passive: true })
    window.addEventListener('resize', rememberPosition)
    transcript.scrollTo({
      top: transcript.scrollHeight,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    })
    rememberPosition()

    return () => {
      transcript.removeEventListener('scroll', rememberPosition)
      window.removeEventListener('resize', rememberPosition)
    }
  }, [positionRef])

  return (
    <div className="syb-valuation-loading">
      <div ref={railRef} className="syb-valuation-rail syb-valuation-rail--skeleton" aria-hidden="true">
        {[0, 1, 2].map((index) => <div className="syb-valuation-skeleton" key={index} />)}
      </div>
      <ActiveValuationTasks progress={progress} />
    </div>
  )
}

export function SellerValuationListings({ result, resultId, loadingPositionRef }) {
  const { t } = useTranslation()
  const railRef = useRef(null)
  const listings = (result?.comparables || []).flatMap((listing) => {
    const href = webUrl(listing.url)
    return href ? [{ listing, href }] : []
  })
  const hasListings = listings.length > 0

  useLayoutEffect(() => {
    const rail = railRef.current
    const fromTop = loadingPositionRef.current
    loadingPositionRef.current = null
    if (!rail) return

    rail.scrollLeft = 0
    if (fromTop == null || window.matchMedia('(prefers-reduced-motion: reduce)').matches || !rail.animate) return
    const distance = fromTop - rail.getBoundingClientRect().top
    const transition = rail.animate(
      [{ transform: `translateY(${distance}px)`, opacity: 0.68 }, { transform: 'translateY(0)', opacity: 1 }],
      { duration: 560, easing: 'cubic-bezier(.2,.74,.2,1)' },
    )
    return () => transition.cancel()
  }, [hasListings, resultId, loadingPositionRef])

  if (!hasListings) return null
  return (
    <div className="syb-valuation-stage">
      <div ref={railRef} className="syb-valuation-rail" role="group" aria-label={t('ownerValuation.comparablesTitle')}>
        {listings.map(({ listing, href }) => <ValuationListing key={href} listing={listing} href={href} />)}
      </div>
    </div>
  )
}
