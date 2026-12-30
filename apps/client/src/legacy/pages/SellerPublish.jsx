import { useState, useEffect, useEffectEvent, useRef } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  Minus,
  ChevronLeft,
  ChevronRight,
  Plus,
  Send,
  BedDouble,
  Zap,
  ShieldCheck,
  Bell,
  Gavel,
  Info,
  Tag,
  Route,
  UsersRound,
  House,
  FilePenLine,
  CircleHelp,
  Sparkles,
  X,
} from 'lucide-react'
import { generateListingDescription } from '../services/aiService'
import { useBottomSheetDrag } from '../hooks/useBottomSheetDrag'
import { buildFormattedLocation } from '../utils/oapLocationGeocode'
import { getTodayDateString, getMinAuctionEndDate } from '../utils/oapPricingValidation'
import { sanitizeMoneyInputRaw } from '../utils/moneyInputFormat'
import { getCurrencySymbol, QUICK_LISTING_CURRENCY_CODES } from '../utils/currency'
import { fetchVerificationStatus } from '../utils/verificationStatusApi'
import PropertyCalculatorModal from '../components/PropertyCalculatorModal'
import SellerAddressMap from './SellerAddressMap'
import './SellerPublish.css'

// Keep the shared draft's seven screen IDs stable. Type and description share its first screen.
const steps = [
  { id: 'type', screen: 1, titleKey: 'sellerStudio.selling', next: 'descriptionNext' },
  { id: 'description', screen: 1, titleKey: 'sellerStudio.nameDescription', next: 'addressNext' },
  { id: 'address', screen: 2, titleKey: 'oap_journeyAddressTitle', next: 'paramsNext' },
  { id: 'params', screen: 3, titleKey: 'oap_basicsParamsTitle', next: 'photosNext' },
  { id: 'photos', screen: 4, titleKey: 'sellerStudio.showHome', next: 'strategyNext' },
  { id: 'strategy', screen: 5, titleKey: 'sellerStudio.sellHow', next: 'pricingNext' },
  { id: 'pricing', screen: 6, titleKey: 'sellerStudio.terms', next: 'docsNext' },
  { id: 'documents', screen: 7, titleKey: 'oap_documentsVerificationTitle', next: 'overview' },
  { id: 'review', screen: 7, titleKey: 'sellerStudio.reviewListing', next: 'sendReview' },
]
const propertyTypes = ['villa', 'apartment', 'house', 'land', 'commercial', 'apartments']
const modes = [
  ['auction', 'oap_listingModeAuction', 'bidHint', 2],
  ['shares', 'sellerStudio.pieces', 'piecesHint', 8],
  ['debt', 'sellerStudio.debt', 'debtHint', 6],
  ['development', 'sellerStudio.develop', 'developHint', 7],
]
const combined = { auction: 'auction_buy_now', shares: 'shares_buy_now', debt: 'debt_auction' }
const guideSections = [
  ['how', Route],
  ['benefit', Sparkles],
  ['audience', UsersRound],
]
function Switch({ icon: Icon, label, active, change }) {
  return (
    <button
      type="button"
      className="sp-row"
      role="switch"
      aria-checked={active}
      onClick={() => change(!active)}
    >
      <i>
        <Icon size={20} />
      </i>
      <span>{label}</span>
      <em />
    </button>
  )
}

function PropertyTypes({ ctx }) {
  const {
    studio: { t },
    form,
    handleTypeSelect,
    propertyTypeOptions,
  } = ctx
  return (
    <div className="sp-types">
      {propertyTypes.map((key, i) => {
        const selected = form.propertyType === key
        const option = propertyTypeOptions.find((o) => o.value === key)
        return (
          <button type="button" key={key} aria-pressed={selected} onClick={() => handleTypeSelect(key)}>
            <span className="sp-type-art">
              {i < 4 ? (
                <span style={{ backgroundPosition: (i % 2 ? '100%' : '0') + ' ' + (i < 2 ? '0' : '100%') }} />
              ) : (
                <img src={`/images/seller-studio/${key}.webp`} alt="" />
              )}
            </span>
            {key === 'land' ? t('propertyDetailPlotLabel') : option.label}
            <i>{selected && <Check size={16} />}</i>
          </button>
        )
      })}
    </div>
  )
}

function CopyHeading({ name, label, hint, length, limit, helpLabel }) {
  const [expanded, setExpanded] = useState(false)
  const hintId = 'sp-' + name + '-hint'
  return (
    <>
      <div className="sp-copy-heading">
        <label htmlFor={'sp-listing-' + name}>{label}</label>
        <button
          type="button"
          className="sp-copy-help"
          aria-label={helpLabel + ' · ' + label}
          aria-expanded={expanded}
          aria-controls={hintId}
          onClick={() => setExpanded(!expanded)}
        >
          <CircleHelp size={16} aria-hidden="true" />
        </button>
        <span>{length} / {limit}</span>
      </div>
      <small id={hintId} hidden={!expanded}>{hint}</small>
    </>
  )
}

function ListingDescription({ ctx, attempt }) {
  const {
    studio: { t },
    form: { propertyType, title, description },
    propertyTypeOptions,
    titleLimit,
    descriptionLimit,
    updateField,
  } = ctx
  const dialog = useRef(null)
  const request = useRef(0)
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [errorKey, setErrorKey] = useState('')
  const [suggestion, setSuggestion] = useState('')
  const invalid = attempt && !title.trim()
  const copy = (key) => t('sellerStudio.listingCopy.' + key)
  const example = copy('examples.' + propertyType)
  const hint = copy(
    propertyType === 'land' ? 'landHint' : propertyType === 'commercial' ? 'commercialHint' : 'homeHint',
  )

  async function generate(draft) {
    if (busy || !draft.trim()) return
    const id = ++request.current
    setBusy(true)
    setErrorKey('')
    try {
      const type = propertyTypeOptions.find((option) => option.value === propertyType)?.label
      const result = await generateListingDescription(
        draft.trim(),
        [type, title.trim()].filter(Boolean).join(' — '),
      )
      if (request.current !== id) return
      if (result.length > descriptionLimit) setErrorKey('tooLong')
      else setSuggestion(result)
    } catch {
      if (request.current === id) setErrorKey('error')
    } finally {
      if (request.current === id) setBusy(false)
    }
  }

  function openAssistant() {
    setErrorKey('')
    setSuggestion('')
    dialog.current.showModal()
    if (description.trim()) {
      setNotes(description)
      generate(description)
    }
  }

  function closeAssistant() {
    request.current++
    setBusy(false)
    dialog.current.close()
  }

  return (
    <>
      <div className="sp-input sp-copy-field">
        <CopyHeading
          name="title"
          label={copy('title')}
          hint={copy('titleHint')}
          helpLabel={t('help')}
          length={title.length}
          limit={titleLimit}
        />
        <input
          id="sp-listing-title"
          aria-describedby={invalid ? 'sp-title-hint sp-title-error' : 'sp-title-hint'}
          required
          aria-invalid={invalid}
          value={title}
          maxLength={titleLimit}
          placeholder={copy('titles.' + propertyType)}
          onChange={(e) => updateField('title', e.target.value)}
        />
        {invalid && <small id="sp-title-error" role="alert">{t('oap_basicsRequiredField')}</small>}
      </div>
      <div className="sp-input sp-copy-field">
        <CopyHeading
          name="description"
          label={copy('description')}
          hint={hint}
          helpLabel={t('help')}
          length={description.length}
          limit={descriptionLimit}
        />
        <textarea
          id="sp-listing-description"
          aria-describedby="sp-description-hint"
          value={description}
          maxLength={descriptionLimit}
          placeholder={example}
          onChange={(e) => updateField('description', e.target.value)}
        />
      </div>
      <button type="button" className="sp-write-ai" aria-haspopup="dialog" onClick={openAssistant}>
        <span>
          <b>{copy('generate')}</b>{' '}
          <span>{copy('withAI')}</span>
        </span>
        <span className="sp-write-art" aria-hidden="true">
          <span><House /></span>
          <span><FilePenLine /></span>
          <span><Sparkles /></span>
        </span>
      </button>
      <dialog
        ref={dialog}
        className="sp-ai-dialog"
        aria-labelledby="sp-ai-heading"
        onCancel={closeAssistant}
      >
        <div className="sp-ai-top">
          <Sparkles size={22} />
          <h2 id="sp-ai-heading">{suggestion ? copy('result') : copy('facts')}</h2>
          <button type="button" aria-label={t('oap_publishClose')} onClick={closeAssistant}>
            <X size={21} />
          </button>
        </div>
        {suggestion ? (
          <>
            <div className="sp-ai-result">{suggestion}</div>
            {description.trim() && (
              <details>
                <summary>{t('addPropertyDescriptionCompareYours')}</summary>
                <div className="sp-ai-result">{description}</div>
              </details>
            )}
            <button
              type="button"
              className="sy-pill black"
              onClick={() => {
                updateField('description', suggestion)
                setNotes('')
                closeAssistant()
              }}>
              <Check size={18} /> {copy('apply')}
            </button>
            <button type="button" className="sy-pill" onClick={closeAssistant}>{copy('dismiss')}</button>
          </>
        ) : (
          <>
            <label className="sp-input" htmlFor="sp-ai-notes">
              {copy('notesHint')}
              <textarea
                id="sp-ai-notes"
                value={notes}
                disabled={busy}
                maxLength={descriptionLimit}
                placeholder={example}
                onChange={(e) => setNotes(e.target.value)}
              />
            </label>
            {errorKey && <small role="alert">{copy(errorKey)}</small>}
            <button
              type="button"
              className="sy-pill black"
              aria-live="polite"
              disabled={busy || !notes.trim()}
              onClick={() => generate(notes)}
            >
              <Sparkles size={18} /> {busy ? copy('writing') : copy('compose')}
            </button>
          </>
        )}
      </dialog>
    </>
  )
}

const paramArt = {
  area: 0, bedrooms: 1, landArea: 2, bathrooms: 3,
  totalFloors: 4, yearBuilt: 5, rooms: 6, livingArea: 6, floor: 7,
  brick: 8, monolithic: 9, panel: 10, wood: 11,
  frame: 12, block: 13, aerated_concrete: 13, foam_concrete: 13,
  buildingType: 8, constructionType: 12, commercialType: 14,
  residential: 15, agricultural: 2, office: 4, industrial: 4, warehouse: 15, commercial: 14, shop: 14,
}

function ParamArt({ name }) {
  // The illustration sheet has four rows of four equally sized icons.
  const index = paramArt[name]
  if (index == null) return <span className="sp-param-other" aria-hidden="true">•••</span>
  return (
    <span className="sp-param-art" aria-hidden="true">
      <img alt="" src="/images/seller-studio/parameters.webp" draggable={false}
        style={{ transform: 'translate(' + (-25 * (index % 4)) + '%, ' + (-25 * Math.floor(index / 4)) + '%)' }} />
    </span>
  )
}

function CurrencyCoin({ name }) {
  return (
    <span className="sp-currency-coin" data-code={name} aria-hidden="true">
      {getCurrencySymbol(name)}
    </span>
  )
}

function ParamSelect({ name, label, value, options, error, onChange, t, Art = ParamArt, required = false }) {
  const sheet = useRef(null)
  const selected = options.find((option) => option.value === value)
  const choices = required ? options : [...options, { value: '', label: t('ownerCrm.labels.optional') }]
  function show() {
    const dialog = sheet.current
    dialog.showModal()
    dialog.querySelector('[aria-pressed="true"]')?.focus()
  }
  function navigate(event) {
    const buttons = [...event.currentTarget.children]
    const index = buttons.indexOf(event.target)
    const targets = {
      ArrowDown: (index + 1) % buttons.length,
      ArrowUp: (index + buttons.length - 1) % buttons.length,
      Home: 0,
      End: buttons.length - 1,
    }
    const button = buttons[targets[event.key]]
    if (button) {
      event.preventDefault()
      button.focus()
    }
  }
  return (
    <div className="sp-input">
      <button type="button" className="sp-param-select" aria-haspopup="dialog"
        aria-invalid={Boolean(error)} onClick={show}>
        <Art name={value || name} />
        <span>
          <span className="sp-param-label">{label}</span>
          <strong>{selected?.label || (required && value) || t('ownerCrm.labels.choose')}</strong>
        </span>
        <ChevronDown size={20} aria-hidden="true" />
      </button>
      {error && <small role="alert">{error}</small>}
      <dialog ref={sheet} className="sp-param-sheet" aria-label={label}
        onClick={(event) => { if (event.target === event.currentTarget) sheet.current.close() }}>
        <div>
          <div className="sp-param-title">
            <h2>{label}</h2>
            <button type="button" className="sy-round" aria-label={t('oap_publishClose')} onClick={() => sheet.current.close()}>
              <X size={20} />
            </button>
          </div>
          <div className="sp-param-options" onKeyDown={navigate}>
            {choices.map((option) => (
              <button type="button" key={option.value} aria-pressed={option.value === value}
                className={option.value ? undefined : 'sp-param-empty'}
                onClick={() => { sheet.current.close(); onChange(name, option.value) }}>
                {option.value ? <Art name={option.value} /> : <Minus size={20} aria-hidden="true" />}
                {option.label}
                <span>{option.value === value && <Check size={16} aria-hidden="true" />}</span>
              </button>
            ))}
          </div>
        </div>
      </dialog>
    </div>
  )
}

function Basics({ ctx, section }) {
  const {
    studio: { t },
    form: f,
    patchForm,
    updateField,
    updateParamField,
    locationErrors,
    paramErrors,
  } = ctx
  const type = f.propertyType
  const flat = ['apartment', 'apartments'].includes(type)
  const house = ['villa', 'house'].includes(type)
  const land = type === 'land'
  const pinnedAddress = useRef(f)
  function applyMapPoint(patch) {
    pinnedAddress.current = patch
    patchForm(patch)
  }
  function address(k, v) {
    const { country, city, address: street, apartment } = { ...f, [k]: v }
    patchForm({
      [k]: v,
      // Filling a gap in a partial map result should keep the selected point.
      coordinates: pinnedAddress.current[k] ? null : f.coordinates,
      location: buildFormattedLocation({ country, city, street, apartment }),
    })
  }
  function field(k, key, options) {
    const location = ['city', 'country', 'address', 'apartment'].includes(k)
    const text = location || k === 'cadastralNumber'
    const error = location
      ? locationErrors[k]
        ? t('oap_basicsRequiredField')
        : null
      : paramErrors[k]
    const change = location ? address : text ? updateField : updateParamField
    if (options) {
      return <ParamSelect name={k} label={t(key)} value={f[k] || ''} options={options}
        error={error} onChange={change} t={t} />
    }
    const area = ['area', 'landArea', 'livingArea'].includes(k)
    const label = t(key) + (area ? ', ' + t('sellerStudio.area') : '')
    return (
      <label className={text ? 'sp-input' : 'sp-input sp-param'}>
        {!text && <ParamArt name={k} />}
        <span className={text ? undefined : 'sp-param-label'}>{label}</span>
        <input
          value={f[k] ?? ''}
          aria-invalid={Boolean(error)}
          maxLength={text ? 160 : 10}
          inputMode={text ? 'text' : area ? 'decimal' : 'numeric'}
          placeholder={text ? undefined : '—'}
          onChange={(e) =>
            change(
              k,
              text
                ? e.target.value
                : area
                  ? sanitizeMoneyInputRaw(e.target.value.replace(',', '.'))
                  : e.target.value.replace(/\D/g, ''),
            )
          }
        />
        {error && <small role="alert">{error}</small>}
      </label>
    )
  }
  if (section === 'address') {
    return (
      <>
        {field('country', 'oap_locationCountryLabel')}
        {field('city', 'oap_locationCityLabel')}
        <div className="sp-pair sp-address-line">
          {field('address', 'oap_locationStreetLabel')}
          {field('apartment', 'oap_locationHouseLabel')}
        </div>
        {field('cadastralNumber', 'oap_locationCadastralLabel')}
        <SellerAddressMap form={f} patchForm={applyMapPoint} t={t} />
      </>
    )
  }
  return (
    <>
      <div className="sp-pair sp-params">
        {field(land ? 'landArea' : 'area', 'propertyDetailSpecsArea')}
        {house
          ? field('bedrooms', 'propertyDetailSpecsBedrooms')
          : flat
            ? field('rooms', 'addPropertyDetailsRoomsLabel')
            : null}
        {house && field('landArea', 'addPropertyDetailsLandAreaLabel')}
        {flat && field('livingArea', 'comparePage_rowLivingArea')}
        {(house || flat) && field('bathrooms', 'addPropertyDetailsBathroomsShortLabel')}
        {(flat || type === 'commercial') && field('floor', 'addPropertyDetailsFloorLabel')}
        {(house || flat) && field('totalFloors', 'addPropertyDetailsFloorsCountLabel')}
        {(house || flat) && field('yearBuilt', 'addPropertyDetailsYearBuiltLabel')}
      </div>
      {(house || flat) && (
        <>
          {field('buildingType', 'addPropertyDetailsBuildingMaterialLabel', ctx.buildingTypeOptions)}
          {field('constructionType', 'addPropertyConstructionTypePlaceholder', ctx.constructionTypeOptions)}
        </>
      )}
      {land && field('commercialType', 'oap_paramsLandPurpose', ctx.landPurposeOptions)}
      {type === 'commercial' &&
        field('commercialType', 'oap_paramsCommercialType', ctx.commercialTypeOptions)}
    </>
  )
}

function SellNowDrawer({ studio, mode, close }) {
  const { Dialog, assets, t } = studio
  const drag = useBottomSheetDrag({ isOpen: true, visible: true, requestClose: dismiss, dismissOnly: true })
  function dismiss() {
    // Let the browser return focus to the info button before React unmounts the dialog.
    drag.panelRef.current?.close()
    close()
  }
  const title = t('sellerStudio.sellNow.title')
  return (
    <Dialog label={title} close={dismiss} drag={drag}>
      <div className="sp-sell-drawer">
        <div className="sp-sell-heading">
          <span>{t(mode === 'auction' ? 'oap_listingModeAuction' : 'sellerStudio.pieces')}</span>
          <h2>{title}</h2>
          <img src={assets + 'art3.webp'} alt="" draggable={false} />
          <button type="button" className="sy-round" onClick={dismiss} aria-label={t('close')}>
            <X size={20} />
          </button>
        </div>
        <div className="sp-sell-copy">
          <p><Zap aria-hidden="true" size={20} />{t('sellerStudio.sellNow.' + mode + '.how')}</p>
          <p><Tag aria-hidden="true" size={20} />{t('sellerStudio.sellNow.' + mode + '.price')}</p>
          <button type="button" className="sy-pill black" onClick={dismiss}>
            {t('sectionInfo_understood')}
          </button>
        </div>
      </div>
    </Dialog>
  )
}

function useStrategyWheel(move) {
  const fan = useRef(null)
  const step = useEffectEvent(move)
  useEffect(() => {
    const node = fan.current
    let last = -Infinity
    let distance = 0
    let direction = 0
    let stepped = false
    function onWheel(event) {
      if (event.ctrlKey || event.metaKey || event.defaultPrevented) return
      const { deltaX, deltaY } = event
      const delta = Math.abs(deltaX) > Math.abs(deltaY) ? deltaX : deltaY
      if (!delta) return
      event.preventDefault()
      // A single trackpad gesture can keep emitting inertial events after the card changes.
      if (event.timeStamp - last > 150 || Math.sign(delta) !== direction) {
        distance = 0
        stepped = false
      }
      last = event.timeStamp
      direction = Math.sign(delta)
      distance += Math.abs(delta)
      if (!stepped && (event.deltaMode !== 0 || distance >= 20)) {
        stepped = true
        step(direction)
      }
    }
    node.addEventListener('wheel', onWheel, { passive: false })
    return () => node.removeEventListener('wheel', onWheel)
  }, [])
  return fan
}

function Strategy({ ctx }) {
  const {
    studio: { t, assets, lang },
    form,
    patchForm,
  } = ctx
  const current = form.listingMode
  const choose = (listingMode) => {
    if (listingMode === current) return
    patchForm({
      listingMode,
      sellerGoal: listingMode === 'development' ? 'partner' : '',
      testDrive: 'no',
      price: '',
      minimumSalePrice: '',
      auctionStartingPrice: '',
      calculatorApplied: false,
      pricingFieldSource: {},
    })
  }
  const selected = modes.findIndex(([id]) => current === id || (current && current === combined[id]))
  const active = Math.max(0, selected)
  const base = modes[active][0]
  const wrap = (index) => (index + modes.length) % modes.length
  const radius = Math.floor(modes.length / 2)
  const move = (delta) => choose(modes[wrap(active + delta)][0])
  const fan = useStrategyWheel(move)
  const [showInfo, setShowInfo] = useState(false)
  const sellNow = base === 'auction' || base === 'shares'
  const drag = useRef(null)
  const suppressClick = useRef(false)
  const startDrag = (event) => {
    if (!event.isPrimary || event.button !== 0) return
    suppressClick.current = false
    drag.current = { x: event.clientX, y: event.clientY }
    event.target.setPointerCapture(event.pointerId)
  }
  const endDrag = (event) => {
    if (!event.isPrimary || !drag.current) return
    const dx = event.clientX - drag.current.x
    const dy = event.clientY - drag.current.y
    // A captured swipe can still fire a click on the card where it started.
    drag.current = null
    suppressClick.current = Math.hypot(dx, dy) >= 12
    if (Math.abs(dx) > Math.max(30, Math.abs(dy))) move(dx < 0 ? 1 : -1)
  }
  return (
    <div className="sp-strategy" lang={lang}>
      <div
        ref={fan}
        className="sp-fan"
        role="radiogroup"
        aria-label={t('sellerStudio.sellHow')}
        onPointerDown={startDrag}
        onPointerUp={endDrag}
        onPointerCancel={() => {
          drag.current = null
        }}
        onKeyDown={(event) => {
          const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -1, ArrowDown: 1 }[event.key]
          if (!delta) return
          event.preventDefault()
          move(delta)
          event.currentTarget.children[wrap(active + delta)].focus({ preventScroll: true })
        }}
      >
        {modes.map(([id, key, hint, art], index) => {
          const offset = wrap(index - active + radius) - radius
          const checked = index === selected
          return (
            <button
              key={id}
              type="button"
              className={'sp-option sp-option-' + id}
              data-offset={offset}
              role="radio"
              tabIndex={offset === 0 ? 0 : -1}
              aria-checked={checked}
              onClick={(event) => {
                if (checked || (event.detail && suppressClick.current)) return
                choose(id)
              }}
            >
              <b>{t(key)}</b>
              <small>{t('sellerStudio.' + hint)}</small>
              <img src={assets + 'art' + art + '.webp'} alt="" draggable={false} />
              <span aria-hidden="true">
                {t(checked ? 'oap_saleFormatSelected' : 'oap_saleFormatChoose')}
                {checked ? <Check size={18} /> : <Plus size={18} />}
              </span>
            </button>
          )
        })}
      </div>
      <div className="sp-fan-controls">
        <button type="button" aria-label={t(modes[wrap(active - 1)][1])} onClick={() => move(-1)}>
          <ChevronLeft size={21} />
        </button>
        {modes.map(([id], index) => (
          <span key={id} aria-hidden="true" data-active={index === active} />
        ))}
        <button type="button" aria-label={t(modes[wrap(active + 1)][1])} onClick={() => move(1)}>
          <ChevronRight size={21} />
        </button>
      </div>
      <div className="sp-strategy-extra">
        {selected < 0 && <p role="status">{t('oap_err_listingMode')}</p>}
        {selected >= 0 && combined[base] && (
          <div className="sp-strategy-switch">
            <Switch
              icon={sellNow ? Zap : Gavel}
              label={t(sellNow ? 'sellerStudio.sellNow.title' : 'oap_listingModeDebtAuction')}
              active={current === combined[base]}
              change={(enabled) => choose(enabled ? combined[base] : base)}
            />
            {sellNow && (
              <button
                type="button"
                className="sp-sell-info"
                aria-label={t('sellerStudio.sellNow.info')}
                aria-haspopup="dialog"
                onClick={() => setShowInfo(true)}
              >
                <Info size={20} />
              </button>
            )}
          </div>
        )}
        {showInfo && sellNow && (
          <SellNowDrawer studio={ctx.studio} mode={base} close={() => setShowInfo(false)} />
        )}
        <div aria-live="polite" aria-atomic="true">
          <dl key={base} className="sp-strategy-guide">
            {guideSections.map(([section, Icon]) => {
              const field = section === 'how' && current === combined[base] ? 'combinedHow' : section
              return (
                <div key={section}>
                  <dt>
                    <Icon size={19} aria-hidden="true" />
                    {t('sellerStudio.saleGuide.' + section)}
                  </dt>
                  <dd>{t('sellerStudio.saleGuide.' + base + '.' + field)}</dd>
                </div>
              )
            })}
          </dl>
        </div>
      </div>
    </div>
  )
}

function Pricing({ ctx, errors }) {
  const {
    studio: { assets, t, money, lang },
    form: f,
    handlePricingFieldChange: set,
    handleTestDriveChoice,
    updateField,
    journeyScreenContent,
  } = ctx
  const [calculator, show] = useState(false)
  const [quote, setQuote] = useState(null)
  const mode = f.listingMode
  const currency = f.listingCurrency || 'EUR'
  const auction = ['auction', 'auction_buy_now', 'debt_auction'].includes(mode)
  const debt = mode.startsWith('debt')
  const shares = mode.startsWith('shares')
  const drive = f.testDrive === 'yes'
  const start = f.auctionStartDate || getTodayDateString()
  useEffect(() => {
    if (auction && !f.auctionStartDate) set('auctionStartDate', start)
  }, [auction, f.auctionStartDate, start, set])
  function field(k, key) {
    const count = k === 'totalShares'
    return (
      <label className="sp-input">
        {t(key)}
        {!count && ', ' + currency}
        <input
          inputMode={count ? 'numeric' : 'decimal'}
          value={f[k] || ''}
          aria-invalid={Boolean(errors[k])}
          maxLength={16}
          onChange={(e) =>
            (k.startsWith('testDrive') ? updateField : set)(
              k,
              count ? e.target.value.replace(/\D/g, '') : sanitizeMoneyInputRaw(e.target.value),
            )
          }
        />
        {errors[k] && <small role="alert">{errors[k]}</small>}
      </label>
    )
  }
  if (mode === 'development') return journeyScreenContent[6]()
  return (
    <>
      {currency === 'EUR' && (
        <>
          <button
            className="sy-card sp-guide"
            type="button"
            onClick={() => (quote ? ctx.handleApplyCalculatedPrice(quote) : show(true))}
          >
            <img alt="" src={assets + 'art12.webp'} />
            <span>{t('sellerStudio.guide')}</span>
            <b>{quote ? money(quote, currency, lang) : t('oap_financeValuationTitle')}</b>
            <strong>
              {t(quote ? 'sellerStudio.apply' : 'sellerStudio.estimate')}
              <ArrowUpRight size={17} />
            </strong>
          </button>
          {calculator && (
            <PropertyCalculatorModal
              isOpen
              initialPropertyData={f}
              onClose={() => show(false)}
              onApplyRecommendedPrice={(value) => {
                setQuote(value)
                show(false)
              }}
            />
          )}
        </>
      )}
      {debt && field('debtAmount', 'oap_pricingDebtAmount')}
      {(mode === 'auction_buy_now' || mode === 'debt_auction') && field('price', 'oap_pricingBuyNow')}
      {shares && field('price', 'oap_pricingTotalCost')}
      {shares && field('totalShares', 'oap_pricingSharesCount')}
      {shares && +f.totalShares > 0 && +f.price > 0 && (
        <small>
          {t('oap_pricingPricePerShare')} · {money(f.price / f.totalShares, currency, lang)}
        </small>
      )}
      {auction && (
        <>
          {field('minimumSalePrice', 'oap_pricingMinimumSale')}
          {field('auctionStartingPrice', 'sellerStudio.priceStart')}
          <h2>{t('sellerStudio.saleDuration')}</h2>
          <div className="sp-length">
            {[4, 6, 12].map((n) => {
              const end = getMinAuctionEndDate(start, n, 0)
              return (
                <button
                  key={n}
                  type="button"
                  aria-pressed={end === f.auctionEndDate}
                  onClick={() => set('auctionEndDate', end)}
                >
                  {t('sellerStudio.months', { n })}
                </button>
              )
            })}
          </div>
          <div className="sp-pair">
            <label className="sp-input">
              {t('addPropertyDiff_auctionStart')}
              <input
                type="date"
                min={getTodayDateString()}
                value={start}
                aria-invalid={!!errors.auctionStartDate}
                onChange={(e) => set('auctionStartDate', e.target.value)}
              />
            </label>
            <label className="sp-input">
              {t('addPropertyDiff_auctionEnd')}
              <input
                type="date"
                min={getMinAuctionEndDate(start)}
                value={f.auctionEndDate || ''}
                aria-invalid={!!errors.auctionEndDate}
                onChange={(e) => set('auctionEndDate', e.target.value)}
              />
            </label>
          </div>
          {errors.auctionStartDate && <small role="alert">{errors.auctionStartDate}</small>}
          {errors.auctionEndDate && <small role="alert">{errors.auctionEndDate}</small>}
        </>
      )}
      <ParamSelect
        name="listingCurrency"
        label={t('oap_pricingCurrencyAria')}
        value={currency}
        required
        Art={CurrencyCoin}
        options={QUICK_LISTING_CURRENCY_CODES.map((code) => ({
          value: code,
          label: <span className="sp-currency-label">{code}<small>{t('currencyName_' + code)}</small></span>,
        }))}
        onChange={set}
        t={t}
      />
      {auction && !debt && (
        <>
          <Switch
            icon={BedDouble}
            active={drive}
            label={t('sellerStudio.driveOffer')}
            change={(enabled) => handleTestDriveChoice(enabled ? 'yes' : 'no')}
          />
          {(mode === 'auction' || drive) && <small>{t('sellerStudio.driveTerms')}</small>}
          {drive && (
            <>
              {field('testDrivePricePerDay', 'oap_tdPricePerDay')}
              {field('testDriveInsuranceDeposit', 'oap_tdInsuranceDeposit')}
            </>
          )}
        </>
      )}
    </>
  )
}

function Documents({ ctx }) {
  const {
    studio: { t },
    userId,
    journeyScreenContent,
  } = ctx
  const [verified, setVerified] = useState(false)
  useEffect(() => {
    let active = true
    fetchVerificationStatus(import.meta.env.VITE_API_BASE_URL || '/api', userId).then((s) => {
      if (active) setVerified(s?.isVerified && !s?.needsReverificationAfterRejection)
    })
    return () => {
      active = false
    }
  }, [userId])
  return (
    <>
      <p>{t('oap_documentsVerificationSubtitle')}</p>
      <div className="sp-info">
        <ShieldCheck size={20} />
        <span>
          {t(verified ? 'sellerStudio.verified' : 'verificationDocsTitle')}
          <small>{t(verified ? 'sellerStudio.verifiedHint' : 'sellerStudio.kycHint')}</small>
        </span>
      </div>
      {journeyScreenContent[7]()}
      <section className="sp-doc-access">
        <i className="sp-doc-icon" data-kind="access" aria-hidden="true" />
        <div>
          <h2>{t('sellerStudio.access')}</h2>
          <small>{t('sellerStudio.docPolicy')}</small>
        </div>
      </section>
    </>
  )
}

function Preview({ ctx, go }) {
  const {
    studio: { t, planName, money, lang },
    form: f,
    propertyTypeOptions,
    photos,
    listingModes,
  } = ctx
  const type = propertyTypeOptions.find((o) => o.value === f.propertyType)?.label
  const strategy = modes.find(([id]) => id === f.listingMode)?.[1]
  const price =
    f.listingMode === 'debt' ? f.debtAmount : f.listingMode === 'auction' ? f.minimumSalePrice : f.price
  const rows = [
    [
      'strategy',
      'sellerStudio.strategy',
      strategy ? t(strategy) : listingModes.find((o) => o.id === f.listingMode)?.label,
    ],
    ['pricing', 'ownerCrm.labels.price', price ? money(price, f.listingCurrency, lang) : null],
    ['documents', 'sellerStudio.placement', planName],
  ]
  return (
    <>
      <button
        className="sp-review"
        type="button"
        onClick={() => go('photos')}
        aria-label={t('sellerStudio.showHome')}
      >
        <img alt="" src={photos[0]?.preview} />
      </button>
      <h2>{f.title}</h2>
      <small>
        {[
          f.city,
          (f.propertyType === 'land' ? f.landArea : f.area) + ' ' + t('sellerStudio.area'),
          type,
        ].join(' · ')}
      </small>
      <div className="sy-card sp-summary">
        {rows.map(
          ([id, key, value]) =>
            value && (
              <button type="button" key={key} onClick={() => go(id)}>
                <span>{t(key)}</span>
                <b>{value}</b>
              </button>
            ),
        )}
      </div>
      <div className="sp-info">
        <Bell size={20} />
        <span>
          {t('sellerStudio.afterReview')}
          <small>{t('sellerStudio.reviewHint')}</small>
        </span>
      </div>
    </>
  )
}

export default function SellerPublish(ctx) {
  const {
    studio: { t, nav },
    form,
    preview,
    setPreview,
    mobileScreen,
    setMobileScreen,
    syncStepFromMobileScreen,
    journeyScreenContent,
    handleJourneyNext,
    isSubmitting,
    purchasedBanner,
    photos,
    requiredDocuments,
    patchForm,
  } = ctx
  const [editingDescription, setEditingDescription] = useState(false)
  const current = preview
    ? steps.at(-1)
    : mobileScreen === 1 && editingDescription
      ? steps[1]
      : steps.find((item) => item.screen === mobileScreen)
  const index = steps.indexOf(current)
  const { id } = current
  const showMedia = id === 'photos' && (photos.length > 0 || ctx.videos?.length > 0)
  const showStepArt = !showMedia && id !== 'type' && id !== 'strategy'
  const [attempt, setAttempt] = useState(false)
  const root = useRef(null)
  useEffect(() => {
    if (!form.listingMode) patchForm({ listingMode: 'auction' })
  }, [form.listingMode, patchForm])
  const go = (target) => {
    const { screen } = steps.find((item) => item.id === target)
    setAttempt(false)
    setEditingDescription(target === 'description')
    setPreview(target === 'review')
    setMobileScreen(screen)
    syncStepFromMobileScreen(screen)
    if (screen === mobileScreen) ctx.studio.panel.current?.scrollTo(0, 0)
  }
  const leave = () => nav('portfolio')
  const errors = id === 'pricing' ? ctx.validatePricingStep(form) : {}
  if (
    id === 'pricing' &&
    ['auction', 'auction_buy_now', 'debt_auction'].includes(form.listingMode) &&
    form.auctionStartDate &&
    form.auctionStartDate < getTodayDateString()
  )
    errors.auctionStartDate = t('sellerStudio.chooseDate')
  if (form.testDrive === 'yes' && id === 'pricing') {
    const td = ctx.validateTestDriveDetails(form)
    if (td.pricePerDay) errors.testDrivePricePerDay = td.pricePerDay
    if (td.insuranceDeposit) errors.testDriveInsuranceDeposit = td.insuranceDeposit
  }
  const next = () => {
    let valid = true
    if (id === 'description') valid = !!form.title.trim()
    if (id === 'address') valid = ctx.validateJourneyBasicsLocation()
    if (id === 'params') valid = ctx.validateJourneyBasicsParams()
    if (id === 'pricing') valid = !Object.keys(errors).length
    if (!valid) {
      setAttempt(true)
      requestAnimationFrame(() =>
        root.current
          ?.querySelector('[aria-invalid="true"],[role="alert"]')
          ?.scrollIntoView({ block: 'center' }),
      )
      return
    }
    if (id === 'review') handleJourneyNext()
    else go(steps[index + 1].id)
  }
  const disabled =
    isSubmitting ||
    (id === 'type' && !form.propertyType) ||
    (id === 'photos' && !photos.length) ||
    (id === 'strategy' && (!form.listingMode || form.listingMode === 'sale')) ||
    ((id === 'documents' || id === 'review') &&
      !ctx.isJourneyDocumentsComplete(form, requiredDocuments))
  return (
    <div
      ref={root}
      className={id === 'description' ? 'sp-wizard sp-listing-copy' : 'sp-wizard'}
      data-step={index + 1}
    >
      <header>
        <button
          type="button"
          disabled={isSubmitting}
          className="sy-round"
          aria-label={t('oap_publishBack')}
          onClick={() => (index === 0 ? leave() : go(steps[index - 1].id))}
        >
          <ArrowLeft size={20} />
        </button>
        <b>{t('sellerStudio.stepOf', { step: index + 1, total: steps.length })}</b>
        <button type="button" disabled={isSubmitting} onClick={leave}>
          {t('tdSurvey_exit')}
        </button>
      </header>
      <div className="sp-progress">
        {steps.map((item, i) => (
          <button
            type="button"
            key={item.id}
            aria-label={t(item.titleKey)}
            aria-current={i === index ? 'step' : undefined}
            disabled={i > index || isSubmitting}
            onClick={() => go(item.id)}
          />
        ))}
      </div>
      <section key={id} className="sp-body">
        <h1 className={showMedia ? 'sp-media-heading' : showStepArt ? 'sp-step-heading' : undefined}>
          {t(current.titleKey)}
          {showStepArt && (
            <img src={ctx.studio.assets + 'steps/' + id + '.webp'} alt="" width="96" height="96" draggable={false} />
          )}
        </h1>
        {id !== 'type' && purchasedBanner}
        {id === 'type' && <PropertyTypes ctx={ctx} />}
        {id === 'description' && <ListingDescription ctx={ctx} attempt={attempt} />}
        {(id === 'address' || id === 'params') && <Basics ctx={ctx} section={id} />}
        {id === 'photos' && journeyScreenContent[4]()}
        {id === 'strategy' && <Strategy ctx={ctx} />}
        {id === 'pricing' && <Pricing ctx={ctx} errors={attempt ? errors : ctx.pricingErrors || {}} />}
        {id === 'documents' && <Documents ctx={ctx} />}
        {id === 'review' && <Preview ctx={ctx} go={go} />}
      </section>
      <div className="sp-next">
        <button type="button" className="sy-pill black" disabled={disabled} onClick={next}>
          {t(isSubmitting ? 'oap_publishSubmitting' : 'sellerStudio.' + current.next)}
          {id === 'review' ? <Send size={18} /> : <ArrowRight size={18} />}
        </button>
      </div>
    </div>
  )
}
