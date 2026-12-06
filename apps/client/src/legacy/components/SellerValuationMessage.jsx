import { useEffect, useRef, useState } from 'react'
import { useAuth } from '@clerk/clerk-react'
import { useTranslation } from 'react-i18next'
import { Building2, ListChecks } from 'lucide-react'
import SellerVoiceInput from './SellerVoiceInput'
import { listSellerValuationProperties } from '../services/sellerValuationApi'
import { SellerValuationSources } from './SellerValuationResults'
import './SellerValuationMessage.css'

export default function SellerValuationMessage({ message, disabled, onSelect, onDictate, onSignIn }) {
  const { getToken } = useAuth()
  const { t, i18n } = useTranslation()
  const locale = i18n.resolvedLanguage || i18n.language || 'en'
  const requestRef = useRef(null)
  const [open, setOpen] = useState(false)
  const [page, setPage] = useState(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState(null)

  useEffect(() => () => requestRef.current?.abort(), [])

  async function load(offset = 0) {
    if (requestRef.current) return
    const controller = new AbortController()
    requestRef.current = controller
    setLoading(true)
    setError(null)
    try {
      const data = await listSellerValuationProperties(offset, { getToken, signal: controller.signal })
      if (controller.signal.aborted) return
      setPage((previous) => ({
        ...data,
        properties: offset ? [...(previous?.properties || []), ...data.properties] : data.properties,
      }))
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure?.code || 'valuation_unavailable')
    } finally {
      if (requestRef.current === controller) {
        requestRef.current = null
        if (!controller.signal.aborted) setLoading(false)
      }
    }
  }

  function toggle() {
    setOpen(!open)
    if (!open && !page) void load()
  }

  const result = message.valuationResult
  return (
    <div className="ov-chat-reply">
      <SellerValuationSources sources={result?.sources} />
      {message.valuationOffer && (
        <div className="ov-chat-actions">
          <button type="button" className="chat-widget__button" disabled={disabled} onClick={toggle} aria-expanded={open}>
            <ListChecks size={16} aria-hidden="true" />{t('ownerValuation.properties.choose')}
          </button>
          <SellerVoiceInput className="chat-widget__button" disabled={disabled} onText={onDictate} />
        </div>
      )}
      {open && message.valuationOffer && (
        <div className="ov-properties" aria-label={t('ownerValuation.properties.choose')}>
          {page?.properties.map((property) => (
            <button key={property.ref} type="button" disabled={disabled} onClick={() => {
              setOpen(false)
              onSelect(property)
            }}>
              <Building2 size={16} aria-hidden="true" />
              <span>{property.title}</span>
              {Number.isFinite(property.area) && <small>{t('ownerValuation.areaValue', { area: new Intl.NumberFormat(locale).format(property.area) })}</small>}
            </button>
          ))}
          {loading && <p role="status">{t('ownerValuation.properties.loading')}</p>}
          {error && <p role="alert">{t(error === 'valuation_auth_required' ? 'ownerValuation.error.auth' : 'ownerValuation.error.unavailable')}</p>}
          {error && error !== 'valuation_auth_required' && (
            <button type="button" onClick={() => void load(page?.nextOffset || 0)}>{t('ownerValuation.retry')}</button>
          )}
          {!loading && !error && page?.properties.length === 0 && <p>{t('ownerValuation.properties.empty')}</p>}
          {!loading && !error && page?.nextOffset != null && (
            <button type="button" onClick={() => void load(page.nextOffset)}>{t('ownerValuation.properties.more')}</button>
          )}
        </div>
      )}
      {(message.valuationAuth || (open && error === 'valuation_auth_required')) && (
        <button type="button" className="chat-widget__button" onClick={onSignIn}>{t('ownerValuation.signIn')}</button>
      )}
    </div>
  )
}
