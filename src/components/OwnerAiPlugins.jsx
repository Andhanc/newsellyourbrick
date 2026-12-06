import { lazy, Suspense, useEffect, useId, useRef, useState } from 'react'
import { useAuth } from '@clerk/clerk-react'
import { ArrowUpRight, Building2, CalendarDays, Check, Copy, Gavel, Link2, ShieldCheck, X } from 'lucide-react'
import { SiClaude, SiGooglegemini, SiOpenai } from 'react-icons/si'
import { useTranslation } from 'react-i18next'
import { openNativeSellerMcpLink, requestSellerMcp } from '../services/sellerMcpApi'
import { clearSellerMcpConsent, readSellerMcpConsent } from '../utils/ownerMcpConsent'
import './OwnerAiPlugins.css'

const LoginModal = lazy(() => import('./LoginModal'))

const assistants = [
  { id: 'claude', name: 'Claude', Icon: SiClaude, settings: 'https://claude.ai/customize/connectors' },
  { id: 'chatgpt', name: 'ChatGPT', Icon: SiOpenai, settings: 'https://chatgpt.com/plugins' },
  { id: 'gemini', name: 'Google Gemini', Icon: SiGooglegemini, settings: 'https://gemini.google.com/apps' },
]

const types = [['properties', Building2], ['bids', Gavel], ['bookings', CalendarDays]]

function AssistantLink({ href, children, className, onError }) {
  return (
    <a className={className} href={href} target="_blank" rel="noopener noreferrer"
      onClick={(event) => openNativeSellerMcpLink(event, href, onError)}>
      {children}
    </a>
  )
}

function McpAddress({ url, label }) {
  const { t } = useTranslation()
  const id = useId()
  const address = useRef(null)
  const [copyStatus, setCopyStatus] = useState(null)

  async function copyEndpoint() {
    try {
      await navigator.clipboard.writeText(url)
      setCopyStatus('copied')
    } catch {
      address.current?.focus()
      address.current?.select()
      let copied = false
      try { copied = document.execCommand('copy') } catch { /* The selected URL can still be copied manually. */ }
      setCopyStatus(copied ? 'copied' : 'copyManually')
    }
  }

  return (
    <div className="owner-ai-drawer__link-field">
      <label htmlFor={id}>{label}</label>
      <div>
        <input id={id} ref={address} readOnly value={url} autoComplete="off" spellCheck={false} dir="ltr" />
        <button type="button" onClick={() => void copyEndpoint()} aria-label={t('ownerPlugins.ai.copy')} title={t('ownerPlugins.ai.copy')}>
          {copyStatus === 'copied' ? <Check size={18} aria-hidden="true" /> : <Copy size={18} aria-hidden="true" />}
        </button>
      </div>
      {copyStatus && <span role="status">{t(`ownerPlugins.ai.${copyStatus}`)}</span>}
    </div>
  )
}

export function OwnerPluginDrawer({ provider, title, icon, children, footer, onClose, promo = false }) {
  const { t } = useTranslation()
  const dialog = useRef(null)
  const titleId = useId()

  useEffect(() => {
    const panel = dialog.current
    if (!panel.open) panel.showModal()
  }, [])

  return (
    <dialog
      ref={dialog}
      className={promo ? 'owner-ai-drawer owner-ai-drawer--promo' : 'owner-ai-drawer'}
      data-assistant={provider}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => { if (event.target === dialog.current) dialog.current.close() }}
    >
      <div className="owner-ai-drawer__body">
        <div className="owner-ai-drawer__hero">
          <span className="owner-ai__brand">{icon}</span>
          <button className="owner-ai-drawer__close" type="button" onClick={() => dialog.current.close()} aria-label={t('close')}>
            <X size={22} aria-hidden="true" />
          </button>
          <h2 id={titleId}>{title}</h2>
        </div>
        <div className="owner-ai-drawer__content">{children}</div>
        {footer && <div className="owner-ai-drawer__footer">{footer}</div>}
      </div>
    </dialog>
  )
}

function useMcpEndpoint() {
  const [endpoint, setEndpoint] = useState(undefined)
  useEffect(() => {
    const controller = new AbortController()
    requestSellerMcp('status', { signal: controller.signal }).then(({ url }) => {
      if (!controller.signal.aborted) {
        const address = url ? new URL(url) : null
        const publicAddress = address?.protocol === 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(address.hostname)
        setEndpoint(publicAddress ? address.href : null)
      }
    }).catch(() => { if (!controller.signal.aborted) setEndpoint(null) })
    return () => controller.abort()
  }, [])
  return endpoint
}

export function OwnerAssistantPluginDrawer({ provider, icon, onClose, onSignIn }) {
  const { getToken } = useAuth()
  const endpoint = useMcpEndpoint()
  const assistant = assistants.find((item) => item.id === provider)
  return assistant ? (
    <AssistantDrawer assistant={assistant} endpoint={endpoint} getToken={getToken} promoIcon={icon} onClose={onClose} onSignIn={onSignIn} />
  ) : null
}

function AssistantDrawer({ assistant, endpoint, getToken, onConnectionsChange, onClose, onSignIn, promoIcon }) {
  const { t, i18n } = useTranslation()
  const [linkError, setLinkError] = useState(false)
  const [personal, setPersonal] = useState(undefined)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState(null)
  const { id, name, Icon, settings } = assistant
  const needsSignIn = onSignIn && notice === 'consent.signIn'

  function readFailed(error) {
    setNotice({ 401: 'consent.signIn', 403: 'consent.sellerOnly', 503: 'unavailable' }[error.status] || 'personal.failed')
  }

  useEffect(() => {
    if (!endpoint) return undefined
    const controller = new AbortController()
    requestSellerMcp('personal', { provider: id, getToken, signal: controller.signal }).then(({ link }) => {
      if (!controller.signal.aborted) setPersonal(link)
    }).catch((error) => {
      if (controller.signal.aborted) return
      setPersonal(null)
      readFailed(error)
    })
    return () => controller.abort()
  }, [endpoint, getToken, id])

  async function changePersonal(action) {
    setBusy(true)
    setNotice(null)
    try {
      const { link } = await requestSellerMcp(action, { provider: id, getToken })
      setPersonal(link)
      onConnectionsChange?.()
      if (!link) setNotice('personal.revoked')
    } catch (error) {
      readFailed(error)
    } finally {
      setBusy(false)
    }
  }

  return (
    <OwnerPluginDrawer
      provider={id}
      title={t('ownerPlugins.ai.connectTitle', { name })}
      icon={promoIcon || <Icon size={28} aria-hidden="true" />}
      promo={Boolean(promoIcon)}
      onClose={onClose}
      footer={
        <AssistantLink href={settings} className="owner-ai__primary" onError={() => setLinkError(true)}>
          {t('ownerPlugins.ai.openSettings', { name })}<ArrowUpRight size={18} aria-hidden="true" />
        </AssistantLink>
      }
    >
      {promoIcon && (
        <>
          <p className="owner-ai-drawer__intro">{t('ownerPlugins.ai.description')}</p>
          <h3 className="owner-ai-drawer__subtitle">{t('ownerPlugins.ai.setup')}</h3>
        </>
      )}
      <ol className="owner-ai-drawer__steps">
        <li>{t(`ownerPlugins.ai.${id}.setup`)}</li>
        <li>{t('ownerPlugins.ai.personal.paste')}</li>
      </ol>
      {endpoint ? (
        <>
          {personal ? (
            <>
              <McpAddress key={personal.url} url={personal.url} label={t('ownerPlugins.ai.personal.label')} />
              <p className="owner-ai-drawer__note">
                {t('ownerPlugins.ai.personal.expires', { date: new Intl.DateTimeFormat(i18n.resolvedLanguage, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(personal.expiresAt)) })}
              </p>
              <button className="owner-ai__disconnect" type="button" disabled={busy} onClick={() => void changePersonal('revokePersonal')}>
                {t('ownerPlugins.ai.personal.revoke')}
              </button>
            </>
          ) : needsSignIn ? (
            <button className="owner-ai__secondary" type="button" onClick={onSignIn}>
              {t('ownerPlugins.ai.consent.login')}
            </button>
          ) : (
            <button className="owner-ai__secondary" type="button" disabled={busy || personal === undefined}
              onClick={() => void changePersonal('createPersonal')}>
              {t(busy ? 'ownerPlugins.working' : personal === undefined ? 'ownerPlugins.ai.loading' : 'ownerPlugins.ai.personal.create')}
            </button>
          )}
          <p className="owner-ai-drawer__note">{t('ownerPlugins.ai.personal.private')}</p>
          {notice && <p className="owner-ai-drawer__note" role="status">{t(`ownerPlugins.ai.${notice}`)}</p>}
          <details className="owner-ai-drawer__oauth">
            <summary>{t('ownerPlugins.ai.personal.oauth')}</summary>
            <ol className="owner-ai-drawer__steps">
              <li>{t(`ownerPlugins.ai.${id}.paste`)}</li>
              <li>{t('ownerPlugins.ai.authorizeStep')}</li>
            </ol>
            <McpAddress url={endpoint} label={t('ownerPlugins.ai.endpoint')} />
          </details>
        </>
      ) : (
        <p className="owner-ai-drawer__note" role="status">{t(endpoint === undefined ? 'ownerPlugins.ai.loading' : 'ownerPlugins.ai.unavailable')}</p>
      )}
      <p className="owner-ai-drawer__example">{t('ownerPlugins.ai.example')}</p>
      {id !== 'claude' && <p className="owner-ai-drawer__note">{t(`ownerPlugins.ai.${id}.availability`)}</p>}
      {id === 'gemini' && (
        <AssistantLink href="https://geminicli.com/docs/tools/mcp-server/" className="owner-ai-drawer__help" onError={() => setLinkError(true)}>
          {t('ownerPlugins.ai.gemini.cli')}<ArrowUpRight size={15} aria-hidden="true" />
        </AssistantLink>
      )}
      {linkError && <p className="owner-ai-drawer__note" role="alert">{t('ownerPlugins.ai.linkError')}</p>}
    </OwnerPluginDrawer>
  )
}

function SellerConsent({ request, onDone }) {
  const { t } = useTranslation()
  const { getToken, isLoaded, userId } = useAuth()
  const [consent, setConsent] = useState({ state: 'loading' })
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  const [loginOpen, setLoginOpen] = useState(false)
  const [revision, setRevision] = useState(0)

  useEffect(() => {
    if (!isLoaded || loginOpen) return undefined
    const controller = new AbortController()
    requestSellerMcp('consent', { request, getToken, signal: controller.signal }).then(({ provider }) => {
      if (!controller.signal.aborted) setConsent({ state: 'ready', provider })
    }).catch((error) => {
      if (controller.signal.aborted) return
      const state = { 401: 'signIn', 403: 'sellerOnly', 404: 'expired' }[error.status] || 'failed'
      setConsent({ state })
    })
    return () => controller.abort()
  }, [request, isLoaded, userId, getToken, loginOpen, revision])

  async function decide(allow) {
    setPending(true)
    setFailed(false)
    try {
      const { url } = await requestSellerMcp('decide', { request, getToken, allow })
      onDone()
      window.location.assign(url)
    } catch (error) {
      const state = { 401: 'signIn', 403: 'sellerOnly', 404: 'expired' }[error.status]
      if (state) setConsent({ state })
      else setFailed(true)
    } finally {
      setPending(false)
    }
  }

  const { state, provider } = consent
  return (
    <section className="owner-ai-consent" aria-labelledby="owner-ai-consent-title">
      <ShieldCheck size={28} aria-hidden="true" />
      <div>
        <h2 id="owner-ai-consent-title">{t('ownerPlugins.ai.consent.title')}</h2>
        <p role={state === 'ready' ? undefined : 'status'}>{t(`ownerPlugins.ai.consent.${state}`, { provider })}</p>
        {failed && <p role="alert">{t('ownerPlugins.ai.consent.failed')}</p>}
        <div className="owner-ai-consent__actions">
          {state === 'ready' && (
            <button className="owner-ai__primary" type="button" disabled={pending} onClick={() => void decide(true)}>
              {t('ownerPlugins.ai.consent.allow')}
            </button>
          )}
          {['signIn', 'sellerOnly'].includes(state) && (
            <button className="owner-ai__primary" type="button" onClick={() => setLoginOpen(true)}>
              {t('ownerPlugins.ai.consent.login')}
            </button>
          )}
          {state === 'failed' && (
            <button className="owner-ai__primary" type="button" onClick={() => setRevision((value) => value + 1)}>
              {t('ownerPlugins.retry')}
            </button>
          )}
          <button className="owner-ai__secondary" type="button" disabled={pending}
            onClick={state === 'ready' ? () => void decide(false) : onDone}>
            {t(state === 'ready' ? 'ownerPlugins.ai.consent.deny' : 'close')}
          </button>
        </div>
      </div>
      {loginOpen && (
        <Suspense fallback={null}>
          <LoginModal isOpen authEntryVariant="default" onClose={() => setLoginOpen(false)} />
        </Suspense>
      )}
    </section>
  )
}

export function OwnerMcpConsent() {
  const [consent, setConsent] = useState(null)
  useEffect(() => { setConsent(readSellerMcpConsent()) }, [])

  function finishConsent() {
    clearSellerMcpConsent()
    setConsent(null)
  }

  return consent ? <SellerConsent request={consent} onDone={finishConsent} /> : null
}

export default function OwnerAiPlugins() {
  const { t } = useTranslation()
  const { getToken, isLoaded, userId } = useAuth()
  const endpoint = useMcpEndpoint()
  const [assistant, setAssistant] = useState(null)
  const [connections, setConnections] = useState(0)
  const [connectionsRevision, setConnectionsRevision] = useState(0)
  const [disconnecting, setDisconnecting] = useState(false)
  const [disconnectStatus, setDisconnectStatus] = useState(null)

  useEffect(() => {
    if (!isLoaded || !endpoint) return undefined
    const controller = new AbortController()
    requestSellerMcp('connections', { getToken, signal: controller.signal }).then((data) => {
      if (!controller.signal.aborted) setConnections(data.connections)
    }).catch(() => { if (!controller.signal.aborted) setConnections(0) })
    return () => controller.abort()
  }, [endpoint, isLoaded, userId, getToken, connectionsRevision])

  async function disconnect() {
    setDisconnecting(true)
    setDisconnectStatus(null)
    try {
      const data = await requestSellerMcp('disconnect', { getToken })
      setConnections(data.connections)
      setDisconnectStatus('disconnected')
    } catch {
      setDisconnectStatus('disconnectError')
    } finally {
      setDisconnecting(false)
    }
  }

  return (
    <section className="owner-ai" aria-labelledby="owner-ai-title">
      <OwnerMcpConsent />
      <div className="owner-ai__intro">
        <h2 id="owner-ai-title">{t('ownerPlugins.ai.title')}</h2>
        <p>{t('ownerPlugins.ai.description')}</p>
        <ul className="owner-ai__types">
          {types.map(([key, Icon]) => <li key={key}><Icon size={15} aria-hidden="true" />{t(`ownerPlugins.ai.${key}`)}</li>)}
        </ul>
      </div>
      <div className="owner-ai__grid">
        {assistants.map((item) => (
          <button type="button" className="owner-ai__card" data-assistant={item.id} key={item.id}
            aria-haspopup="dialog" onClick={() => setAssistant(item)}>
            <span className="owner-ai__card-head"><span className="owner-ai__brand"><item.Icon size={27} aria-hidden="true" /></span><ArrowUpRight size={20} aria-hidden="true" /></span>
            <strong>{item.name}</strong>
            <span className="owner-ai__card-action"><Link2 size={15} aria-hidden="true" />{t('ownerPlugins.ai.setup')}</span>
          </button>
        ))}
      </div>
      {connections > 0 && (
        <button className="owner-ai__disconnect" type="button" onClick={() => void disconnect()} disabled={disconnecting}>
          {t('ownerPlugins.ai.disconnectAll')}
        </button>
      )}
      {disconnectStatus && <p className="owner-ai__feedback" role="status">{t(`ownerPlugins.ai.${disconnectStatus}`)}</p>}
      {assistant && <AssistantDrawer key={assistant.id} assistant={assistant} endpoint={endpoint} getToken={getToken}
        onConnectionsChange={() => setConnectionsRevision((revision) => revision + 1)} onClose={() => setAssistant(null)} />}
    </section>
  )
}
