import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Presentation, Upload, X } from 'lucide-react'
import { readDocumentDataUrl, validatePresentation } from '../utils/propertyPresentation'
import './PropertyPresentationUpload.css'

export default function PropertyPresentationUpload({ document, onChange, onRemove, promo = false }) {
  const { t } = useTranslation()
  const inputRef = useRef(null)
  const actionRef = useRef(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const showBanner = promo && !collapsed && !document
  const uploadLabel = showBanner ? t('propertyPresentationAction') : t('propertyPresentationUpload')
  const actionLabel = document ? t('propertyPresentationReplace') : uploadLabel

  function remove() {
    setError('')
    onRemove()
    actionRef.current?.focus({ preventScroll: true })
  }

  const upload = async (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    const validationError = validatePresentation(file)
    setError(validationError ? t(validationError) : '')
    if (validationError) return
    setLoading(true)
    try {
      const url = await readDocumentDataUrl(file)
      onChange({ id: `presentation-${Date.now()}`, name: file.name, file, url, type: 'pdf', kind: 'presentation' })
    } catch {
      setError(t('oap_fileReadError', { name: file.name }))
    } finally {
      setLoading(false)
    }
  }

  return (
    <section className={promo ? 'sp-presentation' : 'property-presentation-upload'} aria-label={t('propertyPresentationTitle')}>
      {!promo && (
        <>
          <div className="property-presentation-upload__heading">
            <span className="property-presentation-upload__icon" aria-hidden><Presentation size={24} /></span>
            <div>
              <h3>{t('propertyPresentationTitle')}</h3>
              <span className="property-presentation-upload__optional">{t('oap_docsOptionalMark')}</span>
            </div>
          </div>
          <p className="property-presentation-upload__hint">{t('propertyPresentationHint')}</p>
        </>
      )}
      <input ref={inputRef} type="file" accept=".pdf,application/pdf" onChange={upload} hidden aria-label={t('propertyPresentationUpload')} />
      {document && (
        <div className="property-presentation-upload__file">
          <span className="property-presentation-upload__format">PDF</span>
          <span className="property-presentation-upload__filename" title={document.name}>{document.name}</span>
          <button type="button" disabled={loading} onClick={remove}
            aria-label={t('oap_docsRemoveDoc', { name: t('propertyPresentationTitle') })}>
            <X size={18} />
          </button>
        </div>
      )}
      <div className={showBanner ? 'sp-presentation-banner' : 'property-presentation-upload__actions'}>
        {showBanner && (
          <>
            <img src="/images/seller-studio/presentation-cover.webp" alt="" draggable={false} />
            <h3>{t('propertyPresentationPromo')}</h3>
            <small>{t('propertyPresentationNote')}</small>
            <button type="button" className="sp-presentation-dismiss" aria-label={t('propertyPresentationCollapse')}
              onClick={() => {
                setCollapsed(true)
                actionRef.current?.focus({ preventScroll: true })
              }}>
              <X size={17} aria-hidden />
            </button>
          </>
        )}
        <button ref={actionRef} type="button" className="property-presentation-upload__button" disabled={loading}
          onClick={() => inputRef.current?.click()}>
          {!showBanner && <Upload size={17} aria-hidden />}
          {loading ? t('propertyPresentationLoading') : actionLabel}
        </button>
        {!showBanner && <span className="property-presentation-upload__formats">{t('propertyPresentationFormats')}</span>}
      </div>
      {error && <p className="property-presentation-upload__error" role="alert">{error}</p>}
    </section>
  )
}
