import { Mic, Paperclip, Sparkles } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { publicAsset } from '../utils/publicAsset'
import './OwnerValuationPreview.css'

const backdrop = publicAsset('images/owner-valuation/ember-backdrop.webp')

export default function OwnerValuationPreview() {
  const { t } = useTranslation()
  const suggestions = [
    t('ownerValuation.preview.apartment'),
    t('ownerValuation.preview.house'),
    t('ownerValuation.preview.compare'),
  ]

  return (
    <section
      className="valuation-preview"
      aria-labelledby="valuation-preview-title"
      style={{ "--valuation-backdrop": `url("${backdrop}")` }}
    >
      <div className="valuation-preview__layout">
        <h1 className="valuation-preview__title" id="valuation-preview-title">
          <span>{t('ownerValuation.preview.title')}</span>
        </h1>

        <ul
          className="valuation-preview__suggestions"
          aria-label={t('ownerValuation.preview.suggestions')}
          tabIndex={0}
        >
          {suggestions.map(suggestion => (
            <li key={suggestion} className="valuation-preview__card">
              <Sparkles size={18} strokeWidth={1.9} aria-hidden="true" />
              <span>{suggestion}</span>
            </li>
          ))}
        </ul>

        <div className="valuation-preview__composer">
          <textarea
            className="valuation-preview__input"
            aria-label={t('ownerValuation.inputLabel')}
            placeholder={t('ownerValuation.placeholder')}
            readOnly
          />
          <div className="valuation-preview__tools">
            <button
              type="button"
              className="valuation-preview__round"
              aria-label={t('assistantAttachFile')}
              disabled
            >
              <Paperclip size={18} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="valuation-preview__round valuation-preview__voice"
              aria-label={t('ownerValuation.preview.voice')}
              disabled
            >
              <Mic size={20} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </section>
  )
}
