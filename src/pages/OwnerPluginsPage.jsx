import { lazy, Suspense, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUpRight, Check, ChevronRight } from 'lucide-react'
import { Trans, useTranslation } from 'react-i18next'
import { GoogleIcon, WhatsAppIcon } from '../components/icons/ContactChannelIcons'
import { requestSellerCrm } from '../services/sellerCrmApi'
import { OwnerAssistantPluginDrawer, OwnerMcpConsent, OwnerPluginDrawer } from '../components/OwnerAiPlugins'
import { useOwnerCalendarConnection } from '../hooks/useOwnerCalendarConnection'
import './OwnerPluginsPage.css'

const LoginModal = lazy(() => import('../components/LoginModal'))

const calendarProvider = {
  id: 'calendar',
  icon: 'calendar.jpg',
  labelKey: 'ownerPlugins.provider',
  shortLabelKey: 'ownerPlugins.pickerProviders.calendar',
}

const assistants = [
  { id: 'chatgpt', icon: 'chatgpt.png', labelKey: 'ownerPlugins.pickerProviders.chatgpt' },
  { id: 'claude', icon: 'claude.jpg', labelKey: 'ownerPlugins.pickerProviders.claude' },
  { id: 'gemini', icon: 'gemini.jpg', labelKey: 'ownerPlugins.pickerProviders.gemini' },
]
const providers = [calendarProvider, ...assistants]
const count = providers.length
const slides = [...providers, ...providers, ...providers]
const initialIndex = count + 1

function slideWidth(track) {
  return track.firstElementChild.getBoundingClientRect().width
}

function scrollToSlide(track, index, behavior = 'instant') {
  track.scrollTo({ left: index * slideWidth(track), behavior })
}

function selectSlide(track, index) {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  scrollToSlide(track, index, reducedMotion ? 'instant' : 'smooth')
}

function CalendarPluginDrawer({ calendar, onConnect, onClose }) {
  const { t } = useTranslation()
  const connectLabel = t(calendar.busy
    ? 'ownerPlugins.working'
    : calendar.status === 'reconnect' ? 'ownerPlugins.reconnect' : 'ownerPlugins.calendarPromo.connect')
  const action = calendar.status === 'connected' ? (
    <span className="owner-plugins__calendar-connected" role="status">
      <Check size={15} aria-hidden="true" />
      {t('ownerPlugins.status.connected')}
    </span>
  ) : (
    <button
      type="button"
      className="owner-plugins__calendar-button"
      disabled={calendar.busy || !calendar.isLoaded || calendar.status === 'loading'}
      onClick={onConnect}
    >
      {connectLabel}
      {!calendar.busy && <ArrowUpRight size={15} aria-hidden="true" />}
    </button>
  )

  return (
    <OwnerPluginDrawer
      provider="calendar"
      title={t('ownerPlugins.ai.connectTitle', { name: t('ownerPlugins.provider') })}
      icon={<img src="/images/owner-plugins/calendar.jpg" alt="" width="68" height="68" />}
      onClose={onClose}
      footer={action}
      promo
    >
      <p className="owner-ai-drawer__intro">{t('ownerPlugins.description')}</p>
      <h3 className="owner-ai-drawer__subtitle">{t('ownerPlugins.ai.setup')}</h3>
      <ol className="owner-ai-drawer__steps">
        <li>{t('ownerPlugins.calendarPromo.stepAccount')}</li>
        <li>{t('ownerPlugins.calendarPromo.stepAccess')}</li>
      </ol>
      {calendar.messageKey && <p className="owner-ai-drawer__note" role="status">{t(calendar.messageKey)}</p>}
    </OwnerPluginDrawer>
  )
}

function WhatsAppService({ studio: { getToken, lang, nav } }) {
  const { t } = useTranslation()
  const [open, setOpen] = useState(false)
  const [settings, setSettings] = useState(null)
  const [failed, setFailed] = useState(false)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [reload, setReload] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setLoading(true)
    setFailed(false)
    requestSellerCrm('/whatsapp', { getToken, signal: controller.signal })
      .then((result) => { if (!controller.signal.aborted) setSettings(result) })
      .catch(() => { if (!controller.signal.aborted) setFailed(true) })
      .finally(() => { if (!controller.signal.aborted) setLoading(false) })
    return () => controller.abort()
  }, [getToken, reload])

  async function change() {
    if (failed) {
      setReload((n) => n + 1)
      return
    }
    if (!settings.phone) {
      nav('settings')
      return
    }
    setSaving(true)
    try {
      const result = await requestSellerCrm('/whatsapp', {
        getToken, method: 'POST', body: { enabled: !settings.enabled, locale: lang },
      })
      setSettings(result)
      setOpen(false)
    } catch {
      setFailed(true)
    } finally {
      setSaving(false)
    }
  }

  const action = failed ? 'ownerPlugins.retry'
    : loading || saving || !settings ? 'ownerPlugins.working'
    : !settings.phone ? 'ownerPlugins.whatsapp.addPhone'
    : settings.enabled ? 'ownerPlugins.whatsapp.disable' : 'ownerPlugins.whatsapp.enable'
  const icon = <span className="sf-plugins__whatsapp"><WhatsAppIcon size={28} /></span>
  return (
    <section className="sf-plugins__group" aria-labelledby="plugin-whatsapp-title">
      <h2 id="plugin-whatsapp-title">{t('ownerTest_notificationsTitle')}</h2>
      <button
        type="button"
        className="sf-plugins__service"
        aria-haspopup="dialog"
        onClick={() => {
          setReload((n) => n + 1)
          setOpen(true)
        }}
      >
        {icon}
        <span>
          <strong>{t('ownerPlugins.whatsapp.title')}</strong>
          {settings?.enabled ? (
            <small role="status">{t(settings.ready ? 'ownerPlugins.whatsapp.enabled' : 'ownerPlugins.whatsapp.paused')}</small>
          ) : <small>{t('ownerPlugins.whatsapp.hint')}</small>}
        </span>
        {settings?.enabled && settings.ready ? <Check size={19} /> : <ChevronRight size={19} aria-hidden="true" />}
      </button>
      {open && (
        <OwnerPluginDrawer
          provider="whatsapp"
          title={t('ownerPlugins.whatsapp.title')}
          icon={icon}
          promo
          onClose={() => setOpen(false)}
          footer={(
            <button type="button" className="sy-tool__primary" disabled={saving || loading} onClick={change}>
              {t(action)}
            </button>
          )}
        >
          <p>{t('ownerPlugins.whatsapp.description')}</p>
          {failed ? (
            <p role="alert">{t('ownerPlugins.whatsapp.error')}</p>
          ) : settings && (
            <>
              <p>{settings.phone
                ? t('ownerPlugins.whatsapp.phone', { phone: settings.phone })
                : t('ownerPlugins.whatsapp.missing')}</p>
              {settings.phone && !settings.ready && <p role="status">{t('ownerPlugins.whatsapp.offline')}</p>}
            </>
          )}
        </OwnerPluginDrawer>
      )}
    </section>
  )
}

function McpPromo() {
  const { t } = useTranslation()

  return (
    <section className="owner-plugins__mcp" aria-labelledby="owner-plugins-mcp-title">
      <header className="owner-plugins__mcp-header">
        <h2 id="owner-plugins-mcp-title">
          <Trans i18nKey="ownerPlugins.mcpPromo.title" components={{ accent: <span /> }} />
        </h2>
        <p>{t('ownerPlugins.mcpPromo.description')}</p>
      </header>
      <div className="owner-plugins__mcp-grid">
        {['claude', 'chatgpt', 'gemini'].map((id) => {
          const { icon, labelKey } = providers.find((provider) => provider.id === id)
          return (
            <article className="owner-plugins__mcp-card" data-provider={id} key={id}>
              <div className="owner-plugins__mcp-copy">
                <span className="owner-plugins__mcp-icon">
                  <img src={`/images/owner-plugins/${icon}`} alt="" width="48" height="48" loading="lazy" />
                </span>
                <h3>{t(labelKey)}</h3>
                <p>{t(`ownerPlugins.mcpPromo.${id}.benefit`)}</p>
              </div>
              <div className="owner-plugins__mcp-preview">
                <img
                  className="owner-plugins__mcp-illustration"
                  src={`/images/owner-plugins/mcp-${id}.webp`}
                  alt=""
                  width="640"
                  height="480"
                  loading="lazy"
                  decoding="async"
                />
              </div>
            </article>
          )
        })}
      </div>
    </section>
  )
}

export default function OwnerPluginsPage({studio}) {
  const { t } = useTranslation()
  const trackRef = useRef(null)
  const targetIndex = useRef(initialIndex)
  const [activeProvider, setActiveProvider] = useState(providers[initialIndex % count])
  const [connectionProvider, setConnectionProvider] = useState(null)
  const [loginOpen, setLoginOpen] = useState(false)
  const calendar = useOwnerCalendarConnection()

  function openLogin() {
    setConnectionProvider(null)
    setLoginOpen(true)
  }

  function connectCalendar() {
    if (calendar.hasSession) {
      void calendar.act('connect')
    } else {
      openLogin()
    }
  }

  useLayoutEffect(() => {
    const track = trackRef.current
    if (!track) return
    const items = Array.from(track.children)

    let settleTimer
    let frame
    let lastWheel = -Infinity
    let drag
    let centeredItem

    function paint() {
      const position = track.scrollLeft / slideWidth(track)
      const index = Math.round(position)
      const item = items[index]
      if (item !== centeredItem) {
        centeredItem?.style.removeProperty('--emphasis')
        centeredItem = item
      }
      const emphasis = Math.max(0, 1 - 2 * Math.abs(index - position))
      centeredItem?.style.setProperty('--emphasis', emphasis.toFixed(3))
    }

    function onScroll() {
      window.cancelAnimationFrame(frame)
      frame = window.requestAnimationFrame(paint)
      window.clearTimeout(settleTimer)
      settleTimer = window.setTimeout(() => {
        if (drag?.active) return
        const index = Math.round(track.scrollLeft / slideWidth(track))
        const middleIndex = count + index % count
        targetIndex.current = middleIndex
        if (index !== middleIndex) {
          scrollToSlide(track, middleIndex)
          paint()
        }
        setActiveProvider(providers[middleIndex % count])
      }, 140)
    }

    function onWheel(event) {
      if (event.ctrlKey || event.shiftKey || Math.abs(event.deltaY) <= Math.abs(event.deltaX)) return
      event.preventDefault()
      if (event.timeStamp - lastWheel > 160) {
        moveTo(Math.round(track.scrollLeft / slideWidth(track)) + Math.sign(event.deltaY))
      }
      lastWheel = event.timeStamp
    }

    function onPointerDown(event) {
      if (event.pointerType !== 'mouse' || event.button !== 0) return
      drag = { id: event.pointerId, x: event.clientX, left: track.scrollLeft, active: false }
    }

    function onPointerMove(event) {
      if (drag?.id !== event.pointerId || !event.buttons) return
      const delta = event.clientX - drag.x
      if (!drag.active && Math.abs(delta) < 5) return
      if (!drag.active) {
        drag.active = true
        track.setPointerCapture(event.pointerId)
        track.dataset.dragging = 'true'
      }
      track.scrollLeft = drag.left - delta
    }

    function finishDrag(event) {
      if (drag?.id !== event.pointerId) return
      const wasDragging = drag.active
      drag = undefined
      if (!wasDragging) return
      const index = Math.round(track.scrollLeft / slideWidth(track))
      delete track.dataset.dragging
      moveTo(index)
    }

    function alignTrack() {
      scrollToSlide(track, targetIndex.current)
      paint()
    }

    alignTrack()
    const resizeObserver = new ResizeObserver(alignTrack)
    resizeObserver.observe(track)
    track.addEventListener('scroll', onScroll, { passive: true })
    track.addEventListener('wheel', onWheel, { passive: false })
    track.addEventListener('pointerdown', onPointerDown)
    track.addEventListener('pointermove', onPointerMove)
    track.addEventListener('pointerup', finishDrag)
    track.addEventListener('pointercancel', finishDrag)
    return () => {
      resizeObserver.disconnect()
      track.removeEventListener('scroll', onScroll)
      track.removeEventListener('wheel', onWheel)
      track.removeEventListener('pointerdown', onPointerDown)
      track.removeEventListener('pointermove', onPointerMove)
      track.removeEventListener('pointerup', finishDrag)
      track.removeEventListener('pointercancel', finishDrag)
      window.cancelAnimationFrame(frame)
      window.clearTimeout(settleTimer)
    }
  }, [])

  function moveTo(index) {
    const boundedIndex = Math.max(0, Math.min(slides.length - 1, index))
    targetIndex.current = boundedIndex
    selectSlide(trackRef.current, boundedIndex)
  }

  function onKeyDown(event) {
    const target = {
      ArrowLeft: targetIndex.current - 1,
      ArrowRight: targetIndex.current + 1,
      Home: count,
      End: 2 * count - 1,
    }[event.key]
    if (target === undefined || event.altKey || event.ctrlKey || event.metaKey) return
    event.preventDefault()
    moveTo(target)
  }

  return (
    <section className={studio ? 'sf-plugins sy-tool' : 'owner-plugins'} aria-labelledby="owner-plugins-title">
      {studio ? (
        <>
          <OwnerMcpConsent />
          <h1 id="owner-plugins-title">{t('ownerPlugins.nav')}</h1>
          <img
            className="sy-tool__hero"
            src="/images/owner-plugins/plugins-hero.webp"
            width="840"
            height="672"
            alt=""
          />
          <section className="sf-plugins__group" aria-labelledby="plugin-calendar-title">
            <h2 id="plugin-calendar-title">{t('testDriveBooking_hintBusyTag')}</h2>
            <button
              type="button"
              className="sf-plugins__service"
              aria-haspopup="dialog"
              onClick={() => setConnectionProvider(calendarProvider)}
            >
              <img src="/images/owner-plugins/calendar.jpg" width="44" height="44" alt="" />
              <span>
                <strong>{t('ownerPlugins.provider')}</strong>
                <small>{t(calendar.status === 'connected' ? 'ownerPlugins.status.connected' : 'ownerPlugins.serviceHints.calendar')}</small>
              </span>
              {calendar.status === 'connected'
                ? <Check size={19} aria-label={t('ownerPlugins.status.connected')} />
                : <ChevronRight size={19} aria-hidden="true" />}
            </button>
            {calendar.messageKey && <p role="status">{t(calendar.messageKey)}</p>}
          </section>
          <WhatsAppService key={studio.data.sellerId} studio={studio} />
          <section className="sf-plugins__group" aria-labelledby="plugin-mcp-title">
            <h2 id="plugin-mcp-title">
              {t('ownerPlugins.ai.title')}
              <span>{t('ownerPlugins.protocol')}</span>
            </h2>
            <div className="sf-plugins__list" role="radiogroup" aria-labelledby="plugin-mcp-title">
              {assistants.map((provider) => {
                const { id, icon, labelKey } = provider
                return (
                  <label key={id} className="sf-plugins__option" data-provider={id}>
                    <img src={`/images/owner-plugins/${icon}`} alt="" width="32" height="32" />
                    <strong>{t(labelKey)}</strong>
                    <input
                      type="radio"
                      name="seller-plugin"
                      value={id}
                      checked={activeProvider.id === id}
                      onChange={() => setActiveProvider(provider)}
                    />
                    {activeProvider.id === id && <Check size={14} aria-hidden="true" />}
                  </label>
                )
              })}
            </div>
            <small className="sf-plugins__hint" aria-live="polite">
              {t(`ownerPlugins.serviceHints.${activeProvider.id}`)}
            </small>
          </section>
          <button
            className="sy-tool__primary"
            type="button"
            aria-haspopup="dialog"
            onClick={() => setConnectionProvider(activeProvider)}
          >
            {t('ownerPlugins.ai.connectTitle', { name: t(activeProvider.labelKey) })}
          </button>
        </>
      ) : (
        <>
          <h1 id="owner-plugins-title">{t('ownerPlugins.pickerTitle')}</h1>
          <OwnerMcpConsent />
          <div
            ref={trackRef}
            className="owner-plugins__track"
            role="group"
            aria-labelledby="owner-plugins-title"
            aria-describedby="owner-plugins-hint"
            tabIndex={0}
            onKeyDown={onKeyDown}
          >
            {slides.map(({ id, icon, labelKey, shortLabelKey = labelKey }, index) => {
              const duplicate = index < count || index >= 2 * count
              return (
                <div className="owner-plugins__slide" key={index} aria-hidden={duplicate || undefined}>
                  <div className="owner-plugins__pill" data-provider={id}>
                    <img className="owner-plugins__badge" src={`/images/owner-plugins/${icon}`} alt={t(labelKey)} draggable={false} />
                    <span className="owner-plugins__label" aria-hidden="true">{t(shortLabelKey)}</span>
                  </div>
                </div>
              )
            })}
          </div>
          <p className="owner-plugins__hint" id="owner-plugins-hint">{t('ownerPlugins.pickerHint')}</p>
          <button
            type="button"
            className="owner-plugins__connect-trigger"
            aria-haspopup="dialog"
            aria-label={t('ownerPlugins.ai.connectTitle', { name: t(activeProvider.labelKey) })}
            onClick={() => setConnectionProvider(activeProvider)}
          >
            <img src={`/images/owner-plugins/${activeProvider.icon}`} alt="" width="26" height="26" />
            {t('ownerPlugins.calendarPromo.connect')}
          </button>
          <section className="owner-plugins__calendar-promo" aria-labelledby="owner-plugins-calendar-title">
            <div className="owner-plugins__calendar-copy">
              <h2 id="owner-plugins-calendar-title">{t('ownerPlugins.provider')}</h2>
              <p>{t('ownerPlugins.calendarPromo.caption')}</p>
              <button
                type="button"
                className="owner-plugins__calendar-button"
                aria-haspopup="dialog"
                onClick={() => setConnectionProvider(calendarProvider)}
              >
                {t('ownerPlugins.calendarPromo.connect')}
                <ArrowUpRight size={15} aria-hidden="true" />
              </button>
            </div>
            <div className="owner-plugins__calendar-art" aria-hidden="true">
              <span className="owner-plugins__calendar-tile"><GoogleIcon /></span>
              <span className="owner-plugins__calendar-tile">
                <img src="/images/owner-plugins/calendar.jpg" alt="" width="192" height="192" />
              </span>
            </div>
            {calendar.messageKey && (
              <p className="owner-plugins__calendar-description" role="status">{t(calendar.messageKey)}</p>
            )}
          </section>
          <McpPromo />
          <p className="owner-plugins__announcement" role="status">
            {t(activeProvider.labelKey)}
          </p>
        </>
      )}
      {connectionProvider?.id === 'calendar' && (
        <CalendarPluginDrawer calendar={calendar} onConnect={connectCalendar} onClose={() => setConnectionProvider(null)} />
      )}
      {connectionProvider && connectionProvider.id !== 'calendar' && (
        <OwnerAssistantPluginDrawer
          key={connectionProvider.id}
          provider={connectionProvider.id}
          icon={<img src={`/images/owner-plugins/${connectionProvider.icon}`} alt="" width="68" height="68" />}
          onClose={() => setConnectionProvider(null)}
          onSignIn={openLogin}
        />
      )}
      {loginOpen && (
        <Suspense fallback={null}>
          <LoginModal isOpen authEntryVariant="default" onClose={() => setLoginOpen(false)} />
        </Suspense>
      )}
    </section>
  )
}
