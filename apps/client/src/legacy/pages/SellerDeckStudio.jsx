import { useEffect, useRef, useState } from 'react'
import {
  Armchair,
  ArrowRight,
  Asterisk,
  Car,
  Check,
  ChevronLeft,
  ChevronRight,
  Circle,
  Download,
  House,
  KeyRound,
  Layers,
  LoaderCircle,
  MapPin,
  PanelsTopLeft,
  Pencil,
  Sparkles,
  Sun,
  Tag,
  Trees,
  X,
} from 'lucide-react'
import { requestSellerCrm } from '../services/sellerCrmApi'
import { paintSample, preparePhotos, renderDeck, templates } from '../utils/sellerDeckRender'
import './SellerDeckStudio.css'

const priceLabels = {
  price: 'ownerCrm.labels.price',
  price_per_m2: 'ownerValuation.pricePerArea',
  buy_now: 'propertyDetailStatsBuyNowPrice',
  starting_bid: 'admin_auctionStartingPrice',
}
const icons = {
  home: House,
  plan: PanelsTopLeft,
  pin: MapPin,
  price: Tag,
  trees: Trees,
  sofa: Armchair,
  sun: Sun,
  key: KeyRound,
  layers: Layers,
  car: Car,
}
const toggle = (values, id) => (values.includes(id) ? values.filter((v) => v !== id) : [...values, id])

function Sample({ template, page, index, total, large = false }) {
  const ref = useRef(null)
  const { title, section, file } = page
  useEffect(() => {
    const draw = (img) => paintSample(ref.current, template, title, img, section, index + 1, total)
    draw()
    if (!file) return
    const img = new Image()
    const url = URL.createObjectURL(file)
    img.onload = () => draw(img)
    img.src = url
    return () => {
      img.onload = null
      URL.revokeObjectURL(url)
    }
  }, [template, title, file, section, index, total])
  return <canvas aria-hidden ref={ref} width={large ? 1280 : 320} height={large ? 720 : 180} />
}

export function TemplatePicker({ t, title, template, onChange, images, topics, busy }) {
  const [preview, setPreview] = useState(null)
  const dialog = useRef(null)
  const tr = (key) => t('sellerStudio.aiDeck.' + key)
  const pages = [
    { title, file: images[0]?.file },
    ...topics.map((section, i) => ({ title: section.title, section, file: images[i + 1]?.file })),
  ]
  const active = templates[template]
  return (
    <div className="sdai-showcase">
      <h2>{tr('template')}</h2>
      <span className="sdai-highlight">
        <Circle aria-hidden size={12} fill="currentColor" />
        {tr('chooseStyle')}
        <Circle aria-hidden size={12} fill="currentColor" />
      </span>
      <div className="sdai-styles" role="group" aria-label={tr('template')}>
        {Object.entries(templates).map(([id, style], i) => {
          const image = images[i] || images[0]
          return (
            <button
              type="button"
              className={'sdai-poster sdai-poster--' + id}
              key={id}
              disabled={busy}
              aria-pressed={template === id}
              aria-label={style.name}
              onClick={() => onChange(id)}
              style={{ '--paper': style.paper, '--ink': style.ink, '--accent': style.accent }}
            >
              <span className="sdai-imprint">
                <Asterisk size={15} aria-hidden />
                {t('ownerTest_brandName')}
                <Check size={18} strokeWidth={3} aria-hidden />
              </span>
              <strong>{style.name}</strong>
              <span className="sdai-caption">{title}</span>
              {image ? (
                <img src={image.url} alt="" decoding="async" />
              ) : (
                <Sample template={id} page={pages[0]} index={0} total={pages.length} />
              )}
            </button>
          )
        })}
      </div>
      <span className="sdai-format" aria-live="polite">
        {active.name} · {tr('format')}
      </span>
      <div className="sdai-strip" role="group" aria-label={t('sellerStudio.preview')}>
        {pages.map((page, index) => (
          <button
            key={index}
            type="button"
            disabled={busy}
            aria-label={t('sellerStudio.preview') + ' · ' + (index + 1) + ' · ' + page.title}
            aria-haspopup="dialog"
            onClick={() => {
              setPreview(index)
              dialog.current.showModal()
            }}
          >
            <Sample template={template} page={page} index={index} total={pages.length} />
          </button>
        ))}
      </div>
      <dialog
        ref={dialog}
        className="sdai-preview"
        aria-label={t('sellerStudio.preview')}
        onClose={() => setPreview(null)}
        onClick={(event) => {
          if (event.target === event.currentTarget) dialog.current.close()
        }}
      >
        {pages[preview] && (
          <>
            <div>
              <b>{active.name} · {tr('format')}</b>
              <button type="button" aria-label={t('close')} onClick={() => dialog.current.close()}>
                <X size={20} />
              </button>
            </div>
            <Sample template={template} page={pages[preview]} index={preview} total={pages.length} large />
            <div>
              <button
                type="button"
                aria-label={t('previous')}
                disabled={preview === 0}
                onClick={() => setPreview(preview - 1)}
              >
                <ChevronLeft size={22} />
              </button>
              <b aria-live="polite">
                {preview + 1} / {pages.length}
              </b>
              <button
                type="button"
                aria-label={t('next')}
                disabled={preview === pages.length - 1}
                onClick={() => setPreview(preview + 1)}
              >
                <ChevronRight size={22} />
              </button>
            </div>
          </>
        )}
      </dialog>
    </div>
  )
}

function useFile(blob) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!blob) return
    const next = URL.createObjectURL(blob)
    setUrl(next)
    return () => URL.revokeObjectURL(next)
  }, [blob])
  return url
}

function Finished({ result, t, edit }) {
  const [index, setIndex] = useState(0)
  const { pages, pdf, heading } = result
  const url = useFile(pdf)
  const image = useFile(pages[index])
  const file = heading.replace(/[^\p{L}\p{N}\s._-]/gu, '').trim() || 'SellYourBrick'
  return (
    <>
      <div className="sdai-card sdai-finished">
        <img src={image || undefined} alt={t('sellerStudio.preview')} />
        <div>
          <button
            type="button"
            className="sy-round"
            aria-label={t('previous')}
            onClick={() => setIndex((index + pages.length - 1) % pages.length)}
          >
            <ChevronLeft size={19} />
          </button>
          <b aria-live="polite">
            {index + 1} / {pages.length}
          </b>
          <button
            type="button"
            className="sy-round"
            aria-label={t('next')}
            onClick={() => setIndex((index + 1) % pages.length)}
          >
            <ChevronRight size={19} />
          </button>
        </div>
      </div>
      <a className="sy-pill wide black sdai-cta" href={url || undefined} download={file + '.pdf'}>
        <Download size={19} />
        {t('sellerStudio.aiDeck.download')}
      </a>
      <button className="sy-pill" type="button" onClick={edit}>
        <Pencil size={16} />
        {t('sellerStudio.aiDeck.edit')}
      </button>
    </>
  )
}

export default function SellerDeckStudio({ ctx, urls, manualPage, children }) {
  const { t, lang, property, getToken } = ctx
  const tr = (key) => t('sellerStudio.aiDeck.' + key)
  const [manual, setManual] = useState(false)
  const [outline, setOutline] = useState(null)
  const [sections, setSections] = useState([])
  const [photos, setPhotos] = useState([])
  const [template, setTemplate] = useState('pulse')
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState('')
  const [progress, setProgress] = useState(0)
  const [result, setResult] = useState(null)
  const controller = useRef(null)
  const files = useRef(new Map())
  const token = useRef(getToken)
  token.current = getToken
  const locale = lang.split(/[-_]/)[0].toLowerCase()
  const base = { propertyKey: property.key, locale }
  const sources = JSON.stringify(urls)
  const busy = progress > 0

  useEffect(() => {
    const operation = new AbortController()
    controller.current = operation
    const { signal } = operation
    async function start() {
      try {
        const { files: images, photoIds, sheet } = await preparePhotos(JSON.parse(sources), signal)
        const data = await requestSellerCrm('/deck/analyze', {
          getToken: token.current,
          method: 'POST',
          signal,
          body: { propertyKey: property.key, locale, photoIds, sheet },
        })
        signal.throwIfAborted()
        files.current = images
        setPhotos(photoIds)
        setSections(data.sections.map((_, i) => i))
        setOutline(data)
      } catch (e) {
        if (!signal.aborted) setError(e.status === 429 ? 'limit' : e.status === 503 ? 'offline' : 'failed')
      }
    }
    setError('')
    setResult(null)
    setOutline(null)
    setProgress(0)
    const timer = setTimeout(start, 100)
    return () => {
      clearTimeout(timer)
      operation.abort()
    }
  }, [attempt, sources, property.key, locale])

  async function generate() {
    if (busy || !sections.length) return
    const signal = controller.current.signal
    setError('')
    setProgress(4)
    // Estimate the language step only. PDF progress follows the actual encoded pages.
    const timer = setInterval(() => setProgress((p) => Math.min(74, p + Math.ceil((75 - p) / 22))), 650)
    signal.addEventListener('abort', stopTimer, { once: true })
    function stopTimer() {
      clearInterval(timer)
    }
    try {
      const shots = outline.shots.filter((s) => photos.includes(s.id))
      const body = {
        ...base,
        template,
        shots,
        version: outline.version,
        sections: outline.sections.filter((_, i) => sections.includes(i)),
      }
      const deck = await requestSellerCrm('/deck/generate', { getToken, method: 'POST', body, signal })
      clearInterval(timer)
      signal.throwIfAborted()
      setProgress(76)
      for (const slide of deck.slides) {
        for (const item of slide.items) {
          if (Object.hasOwn(priceLabels, item.key)) item.label = t(priceLabels[item.key])
        }
      }
      const rendered = await renderDeck({
        deck,
        template,
        files: files.current,
        shots,
        signal,
        progress: (r) => setProgress(76 + Math.round(r * 23)),
      })
      signal.throwIfAborted()
      setResult({ ...rendered, heading: deck.heading })
    } catch (e) {
      if (!signal.aborted)
        setError(
          e.status === 409 ? 'changed' : e.status === 429 ? 'limit' : e.status === 503 ? 'offline' : 'failed',
        )
    } finally {
      signal.removeEventListener('abort', stopTimer)
      clearInterval(timer)
      if (!signal.aborted) setProgress(0)
    }
  }

  if (manual)
    return (
      <>
        {!manualPage && (
          <button className="sy-pill" type="button" onClick={() => setManual(false)}>
            <Sparkles size={16} />
            {tr('ai')}
          </button>
        )}
        {children}
      </>
    )
  if (result) return <Finished result={result} t={t} edit={() => setResult(null)} />
  const hero = outline?.shots.find((s) => s.cover && photos.includes(s.id))?.id ?? photos[0]
  return (
    <>
      {!outline && !error && (
        <div role="status" className="sdai-card sdai-skeleton">
          <h2>
            <Sparkles size={20} />
            {tr('analyze')}
          </h2>
          {[0, 1, 2, 3].map((i) => (
            <div key={i}>
              <i />
              <span />
            </div>
          ))}
        </div>
      )}
      {outline && (
        <>
          <div className="sdai-card">
            <h2>
              {tr('include')}
              <small>
                {sections.length} / {outline.sections.length}
              </small>
            </h2>
            {outline.sections.map(({ title, hint, icon }, i) => {
              const Icon = icons[icon] || House
              return (
                <label className="sdai-topic" key={i}>
                  <span>
                    <Icon size={20} />
                  </span>
                  <div>
                    <strong>{title}</strong>
                    <small>{hint}</small>
                  </div>
                  <input
                    type="checkbox"
                    checked={sections.includes(i)}
                    disabled={busy}
                    onChange={() => setSections(toggle(sections, i))}
                  />
                  <i>
                    <Check size={15} strokeWidth={3} />
                  </i>
                </label>
              )
            })}
          </div>
          {urls.length > 0 && (
            <div className="sdai-card">
              <h2>
                {tr('photos')}
                <small>
                  {photos.length} / {urls.length}
                </small>
              </h2>
              <div className="sdai-photos">
                {outline.shots.map(({ id, scene }) => (
                  <button
                    type="button"
                    disabled={busy}
                    key={id}
                    aria-pressed={photos.includes(id)}
                    onClick={() => setPhotos(toggle(photos, id))}
                  >
                    <img src={urls[id]} alt={scene} />
                    {id === hero && <small>{tr('cover')}</small>}
                    <i>
                      <Check size={13} strokeWidth={3} />
                    </i>
                  </button>
                ))}
              </div>
              {urls.length > outline.shots.length && <p>{tr('missing')}</p>}
            </div>
          )}
        </>
      )}
      <div className={outline ? 'sdai-gallery' : 'sdai-fallback'}>
        {outline && (
          <TemplatePicker
            t={t}
            template={template}
            onChange={setTemplate}
            busy={busy}
            title={property.title || t('sellerStudio.deck')}
            topics={outline.sections.filter((_, i) => sections.includes(i))}
            images={outline.shots
              .filter(({ id }) => photos.includes(id))
              .sort((a, b) => Number(b.id === hero) - Number(a.id === hero))
              .map(({ id }) => ({ url: urls[id], file: files.current.get(id) }))}
          />
        )}
        {error && (
          <p className="sdai-error" role="alert">
            {tr(error)}
          </p>
        )}
        {error && (!outline || error === 'changed') ? (
          <button type="button" className="sy-pill wide black" onClick={() => setAttempt((a) => a + 1)}>
            {t('ownerCrm.actions.retry')}
          </button>
        ) : (
          outline && (
            <button
              type="button"
              className="sy-pill wide black sdai-cta"
              disabled={busy || !sections.length}
              onClick={generate}
            >
              {busy ? (
                <>
                  <span
                    className="sdai-progress"
                    role="progressbar"
                    aria-label={tr('generate')}
                    aria-valuenow={progress}
                    style={{ width: progress + '%' }}
                  />
                  <LoaderCircle size={18} />
                  <span aria-live="polite">{tr(progress < 76 ? 'writing' : 'render')}</span> <b>{progress}%</b>
                </>
              ) : (
                <>
                  <span className="sdai-label">{tr('generate')}</span>
                  <span className="sdai-arrow">
                    <ArrowRight size={22} aria-hidden />
                  </span>
                </>
              )}
            </button>
          )
        )}
        {!busy && (
          <button type="button" className="sdai-manual" onClick={() => setManual(true)}>
            <Pencil size={15} />
            {tr('manual')}
          </button>
        )}
      </div>
    </>
  )
}
