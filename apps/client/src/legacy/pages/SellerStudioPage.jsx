import { SellerTaskSchedule, TaskTimerAlerts, TaskTimerBadge } from '../components/SellerTaskTimer'
import { taskSchedulePayload } from '../utils/sellerTaskTimer'
import { lazy, Suspense, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import * as Select from '@radix-ui/react-select'
import { createPortal } from 'react-dom'
import { useAuth } from '@clerk/clerk-react'
import { useTranslation } from 'react-i18next'
import { Sector } from 'recharts'
import {
  Activity,
  ChartPie,
  Gavel,
  ShoppingBag,
  BedDouble,
  Bot,
  TrendingDown,
  LayoutGrid,
  UsersRound,
  Bell,
  ArrowLeft,
  ArrowUpRight,
  Building2,
  ChartNoAxesColumn,
  Check,
  ChevronDown,
  Globe2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  ContactRound,
  Headphones,
  Diamond,
  FileDown,
  House,
  ListChecks,
  Trash2,
  Menu,
  MessageSquare,
  Plus,
  Presentation,
  Search,
  Settings2,
  Sparkles,
  UserRound,
  X,
  CalendarDays,
  Plug,
  Wallet,
  KeyRound,
  BriefcaseBusiness,
  RotateCw,
} from 'lucide-react'
import { openOwnerAiChat } from '../utils/ownerCabinetChat'
import { isSoftLaunchFeatureBlocked } from '../utils/softLaunchAccess'
import { useOwnerTestNav } from '../context/OwnerTestNavigationContext'
import { useOwnerTestProfile } from '../context/OwnerTestProfileContext'
import { useBottomSheetDrag, sheetHandleDragProps } from '../hooks/useBottomSheetDrag'
import { useOwnerTestUserPhoto } from '../hooks/useOwnerTestUserPhoto'
import { useOwnerWelcomeUi } from '../components/OwnerCabinetWelcomeHost'
import SellerCabinetMenu from '../components/SellerCabinetMenu'
import { readPendingSellPurchasedProperty } from '../utils/purchasedPropertyListingPrefill'
import OwnerSupportButton from '../components/OwnerSupportButton'
import BookingConversation from '../components/BookingConversation'
import { OWNER_VIEWS as V, ownerTestHref } from '../utils/ownerTestNav'
import AuctionPropertyCard from '../components/AuctionPropertyCard'
import { formatPropertyPrice } from '../utils/currency'
import '../styles/discoverAuctionCards.css'
import {
  getPropertyCardImage,
  applyPropertyImageFallback,
  normalizePropertyMediaFields,
  PROPERTY_CARD_IMAGE_FALLBACK,
} from '../utils/propertyImage'
import { dealApi } from '../features/development/api'
import { requestSellerCrm } from '../services/sellerCrmApi'
import { CLERK_DB_USER_SYNCED, getMobileAuthToken } from '../services/authService'
import { flagEmojiFromAlpha2 } from '../utils/countryFlagFromStored'
import { getLocalizedCountryName } from '../utils/localizeCountryName'
import {
  sellerDeadlines,
  sellerCardListings,
  sellerListingChannel as channelOf,
  filterSellerListings,
  sellerStats,
  sellerBuyerRows,
  sellerBuyerBookings,
  localDate,
  localInput,
} from '../utils/sellerStudio'
import { useLocation, useNavigate } from 'react-router-dom'
import './SellerStudioPage.css'
import { publicAsset } from '../utils/publicAsset'
import SellerDeckStudio from './SellerDeckStudio'
import { exportDeckPdf } from '../utils/sellerDeckPdf'
import SellerStudioFlows, { SaveProject } from './SellerStudioFlows'
import './SellerStudioFlows.css'
import { PortfolioCover, PortfolioFilters, PortfolioActions } from './SellerPortfolio'

const studioPages = {
  payments: lazy(() => import('./SellerPayments')),
  tools: lazy(() => import('./SellerTools')),
  add: lazy(() => import('./OwnerAddPropertyTestPage')),
  settings: lazy(() => import('./OwnerProfileTestPage')),
  manage: lazy(() => import('./OwnerPropertiesTestPage')),
  assistant: lazy(() => import('./OwnerAssistantTestPage')),
  plugins: lazy(() => import('./OwnerPluginsPage')),
  plans: lazy(() => import('./OwnerSubscriptionsTestPage')),
  value: lazy(() => import('./OwnerValuationPage')),
}

const SellerPromotion = lazy(() => import('./SellerPromotion'))
const Footer = lazy(() => import('../components/Footer'))
const LoginModal = lazy(() => import('../components/LoginModal'))
const assets = '/images/seller-studio/'
const empty = { properties: [], inbound: [], activities: [] }
const sections = {
  home: ['ownerTest_tabHome', House],
  portfolio: ['ownerTest_navMyProperties', Building2],
  add: ['ownerTest_ariaAddProperty', Plus],
  crm: ['ownerCrm.nav', ListChecks],
  support: ['ownerTest_navMessages', Headphones],
  alerts: ['ownerTest_notificationsTitle', Bell],
  auction: ['auctionFilterPreAuction', Clock3],
  menu: ['sellerStudio.menu', Menu],
  dates: ['sellerStudio.dates', Clock3],
  buyers: ['ownerCrm.tabs.contacts', ContactRound],
  records: ['sellerStudio.records', BriefcaseBusiness],
  drive: ['ownerTest_navTestDrive', KeyRound],
  payments: ['sellerStudio.payments', Wallet],
  deck: ['sellerStudio.deck', Presentation],
  value: ['ownerValuation.nav', Sparkles],
  plans: ['ownerTest_navSubscriptions', Diamond],
  plugins: ['ownerPlugins.nav', Plug],
  profile: ['ownerTest_ariaProfile', UserRound],
  calendar: ['testDriveBooking_hintBusyTag', CalendarDays],
  tools: ['footerColTools', Sparkles],
  assistant: ['sellerStudio.assistant', Sparkles],
  settings: ['ownerTest_navSettings', Settings2],
  wallet: ['ownerTest_navWallet', Wallet],
  bids: ['ownerTest_metricBids', ChartNoAxesColumn],
  inbox: ['sellerStudio.chat', KeyRound],
  forecast: ['sellerStudio.forecast', Wallet],
  report: ['sellerStudio.report', FileDown],
  timeline: ['sellerStudio.timeline', Clock3],
  promotion: ['sellerStudio.promotion', Sparkles],
  price: ['sellerStudio.review', Settings2],
  manage: ['sellerStudio.manage', Settings2],
  property: ['ownerTest_analyticsPropertyDetails', House],
}
const studioMenuGroups = [
  ['menuSales', BriefcaseBusiness, ['home', 'add', 'crm', 'portfolio', 'drive', 'price', 'calendar']],
  ['menuClients', UsersRound, ['buyers', 'inbox', 'alerts']],
  ['menuMoney', Wallet, ['payments']],
  ['menuServices', LayoutGrid, ['plans', 'tools', 'deck', 'value', 'promotion', 'siteAssistant', 'plugins']],
]
const menuLabels = {
  crm: 'sellerStudio.crmTasks',
  portfolio: 'ownerCrm.tabs.properties',
  drive: 'sellerStudio.drives',
  price: 'sellerStudio.reprice',
  payments: 'sellerStudio.cashflow',
  siteAssistant: 'aiAssistant',
}
const menuIcons = {
  drive: BedDouble,
  price: TrendingDown,
  tools: LayoutGrid,
  siteAssistant: Bot,
  buyers: UsersRound,
  inbox: MessageSquare,
}
const links = {
  add: V.ADD_PROPERTY,
  drive: V.TEST_DRIVE,
  value: V.VALUATION,
  plans: V.SUBSCRIPTIONS,
  plugins: V.PLUGINS,
  profile: V.PROFILE,
  portfolio: V.PROPERTIES,
  assistant: V.TEST_ASSISTANT,
  tools: V.TEST,
  wallet: V.WALLET,
}
function money(n, currency, lang) {
  if (n == null) return '—'
  try {
    return new Intl.NumberFormat(lang, {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
      minimumFractionDigits: 0,
    }).format(n)
  } catch {
    return [Number(n).toLocaleString(lang), currency].filter(Boolean).join(' ')
  }
}
function studioUrl(url) {
  // Public images are served by Vite, while the API serves uploaded files.
  const path = String(url || '').replace(/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(?=\/images\/)/i, '')
  return path.startsWith('/images/') ? path : url
}
function listingImages(p) {
  return normalizePropertyMediaFields(p).images.map(studioUrl)
}
function Photo({ p }) {
  return (
    <img
      alt=""
      src={studioUrl(getPropertyCardImage(p, PROPERTY_CARD_IMAGE_FALLBACK))}
      onError={(e) => applyPropertyImageFallback(e)}
    />
  )
}
const taskTypes = { task: Bell, viewing: House }

function TaskKindPicker() {
  const { t } = useTranslation()
  const id = useId()
  return (
    <div className="sy-task-kind">
      <label htmlFor={id}>{t('ownerCrm.labels.kind')}</label>
      <Select.Root name="kind" defaultValue="task">
        <Select.Trigger id={id} className="sy-picker">
          <Select.Value />
          <Select.Icon className="sy-picker-arrow">
            <ChevronDown size={18} />
          </Select.Icon>
        </Select.Trigger>
        {/* Keep the list inside the native dialog so it can receive focus. */}
        <Select.Content className="sy-picker-menu" position="popper" sideOffset={7} collisionPadding={10}>
          <Select.Viewport>
            {Object.entries(taskTypes).map(([kind, Icon]) => (
              <Select.Item key={kind} value={kind}>
                <Select.ItemText>
                  <span className="sy-kind-value">
                    <span className="sy-picker-thumb"><Icon size={20} aria-hidden="true" /></span>
                    {t('ownerCrm.activity.' + kind)}
                  </span>
                </Select.ItemText>
                <Select.ItemIndicator className="sy-picker-check">
                  <Check size={16} aria-hidden="true" />
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Root>
    </div>
  )
}

function PropertyPicker({ properties, property, onChange, showPrice = false, prompt }) {
  const { t, i18n } = useTranslation()
  const title = (p) => (p ? p.title || t('ownerCrm.labels.property') + ' #' + p.id : prompt || t('ownerTest_dashAll'))
  const preview = (p) => (
    <span className="sy-picker-thumb">
      {p ? <Photo p={p} /> : <Building2 size={21} />}
    </span>
  )
  const summary = showPrice && property && (
    <span className="sf-price-summary">
      <strong>{title(property)}</strong>
      {property.location && <small>{property.location}</small>}
      <b>{money(property.price, property.currency, i18n.language)}</b>
    </span>
  )
  if (summary && properties.length === 1)
    return <div className="sy-picker sf-price-picker">{preview(property)}{summary}</div>
  return (
    <Select.Root value={property?.key || 'all'} onValueChange={(key) => onChange(key === 'all' ? '' : key)}>
      <Select.Trigger
        className={showPrice ? 'sy-picker sf-price-picker' : 'sy-picker'}
        aria-label={t('ownerTest_navMyProperties') + ', ' + title(property)}
      >
        {preview(property)}
        {summary || <span className="sy-picker-title">{title(property)}</span>}
        {!property && <span className="sy-picker-count">{properties.length}</span>}
        <Select.Icon className="sy-picker-arrow">
          <ChevronDown size={18} />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal>
        <Select.Content className="sy-picker-menu" position="popper" sideOffset={7} collisionPadding={10}>
          <Select.Viewport>
            {(showPrice ? properties : [null, ...properties]).map((p) => (
              <Select.Item key={p?.key || 'all'} value={p?.key || 'all'} textValue={title(p)}>
                {preview(p)}
                <span className="sy-picker-copy">
                  <Select.ItemText>{title(p)}</Select.ItemText>
                  {p?.location && <small>{p.location}</small>}
                </span>
                <Select.ItemIndicator className="sy-picker-check">
                  <Check size={18} />
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Viewport>
        </Select.Content>
      </Select.Portal>
    </Select.Root>
  )
}

const DevelopmentCard = lazy(() =>
  import('../features/development/DevelopmentPages').then((module) => ({ default: module.DevelopmentCard })),
)

function SellerPropertyCards({ properties, inbound, nav, track, picker, development }) {
  const { t, i18n } = useTranslation()
  const listings = development
    ? properties.slice(0, 6)
    : sellerCardListings(properties, inbound, track && !picker ? 6 : undefined)
  const layout = track ? 'sy-portfolio-track' : 'sy-portfolio-grid'
  const formatPrice = (price, currency) =>
    Number(price) > 0
      ? formatPropertyPrice(price, currency || 'EUR', { compact: true, locale: i18n.language })
      : '—'
  return (
    <div
      className={`sy-portfolio-cards ${layout} discover-auction-cards invest-showcase--auction auction-mobile-stack--desktop-cards`}
      ref={track}
    >
      {listings.map((p) => {
        if (development) return <DevelopmentCard key={p.id} project={p} manage />
        const chosen = picker?.selected === p.key
        const open = () => picker ? picker.select(p.key) : nav('property', p.key)
        const buttonLabel = picker
          ? t(chosen ? 'oap_saleFormatSelected' : 'ownerCrm.labels.choose')
          : t('ownerTest_dashOpen')
        return (
          <AuctionPropertyCard
            key={p.key}
            property={p}
            className={chosen ? 'sd-selected' : undefined}
            href={ownerTestHref(V.HOME, { tab: picker ? 'deck' : 'property', highlight: p.key })}
            onOpen={open}
            imageSrc={studioUrl(getPropertyCardImage(p, PROPERTY_CARD_IMAGE_FALLBACK))}
            formatPrice={formatPrice}
            hideBuyNowAction
            mediaAction={
              <button
                type="button"
                className="auction-card__favorite"
                aria-label={(picker ? buttonLabel : t('sellerStudio.deck')) + ' · ' + p.title}
                onClick={picker ? open : () => nav('deck', p.key)}
              >
                {chosen ? <Check size={16} aria-hidden /> : <Presentation size={16} aria-hidden />}
              </button>
            }
            footerActions={
              <button
                type="button"
                className="auction-card__btn auction-card__btn--primary"
                aria-pressed={picker ? chosen : undefined}
                onClick={open}
              >
                {buttonLabel}
              </button>
            }
          />
        )
      })}
      {track && !picker && (
        <button type="button" className="sy-portfolio-more" onClick={() => nav('portfolio')}>
          <ArrowUpRight size={36} />
          <strong>{t(development ? 'develop.myProjects' : 'sellerStudio.openPortfolio')}</strong>
        </button>
      )}
    </div>
  )
}

function HomePropertySlider({ properties, inbound, nav, ready }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [strategy, setStrategy] = useState('all')
  const [search, setSearch] = useState('')
  const [projects, setProjects] = useState(null)
  const [error, setError] = useState('')
  const development = strategy === 'development'

  useEffect(() => {
    if (!development) return
    const controller = new AbortController()
    setError('')
    dealApi('/projects?mine=1', { signal: controller.signal })
      .then(setProjects)
      .catch((err) => {
        if (!controller.signal.aborted) setError(err.message === 'loginRequired' ? 'loginRequired' : 'serverError')
      })
    return () => controller.abort()
  }, [development])

  const openProjects = () => navigate('/development/mine')
  const rows = development ? projects : properties
  const matches = filterSellerListings(rows || [], development ? 'all' : strategy, search)
  const emptyKey = rows?.length ? 'nothingFound' : development ? 'develop.empty' : 'ownerTest_dashNoProperties'
  let status = null
  if (development && error) {
    status = (
      <div className="sy-card sy-paper" role="alert">
        {t('develop.' + error)}
        <button className="sy-pill" onClick={openProjects}>{t('develop.myProjects')}</button>
      </div>
    )
  } else if (development && !projects) {
    status = <p role="status">{t('develop.loading')}</p>
  } else if (!matches.length && (ready || development)) {
    status = <p className="pf-empty" role="status">{t(emptyKey)}</p>
  }

  return (
    <PropertySlider
      properties={matches}
      inbound={inbound}
      nav={development ? openProjects : nav}
      development={development}
      status={status}
      resetKey={strategy + ':' + search}
      filters={
        <PortfolioFilters home search={search} setSearch={setSearch} strategy={strategy} setStrategy={setStrategy} />
      }
    />
  )
}

function PropertySlider({ properties, inbound, nav, picker, children, development, filters, status, resetKey }) {
  const { t } = useTranslation()
  const [row, setRow] = useState(null)
  const [edges, setEdges] = useState({ start: true, end: true })
  const title = t(picker ? 'sellerStudio.promo.select' : 'ownerTest_navMyProperties')
  const selectedIndex = picker ? properties.findIndex((p) => p.key === picker.selected) : -1

  useLayoutEffect(() => {
    const card = row?.children[selectedIndex]
    if (!card) return
    const bounds = row.getBoundingClientRect()
    const rect = card.getBoundingClientRect()
    if (rect.left < bounds.left || rect.right > bounds.right) {
      row.scrollBy({ left: rect.left - bounds.left, behavior: 'instant' })
    }
  }, [row, selectedIndex, properties.length])

  useEffect(() => {
    if (!row) return
    const update = () => {
      const start = row.scrollLeft <= 1
      const end = row.scrollLeft + row.clientWidth >= row.scrollWidth - 1
      setEdges((prev) => (start === prev.start && end === prev.end ? prev : { start, end }))
    }
    const observer = new ResizeObserver(update)
    observer.observe(row)
    row.addEventListener('scroll', update)
    update()
    return () => {
      observer.disconnect()
      row.removeEventListener('scroll', update)
    }
  }, [row, properties.length])

  function slide(direction) {
    if (!row || row.children.length < 2) return
    const step = row.children[1].offsetLeft - row.children[0].offsetLeft
    row.scrollBy({ left: direction * step })
  }
  return (
    <section className="sy-portfolio-preview" aria-label={title}>
      <div className="sy-portfolio-title">
        <h2>{title}</h2>
        {row && !(edges.start && edges.end) && (
          <>
            <button
              type="button"
              disabled={edges.start}
              aria-label={t('relatedDeckPrevious')}
              onClick={() => slide(-1)}
            >
              <ChevronLeft size={18} />
            </button>
            <button
              type="button"
              disabled={edges.end}
              aria-label={t('relatedDeckNext')}
              onClick={() => slide(1)}
            >
              <ChevronRight size={18} />
            </button>
          </>
        )}
        {children}
      </div>
      {filters}
      {status || (properties.length > 0 && (
        <Suspense fallback={<p role="status">{t('sellerStudio.loading')}</p>}>
          <SellerPropertyCards
            key={resetKey}
            properties={properties}
            inbound={inbound}
            nav={nav}
            track={setRow}
            picker={picker}
            development={development}
          />
        </Suspense>
      ))}
    </section>
  )
}
function Dialog({ close, children, label, drag }) {
  const localRef = useRef(null)
  const ref = drag?.panelRef || localRef
  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return (
    <dialog
      className={drag ? 'sy-sheet sy-buyer-sheet' : 'sy-sheet'}
      style={drag?.panelDragStyle}
      ref={ref}
      aria-label={label}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div>
        {drag && <div className="sy-buyer-handle" data-sheet-drag-zone {...sheetHandleDragProps(drag)} />}
        {children}
      </div>
    </dialog>
  )
}

export default function SellerStudioPage() {
  const { t, i18n } = useTranslation()
  const lang = i18n.language
  const location = useLocation()
  const navigate = useNavigate()
  const { view, tab: routeTab, highlight, propertyId, goTo } = useOwnerTestNav()
  const tab = routeTab === 'analytics' ? 'buyers' : routeTab === 'campaign' ? 'promotion' : routeTab
  const { profile, fullName } = useOwnerTestProfile()
  const photo = useOwnerTestUserPhoto()
  const [draft] = useState(readPendingSellPurchasedProperty)
  const { gateLocked, warnGateLocked } = useOwnerWelcomeUi()
  const { getToken, userId, isLoaded } = useAuth()
  const [workspace, setWorkspace] = useState(null)
  const [error, setError] = useState(0)
  const [loginOpen, setLoginOpen] = useState(false)
  const needsLogin = error === 401 || error === 403
  const signIn = () => {
    sessionStorage.setItem('login_modal_mode', 'login')
    sessionStorage.setItem('login_modal_user_role', 'seller')
    setLoginOpen(true)
  }
  const [saving, setSaving] = useState(false)
  const submitting = useRef(false)
  const [failure, setFailure] = useState(false)
  const [drawer, setDrawer] = useState(false)
  const [task, setTask] = useState(null)
  const [now, setNow] = useState(Date.now)
  const [search, setSearch] = useState('')
  const [selectedDays, setDays] = useState(null)
  const [driveView, setDriveView] = useState(null)
  const [taskFilter, setTaskFilter] = useState('all')
  const [channel, setChannel] = useState('')
  const [strategy, setStrategy] = useState('all')
  const request = useRef()
  const panel = useRef(null)
  const buyerList = useRef(null)
  const screen = location.pathname.endsWith('/sales')
    ? 'payments'
    : (gateLocked ||
          ['settings', 'personal', 'security'].includes(new URLSearchParams(location.search).get('tab'))) &&
        view === V.PROFILE
      ? 'settings'
      : view === V.CRM
        ? ['records', 'calendar', 'dates', 'buyers'].includes(tab)
          ? tab
          : 'crm'
        : view === V.PROPERTY_ANALYTICS
          ? 'buyers'
          : Object.keys(links).find((key) => links[key] === view) ||
            (Object.hasOwn(sections, tab) && tab !== 'menu' ? tab : 'home')
  const StudioPage = studioPages[screen]
  const label = (id) => t(sections[id][0])
  const data = workspace && workspace.uid === userId ? workspace.data : empty
  const properties = data.properties.filter((p) => !p.key.startsWith('crm:'))
  const property =
    properties.find((p) => p.key === highlight) ||
    (propertyId && properties.find((p) => String(p.id) === String(propertyId)))
  const visible = filterSellerListings(properties, strategy, search)
  const deadlines = sellerDeadlines(data, now)
  const activities = data.activities
    .filter((a) => a.kind !== 'note')
    .sort((a, b) => +new Date(a.due_at) - new Date(b.due_at))
  const open = activities.filter((a) => !a.completed_at)
  const todayTasks = activities.filter(
    (a) => a.due_at && localDate(a.due_at).toDateString() === new Date(now).toDateString(),
  )
  const todayRows = todayTasks.filter((a) => !a.completed_at)
  const done = taskFilter === 'done'
  const visibleTasks = done
    ? activities.filter((a) => a.completed_at)
    : taskFilter === 'today'
      ? todayRows
      : open
  const sellerKey = useRef(null)
  const load = useCallback(async () => {
    request.current?.abort()
    const controller = new AbortController()
    request.current = controller
    try {
      const result = await requestSellerCrm('/workspace', { getToken, signal: controller.signal })
      if (controller.signal.aborted) return
      setError(0)
      setWorkspace({ uid: userId, data: result })
      setNow(Date.now())
    } catch (e) {
      if (!controller.signal.aborted) {
        if (e.status === 401 || e.status === 403) setWorkspace(null)
        setError(e.status || 503)
      }
    }
  }, [userId, getToken])
  useEffect(() => {
    if (!isLoaded && !getMobileAuthToken()) return
    const reset = () => {
      const sessionKey = String(userId) + '/' + localStorage.getItem('userId')
      if (sellerKey.current === sessionKey) {
        load()
        return
      }
      sellerKey.current = sessionKey
      setWorkspace(null)
      setTask(null)
      load()
    }
    reset()
    const tick = setInterval(() => {
      if (!document.hidden) load()
    }, 60000)
    window.addEventListener(CLERK_DB_USER_SYNCED, reset)
    window.addEventListener('owner-properties-update', load)
    window.addEventListener('online', load)
    window.addEventListener('focus', load)
    return () => {
      request.current?.abort()
      clearInterval(tick)
      window.removeEventListener(CLERK_DB_USER_SYNCED, reset)
      window.removeEventListener('owner-properties-update', load)
      window.removeEventListener('online', load)
      window.removeEventListener('focus', load)
    }
  }, [load, isLoaded])
  useEffect(() => {
    if (!error || needsLogin) return
    const retry = setInterval(() => {
      if (!document.hidden && navigator.onLine) load()
    }, 8000)
    return () => clearInterval(retry)
  }, [error, needsLogin, load])
  useEffect(() => {
    panel.current?.scrollTo(0, 0)
    if (screen !== 'drive') setDriveView(null)
    setSearch('')
    setStrategy('all')
    setChannel('')
    setDrawer(false)
    setFailure(false)
  }, [screen, highlight])
  async function save(path, body, method = 'POST') {
    if (submitting.current) return
    submitting.current = true
    setSaving(true)
    setFailure(false)
    try {
      const result = await requestSellerCrm(path, { getToken, method, body })
      setTask(null)
      if (path === '/activities' && method === 'POST') setTaskFilter('all')
      await load()
      return result
    } catch {
      setFailure(true)
    } finally {
      submitting.current = false
      setSaving(false)
    }
  }
  useEffect(() => {
    const openMenu = () => {
      if (gateLocked) {
        warnGateLocked()
        goTo(V.PROFILE)
      } else {
        setDrawer(true)
      }
    }
    window.addEventListener('owner-test:open-menu', openMenu)
    return () => window.removeEventListener('owner-test:open-menu', openMenu)
  }, [gateLocked, warnGateLocked, goTo])

  function nav(id, key) {
    if (gateLocked && id !== 'profile') {
      warnGateLocked()
      goTo(V.PROFILE)
      return
    }
    if (id === 'menu') {
      setDrawer(true)
      return
    }
    setDrawer(false)
    if (id === 'siteAssistant') {
      if (isSoftLaunchFeatureBlocked('aiAssistant')) navigate('/chat?assistant=1')
      else openOwnerAiChat()
      return
    }
    const group = ['records', 'crm', 'calendar', 'dates', 'buyers'].includes(id)
    goTo(links[id] || (group ? V.CRM : V.HOME), {
      studio: true,
      tab: links[id] || id === 'home' || id === 'crm' ? undefined : id,
      highlight: key,
    })
  }
  const action = (id, cls = 'sy-pill') => {
    const Icon = sections[id][1]
    return (
      <button className={cls} aria-expanded={id === 'menu' ? drawer : undefined} onClick={() => nav(id)}>
        <Icon size={18} />
        {label(id)}
      </button>
    )
  }
  const person = (
    <button className="sy-person" onClick={() => nav('profile')}>
      {photo ? <img src={photo} alt="" /> : <UserRound />}
      <span>
        <small>{t('sellerStudio.hello')}</small>
        <strong>{fullName?.trim().split(' ')[0] || t('ownerTest_roleSeller')}</strong>
      </span>
    </button>
  )
  const plans = (
    <button type="button" className="sy-bonus-banner" onClick={() => nav('plans')}>
      {t('sellerStudio.moreBonuses')}
      <img src={publicAsset('images/piggy-bank/gold-coin.webp')} alt="" />
      <img src={publicAsset('images/piggy-bank/gold-coin.webp')} alt="" />
      <ChevronRight size={32} aria-hidden="true" />
    </button>
  )
  const planId = profile?.subscriptionPlanId || 'standard'
  const planName = { standard: 'Standard', pro: 'Pro', institutional: 'VIP', vip: 'VIP' }[planId] || planId
  const pro = planId !== 'standard'
  const showPromotion = screen === 'promotion'
  const showTools = screen === 'tools'
  const showWithoutWorkspace = screen === 'home' || showPromotion || showTools
  const choose = (
    <PropertyPicker properties={properties} property={property} onChange={(key) => nav(screen, key)} />
  )
  const days = selectedDays ?? (screen === 'report' ? 30 : 365)
  const back = () =>
    location.state?.studio && !gateLocked
      ? navigate(-1)
      : nav(screen === 'property' ? 'portfolio' : 'home')
  const backButton = (
    <button className="sy-round" aria-label={t('ownerTestDriveDetailBack')} onClick={back}>
      <ArrowLeft />
    </button>
  )
  const header =
    screen === 'add' ? null : screen === 'portfolio' ? (
      <PortfolioCover label={label} nav={nav} back={back} ready={data !== empty} menuOpen={drawer} />
    ) : screen === 'profile' ? (
      <header className="sp-head">
        {backButton}
        <h1>{label('profile')}</h1>
        <button className="sy-round" aria-label={label('settings')} onClick={() => nav('settings')}>
          <Settings2 size={21} />
        </button>
      </header>
    ) : (
      <header>
        {screen === 'home' ? (
          <>
            {person}
            <button className="sy-pill black" onClick={() => nav('plans')} aria-label={label('plans')}>
              <Diamond size={16} />
              <span>{profile?.subscriptionPlanId?.toUpperCase() || label('plans')}</span>
            </button>
            <OwnerSupportButton className="sy-round" />
            <button className="sy-round" aria-label={label('alerts')} onClick={() => nav('alerts')}>
              <Bell size={19} />
            </button>
          </>
        ) : (
          <>
            {backButton}
            {screen === 'drive' ? (
              <button
                className="sy-round sd-calendar-link"
                aria-label={label('calendar')}
                onClick={() => nav('calendar')}
              >
                <CalendarDays size={20} />
              </button>
            ) : (
              <b>{label(screen)}</b>
            )}
            <button className="sy-round" aria-label={label('menu')} aria-expanded={drawer} onClick={() => nav('menu')}>
              <Menu />
            </button>
          </>
        )}
      </header>
    )
  const menu = drawer && (
    <SellerCabinetMenu
      photo={photo}
      onLogin={signIn}
      onPro={() => nav('plans', 'pro')}
      onProfile={() => nav('profile')}
      onClose={() => setDrawer(false)}
      columns={studioMenuGroups.map(([group, icon, ids]) => ({
        id: group,
        titleKey: 'sellerStudio.' + group,
        icon,
        links: ids.map((id) => ({
          id,
          label: t(menuLabels[id] || sections[id][0]),
          icon: menuIcons[id] || sections[id][1],
          badge: id === 'crm' ? open.length : undefined,
          active: screen === id,
          onClick: () => nav(id),
        })),
      }))}
    />
  )
  function date(at, time = true) {
    return localDate(at).toLocaleString(lang, {
      day: 'numeric',
      month: 'short',
      ...(time && { hour: '2-digit', minute: '2-digit' }),
    })
  }
  function deadline(row) {
    const { p, at, type, event } = row
    const left = at - now
    const unit = Math.abs(left) >= 86400000 ? 'day' : Math.abs(left) >= 3600000 ? 'hour' : 'minute'
    const relative = new Intl.RelativeTimeFormat(lang, { numeric: 'auto' }).format(
      Math.round(left / { day: 86400000, hour: 3600000, minute: 60000 }[unit]),
      unit,
    )
    const text = t('sellerStudio.' + type)
    const destination = ['renew', 'expires'].includes(type)
      ? 'plans'
      : type === 'drive'
        ? 'drive'
        : type === 'start' || type === 'end'
          ? screen === 'auction'
            ? 'bids'
            : 'auction'
          : type === 'review'
            ? 'price'
            : type === 'deposit' && screen !== 'payments'
              ? 'payments'
              : screen === 'property'
                ? 'buyers'
                : 'property'
    return (
      <article className={'sy-card sy-date ' + type} key={p.key + type + event?.id}>
        <button onClick={() => nav(destination, type === 'drive' ? String(event.id) : p.key)}>
          <Photo p={p} />
          <span>
            <small>{p.title}</small>
            <strong>{text}</strong>
            <small>
              {type === 'review'
                ? t('sellerStudio.quiet')
                : type === 'drive'
                  ? date(at, false) + ' – ' + date(event.endDate, false)
                  : date(at) + ' · ' + relative}
            </small>
            {type === 'deposit' && <b>{money(event.deposit, event.currency, lang)}</b>}
          </span>
          <ArrowUpRight size={18} />
        </button>
        {screen !== 'home' && (
          <>
            <button
              className="sy-remind"
              onClick={() => {
                setFailure(false)
                setTask({ title: text + ' · ' + p.title, at: Math.max(now + 3600000, at - 3600000) })
              }}
            >
              <CalendarDays size={16} />
              {t('ownerCrm.actions.addActivity')}
            </button>
            {type === 'drive' && <BookingConversation bookingId={event.id} />}
          </>
        )}
      </article>
    )
  }
  const noData = <div className="sy-card sy-empty">{t('sellerStudio.empty')}</div>
  const add = (
    <div className="sy-hero">
      <h1>{t('sellerStudio.sell')}</h1>
      {action('add')}
    </div>
  )
  const replay = () => navigate('/owner-test?owner_welcome=1')
  const home = (
    <>
      {draft?.id || draft?.propertyId ? (
        <button className="sy-card sy-paper" onClick={() => nav('add')}>
          <strong>{t('ownerTest_purchasedDraftTitle')}</strong>
          {draft.title
            ? t('ownerTest_purchasedDraftContinue', { title: draft.title })
            : t('ownerTest_purchasedDraftHint')}
        </button>
      ) : null}
      {add}
      <div className="sy-shortcuts" lang={lang}>
        <button type="button" className="sy-intro" onClick={replay}>
          <img src={publicAsset('images/seller-studio/shortcuts/welcome.webp')} alt={t('sellerStudio.brandShort')} />
          <span>{t('sellerStudio.firstVisit')}</span>
        </button>
        <button type="button" className="sy-deals" onClick={() => nav('records')}>
          <img src={publicAsset('images/seller-studio/shortcuts/deals.webp')} alt="" />
          <span>{t('ownerCrm.tabs.deals')}</span>
        </button>
        <button type="button" className="sy-drive" onClick={() => nav('drive')}>
          <img src={publicAsset('images/seller-studio/shortcuts/stay.webp')} alt="" />
          <span>{label('drive')}</span>
        </button>
      </div>
      <HomePropertySlider properties={properties} inbound={data.inbound} nav={nav} ready={data !== empty} />
      <div className="sy-pair">
        <button className="sy-pill" onClick={() => nav('crm')}>
          <ListChecks size={19} />
          {label('crm')} · {open.length}
        </button>
        {action('menu')}
      </div>
      {plans}
    </>
  )

  function confirmTaskDelete({ id, title }) {
    setFailure(false)
    setTask({ id, title, deleting: true })
  }
  const noDeadlines = (
    <div className="sy-card sy-crm-guide sy-crm-dates">
      <img src={assets + 'art9.webp'} alt="" />
      <h2>{label('dates')}</h2>
      <p>{t(properties.length ? 'sellerStudio.noDates' : 'sellerStudio.noListings')}</p>
      {action(properties.length ? 'portfolio' : 'add')}
    </div>
  )
  const crm = (
    <>
      <div className="sy-crm-links">
        {action('calendar')}
        {action('buyers')}
        <button className="sy-pill" onClick={() => nav('records')}>
          <BriefcaseBusiness size={18} />
          {t('ownerCrm.tabs.deals')}
        </button>
      </div>
      <div className="sy-card sy-crm-guide sy-crm-plan">
        <img src={assets + 'art24.webp'} alt="" />
        <small>{date(now, false)}</small>
        <h1>{t('sellerStudio.schedule')}</h1>
        {todayTasks.length ? (
          <>
            <p>
              {t('sellerStudio.todayProgress', {
                completed: todayTasks.length - todayRows.length,
                total: todayTasks.length,
              })}
            </p>
            <div className="sy-progress" aria-hidden="true">
              <span style={{ width: (100 * (todayTasks.length - todayRows.length)) / todayTasks.length + '%' }} />
            </div>
          </>
        ) : (
          <p>{t('sellerStudio.planHintEmpty')}</p>
        )}
        <button
          className="sy-pill black"
          onClick={() => {
            setFailure(false)
            setTask({ at: now + 3600000 })
          }}
        >
          <Plus size={18} />
          {t('ownerCrm.actions.addActivity')}
        </button>
      </div>
      {activities.length > 0 && (
        <div className="sy-tabs">
          {[
            ['all', 'sellerStudio.active', open.length],
            ['today', 'ownerCrm.tabs.today', todayRows.length],
            ['done', 'buyerHistory_status_completed', activities.length - open.length],
          ].map(([value, key, count]) => (
            <button key={value} aria-pressed={taskFilter === value} onClick={() => setTaskFilter(value)}>
              {t(key)} · {count}
            </button>
          ))}
        </div>
      )}
      {visibleTasks.map((a) => (
        <div key={a.id} className="sy-card sy-task">
          <button
            className="sy-round"
            aria-label={t(done ? 'ownerCrm.actions.reopen' : 'ownerCrm.actions.complete', {
              title: a.title,
            })}
            disabled={saving}
            onClick={() => save('/activities/' + a.id, { completed: !done }, 'PATCH')}
          >
            {done && <Check />}
          </button>
          <button
            onClick={() => {
              setFailure(false)
              setTask({ id: a.id, title: a.title, at: a.due_at })
            }}
          >
            <small className={!done && +new Date(a.due_at) < now ? 'sy-late' : ''}>{date(a.due_at)}</small>
            <strong>{a.title}</strong>
            <TaskTimerBadge task={a} />
          </button>
          <button
            type="button"
            className="sy-round sy-task-delete"
            aria-label={t('sellerStudio.deleteNamedTask', { title: a.title })}
            disabled={saving}
            onClick={() => confirmTaskDelete(a)}
          >
            <Trash2 size={18} />
          </button>
        </div>
      ))}
      {activities.length > 0 && !visibleTasks.length && (
        <div className="sy-card sy-empty">
          {t(
            done
              ? 'sellerStudio.noCompleted'
              : taskFilter === 'today'
                ? 'sellerStudio.noOpenToday'
                : 'sellerStudio.allDone',
          )}
        </div>
      )}
      {deadlines.length ? (
        <>
          <button className="sy-heading sy-crm-date-link" onClick={() => nav('dates')}>
            {label('dates')} · {deadlines.length}
            <ChevronRight size={20} />
          </button>
          {deadlines.slice(0, 2).map(deadline)}
        </>
      ) : noDeadlines}
    </>
  )
  const closeTask = () => {
    setFailure(false)
    setTask(null)
  }
  const form = task?.deleting ? (
    <Dialog key="delete" label={t('sellerStudio.deleteNamedTask', { title: task.title })} close={closeTask}>
      <div className="sy-task-confirm">
        <h2>{t('sellerStudio.deleteQuestion')}</h2>
        <p>{task.title}</p>
        {failure && <p role="alert">{t('sellerStudio.deleteFailed')}</p>}
        <button type="button" className="sy-pill" disabled={saving} onClick={closeTask}>
          {t('documentsModal_cancel')}
        </button>
        <button
          type="button"
          className="sy-pill sy-task-confirm-delete"
          disabled={saving}
          onClick={() => save('/activities/' + task.id, undefined, 'DELETE')}
        >
          <Trash2 size={17} />
          {t('sellerStudio.deleteTask')}
        </button>
      </div>
    </Dialog>
  ) : task && (
    <Dialog label={t(task.id ? 'ownerCrm.actions.reschedule' : 'ownerCrm.actions.addActivity')} close={closeTask}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          const form = new FormData(e.currentTarget)
          const schedule = taskSchedulePayload(form, 'at')
          if (task.id) save('/activities/' + task.id, schedule, 'PATCH')
          else
            save('/activities', {
              deal_id: task.dealId || undefined,
              kind: form.get('kind') || 'task',
              title: String(form.get('title')).trim(),
              ...schedule,
            })
        }}
      >
        <header>
          <h2>{t(task.id ? 'ownerCrm.actions.reschedule' : 'ownerCrm.actions.addActivity')}</h2>
          <button
            className="sy-round"
            type="button"
            aria-label={t('ownerCrm.actions.close')}
            onClick={closeTask}
          >
            <X />
          </button>
        </header>
        {!task.id && <TaskKindPicker />}
        <label>
          {t('ownerCrm.activity.task')}
          <input
            name="title"
            required
            pattern=".*\S.*"
            maxLength="1600"
            defaultValue={task.title}
            readOnly={!!task.id}
          />
        </label>
        <SellerTaskSchedule
          task={activities.find((row) => row.id === task.id)}
          dateName="at"
          defaultDate={localInput(task.at)}
        />
        {failure && <p role="alert">{t('ownerCrm.errors.save')}</p>}
        <button disabled={saving} className="sy-pill black wide">
          {t('ownerCrm.actions.save')}
        </button>
        {task.id && (
          <button
            type="button"
            className="sy-pill sy-task-delete"
            disabled={saving}
            onClick={() => confirmTaskDelete(task)}
          >
            <Trash2 size={17} />
            {t('sellerStudio.deleteTask')}
          </button>
        )}
      </form>
    </Dialog>
  )
  const propertyEvents = data.inbound.filter((e) => !property || e.propertyKey === property.key)
  const propertyFilters = (
    <>
      <label className="sy-search">
        <Search size={20} />
        <input
          type="search"
          value={search}
          placeholder={t('ownerCrm.labels.search')}
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>
      <div className="sy-tabs sf-tabs">
        {['all', 'auction', 'buy_now', 'shares', 'debt'].map((k) => (
          <button key={k} aria-pressed={strategy === k} onClick={() => setStrategy(k)}>
            {t(k === 'all' ? 'ownerCrm.stage.all' : 'ownerCrm.channel.' + k)}
          </button>
        ))}
      </div>
    </>
  )
  const portfolio = (
    <>
      <PortfolioFilters search={search} setSearch={setSearch} strategy={strategy} setStrategy={setStrategy} />
      {visible.length ? (
        <SellerPropertyCards properties={visible} inbound={data.inbound} nav={nav} />
      ) : (
        <p className="pf-empty" role="status">{t(properties.length ? 'nothingFound' : 'ownerTest_dashNoProperties')}</p>
      )}
      {action('manage')}
    </>
  )
  const detail = property ? (
    <>
      <PropertyGallery key={property.key} p={property} channel={channelOf(property)} t={t} lang={lang} />
      <div className="sf-facts">
        {['buyers', 'bids', 'drive'].map((k, i) => {
          const rows = data.inbound.filter((e) => e.propertyKey === property.key)
          return (
            <button className="sy-card" key={k} onClick={() => nav(k, property.key)}>
              <strong>
                {i === 0
                  ? new Set(rows.map((r) => r.buyerId).filter(Boolean)).size
                  : rows.filter((r) => r.kind === (i === 1 ? 'bid' : 'booking')).length}
              </strong>
              <small>{label(k)}</small>
            </button>
          )
        })}
      </div>
      {deadlines.filter((d) => d.p.key === property.key).map(deadline)}
      <button className="sy-pill black" onClick={() => nav('deck', property.key)}>
        <Presentation size={18} />
        {label('deck')}
      </button>
      <button className="sy-pill" onClick={() => nav('value', property.key)}>
        {label('value')}
      </button>
      {['price', 'bids', 'promotion', 'manage'].map((k) => (
        <button key={k} className="sy-route" onClick={() => nav(k, property.key)}>
          {label(k)}
          <ChevronRight />
        </button>
      ))}
    </>
  ) : (
    portfolio
  )
  const stats = sellerStats(propertyEvents, days, now)
  const buyerOverview = (
    <>
      <BuyerInterests
        stats={stats}
        channel={channel}
        onChannel={setChannel}
        onTotal={() => {
          setChannel('')
          if (screen === 'report') nav('buyers', property?.key)
          else requestAnimationFrame(() => buyerList.current?.scrollIntoView({ block: 'start' }))
        }}
      >
        {choose}
        <div className="sy-tabs">
          {[7, 30, 365].map((n) => (
            <button
              key={n}
              aria-pressed={days === n}
              onClick={() => {
                setDays(n)
                setChannel('')
              }}
            >
              {t('sellerStudio.d' + n)}
            </button>
          ))}
        </div>
      </BuyerInterests>
      <StudioBuyers
        key={days + ':' + channel}
        listRef={buyerList}
        buyers={stats.buyers}
        channel={channel}
        inbound={propertyEvents}
        properties={properties}
        channelOf={channelOf}
        date={date}
        nav={nav}
      />
    </>
  )
  const studio = {
    screen,
    driveView,
    setDriveView,
    choose,
    planName,
    pro,
    replay,
    assets,
    lang,
    t,
    data,
    properties,
    property,
    profile,
    photo,
    fullName,
    highlight,
    nav,
    action,
    Photo,
    CountryFlag,
    PropertyPicker,
    Dialog,
    money,
    date,
    label,
    load,
    save,
    saving,
    setTask,
    deadlines,
    deadline,
    noData,
    now,
    getToken,
    panel,
    plans,
    buyerOverview,
  }
  const content = {
    promotion: (
      <>{(!error || needsLogin || data.sellerId) && (
        <SellerPromotion studio={studio} needsLogin={needsLogin} signIn={signIn} />
      )}</>
    ),
    home,
    portfolio,
    property: detail,
    crm,
    buyers: buyerOverview,
    auction: (
      <>
        {deadlines
          .filter((d) => ['start', 'end'].includes(d.type) && (!property || d.p.key === property.key))
          .map((r) => (
            <AuctionStage key={r.p.key} row={r} ctx={studio} />
          ))}
        {!deadlines.some(
          (d) => ['start', 'end'].includes(d.type) && (!property || d.p.key === property.key),
        ) && noData}
        {action('bids')}
      </>
    ),
    dates: (
      <>
        {deadlines.length ? deadlines.map(deadline) : noDeadlines}
        {action('crm')}
      </>
    ),
    deck: (
      <DeckStudio
        ctx={studio}
        listings={visible}
        filters={propertyFilters}
        clearFilters={() => {
          setSearch('')
          setStrategy('all')
        }}
      />
    ),
  }
  return (
    <div className="sp-scroll" ref={panel}>
      <div className="sy-studio" data-screen={screen}>
        {header}
        <main key={screen + ':' + highlight + ':' + (data.sellerId || '')}>
          {!showTools && (!showPromotion || !needsLogin) && error ? (
            <div className="sy-card sy-paper" role="alert">
              {needsLogin ? (
                <button className="sy-pill black" onClick={signIn}>
                  <UserRound size={17} />
                  {t('ownerValuation.signIn')}
                </button>
              ) : (
                <>
                  {t('ownerCrm.errors.load')}
                  <button className="sy-pill" onClick={load}>
                    <RotateCw size={17} />
                    {t('ownerCrm.actions.retry')}
                  </button>
                </>
              )}
            </div>
          ) : data === empty && !showWithoutWorkspace ? (
            <div className="sy-wait" role="status">
              {t('sellerStudio.loading')}
            </div>
          ) : null}
          {!showPromotion && failure && !task && <p role="alert">{t('ownerCrm.errors.save')}</p>}
          <Suspense fallback={<div className="sy-wait">{t('sellerStudio.loading')}</div>}>
            {data !== empty || showWithoutWorkspace || (StudioPage && !needsLogin && error)
              ? content[screen] ||
                (StudioPage ? <StudioPage studio={studio} /> : <SellerStudioFlows {...studio} />)
              : null}
          </Suspense>
        </main>
        {screen === 'portfolio' && <PortfolioActions label={label} nav={nav} />}
        {menu}
        <TaskTimerAlerts key={data.sellerId} activities={data.activities} />
        {form}
        {loginOpen && (
          <Suspense fallback={null}>
            <LoginModal
              isOpen
              authEntryVariant="default"
              loginRole="seller"
              onClose={() => {
                setLoginOpen(false)
                load()
              }}
            />
          </Suspense>
        )}
      </div>
      {!['assistant', 'buyers'].includes(screen) && (
        <div className="sp-site-footer">
          <Suspense fallback={null}>
            <Footer sellerNav={nav} />
          </Suspense>
        </div>
      )}
    </div>
  )
}

function DeckStudio({ ctx, listings, filters, clearFilters }) {
  const { t, properties, property, action, nav, data } = ctx
  const [selected, setSelected] = useState(property?.key || '')
  const [searching, setSearching] = useState(false)
  const [page, setPage] = useState(0)
  const [edits] = useState(() => new Map())
  const active = properties.find((p) => p.key === selected)
  // A workspace refresh can remove a listing while its preview is open.
  const step = active ? page : 0
  useEffect(() => {
    if (!active) setPage(0)
  }, [active])
  return (
    <section className={'sy-tool sd-deck' + (step ? ' sd-editor' : '') + (active ? ' sdai-active' : '')}>
      {!active && (
        <img
          className="sy-tool__hero"
          src={publicAsset('images/seller-studio/deck-hero.webp')}
          width="840"
          height="672"
          alt=""
        />
      )}
      {!step && properties.length > 0 && (
        <PropertyPicker
          properties={properties}
          property={active}
          showPrice
          prompt={t('sellerStudio.promo.select')}
          onChange={(key) => {
            setSelected(key)
            clearFilters()
            setSearching(false)
          }}
        />
      )}
      {!active && (
        <>
          {!!properties.length && <p className="sdai-notice">{t('sellerStudio.aiDeck.notice')}</p>}
          {properties.length > 1 && (
            <>
              <PropertySlider
                properties={listings}
                inbound={data.inbound}
                nav={nav}
                picker={{
                  selected: '',
                  select: (key) => {
                    setSelected(key)
                    if (searching) {
                      clearFilters()
                      setSearching(false)
                    }
                  },
                }}
              >
                <button
                  type="button"
                  aria-expanded={searching}
                  aria-label={t(searching ? 'ownerCrm.actions.close' : 'ownerCrm.labels.search')}
                  onClick={() => {
                    if (searching) clearFilters()
                    setSearching(!searching)
                  }}
                >
                  {searching ? <X size={18} /> : <Search size={18} />}
                </button>
              </PropertySlider>
              {searching && (
                <div className="sd-filters">
                  {filters}
                  {!listings.length && <p>{t('nothingFound')}</p>}
                  <div>
                    {action('add')}
                    {action('manage')}
                  </div>
                </div>
              )}
            </>
          )}
          {!properties.length && (
            <>
              <h1>{t('sellerStudio.deckEmpty')}</h1>
              <p>{t('sellerStudio.copy1')}</p>
              {action('add', 'sy-tool__primary')}
            </>
          )}
        </>
      )}
      {active && !searching && (
        <SellerDeckStudio
          key={active.key + ':' + ctx.lang}
          ctx={{ ...ctx, property: active }}
          urls={listingImages(active).slice(0, 20)}
          manualPage={step}
        >
          <Deck
            key={active.key}
            ctx={{ ...ctx, property: active }}
            edits={edits}
            page={step}
            setPage={(next) => {
              setSelected(active.key)
              setPage(next)
            }}
          />
        </SellerDeckStudio>
      )}
    </section>
  )
}

function Deck({ ctx, edits, page, setPage }) {
  const { property: p, data, t, lang, panel } = ctx
  const images = listingImages(p).slice(0, 20)
  const [config, setConfig] = useState(() => {
    const draft = edits.get(p.key) || data.projects?.find((r) => r.kind === 'deck' && r.property_key === p.key)?.content
    const picks = draft?.photos?.filter((i) => images[i]) || []
    return {
      title: String(p.title || '').slice(0, 180),
      style: 'magazine',
      price: true,
      location: true,
      description: String(p.description || '').slice(0, 800),
      ...draft,
      photos: picks.length ? picks : images.slice(0, 5).map((_, i) => i),
    }
  })
  const [index, setIndex] = useState(0)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const [pdf, setPdf] = useState(null)
  const download = useRef(null)
  useEffect(() => {
    if (!pdf) return
    const url = URL.createObjectURL(pdf)
    const a = download.current
    if (a) a.href = url
    return () => URL.revokeObjectURL(url)
  }, [pdf])
  const update = (patch) => {
    const next = { ...config, ...patch }
    edits.set(p.key, next)
    setConfig(next)
  }
  const { style, title, price, location, description } = config
  const change = (n) => {
    setPdf(null)
    setPage(n)
    setIndex(0)
    setError(false)
    panel.current.scrollTo(0, 0)
  }
  const pictures = config.photos.map((i) => images[i]).filter(Boolean)
  const subtitle = [
    location && p.location,
    p.area && p.area + ' ' + t('sellerStudio.area'),
    price && money(p.price, p.currency, lang),
  ]
    .filter(Boolean)
    .join(' · ')
  const photoSlides = pictures.length ? pictures : [null]
  const slides = [
    ...photoSlides.map((src) => ({ src })),
    ...(description.trim() ? [{ text: description }] : []),
  ]
  const render = ({ src, text }, i) => (
    <article key={i} className={'sf-slide ' + style + (text ? ' text' : '')}>
      {src && <img alt="" src={src} onError={applyPropertyImageFallback} />}
      <small>
        {t('ownerTest_brandName')}　/　{String(i + 1).padStart(2, '0')}
      </small>
      {text ? (
        <p>{text}</p>
      ) : (
        <div>
          <h2>{title}</h2>
          <p>{subtitle}</p>
        </div>
      )}
    </article>
  )
  const exportPdf = async () => {
    setBusy(true)
    setError(false)
    try {
      setPdf(await exportDeckPdf({ photos: pictures, title, subtitle, description, style }))
    } catch {
      setError(true)
    } finally {
      setBusy(false)
    }
  }
  const valid = !!title.trim()
  const toggle = (i) => {
    const current = config.photos
    update({
      photos: current.includes(i)
        ? current.length === 1
          ? current
          : current.filter((x) => x !== i)
        : [...current, i],
    })
  }
  const move = (delta) => setIndex((index + delta + slides.length) % slides.length)
  return (
    <>
      {page === 0 ? (
        <>
          <section className="sd-design">
            <h2>{t('sellerStudio.design')}</h2>
            <details className="sd-settings">
              <summary>
                <Settings2 size={19} />
                {t('sellerStudio.deckSettings')}
                <ChevronDown size={18} />
              </summary>
              <div className="sf-fields">
                {['price', 'location'].map((k) => (
                  <button
                    key={k}
                    role="switch"
                    aria-checked={config[k]}
                    className="sy-route sf-switch"
                    onClick={() => update({ [k]: !config[k] })}
                  >
                    {t('ownerCrm.labels.' + k)}
                    <i />
                  </button>
                ))}
              </div>
              {images.length > 0 && (
                <>
                  <h2>{t('sellerStudio.slides')}</h2>
                  <small>{t('sellerStudio.photoHint')}</small>
                  <div className="sy-thumbs">
                    {images.map((src, i) => (
                      <button key={i} aria-pressed={config.photos.includes(i)} onClick={() => toggle(i)}>
                        <img alt={String(i + 1)} src={src} onError={applyPropertyImageFallback} />
                        {config.photos.includes(i) && <Check size={18} />}
                      </button>
                    ))}
                  </div>
                </>
              )}
            </details>
            <div className="sf-styles">
              {['magazine', 'light', 'dark'].map((k) => (
                <button key={k} className={k} aria-pressed={k === style} onClick={() => update({ style: k })}>
                  <span>
                    {pictures[0] && <img src={pictures[0]} alt="" onError={applyPropertyImageFallback} />}
                    {t('sellerStudio.sample')}
                  </span>
                  {t('sellerStudio.' + k)}
                </button>
              ))}
            </div>
          </section>
          <button className="sy-tool__primary" onClick={() => change(1)}>
            {t('sellerStudio.build')}
          </button>
        </>
      ) : (
        <>
          <div className="sf-viewer">{render(slides[index] || slides[0], index)}</div>
          <div className="sy-heading">
            <button className="sy-round" aria-label={t('oap_publishBack')} onClick={() => move(-1)}>
              <ArrowLeft />
            </button>
            <b>
              {index + 1} / {slides.length}
            </b>
            <button className="sy-round" aria-label={t('oap_publishNext')} onClick={() => move(1)}>
              <ChevronRight />
            </button>
          </div>
          {page === 1 ? (
            <>
              <div className="sf-fields">
                <label>
                  {t('ownerCrm.labels.title')}
                  <input maxLength={180} value={title} onChange={(e) => update({ title: e.target.value })} />
                </label>
                <label>
                  {t('sellerStudio.description')}
                  <textarea
                    maxLength={800}
                    value={description}
                    onChange={(e) => {
                      update({ description: e.target.value })
                      if (!e.target.value.trim()) setIndex(0)
                    }}
                  />
                </label>
              </div>
              <div className="sd-actions">
                <SaveProject ctx={ctx} kind="deck" content={config} disabled={!valid} />
                <button className="sy-tool__primary" disabled={!valid} onClick={() => change(2)}>
                  {t('sellerStudio.preview')}
                  <ChevronRight size={17} />
                </button>
              </div>
            </>
          ) : (
            <>
              {error && <p role="alert">{t('sellerStudio.pdfError')}</p>}
              {pdf ? (
                <a
                  className="sy-tool__primary"
                  ref={download}
                  download={
                    title
                      .replace(/[^\p{L}\p{N}\s._-]/gu, '')
                      .trim()
                      .slice(0, 80) + '.pdf'
                  }
                >
                  <FileDown size={18} />
                  {t('sellerStudio.savePdf')}
                </a>
              ) : (
                <button className="sy-tool__primary" disabled={busy} onClick={exportPdf}>
                  <FileDown size={18} />
                  {t('sellerStudio.savePdf')}
                </button>
              )}
              <button className="sy-pill" onClick={() => window.print()}>
                {t('sellerStudio.print')}
              </button>
              {createPortal(<div className="sy-print">{slides.map(render)}</div>, document.body)}
            </>
          )}
          <button className="sy-pill" disabled={busy} onClick={() => change(page - 1)}>
            {t('oap_publishBack')}
          </button>
        </>
      )}
    </>
  )
}

// sellerStats orders channels by activity, so the largest segment gets the brand color.
const interestColors = ['var(--sy-cyan)', '#f5a157', '#ba7897', '#96c24f', '#3d9734', '#865dd9']

function BuyerInterests({ stats, channel, onChannel, onTotal, children }) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language
  const gradientId = useId()
  const gap = stats.channels.length > 1 ? 4 : 0
  const sweep = 360 - gap * stats.channels.length
  const percent = new Intl.NumberFormat(lang, { style: 'percent', maximumFractionDigits: 1 })
  let angle = 90 + gap / 2
  const segments = stats.channels.map(([id, count], i) => {
    const share = count / stats.total
    const start = angle
    const end = start + share * sweep
    angle = end + gap
    return {
      id, count, start, end,
      color: interestColors[i % interestColors.length],
      name: t('ownerCrm.channel.' + id),
      percent: percent.formatToParts(share),
    }
  })
  const selected = segments.find((segment) => segment.id === channel)
  const toggle = (id) => onChannel(channel === id ? '' : id)
  const shareLabel = (segment) => (
    <b className="sy-share">
      {segment.percent.map(({ type, value }, i) => <span key={i} data-part={type}>{value}</span>)}
    </b>
  )
  return (
    <article className="sy-card sy-interests" aria-label={t('sellerStudio.interests')}>
      <div className="sy-ring">
        <svg viewBox="0 0 264 264" aria-hidden="true">
          <defs>
            <linearGradient id={gradientId} x1="37%" y1="0%" x2="63%" y2="100%">
              <stop stopColor="var(--sy-cyan-light)" />
              <stop offset="75%" stopColor="var(--sy-cyan)" />
            </linearGradient>
          </defs>
          {!segments.length && <circle cx="132" cy="132" r="108" fill="none" stroke="#e9ebf2" strokeWidth="36" />}
          {segments.map(({ id, start, end, color }, index) => (
            <Sector
              key={id}
              cx={132}
              cy={132}
              innerRadius={90}
              outerRadius={126}
              startAngle={start}
              endAngle={end}
              cornerRadius={Math.min(12, (end - start) * 0.7)}
              fill={index === 0 ? `url(#${gradientId})` : color}
              className={id === channel ? 'sy-slice-selected' : undefined}
              onClick={() => toggle(id)}
            />
          ))}
        </svg>
        <button type="button" className="sy-ring-center" onClick={onTotal} aria-live="polite">
          {selected ? shareLabel(selected) : <b>{stats.buyers.length.toLocaleString(lang)}</b>}
          <span style={{ '--segment': selected?.color }}>{selected?.name || t('ownerCrm.tabs.contacts')}</span>
        </button>
      </div>
      <div className="sy-buyer-filters">{children}</div>
      {segments.map((segment) => (
        <button
          type="button"
          className="sy-channel"
          aria-pressed={segment.id === channel}
          key={segment.id}
          onClick={() => toggle(segment.id)}
          style={{ '--segment': segment.color }}
        >
          <i aria-hidden="true" />
          <span>
            {segment.name}
            <small>{t('sellerStudio.buyerActions', { count: segment.count })}</small>
          </span>
          {shareLabel(segment)}
        </button>
      ))}
    </article>
  )
}

function CountryFlag({ code }) {
  const [failed, setFailed] = useState(null)
  if (code && failed === code) {
    return <span aria-hidden="true" className="sy-flag">{flagEmojiFromAlpha2(code)}</span>
  }
  return code ? (
    <img
      className="sy-flag"
      alt=""
      src={`https://flagcdn.com/w160/${code.toLowerCase()}.png`}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailed(code)}
    />
  ) : (
    <Globe2 className="sy-flag" aria-hidden="true" />
  )
}

function BuyerRowIdentity({ buyer, lang, t }) {
  const code = buyer.iso
  const country = code ? getLocalizedCountryName(code, lang) : t('ownerCrm.labels.countryUnknown')
  return (
    <>
      <span className="sy-contact-avatar" data-tone={buyer.id % 5} aria-hidden="true">
        <UserRound size={25} />
      </span>
      <span className="sy-buyer-name">
        <strong>{t('ownerCrm.labels.unnamedBuyer')} #{buyer.id}</strong>
        <small>
          <CountryFlag code={code} />
          {country}
        </small>
      </span>
    </>
  )
}

function BuyerIdentity({ buyer, lang, t }) {
  return (
    <>
      <span className="sy-buyer-avatar" aria-hidden="true">
        <CountryFlag code={buyer.iso} />
      </span>
      <span className="sy-buyer-name">
        <strong>{t('sellerStudio.buyerIdShort', { id: buyer.id })}</strong>
        <small>{buyer.iso ? getLocalizedCountryName(buyer.iso, lang) : t('ownerCrm.labels.countryUnknown')}</small>
      </span>
    </>
  )
}

const buyerChannels = [
  ['auction', Gavel],
  ['shares', ChartPie],
  ['test_drive', BedDouble],
  ['buy_now', ShoppingBag],
  ['debt', Wallet],
]

function BuyerMetrics({ buyer, channel, t }) {
  const count = new Set(buyer.events.map((e) => e.propertyKey).filter(Boolean)).size
  return (
    <>
      <div className="sy-buyer-stats">
        <div>
          <Activity size={21} />
          <strong>{buyer.events.length}</strong>
          <small>{t('sellerStudio.actions')}</small>
        </div>
        <div>
          <Building2 size={21} />
          <strong>{count}</strong>
          <small>{t('ownerCrm.tabs.properties')}</small>
        </div>
      </div>
      <dl className="sy-buyer-breakdown">
        {buyerChannels.filter(([key]) => !channel || channel === key).map(([key, Icon]) => (
          <div key={key}>
            <dt><span><Icon size={17} /></span>{t('ownerCrm.channel.' + key)}</dt>
            <dd>{buyer.events.filter((e) => e.channel === key).length}</dd>
          </div>
        ))}
      </dl>
    </>
  )
}

function BuyerChat({ bookings, date, t }) {
  const [id, setId] = useState('')
  const current = bookings.find((b) => String(b.id) === id) || bookings[0]
  if (!current) return null
  const details = (b) => [b.date && date(b.date, false), '#' + b.id].filter(Boolean).join(' · ')
  return (
    <div className="sy-buyer-chat">
      <div className="sy-buyer-booking">
        <CalendarDays size={20} />
        <span>
          {current.title}
          <small>{details(current)}</small>
        </span>
        {bookings.length > 1 && (
          <>
            <ChevronDown size={18} />
            <select
              aria-label={t('ownerTest_dashBookings')}
              value={current.id}
              onChange={(e) => setId(e.target.value)}
            >
              {bookings.map((b) => (
                <option key={b.id} value={b.id}>
                  {details(b)} · {b.title}
                </option>
              ))}
            </select>
          </>
        )}
      </div>
      <BookingConversation key={current.id} bookingId={current.id} scrollOnOpen />
    </div>
  )
}

function StudioBuyers({
  listRef, buyers, channel, inbound, properties, channelOf, date, nav,
}) {
  const { t, i18n } = useTranslation()
  const lang = i18n.language
  const [selected, setSelected] = useState(null)
  const { rows, regions } = sellerBuyerRows(buyers, channel)
  const buyer = rows.find((b) => b.id === selected)
  const close = () => setSelected(null)
  const drag = useBottomSheetDrag({
    isOpen: Boolean(buyer),
    visible: Boolean(buyer),
    requestClose: close,
    dismissOnly: true,
  })
  const [limit, setLimit] = useState(8)
  if (!rows.length) return <div className="sy-card sy-empty">{t('sellerStudio.empty')}</div>
  return (
    <>
      <section className="sy-card sy-paper sy-regions">
        <h2>{t('sellerStudio.regions')}</h2>
        {regions.map(([iso, count]) => (
          <div className="sy-region" key={iso || 'unknown'}>
            <CountryFlag code={iso} />
            <span>{iso ? getLocalizedCountryName(iso, lang) : t('ownerCrm.labels.countryUnknown')}</span>
            <b>{count}</b>
            <div className="sy-progress">
              <span style={{ width: (100 * count) / rows.length + '%' }} />
            </div>
          </div>
        ))}
      </section>
      <div className="sy-buyer-title" ref={listRef}>
        <h2>{t('ownerCrm.tabs.contacts')}</h2>
        <b>{rows.length}</b>
      </div>
      {rows.slice(0, limit).map((row) => (
        <button
          className="sy-card sy-buyer"
          key={row.id}
          aria-haspopup="dialog"
          onClick={() => setSelected(row.id)}
        >
          <BuyerRowIdentity buyer={row} lang={lang} t={t} />
          <span className="sy-buyer-count">
            <small>{t('sellerStudio.actions')}</small>
            <b>{row.events.length}</b>
          </span>
          <ChevronRight size={18} />
        </button>
      ))}
      {rows.length > limit && (
        <button type="button" className="sy-pill sy-more-buyers" onClick={() => setLimit(limit + 10)}>
          {t('showMore', { count: Math.min(10, rows.length - limit) })} <ChevronDown size={16} />
        </button>
      )}
      {buyer && (
        <Dialog label={t('ownerCrm.timeline.buyerId', { id: buyer.id })} close={close} drag={drag}>
          <div className="sy-buyer-head">
            <BuyerIdentity buyer={buyer} lang={lang} t={t} />
            <button type="button" className="sy-round" onClick={close} aria-label={t('ownerCrm.actions.close')}>
              <X size={20} />
            </button>
          </div>
          <div className="sy-buyer-content">
            <BuyerMetrics buyer={buyer} channel={channel} t={t} />
            <BuyerChat bookings={sellerBuyerBookings(inbound, buyer.id)} date={date} t={t} />
            <details
              className="sy-buyer-history"
              onToggle={({ currentTarget }) => {
                if (currentTarget.open) currentTarget.scrollIntoView({ block: 'start' })
              }}
            >
              <summary className="sy-buyer-title">
                <strong>{t('ownerCrm.timeline.history')}</strong>
                <b>{buyer.events.length}</b>
                <ChevronDown size={18} />
              </summary>
              {buyer.events.map((e) => (
                <article key={e.key} className="sy-buyer-event">
                  <small>
                    <b>{t('ownerCrm.channel.' + e.channel)}</b>
                    <time>{date(e.createdAt)}</time>
                  </small>
                  <strong>{e.title}</strong>
                  <small>{t('ownerCrm.status.' + e.status, { defaultValue: t('ownerCrm.stage.' + e.stage) })}</small>
                </article>
              ))}
            </details>
            <Matches ctx={{ properties, channelOf, t, nav }} buyer={buyer} />
          </div>
        </Dialog>
      )}
    </>
  )
}

function Matches({ ctx: { properties, channelOf, t, nav }, buyer }) {
  const rows = properties.filter(
    (p) =>
      p.moderation_status === 'approved' &&
      !p.buy_now_completed_at &&
      !buyer.events.some((e) => e.propertyKey === p.key) &&
      buyer.events.some((e) => e.channel === channelOf(p)),
  )
  if (!rows.length) return null
  return (
    <article>
      <strong>{t('sellerStudio.matches')}</strong>
      {rows.slice(0, 3).map((p) => (
        <button key={p.key} className="sy-route" onClick={() => nav('property', p.key)}>
          {p.title}
          <ChevronRight size={17} />
        </button>
      ))}
    </article>
  )
}
function AuctionStage({ ctx, row }) {
  const { t, date, nav, now, assets, setTask } = ctx
  const { p, at, type } = row
  const start = +localDate(type === 'start' ? p.created_at : p.auction_end_date)
  const progress =
    Number.isFinite(start) && start < at
      ? Math.max(0, Math.min(100, ((now - start) / (at - start)) * 100))
      : 0
  const ms = Math.max(0, at - now)
  const unit = ms >= 86400000 ? 'day' : ms >= 3600000 ? 'hour' : 'minute'
  const left = Math.round(ms / { day: 86400000, hour: 3600000, minute: 60000 }[unit])
  return (
    <>
      <button className="sf-cover" onClick={() => nav('property', p.key)}>
        <Photo p={p} />
        <span>
          <strong>{p.title}</strong>
          <small>{p.location}</small>
        </span>
      </button>
      <div className="sy-card sy-paper">
        <small>{t('sellerStudio.' + type)}</small>
        <h2>{new Intl.RelativeTimeFormat(ctx.lang).format(left, unit)}</h2>
        {progress > 0 && (
          <div className="sy-progress">
            <span style={{ width: progress + '%' }} />
          </div>
        )}
        <strong>{date(at)}</strong>
      </div>
      <button className="sy-card sf-tile" onClick={() => nav('bids', p.key)}>
        <img alt="" src={assets + 'art2.webp'} />
        <strong>{t('sellerStudio.bidding')}</strong>
        <ArrowUpRight size={17} />
      </button>
      {ms > 3600000 && (
        <button
          className="sy-pill black"
          onClick={() => setTask({ title: t('sellerStudio.' + type) + ' · ' + p.title, at: at - 3600000 })}
        >
          {t('sellerStudio.remind')}
          <CalendarDays size={18} />
        </button>
      )}
    </>
  )
}
function moderation(t, p) {
  const suffix = { approved: 'Approved', pending: 'Pending', draft: 'Draft', rejected: 'Rejected' }[
    p.moderation_status
  ]
  return suffix ? t('ownerTest_moderation' + suffix) : t('ownerCrm.status.unknown')
}
function PropertyGallery({ p, t, lang, channel }) {
  const images = listingImages(p)
  const [pic, setPic] = useState(0)
  const [open, setOpen] = useState(false)
  const move = (delta) => setPic((i) => (i + delta + images.length) % images.length)
  const start = useRef(null)
  useEffect(() => {
    if (!open) return
    const onKey = (e) => {
      if (e.key === 'ArrowLeft') move(-1)
      if (e.key === 'ArrowRight') move(1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, images.length])
  const photo = (
    <img
      src={images[pic] || PROPERTY_CARD_IMAGE_FALLBACK}
      alt={p.title}
      onError={applyPropertyImageFallback}
    />
  )
  return (
    <>
      <button className="sf-cover" disabled={!images.length} onClick={() => setOpen(true)}>
        {photo}
      </button>
      {images.length > 1 && (
        <div className="sy-thumbs">
          {images.map((src, i) => (
            <button key={i} aria-pressed={i === pic} onClick={() => setPic(i)}>
              <img src={src} alt={String(i + 1)} onError={applyPropertyImageFallback} />
            </button>
          ))}
        </div>
      )}
      <div className="sy-card sf-fields">
        <div className="sy-heading">
          <h2>{p.title}</h2>
          <small>{t('ownerCrm.channel.' + channel)}</small>
        </div>
        <small>
          {[moderation(t, p), p.location, p.area && p.area + ' ' + t('sellerStudio.area')]
            .filter(Boolean)
            .join(' · ')}
        </small>
        <h2>{money(p.price, p.currency, lang)}</h2>
      </div>
      {open && (
        <Dialog label={p.title} close={() => setOpen(false)}>
          <div
            className="sf-gallery"
            onTouchStart={(e) => {
              start.current = e.touches[0].clientX
            }}
            onTouchEnd={(e) => {
              const delta = start.current - e.changedTouches[0].clientX
              if (Math.abs(delta) > 50) move(Math.sign(delta))
            }}
          >
            <button
              className="sy-round"
              aria-label={t('ownerCrm.actions.close')}
              onClick={() => setOpen(false)}
            >
              <X />
            </button>
            {photo}
            <div className="sy-heading">
              <button className="sy-round" aria-label={t('oap_publishBack')} onClick={() => move(-1)}>
                <ArrowLeft />
              </button>
              {pic + 1} / {images.length}
              <button className="sy-round" aria-label={t('oap_publishNext')} onClick={() => move(1)}>
                <ChevronRight />
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </>
  )
}
