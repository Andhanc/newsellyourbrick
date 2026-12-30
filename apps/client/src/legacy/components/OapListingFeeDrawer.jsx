import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, ArrowUpRight, ChevronRight, CreditCard, Gift, LoaderCircle, X } from 'lucide-react'
import { sheetHandleDragProps, useBottomSheetDrag } from '../hooks/useBottomSheetDrag'
import './OapListingFeeDrawer.css'

export default function OapListingFeeDrawer({
  promo, code, error, paying, applying, onClose, onPay, onPromo, onBack, onCode, onApply, onGetPromo,
}) {
  const { t, i18n } = useTranslation()
  const drag = useBottomSheetDrag({ isOpen: true, visible: true, dismissOnly: true, requestClose: onClose })
  const { panelRef } = drag
  const codeInput = useRef(null)
  const promoButton = useRef(null)
  const wasPromo = useRef(false)
  const amount = new Intl.NumberFormat(i18n.language, {
    style: 'currency', currency: 'EUR', maximumFractionDigits: 0,
  }).format(29)

  useEffect(() => {
    const trigger = document.activeElement
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    panelRef.current?.focus({ preventScroll: true })
    return () => {
      document.body.style.overflow = overflow
      trigger?.focus({ preventScroll: true })
    }
  }, [panelRef])

  useEffect(() => {
    if (promo) codeInput.current?.focus()
    else if (wasPromo.current) promoButton.current?.focus()
    wasPromo.current = promo
  }, [promo])

  function navigate(event) {
    if (event.key === 'Escape') {
      event.stopPropagation()
      onClose()
    }
    if (event.key !== 'Tab') return
    const controls = event.currentTarget.querySelectorAll('button:enabled, input:enabled')
    const first = controls[0]
    const last = controls[controls.length - 1]
    if (event.target === event.currentTarget || event.target === (event.shiftKey ? first : last)) {
      event.preventDefault()
      const target = event.shiftKey ? last : first
      target.focus()
    }
  }

  return createPortal(
    <div className="oap-fee-overlay" onClick={(event) => {
      if (!promo && event.target === event.currentTarget) onClose()
    }}>
      <div className="oap-fee-sheet" role="dialog" aria-modal="true" aria-labelledby="oap-fee-heading"
        ref={panelRef} tabIndex={-1} style={drag.panelDragStyle} onKeyDown={navigate}>
        <div className="oap-fee-handle" data-sheet-drag-zone {...sheetHandleDragProps(drag)} />
        <div className="oap-fee-top">
          {promo && (
            <button type="button" onClick={onBack} aria-label={t('oap_publishBack')} disabled={applying}>
              <ArrowLeft size={20} />
            </button>
          )}
          <button type="button" onClick={onClose} aria-label={t('oap_publishClose')}>
            <X size={20} />
          </button>
        </div>
        <div className="oap-fee-content" key={promo ? 'promo' : 'payment'}>
          {promo ? (
            <form onSubmit={(event) => {
              event.preventDefault()
              if (!applying) onApply()
            }}>
              <span className="oap-fee-gift"><Gift size={26} /></span>
              <h2 id="oap-fee-heading">{t('oap_publishFeePromoTitle')}</h2>
              <p>{t('oap_publishFeePromoText')}</p>
              <input ref={codeInput} type="text" aria-labelledby="oap-fee-heading" autoComplete="off"
                spellCheck={false} aria-invalid={!!error} aria-describedby={error ? 'oap-fee-error' : undefined}
                placeholder={t('oap_publishPromoPlaceholder')} value={code}
                onChange={(event) => onCode(event.target.value)} disabled={applying} />
              {error && <p id="oap-fee-error" role="alert">{error}</p>}
              <button type="submit" className="oap-fee-primary" disabled={applying} aria-busy={applying}>
                {applying && <LoaderCircle className="oap-fee-spin" size={20} />}
                {t('oap_publishPromoApply')}
              </button>
            </form>
          ) : (
            <>
              <div className="oap-fee-hero">
                <h2 id="oap-fee-heading">{t('oap_publishFeeTitle')}</h2>
                <strong>{amount}</strong>
                <img src="/images/seller-studio/steps/pricing.webp" alt="" draggable={false} />
              </div>
              <button type="button" className="oap-fee-primary" onClick={onPay} disabled={paying} aria-busy={paying}>
                {paying ? <LoaderCircle className="oap-fee-spin" size={20} /> : <CreditCard size={21} />}
                {t(paying ? 'oap_publishStripeLoading' : 'oap_publishStripeCard')}
              </button>
              <button ref={promoButton} className="oap-fee-promo" type="button" onClick={onPromo} disabled={paying}>
                <span className="oap-fee-gift"><Gift size={20} /></span>
                {t('oap_publishFeeHasPromo')}
                <ChevronRight size={19} />
              </button>
              <button type="button" className="oap-fee-link" onClick={onGetPromo} disabled={paying}>
                {t('oap_publishFeeGetPromo')} <ArrowUpRight size={16} />
              </button>
            </>
          )}
        </div>
      </div>
    </div>,
    document.body,
  )
}
