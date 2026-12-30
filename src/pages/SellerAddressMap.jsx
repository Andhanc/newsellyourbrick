import { useEffect, useRef, useState } from 'react'
import { Check, MapPin, Minus, Plus, X } from 'lucide-react'
import { buildFormattedLocation } from '../utils/oapLocationGeocode'
import { fetchGeocodeHits, fetchReverseGeocodeFields, resolveGeoLang } from '../utils/yandexGeocodeClient'
import { createGooglePicker, createLeafletPicker } from '../utils/sellerPickerMap'
import { mapAddressLine, mapQueries, mapView, pointAddress, validPoint } from '../utils/sellerMapLocation'
import './SellerAddressMap.css'

// Only explicit map actions reach the fallback, never keystrokes or map pans.
const geoCache = new Map()
let nextLookup = 0
async function osmLookup(path, values, signal) {
  const params = new URLSearchParams({
    format: 'jsonv2', addressdetails: '1', 'accept-language': resolveGeoLang(), ...values,
  })
  const url = 'https://nominatim.openstreetmap.org/' + path + '?' + params
  if (geoCache.has(url)) return geoCache.get(url)
  const slot = Math.max(Date.now(), nextLookup)
  nextLookup = slot + 1050
  if (slot > Date.now()) await new Promise((resolve) => setTimeout(resolve, slot - Date.now()))
  if (signal.aborted) return null
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error('Address lookup unavailable')
  const result = await response.json()
  if (geoCache.size >= 40) geoCache.delete(geoCache.keys().next().value)
  geoCache.set(url, result)
  return result
}

async function findView(form, signal) {
  for (const { query, zoom } of mapQueries(form)) {
    if (signal.aborted) return null
    let hits
    try {
      hits = await fetchGeocodeHits(query, { limit: 1, signal })
    } catch (error) {
      if (error.status !== 503) throw error
      hits = await osmLookup('search', { q: query, limit: 1 }, signal)
    }
    const view = mapView(hits?.[0], zoom)
    if (view) return view
  }
  return null
}

async function reversePoint([lat, lng], signal) {
  try {
    const fields = await fetchReverseGeocodeFields(lat, lng, { signal })
    if (!fields) return null
    // The existing endpoint includes the house number in both street and apartment.
    const { country, city, address, apartment } = fields
    const suffix = ', ' + apartment
    const road = apartment && address.endsWith(suffix) ? address.slice(0, -suffix.length) : address
    return { country, city, address: road, apartment }
  } catch (error) {
    if (error.status !== 503) throw error
    const hit = await osmLookup('reverse', { lat, lon: lng, zoom: 18 }, signal)
    return pointAddress(hit?.address)
  }
}

function MapDialog({ form, patchForm, t, close }) {
  const dialog = useRef(null)
  const canvas = useRef(null)
  const picker = useRef(null)
  const [fallback, setFallback] = useState(false)
  const [point, setPoint] = useState(null)
  const [fields, setFields] = useState(null)
  const [status, setStatus] = useState('loading')
  const [tilesFailed, setTilesFailed] = useState(false)
  const label = (key) => t('sellerStudio.pinMap.' + key)
  const initialForm = useRef(form)

  useEffect(() => {
    const modal = dialog.current
    modal.showModal()
    const original = initialForm.current
    const saved = validPoint(original.coordinates)
    const hasQuery = mapQueries(original).length > 0
    const lookup = new AbortController()
    let reverse
    let timer
    let reverseTimeout
    let searchTimeout
    let map
    const lifetime = new AbortController()
    const { signal } = lifetime
    function putPin(coords) {
      map.pin(coords)
      setPoint(coords)
    }

    function selectPoint({ lat, lng }) {
      if (signal.aborted || !validPoint([lat, lng])) return
      lookup.abort()
      clearTimeout(searchTimeout)
      reverse?.abort()
      clearTimeout(timer)
      clearTimeout(reverseTimeout)
      const coords = [+lat.toFixed(6), +lng.toFixed(6)]
      putPin(coords)
      setFields(null)
      setStatus('locating')
      const controller = new AbortController()
      reverse = controller
      timer = setTimeout(async () => {
        reverseTimeout = setTimeout(() => {
          controller.abort()
          setStatus('manual')
        }, 9000)
        let address
        try {
          address = await reversePoint(coords, controller.signal)
        } catch {
          // Coordinates are still usable when reverse geocoding is unavailable.
        }
        if (controller.signal.aborted) return
        clearTimeout(reverseTimeout)
        setFields(address || null)
        setStatus(address ? 'move' : 'manual')
      }, 350)
    }

    async function init() {
      const key = String(import.meta.env?.VITE_GOOGLE_MAPS_API_KEY ||
        (typeof process !== 'undefined' && process.env.EXPO_PUBLIC_GOOGLE_MAPS_API_KEY) || '').trim()
      const options = {
        canvas: canvas.current, title: t('sellerStudio.pinMap.move'),
        select: selectPoint, signal, setTilesFailed,
      }
      if (key && !fallback) {
        const useBackup = () => { if (!signal.aborted) setFallback(true) }
        const timeout = setTimeout(useBackup, 12000)
        signal.addEventListener('abort', () => clearTimeout(timeout), { once: true })
        try {
          map = await createGooglePicker({ ...options, key, language: resolveGeoLang(), fallback: useBackup })
        } catch {
          useBackup()
          return
        } finally {
          clearTimeout(timeout)
        }
      } else {
        map = await createLeafletPicker(options)
      }
      if (signal.aborted) return
      picker.current = map
      if (saved) {
        map.setView(saved, 17)
        putPin(saved)
        setFields(original)
        setStatus('move')
        return
      }
      if (!hasQuery) {
        map.setView([24, 12], 2)
        setStatus('tap')
        return
      }
      setStatus('searching')
      searchTimeout = setTimeout(() => {
        lookup.abort()
        map.setView([24, 12], 2)
        setStatus('missing')
      }, 10000)
      let view
      try {
        view = await findView(original, lookup.signal)
      } catch {
        // Always allow manual selection if the address cannot be resolved.
      }
      clearTimeout(searchTimeout)
      if (lookup.signal.aborted) return
      if (!view) {
        map.setView([24, 12], 2)
        setStatus('missing')
        return
      }
      if (view.bounds) map.fitBounds(view.bounds)
      else map.setView(view.center, view.zoom)
      if (view.exact) {
        putPin(view.center)
        setFields(original)
      }
      setStatus(view.exact ? 'move' : 'tap')
    }
    init().catch(() => { if (!signal.aborted) setStatus('unavailable') })
    return () => {
      lifetime.abort()
      picker.current = null
      lookup.abort()
      reverse?.abort()
      clearTimeout(timer)
      clearTimeout(reverseTimeout)
      clearTimeout(searchTimeout)
      modal.close()
    }
  }, [t, fallback])

  function confirm() {
    const { country, city, address, apartment } = fields || form
    patchForm({
      country, city, address, apartment, coordinates: point,
      location: buildFormattedLocation({ country, city, street: address, apartment }),
    })
    close()
  }

  const busy = ['loading', 'searching', 'locating'].includes(status)
  const summary = fields ? mapAddressLine(fields) : point ? '' : mapAddressLine(form)
  return (
    <dialog
      className="sp-map-dialog"
      ref={dialog}
      aria-label={t('sellerStudio.mapAddress')}
      onCancel={close}
      onClick={(event) => { if (event.target === event.currentTarget) close() }}
    >
      <div className="sp-map-sheet">
        <div className="sp-map-viewport">
          <button type="button" className="sy-round sp-map-close" aria-label={t('oap_publishClose')} onClick={close}>
            <X size={21} />
          </button>
          <div key={fallback ? 'backup' : 'primary'} className="sp-map-canvas" ref={canvas} tabIndex={0} aria-label={label('tap')} />
          {(tilesFailed || status === 'loading' || status === 'searching' || status === 'unavailable') ? (
            <div className="sp-map-loading">{label(tilesFailed ? 'unavailable' : status)}</div>
          ) : (
            <div className="sp-map-zoom">
              <button type="button" aria-label={t('mapPage_zoomInAria')} onClick={() => picker.current?.zoom(1)}>
                <Plus size={21} />
              </button>
              <button type="button" aria-label={t('mapPage_zoomOutAria')} onClick={() => picker.current?.zoom(-1)}>
                <Minus size={21} />
              </button>
            </div>
          )}
        </div>
        <div className="sp-map-footer">
          <div className="sp-map-info" role="status">
            <MapPin size={21} aria-hidden="true" />
            <div>
              {summary && <b>{summary}</b>}
              {point && !summary && <b>{point[0].toFixed(6)}, {point[1].toFixed(6)}</b>}
              <small>{label(status)}</small>
            </div>
          </div>
          <button type="button" className="sy-pill black wide" disabled={!point || busy} onClick={confirm}>
            <Check size={18} /> {label('confirm')}
          </button>
        </div>
      </div>
    </dialog>
  )
}

export default function SellerAddressMap({ form, patchForm, t }) {
  const [open, setOpen] = useState(false)
  const point = validPoint(form.coordinates)
  return (
    <>
      <button type="button" className="sp-map-banner" aria-haspopup="dialog" onClick={() => setOpen(true)}>
        <span>
          <b>{t('sellerStudio.mapAddress')}</b>
          <span>{t(point ? 'sellerStudio.pinMap.saved' : 'sellerStudio.pinMap.banner')}</span>
        </span>
        <img src="/images/mobile-discover/map-tiffany-pin.webp" alt="" />
      </button>
      {open && <MapDialog form={form} patchForm={patchForm} t={t} close={() => setOpen(false)} />}
    </>
  )
}
