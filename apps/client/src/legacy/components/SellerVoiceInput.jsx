import { useEffect, useRef, useState } from 'react'
import { Mic, Square } from 'lucide-react'
import { useTranslation } from 'react-i18next'

export default function SellerVoiceInput({ className, disabled, onText }) {
  const { t, i18n } = useTranslation()
  const active = useRef(null)
  const [listening, setListening] = useState(false)
  const [error, setError] = useState(false)
  const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition

  useEffect(() => () => {
    const request = active.current
    active.current = null
    request?.abort()
  }, [])

  if (!Recognition) return null

  function toggle() {
    if (active.current) {
      active.current.stop()
      return
    }
    const request = new Recognition()
    active.current = request
    request.lang = i18n.resolvedLanguage || i18n.language || 'en'
    request.onresult = (event) => {
      if (active.current === request) onText(event.results[0]?.[0]?.transcript || '')
    }
    request.onend = () => {
      if (active.current !== request) return
      active.current = null
      setListening(false)
    }
    request.onerror = ({ error: code }) => {
      if (active.current !== request || code === 'aborted') return
      setError(true)
    }
    setError(false)
    try {
      request.start()
      setListening(true)
    } catch {
      active.current = null
      setError(true)
    }
  }

  const label = t(listening ? 'ownerValuation.voice.stop' : 'ownerValuation.voice.start')
  return (
    <span className="seller-voice">
      <button type="button" className={className} aria-label={label} title={label} aria-pressed={listening} disabled={disabled} onClick={toggle}>
        {listening ? <Square size={17} aria-hidden="true" /> : <Mic size={19} aria-hidden="true" />}
      </button>
      {error && <span className="seller-voice__error" role="status">{t('ownerValuation.voice.error')}</span>}
    </span>
  )
}
