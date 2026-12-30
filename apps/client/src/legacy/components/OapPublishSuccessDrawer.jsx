import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { ArrowRight, Check, CircleAlert, LoaderCircle, Sparkle } from 'lucide-react'
import { triggerPublishSuccessHaptic } from '../utils/haptics'
import { setNativePublishSuccessVibrationActive } from '../utils/nativeDomBridge'
import Confetti from './Confetti'
import './OapPublishSuccessDrawer.css'

const colors = ['#08bdb8', '#8eeae0', '#00a2b3', '#ffcc66', '#bbbdff']

export default function OapPublishSuccessDrawer({ stage, paid, onHome, onViewProperties, onRetry, onEdit, detail }) {
  const { t } = useTranslation()
  const panel = useRef(null)
  const submitted = stage === 'submitted'
  const busy = stage === 'checking' || stage === 'publishing'
  const failed = stage === 'failed'
  const confirmed = submitted || paid
  useEffect(() => {
    const dialog = panel.current
    dialog.showModal()
    return () => dialog.close()
  }, [])
  useEffect(() => {
    if (!submitted) return undefined
    let cancelled = false
    let stopBrowserHaptic = null

    void setNativePublishSuccessVibrationActive(true)
      .then((handled) => {
        if (cancelled) return
        if (!handled) stopBrowserHaptic = triggerPublishSuccessHaptic()
      })
      .catch(() => {
        if (!cancelled) stopBrowserHaptic = triggerPublishSuccessHaptic()
      })

    return () => {
      cancelled = true
      stopBrowserHaptic?.()
      void setNativePublishSuccessVibrationActive(false)
    }
  }, [submitted])

  const title = busy ? t(stage === 'checking' ? 'sellerStudio.checkingPayment' : 'oap_journeyPublishLoading')
    : paid ? t('sellerStudio.feePaid')
    : submitted ? t('oap_journeyPublishSuccessTitle')
    : failed ? t('oap_publishSubmitError')
    : stage === 'verification' ? t('verificationDocsTitle')
    : t('oap_publishPaymentConfirmError')

  return createPortal(
    <dialog className="oap-result" ref={panel} aria-labelledby="oap-result-title"
      onCancel={(event) => {
        event.preventDefault()
        if (submitted) onViewProperties()
      }}>
      {submitted && <Confetti spreadOnMount count={42} minSize={5} maxSize={10} colors={colors} />}
      <div className="oap-result-inner">
        <div className="oap-result-main" role="status" aria-live="polite">
          <div className="oap-result-symbol" data-status={busy ? 'busy' : confirmed ? 'done' : 'error'} aria-hidden="true">
            {busy ? <LoaderCircle size={58} /> : confirmed ? (
              <>
                <Check size={68} strokeWidth={3.5} />
                <Sparkle size={27} fill="currentColor" />
                <Sparkle size={19} fill="currentColor" />
              </>
            ) : <CircleAlert size={58} />}
          </div>
          <h1 id="oap-result-title">{title}</h1>
          {submitted && <p>{t('oap_journeyPublishSuccessText')}</p>}
          {failed && <p>{t('sellerStudio.paidNotSent')}</p>}
          {stage === 'verification' && <p>{t('sellerStudio.paidVerify')}</p>}
          {detail && <p className="oap-result-detail">{detail}</p>}
        </div>
        {!busy && (
          <div className="oap-result-actions">
            {stage === 'unconfirmed' && <button type="button" onClick={onRetry}>{t('retryAction')}</button>}
            {failed && <button type="button" onClick={onEdit}>{t('sellerStudio.overview')}</button>}
            {stage === 'verification' && <button type="button" onClick={onRetry}>{t('verificationModal_startCta')}</button>}
            <button type="button" onClick={onViewProperties}>
              {t('oap_journeyPublishSuccessPropertiesBtn')} <ArrowRight size={19} />
            </button>
            <button type="button" onClick={onHome}>{t('oap_journeyPublishSuccessHomeBtn')}</button>
          </div>
        )}
      </div>
    </dialog>,
    document.body,
  )
}
