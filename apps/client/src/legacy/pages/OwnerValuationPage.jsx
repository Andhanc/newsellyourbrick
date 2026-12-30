import { lazy, Suspense, useEffect, useId, useRef, useState } from 'react'
import { useAuth } from '@clerk/clerk-react'
import { useTranslation } from 'react-i18next'
import {
  GalleryHorizontalEnd, LayoutGrid, Waves, ArrowUp, ArrowUpRight, Building2, ChartNoAxesCombined, Info, ListChecks,
  ChevronDown, House, MapPin, Plus, ShieldCheck, Sparkles, Square, X, ScanSearch, TrendingUp, TrendingDown, Minus,
} from 'lucide-react'
import { publicAsset } from '../utils/publicAsset'
import SellerAssistantTeamProgress from '../components/SellerAssistantTeamProgress'
import SellerVoiceInput from '../components/SellerVoiceInput'
import { listSellerValuationProperties, openSellerValuationLink, requestSellerValuation, usesNativeSellerValuationSession } from '../services/sellerValuationApi'
import { clearOwnerValuationLoginDraft, readOwnerValuationLoginDraft, saveOwnerValuationLoginDraft } from '../utils/ownerValuationResume'
import SellerPriceDistribution from '../components/SellerPriceDistribution'
import './OwnerValuationPage.css'

const MAX_DRAFT_LENGTH = 2400
const MAX_HISTORY_MESSAGES = 11
const LoginModal = lazy(() => import('../components/LoginModal'))
const ERROR_KEYS = {
  valuation_auth_required: 'ownerValuation.error.auth',
  valuation_forbidden: 'ownerValuation.error.forbidden',
  valuation_rate_limited: 'ownerValuation.error.rateLimit',
  valuation_not_configured: 'ownerValuation.error.configuration',
  valuation_invalid_input: 'ownerValuation.error.input',
  valuation_unavailable: 'ownerValuation.error.unavailable',
  valuation_property_unavailable: 'ownerValuation.properties.unavailable',
}
const CONFIDENCE_KEYS = {
  low: 'ownerValuation.confidence.low',
  medium: 'ownerValuation.confidence.medium',
  high: 'ownerValuation.confidence.high',
}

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
  return new Intl.NumberFormat(locale, {
    style: 'currency', currency, maximumFractionDigits: 0,
  }).format(amount)
}

function percentImpact(locale, low, high) {
  const values = [low, high].filter(Number.isFinite)
  if (!values.length) return ''
  const formatter = new Intl.NumberFormat(locale, {
    style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero',
  })
  return [...new Set(values)].sort((a, b) => a - b).map((value) => formatter.format(value / 100)).join(' – ')
}

function AgentMark() {
  return <span className="ov-agent-mark"><Sparkles size={17} aria-hidden="true" /></span>
}

function ValuationAside({ estimate, locale, t }) {
  const low = estimate && currencyAmount(locale, estimate.low, estimate.currency)
  const high = estimate && currencyAmount(locale, estimate.high, estimate.currency)
  const mid = estimate && currencyAmount(locale, estimate.mid, estimate.currency)
  const pricePerSqm = estimate && currencyAmount(locale, estimate.pricePerSqm, estimate.currency)
  const confidence = CONFIDENCE_KEYS[estimate?.confidence]

  if (low && high) {
    return (
      <aside className="ov-aside ov-aside--estimate" aria-label={t('ownerValuation.estimateTitle')}>
        <div className="ov-aside__icon"><ChartNoAxesCombined size={20} aria-hidden="true" /></div>
        <h2>{t('ownerValuation.estimateTitle')}</h2>
        {mid && <strong className="ov-estimate__mid">{mid}</strong>}
        <p className="ov-estimate__range">{t('ownerValuation.estimateRange', { low, high })}</p>
        {(pricePerSqm || confidence) && (
          <dl className="ov-estimate__metrics">
            {pricePerSqm && <div><dt>{t('ownerValuation.pricePerArea')}</dt><dd>{pricePerSqm}</dd></div>}
            {confidence && <div><dt>{t('ownerValuation.confidenceLabel')}</dt><dd>{t(confidence)}</dd></div>}
          </dl>
        )}
        <p className="ov-aside__note"><Info size={15} aria-hidden="true" />{t('ownerValuation.estimateNote')}</p>
      </aside>
    )
  }

  return null
}

function ComparableCard({ comparable, href, locale, t }) {
  const [imageFailed, setImageFailed] = useState(false)
  const imageUrl = webUrl(comparable.imageUrl)
  const area = Number.isFinite(comparable.areaSqm)
    ? t('ownerValuation.areaValue', { area: new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(comparable.areaSqm) })
    : ''
  const price = currencyAmount(locale, comparable.price, comparable.currency)

  return (
    <a className="ov-comparable" href={href} target="_blank" rel="noopener noreferrer" onClick={(event) => openSellerValuationLink(event, href)}>
      <div className="ov-comparable__visual" aria-hidden="true">
        {imageUrl && !imageFailed ? (
          <img src={imageUrl} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setImageFailed(true)} />
        ) : <Building2 size={32} strokeWidth={1.45} />}
        <span className="ov-comparable__arrow"><ArrowUpRight size={17} /></span>
      </div>
      <div className="ov-comparable__body">
        <span className="ov-comparable__source">{comparable.source || new URL(href).hostname}</span>
        <h3>{comparable.title}</h3>
        {(comparable.location || area) && (
          <div className="ov-comparable__location">
            {comparable.location && <span><MapPin size={14} aria-hidden="true" />{comparable.location}</span>}
            {area && <span>{area}</span>}
          </div>
        )}
        {price && <strong>{price}</strong>}
        {comparable.reason && <p>{comparable.reason}</p>}
        <span className="ov-sr-only">{t('ownerValuation.openOriginal')}</span>
      </div>
    </a>
  )
}

function ValuationDetails({ result, locale, t }) {
  if (!result) return null
  const { adjustments = [], comparables = [], sources = [] } = result
  const listingLinks = comparables.map((item) => ({ item, href: webUrl(item.url) })).filter(({ href }) => href)
  const sourcesWithLinks = sources.map((item) => ({ item, href: webUrl(item.url) })).filter(({ href }) => href)

  return (
    <>
      {listingLinks.length > 0 && (
        <section className="ov-results">
          <h2>{t('ownerValuation.comparablesTitle')}</h2>
          <p>{t('ownerValuation.comparablesIntro')}</p>
          <div className="ov-comparables">
            {listingLinks.map(({ item, href }) => <ComparableCard key={href} comparable={item} href={href} locale={locale} t={t} />)}
          </div>
        </section>
      )}
      {adjustments.length > 0 && (
        <section className="ov-results">
          <h2>{t('ownerValuation.adjustmentsTitle')}</h2>
          <ul className="ov-adjustments">
            {adjustments.map(({ title, explanation, lowPct, highPct }, index) => {
              const impact = percentImpact(locale, lowPct, highPct)
              const negative = [lowPct, highPct].filter(Number.isFinite).every((value) => value <= 0)
              return (
                <li key={`${title}-${index}`}>
                  <div><h3>{title}</h3>{explanation && <p>{explanation}</p>}</div>
                  {impact && <span className={negative ? 'ov-impact ov-impact--lower' : 'ov-impact'}>{impact}</span>}
                </li>
              )
            })}
          </ul>
        </section>
      )}
      {sourcesWithLinks.length > 0 && (
        <section className="ov-results">
          <h2>{t('ownerValuation.sourcesTitle')}</h2>
          <ul className="ov-sources">
            {sourcesWithLinks.map(({ item, href }) => (
              <li key={href}>
                <a href={href} target="_blank" rel="noopener noreferrer" onClick={(event) => openSellerValuationLink(event, href)}>
                  {item.title || new URL(href).hostname}<ArrowUpRight size={15} aria-hidden="true" />
                </a>
                {item.summary && <p>{item.summary}</p>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}

const stages = ['reading', 'looking', 'checking', 'matching', 'pricing']

function MarketProgress({ progress, t }) {
  const started = progress?.agents?.filter((a) => a.status !== 'waiting') || []
  const current =
    started.some((a) => a.task === 'draft') || progress?.phase === 'finished'
      ? 4
      : started.some((a) => a.id === 'review')
        ? 3
        : started.some((a) => a.id === 'verify')
          ? 2
          : started.some((a) => a.id.startsWith('research-'))
            ? 1
            : 0
  const label = t('ownerValuation.market.' + stages[current])
  return (
    <section className="om-loading">
      <div className="om-banner">
        <div className="om-line" role="status">
          <ScanSearch size={22} />
          <strong>{label}</strong>
          <small>{current + 1} / 5</small>
        </div>
        <div
          className="om-track"
          role="progressbar"
          aria-label={label}
          aria-valuemin={0}
          aria-valuenow={current + 1}
          aria-valuemax={5}
        >
          {stages.map((key, i) => (
            <i key={key} data-state={i < current ? 'done' : i === current ? 'active' : 'waiting'} />
          ))}
        </div>
        <div className="om-ghost" aria-hidden="true">
          <i />
          <i />
        </div>
      </div>
      <div className="om-panel" aria-hidden="true">
        {[0, 1, 2].map((n) => (
          <div className="om-ghost-row" key={n}>
            <i />
            <div>
              <i />
              <i />
              <i />
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}

function MarketListing({ item, index, locale, t, district }) {
  const [failed, setFailed] = useState(false)
  const photo = webUrl(item.imageUrl)
  const href = webUrl(item.url)
  if (!href) return null
  const host = new URL(href).hostname.replace(/^www\./, '').replace(/^.+\.tecnocasa\.es$/, 'tecnocasa.es')
  return (
    <a className="om-listing" id={'om-listing-' + (index + 1)} href={href} target="_blank"
      rel="noopener noreferrer" onClick={(event) => openSellerValuationLink(event, href)}
      style={{ '--delay': Math.min(index, 6) * 55 + 'ms' }}>
      <div className="om-photo">
        {photo && !failed ? (
          <img src={photo} alt="" referrerPolicy="no-referrer" loading="lazy" onError={() => setFailed(true)} />
        ) : <Building2 size={54} aria-hidden="true" />}
        <div className="om-badges">
          <span>{index + 1} · {host}</span><ArrowUpRight size={29} />
        </div>
        <div className="om-caption">
          <strong>{currencyAmount(locale, item.price, item.currency)}</strong>
          <div>{t('ownerValuation.areaValue', { area: item.areaSqm.toLocaleString(locale) })} · {currencyAmount(locale, item.pricePerSqm, item.currency)}{t('ownerValuation.market.perUnit')}</div>
          <div><MapPin size={14} />{district || item.location}</div>
        </div>
      </div>
      {item.view !== 'unknown' && item.view && <b>{t('ownerValuation.market.view')} · {t('ownerValuation.market.' + item.view)}</b>}
      {item.viewAdjustmentPercent !== 0 && Number.isFinite(item.viewAdjustmentPercent) && (
        <b>{t('ownerValuation.market.viewEffect')} {percentImpact(locale, item.viewAdjustmentPercent)}</b>
      )}
      {item.reason && <p>{item.reason}</p>}
      <span className="ov-sr-only">{item.title} · {t('ownerValuation.openOriginal')}</span>
    </a>
  )
}

function MarketReport({ result, locale, t, property }) {
  const { estimate, subject, comparables = [], adjustments = [], sources = [] } = result
  const copy = (key, opts) => t('ownerValuation.market.' + key, opts)
  const money = (n) => currencyAmount(locale, n, estimate?.currency)
  const area = subject && t('ownerValuation.areaValue', { area: subject.areaSqm.toLocaleString(locale) })
  const isFixed = property && !Number(property.is_auction) && !property.debt && !String(property.sale_type || '').includes('share')
  const listingPrice = isFixed && property.currency === estimate?.currency && Number(property.price) > 0
    ? Number(property.price) : null
  const diff = estimate && listingPrice ? listingPrice / estimate.mid - 1 : null
  const [discount, setDiscount] = useState(estimate?.negotiationPercent ?? 0)
  const [expanded, setExpanded] = useState(false)
  const rail = useRef(null)
  const custom = estimate && discount !== estimate.negotiationPercent
  const deal = custom ? Math.round(estimate.askingPrice * (1 - discount / 100)) : estimate?.expectedDealPrice
  const percent = (n) => new Intl.NumberFormat(locale, { style: 'percent', maximumFractionDigits: 1 }).format(n / 100)
  const viewAdjusted = comparables.some((item) => item.viewAdjustmentPercent)
  function jump(n) {
    const target = rail.current?.children[n - 1]
    target?.focus({ preventScroll: true })
    target?.scrollIntoView({
      block: 'center', inline: 'nearest',
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    })
  }
  return (
    <section className="om-report">
      {subject && <div className="om-locale"><MapPin size={16} />{subject.district}, {subject.city} · {area}</div>}
      {estimate ? (
        <>
          <div className="om-quote">
            <div className="om-prices">
              <div><small>{copy('ask')}</small><strong data-long={money(estimate.askingPrice).length > 11}>{money(estimate.askingPrice)}</strong></div>
              <div><small>{copy(custom ? 'scenario' : 'deal')}</small><strong>{money(deal)}</strong></div>
            </div>
            <div className="om-gap" aria-live="polite">
              <span>{copy('gap')}</span><b>{money(estimate.askingPrice - deal)} · {percent(discount)}</b>
            </div>
            <div className="om-negotiate">
              <label>
                {copy('discount')}
                <input type="range" min="0" max={Math.max(20, estimate.maxNegotiationPercent)} step="0.1" value={discount}
                  aria-valuetext={percent(discount)} onChange={(e) => setDiscount(Number(e.target.value))} />
              </label>
              <button type="button" aria-label={copy('reset')} title={copy('reset')} disabled={!custom} onClick={() => setDiscount(estimate.negotiationPercent)}>
                <Sparkles size={14} />{percent(estimate.negotiationPercent)}
              </button>
            </div>
            <p>{copy('forecast')}</p>
          </div>
          <section className="om-panel om-distribution">
            <h2>{copy('distribution')}<small>{comparables.length}</small></h2>
            <SellerPriceDistribution {...{ comparables, money, copy }} onSelect={jump} />
            <div className="om-metrics">
              <div><small>{t('ownerValuation.estimateTitle')}</small><strong>{money(estimate.low)} – {money(estimate.high)}</strong></div>
              <div><small>{t('ownerValuation.pricePerArea')}</small><strong>{money(estimate.pricePerSqm)}</strong></div>
            </div>
          </section>
        </>
      ) : <h2>{t('ownerValuation.noEstimate')}</h2>}
      {comparables.length > 0 && (
        <section className="om-comparables">
          <h2>
            {t('ownerValuation.comparablesTitle')}
            <button type="button" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
              {expanded ? <GalleryHorizontalEnd size={16} /> : <LayoutGrid size={16} />}
              {expanded ? copy('rail') : copy('all', { total: comparables.length })}
            </button>
          </h2>
          <div ref={rail} className="om-cards" data-expanded={expanded}>
            {comparables.map((item, index) => (
              <MarketListing key={item.url} {...{ item, index, locale, t }} district={subject?.district} />
            ))}
          </div>
        </section>
      )}
      <article className="om-panel om-explanation">
        <h2><Sparkles size={19} />{copy('analysis')}</h2>
        {diff !== null && <strong>
          {copy(Math.abs(diff) < 0.005 ? 'level' : diff > 0 ? 'above' : 'below', {
            price: money(listingPrice), percent: percent(Math.abs(diff) * 100),
          })}
        </strong>}
        <p>{result.message}</p>
        {estimate && (
          <>
            <div className="om-effect">
              <Waves size={18}/>{copy('viewEffect')}
              <b>{estimate.viewDelta > 0 ? '+' : ''}{money(estimate.viewDelta)}</b>
            </div>
            <p>{copy(viewAdjusted ? 'viewRule' : 'neutral')}</p>
            <details>
              <summary>{copy('method')}<ChevronDown size={16} /></summary>
              <p>{copy('formula', { unit: money(estimate.pricePerSqm), area })}</p>
              <p>{copy('dealRule')}</p>
              {!viewAdjusted && <p>{copy('viewRule')}</p>}
              <small>{t('ownerValuation.confidenceLabel')} · {t(CONFIDENCE_KEYS[estimate.confidence])}</small>
            </details>
          </>
        )}
      </article>
      {adjustments.length > 0 && (
        <section className="om-panel">
          <h2>{t('ownerValuation.adjustmentsTitle')}</h2>
          {adjustments.map(({ direction, explanation, title, references }, i) => {
            const Icon = direction === 'higher' ? TrendingUp : direction === 'lower' ? TrendingDown : Minus
            return (
              <article className="om-factor" data-tone={direction} key={i}>
                <div className="om-signal">
                  <Icon size={18} />
                </div>
                <div>
                  <strong>{title}</strong>
                  <p>{explanation}</p>
                  <div className="om-references">
                    <small>{copy(direction)}</small>
                    {references.map((n) => (
                      <button
                        type="button"
                        key={n}
                        aria-label={copy('jump', { n })}
                        onClick={() => jump(n)}
                      >
                        № {n}
                      </button>
                    ))}
                  </div>
                </div>
              </article>
            )
          })}
        </section>
      )}
      {sources.length > 0 && (
        <details className="om-panel">
          <summary>
            {t('ownerValuation.sourcesTitle')}
            <ChevronDown size={17} />
          </summary>
          {sources.map(
            (item) =>
              webUrl(item.url) && (
                <a
                  className="om-source"
                  key={item.url}
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => openSellerValuationLink(e, item.url)}
                >
                  {item.title}
                  <ArrowUpRight size={15} />
                </a>
              ),
          )}
        </details>
      )}
    </section>
  )
}

const residential = new Set([
  'apartment', 'apartments', 'house', 'villa', 'studio', 'penthouse', 'townhouse', 'duplex',
  'bungalow', 'chalet', 'cottage',
])

function ViewPicker({ value, onChange, t }) {
  return (
    <fieldset className="om-views">
      <legend>{t('ownerValuation.market.view')}</legend>
      {['none', 'sea', 'panoramic'].map((option) => (
        <button type="button" key={option} aria-pressed={value === option}
          onClick={() => onChange(value === option ? undefined : option)}>
          {t('ownerValuation.market.' + option)}
        </button>
      ))}
    </fieldset>
  )
}

function StudioValuationForm({ subjectView, setSubjectView, studio, property, setProperty, draft, setDraft, submit }) {
  const { t } = useTranslation()
  const copy = (key) => t('ownerValuation.studioForm.' + key)
  const dialog = useRef(null)
  const listings = studio.properties.filter((p) => residential.has(p.property_type))
  const sheetTitle = t('ownerValuation.methodTitle')

  function selectListing(event) {
    const listing = listings.find((p) => p.key === event.target.value)
    setSubjectView(undefined)
    setProperty(listing ? { ...listing, ref: listing.key } : null)
  }

  return (
    <form className="ov-start" onSubmit={submit}>
      <div className="ov-intro">
        <img src={publicAsset('images/sellyourbrick/about/mission-villa-960.webp')} alt="" />
        <div>
          <h1>{t('ownerValuation.title')}</h1>
          <p>{copy('intro')}</p>
        </div>
      </div>
      <label className="ov-field">
        {t('ownerCrm.labels.property')}
        <span className="ov-choice">
          <House size={20} aria-hidden="true" />
          <select value={property?.ref || ''} onChange={selectListing}>
            <option value="">{copy('newProperty')}</option>
            {listings.length ? (
              <optgroup label={t('ownerTest_navMyProperties')}>
                {listings.map((p) => (
                  <option key={p.key} value={p.key}>
                    {[p.title || '#' + p.id, p.location].filter(Boolean).join(' · ')}
                  </option>
                ))}
              </optgroup>
            ) : (
              <option disabled value="empty">{t('ownerValuation.properties.empty')}</option>
            )}
          </select>
          <ChevronDown size={20} aria-hidden="true" />
        </span>
      </label>
      <div className="ov-field">
        <div className="om-line">{copy('description')}
          <SellerVoiceInput className="om-dictate" onText={text=>setDraft(previous=>[previous.trim(),text.trim()].filter(Boolean).join(' ').slice(0,MAX_DRAFT_LENGTH))}/>
        </div>
        <textarea aria-label={copy('description')}
          placeholder={property ? t('ownerValuation.properties.placeholder') : copy('example')}
          value={draft}
          required={!property}
          rows={4}
          maxLength={MAX_DRAFT_LENGTH}
          onChange={(event) => setDraft(event.target.value)}
        />
      </div>
      <ViewPicker value={subjectView} onChange={setSubjectView} t={t} />
      <div className="ov-help">
        <small><ShieldCheck size={16} aria-hidden="true" />{copy('privacy')}</small>
        <button type="button" aria-haspopup="dialog" onClick={() => dialog.current.showModal()}>{copy('how')}</button>
      </div>
      <button type="submit" className="sy-pill wide black om-submit" disabled={!property && !draft.trim()}><Sparkles size={18}/>{copy('submit')}</button>
      <dialog className="sy-sheet ov-form-sheet" ref={dialog} aria-label={sheetTitle}
        onClick={(event) => { if (event.target === dialog.current) dialog.current.close() }}>
        <div>
          <div className="sy-heading">
            <strong>{sheetTitle}</strong>
            <button type="button" className="sy-round" aria-label={t('ownerCrm.actions.close')}
              onClick={() => dialog.current.close()}><X size={20} /></button>
          </div>
          {['search', 'compare', 'estimate'].map((step) => (
            <section key={step}>
              <strong>{t('ownerValuation.method.' + step)}</strong>
              <p>{t('ownerValuation.method.' + step + 'Detail')}</p>
            </section>
          ))}
        </div>
      </dialog>
    </form>
  )
}

export default function OwnerAssistantValuation({ initialRequest, studio }) {
  const { t, i18n } = useTranslation()
  const { getToken } = useAuth()
  const locale = (i18n.resolvedLanguage || i18n.language || 'en').split('-')[0]
  const headingId = useId()
  const inputId = useId()
  const helpId = useId()
  const inputRef = useRef(null)
  const scrollRef = useRef(null)
  const requestRef = useRef(null)
  const propertyRequestRef = useRef(null)
  const initialRequestRef = useRef(initialRequest)
  const [draft, setDraft] = useState(() => initialRequest?.draft || readOwnerValuationLoginDraft())
  const [subjectView, setSubjectView] = useState()
  const [messages, setMessages] = useState([])
  const [result, setResult] = useState(null)
  const [pending, setPending] = useState(false)
  const [errorKey, setErrorKey] = useState(null)
  const [cancelled, setCancelled] = useState(false)
  const [loginOpen, setLoginOpen] = useState(false)
  const [progress, setProgress] = useState(null)
  const [property, setProperty] = useState(() => studio?.property && residential.has(studio.property.property_type)
    ? { ...studio.property, ref: studio.property.key }
    : null)
  const [propertyPickerOpen, setPropertyPickerOpen] = useState(false)
  const [propertyPage, setPropertyPage] = useState(null)
  const [propertiesLoading, setPropertiesLoading] = useState(false)
  const [propertiesError, setPropertiesError] = useState(null)
  const hasConversation = messages.length > 0
  const canAdjustView = subjectView && result?.subject && result.subject.view !== subjectView
  const needsWebSignIn = (errorKey === ERROR_KEYS.valuation_auth_required || errorKey === ERROR_KEYS.valuation_forbidden)
    && !usesNativeSellerValuationSession()

  useEffect(() => () => {
    requestRef.current?.abort()
    requestRef.current = null
    propertyRequestRef.current?.abort()
    propertyRequestRef.current = null
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => {
      const request = initialRequestRef.current
      initialRequestRef.current = null
      if (!request?.auto || !request.draft) return
      setDraft('')
      void run([{ role: 'user', content: request.draft }])
    }, 0)
    return () => clearTimeout(timer)
  }, [])

  useEffect(() => {
    const area = scrollRef.current
    if (!area) return
    if (result?.verifiedCount != null) area.querySelector('.ov-result')?.scrollIntoView({ block: 'nearest' })
    else area.scrollTop = area.scrollHeight
  }, [messages, pending, errorKey, cancelled, result])

  async function run(nextMessages, selected = property) {
    if (requestRef.current) return
    const controller = new AbortController()
    requestRef.current = controller
    studio?.panel?.current?.scrollTo(0, 0)
    setMessages(nextMessages)
    setPending(true)
    setErrorKey(null)
    setCancelled(false)
    setResult(null)
    setProgress(null)
    try {
      const answer = await requestSellerValuation({
        locale, subjectView, messages: nextMessages.slice(-MAX_HISTORY_MESSAGES), propertyRef: selected?.ref,
      }, {
        getToken,
        signal: controller.signal,
        onProgress: (update) => {
          if (requestRef.current === controller) setProgress(update)
        },
      })
      if (requestRef.current !== controller) return
      setMessages([...nextMessages, { role: 'assistant', content: answer.message }])
      setResult(answer)
    } catch (error) {
      if (requestRef.current !== controller || controller.signal.aborted) return
      setErrorKey(ERROR_KEYS[error?.code] || 'ownerValuation.error.unavailable')
    } finally {
      if (requestRef.current === controller) {
        requestRef.current = null
        setPending(false)
      }
    }
  }

  function stop() {
    requestRef.current?.abort()
    requestRef.current = null
    setPending(false)
    setProgress(null)
    setCancelled(true)
    inputRef.current?.focus()
  }

  function reset() {
    clearOwnerValuationLoginDraft()
    requestRef.current?.abort()
    requestRef.current = null
    setPending(false)
    setErrorKey(null)
    setCancelled(false)
    setMessages([])
    setResult(null)
    setProgress(null)
    setDraft('')
    setProperty(null)
    setSubjectView(undefined)
    studio?.panel?.current?.scrollTo(0, 0)
    inputRef.current?.focus()
  }

  function submit(event) {
    event.preventDefault()
    const content = draft.trim().slice(0, MAX_DRAFT_LENGTH)
    if (!content && canAdjustView) {
      void run(messages.slice(0, -1))
      return
    }
    if ((!content && !(property && !hasConversation)) || requestRef.current) return
    clearOwnerValuationLoginDraft()
    setDraft('')
    const lastMessage = messages.at(-1)
    if (lastMessage?.role === 'user') {
      const combined = `${lastMessage.content}\n\n${content}`
      const revised = combined.length <= MAX_DRAFT_LENGTH ? combined : content
      void run([...messages.slice(0, -1), { role: 'user', content: revised }])
      return
    }
    void run([...messages, { role: 'user', content: content || t('ownerValuation.properties.request') }])
  }

  async function loadProperties(offset = 0) {
    if (propertyRequestRef.current) return
    const controller = new AbortController()
    propertyRequestRef.current = controller
    setPropertiesLoading(true)
    setPropertiesError(null)
    try {
      const page = await listSellerValuationProperties(offset, { getToken, signal: controller.signal })
      if (!controller.signal.aborted) setPropertyPage((previous) => ({
        ...page, properties: offset ? [...(previous?.properties || []), ...page.properties] : page.properties,
      }))
    } catch (error) {
      if (!controller.signal.aborted) setPropertiesError(ERROR_KEYS[error?.code] || 'ownerValuation.error.unavailable')
    } finally {
      if (propertyRequestRef.current === controller) {
        propertyRequestRef.current = null
        setPropertiesLoading(false)
      }
    }
  }

  function togglePropertyPicker() {
    setPropertyPickerOpen(!propertyPickerOpen)
    if (!propertyPickerOpen && !propertyPage) void loadProperties()
  }

  function openSellerSignIn() {
    const userMessages = messages.filter(({ role }) => role === 'user').map(({ content }) => content)
    saveOwnerValuationLoginDraft([...userMessages, draft.trim()].filter(Boolean).join('\n\n'))
    sessionStorage.setItem('login_modal_mode', 'login')
    sessionStorage.setItem('login_modal_user_role', 'seller')
    setLoginOpen(true)
  }

  if (studio && !hasConversation) {
    return (
      <StudioValuationForm subjectView={subjectView} setSubjectView={setSubjectView} studio={studio} property={property} setProperty={setProperty}
        draft={draft} setDraft={setDraft} submit={submit} />
    )
  }

  if (studio && pending)
    return <>
      <MarketProgress progress={progress} t={t}/>
      <button type="button" className="sy-pill" onClick={stop}><Square size={14}/>{t('ownerValuation.stop')}</button>
    </>

  if (studio)
    return (
      <>
        {result?.verifiedCount != null && <MarketReport result={result} locale={locale} t={t} property={property}/>}
        {result && result.verifiedCount == null && <article className="om-panel om-explanation">
          <h2><Sparkles size={19}/>{t('ownerValuation.market.clarify')}</h2>
          <p>{result.message}</p>
        </article>}
        {(errorKey || cancelled) && (
          <div className="sy-card sf-fields">
            <p role="alert">{t(errorKey || 'ownerValuation.cancelled')}</p>
            <button className="sy-pill" onClick={() => void run(messages)}>
              {t('ownerValuation.retry')}
            </button>
          </div>
        )}
        <form className="sf-fields om-follow" onSubmit={submit}>
          <ViewPicker value={subjectView ?? result?.subject?.view} onChange={setSubjectView} t={t} />
          <textarea
            ref={inputRef}
            aria-label={t('ownerValuation.inputLabel')}
            placeholder={t(property ? 'ownerValuation.properties.placeholder' : 'ownerValuation.placeholder')}
            disabled={pending}
            value={draft}
            maxLength={MAX_DRAFT_LENGTH}
            onChange={(e) => setDraft(e.target.value)}
          />
          <button type="submit" className="sy-pill wide black" disabled={!draft.trim() && !canAdjustView}>
            {t('ownerValuation.studioForm.submit')}
          </button>
          <button className="sy-pill" type="button" onClick={reset}>
            {t('ownerValuation.market.new')}
          </button>
        </form>
      </>
    )

  return (
    <main className="ov" aria-labelledby={headingId} data-started={hasConversation}>
      <header className="ov-heading">
        <div>
          <h1 id={headingId}>{t('ownerValuation.title')}</h1>
          {!hasConversation && <p>{t('ownerValuation.intro')}</p>}
        </div>
        {hasConversation && (
          <button type="button" className="ov-chat__reset" onClick={reset}>
            <Plus size={16} aria-hidden="true" /><span>{t('ownerValuation.newChat')}</span>
          </button>
        )}
      </header>
      <div className="ov-scroll" ref={scrollRef}>
        <div className="ov-chat__transcript" role="log" tabIndex={messages.length ? 0 : undefined} aria-label={t('ownerValuation.chatTitle')}>
          {messages.map(({ role, content }, index) => (
            <div className={`ov-message ov-message--${role}`} key={index}>
              {role === 'assistant' && <AgentMark />}
              <p className="ov-message__body">
                <span className="ov-sr-only">{role === 'assistant' ? t('ownerValuation.agent') : t('ownerValuation.you')}</span>
                {content}
              </p>
            </div>
          ))}
          {progress && pending && <SellerAssistantTeamProgress progress={progress} />}
          {pending && !progress && (
            <div className="ov-message ov-message--assistant ov-message--working" role="status">
              <AgentMark />
              <p className="ov-message__body"><span className="ov-working-dot" aria-hidden="true" />{t('ownerValuation.working')}</p>
            </div>
          )}
          {result?.verifiedCount != null && !result.estimate && (
            <div className="ov-chat__notice" role="status">{t('ownerValuation.noEstimate')}</div>
          )}
          {(errorKey || cancelled) && (
            <div className="ov-chat__notice">
              <p role={errorKey ? 'alert' : 'status'}>{t(errorKey || 'ownerValuation.cancelled')}</p>
              {needsWebSignIn ? (
                <button type="button" onClick={openSellerSignIn}>{t('ownerValuation.signIn')}</button>
              ) : (
                <button type="button" onClick={() => void run(messages)}>{t('ownerValuation.retry')}</button>
              )}
            </div>
          )}
        </div>
        {result && (
          <div className="ov-result">
            <ValuationAside estimate={result.estimate} locale={locale} t={t} />
            <ValuationDetails result={result} locale={locale} t={t} />
          </div>
        )}
      </div>
      {!hasConversation && (
        <div className="ov-examples">
          <button type="button" onClick={togglePropertyPicker} aria-expanded={propertyPickerOpen}>
            <ListChecks size={16} aria-hidden="true" />{t('ownerValuation.properties.choose')}
          </button>
        </div>
      )}
      {!hasConversation && propertyPickerOpen && (
        <div className="ov-properties" aria-label={t('ownerValuation.properties.choose')}>
          {propertyPage?.properties.map((item) => (
            <button key={item.ref} type="button" aria-pressed={property?.ref === item.ref} onClick={() => {
              setProperty(item)
              setPropertyPickerOpen(false)
            }}>
              <Building2 size={16} aria-hidden="true" />
              <span>{item.title}</span>
              {Number.isFinite(item.area) && <small>{t('ownerValuation.areaValue', { area: new Intl.NumberFormat(locale).format(item.area) })}</small>}
            </button>
          ))}
          {propertiesLoading && <p role="status">{t('ownerValuation.properties.loading')}</p>}
          {propertiesError && <>
            <p role="alert">{t(propertiesError)}</p>
            {(propertiesError === ERROR_KEYS.valuation_auth_required || propertiesError === ERROR_KEYS.valuation_forbidden) && !usesNativeSellerValuationSession()
              ? <button type="button" onClick={openSellerSignIn}>{t('ownerValuation.signIn')}</button>
              : <button type="button" onClick={() => void loadProperties(propertyPage?.nextOffset || 0)}>{t('ownerValuation.retry')}</button>}
          </>}
          {!propertiesLoading && !propertiesError && propertyPage?.properties.length === 0 && (
            <p>{t('ownerValuation.properties.empty')}</p>
          )}
          {!propertiesLoading && !propertiesError && propertyPage?.nextOffset != null && (
            <button type="button" onClick={() => void loadProperties(propertyPage.nextOffset)}>{t('ownerValuation.properties.more')}</button>
          )}
        </div>
      )}
      <form className="ov-composer" onSubmit={submit}>
        {property && (
          <div className="ov-selected">
            <Building2 size={16} aria-hidden="true" /><span>{property.title}</span>
            {!hasConversation && <button type="button" onClick={() => setProperty(null)}>{t('ownerValuation.properties.remove')}</button>}
          </div>
        )}
        <label className="ov-sr-only" htmlFor={inputId}>{t('ownerValuation.inputLabel')}</label>
        <div className="ov-composer__field">
          <textarea
            id={inputId}
            aria-describedby={helpId}
            ref={inputRef}
            rows={3}
            value={draft}
            maxLength={MAX_DRAFT_LENGTH}
            onChange={(event) => setDraft(event.target.value)}
            placeholder={t(property ? 'ownerValuation.properties.placeholder' : 'ownerValuation.placeholder')}
          />
          <SellerVoiceInput className="ov-composer__voice" disabled={pending} onText={(text) => {
            if (text.trim()) setDraft((previous) => [previous.trim(), text.trim()].filter(Boolean).join(' ').slice(0, MAX_DRAFT_LENGTH))
            inputRef.current?.focus()
          }} />
          {pending ? (
            <button type="button" className="ov-composer__send" onClick={stop} aria-label={t('ownerValuation.stop')} title={t('ownerValuation.stop')}>
              <Square size={18} fill="currentColor" aria-hidden="true" />
            </button>
          ) : (
            <button type="submit" className="ov-composer__send" disabled={!draft.trim() && !(property && !hasConversation)} aria-label={t('ownerValuation.send')} title={t('ownerValuation.send')}>
              <ArrowUp size={21} strokeWidth={2.5} aria-hidden="true" />
            </button>
          )}
        </div>
        <p id={helpId} className="ov-composer__hint">{t('ownerValuation.inputHint')}</p>
      </form>
      {loginOpen && (
        <Suspense fallback={null}>
          <LoginModal isOpen authEntryVariant="default" onClose={() => setLoginOpen(false)} />
        </Suspense>
      )}
    </main>
  )
}
