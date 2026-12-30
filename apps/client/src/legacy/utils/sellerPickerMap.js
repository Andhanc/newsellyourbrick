import { STREET_MAP_STYLE, STREET_MAP_MAX_ZOOM } from './mapStyles.js'

let googleReady
function loadGoogleMaps(key, language) {
  if (window.google?.maps?.importLibrary) return Promise.resolve()
  if (googleReady) return googleReady
  googleReady = new Promise((resolve, reject) => {
    const script = document.createElement('script')
    const callback = '__sellerMapsReady'
    const timeout = setTimeout(fail, 9000)
    function fail() {
      clearTimeout(timeout)
      script.remove()
      delete window[callback]
      googleReady = null
      reject(new Error('Google Maps unavailable'))
    }
    window[callback] = () => {
      clearTimeout(timeout)
      delete window[callback]
      resolve()
    }
    script.async = true
    script.onerror = fail
    const params = new URLSearchParams({ key, language, loading: 'async', callback, v: 'quarterly' })
    script.src = 'https://maps.googleapis.com/maps/api/js?' + params
    document.head.appendChild(script)
  })
  return googleReady
}

const position = ([lat, lng]) => ({ lat, lng })

export async function createGooglePicker({ canvas, key, language, title, select, signal, fallback }) {
  const previous = window.gm_authFailure
  function authFailed() {
    fallback()
    previous?.()
  }
  window.gm_authFailure = authFailed
  signal.addEventListener('abort', () => {
    if (window.gm_authFailure === authFailed) window.gm_authFailure = previous
  }, { once: true })
  await loadGoogleMaps(key, language)
  if (signal.aborted) return
  const maps = window.google.maps
  const [{ Map }, { AdvancedMarkerElement }] = await Promise.all([
    maps.importLibrary('maps'), maps.importLibrary('marker'),
  ])
  if (signal.aborted) return
  const map = new Map(canvas, {
    mapId: import.meta.env?.VITE_GOOGLE_MAPS_MAP_ID ||
      (typeof process !== 'undefined' && process.env.EXPO_PUBLIC_GOOGLE_MAPS_MAP_ID) || 'DEMO_MAP_ID',
    disableDefaultUI: true, clickableIcons: false, gestureHandling: 'greedy',
    disableDoubleClickZoom: true, minZoom: 1, maxZoom: STREET_MAP_MAX_ZOOM,
  })
  let marker
  const pick = (p) => {
    if (p) select(typeof p.toJSON === 'function' ? p.toJSON() : p)
  }
  map.addListener('click', (event) => pick(event.latLng))
  canvas.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && event.target === canvas) pick(map.getCenter())
  }, { signal })
  signal.addEventListener('abort', () => {
    if (marker) {
      maps.event.clearInstanceListeners(marker)
      marker.map = null
    }
    maps.event.clearInstanceListeners(map)
    canvas.replaceChildren()
  }, { once: true })
  return {
    setView(center, zoom) {
      map.setOptions({ center: position(center), zoom })
    },
    fitBounds([sw, ne]) {
      map.fitBounds(new maps.LatLngBounds(position(sw), position(ne)), 16)
    },
    zoom(delta) { map.setZoom(map.getZoom() + delta) },
    pin(coords) {
      if (!marker) {
        marker = new AdvancedMarkerElement({ map, position: position(coords), gmpDraggable: true, title })
        const pin = document.createElement('div')
        pin.className = 'sp-map-pin'
        pin.append(document.createElement('span'))
        marker.append(pin)
        marker.addListener('dragend', () => pick(marker.position))
      } else {
        marker.position = position(coords)
      }
    },
  }
}

export async function createLeafletPicker({ canvas, title, select, signal, setTilesFailed }) {
  const [L] = await Promise.all([import('leaflet'), import('leaflet/dist/leaflet.css')])
  if (signal.aborted) return
  const map = L.map(canvas, {
    zoomControl: false, minZoom: 1, maxZoom: STREET_MAP_MAX_ZOOM,
    worldCopyJump: true, doubleClickZoom: false,
  })
  map.attributionControl.setPrefix(false)
  let loaded = 0
  let marker
  const layer = L.tileLayer(STREET_MAP_STYLE.sources.osm.tiles[0], {
    maxZoom: STREET_MAP_MAX_ZOOM,
    attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>',
  })
  layer.on('loading', () => { loaded = 0 })
  layer.on('tileload', () => { loaded++ })
  layer.on('load', () => setTilesFailed(loaded === 0))
  layer.addTo(map)
  const observer = new ResizeObserver(() => map.invalidateSize({ pan: false }))
  observer.observe(canvas)
  map.on('click', (event) => select(event.latlng.wrap()))
  map.on('keypress', (event) => {
    if (event.originalEvent.key === 'Enter' && event.originalEvent.target === canvas) {
      select(map.getCenter().wrap())
    }
  })
  signal.addEventListener('abort', () => {
    observer.disconnect()
    map.remove()
  }, { once: true })
  return {
    setView(center, zoom) { map.setView(center, zoom) },
    fitBounds(bounds) { map.fitBounds(bounds, { padding: [12, 12], maxZoom: 12 }) },
    zoom(delta) { map.setZoom(map.getZoom() + delta) },
    pin(coords) {
      if (marker) return marker.setLatLng(coords)
      const icon = L.divIcon({
        className: 'sp-map-pin', iconSize: [36, 44], iconAnchor: [18, 44],
        html: '<span></span>',
      })
      marker = L.marker(coords, { icon, draggable: true, autoPan: true, title }).addTo(map)
      marker.on('dragend', () => select(marker.getLatLng().wrap()))
    },
  }
}
