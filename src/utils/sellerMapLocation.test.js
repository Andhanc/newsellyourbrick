import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { validPoint, mapAddressLine, mapQueries, mapView, pointAddress } from './sellerMapLocation.js'

test('address depth determines zoom and fallback order, never search by number alone', () => {
  assert.deepEqual(mapQueries({ apartment: '12' }), [])
  const address = { country: ' Spain ', city: 'Valencia', address: 'Carrer Major', apartment: '12' }
  assert.deepEqual(mapQueries(address), [
    { query: 'Carrer Major 12, Valencia, Spain', zoom: 18 },
    { query: 'Carrer Major, Valencia, Spain', zoom: 16 },
    { query: 'Valencia, Spain', zoom: 12 },
    { query: 'Spain', zoom: 5 },
  ])
  assert.equal(mapAddressLine({ city: 'Valencia', address: 'Carrer Major' }), 'Valencia, Carrer Major')
})

test('only a building hit suggests an exact point, approximate places keep a wider view', () => {
  const hit = { lat: '39.47', lon: '-0.37', address: { country: 'Spain', city: 'Valencia' } }
  assert.deepEqual(mapView(hit, 18), { center: [39.47, -0.37], zoom: 12, exact: false })
  hit.address.road = 'Carrer Major'
  assert.equal(mapView(hit, 18).zoom, 16)
  hit.address.house_number = '12'
  assert.equal(mapView(hit, 18).exact, true)
  assert.equal(mapView(hit, 16).exact, false)
  assert.deepEqual(mapView({ ...hit, boundingbox: ['35','43','-9','3'] }, 5).bounds, [[35,-9],[43,3]])
})

test('coordinates keep latitude first and invalid positions cannot create a pin', () => {
  assert.deepEqual(validPoint(['0', '-0.45']), [0, -0.45])
  for (const pair of [null, [], [null, 1], [92, 0], [1, 200], ['', 33], [1, NaN]]) {
    assert.equal(validPoint(pair), null)
  }
  assert.equal(mapView(undefined, 18), null)
})

test('reverse lookup keeps street and building number separate', () => {
  const result = pointAddress({ country: 'Spain', town: 'Altea', pedestrian: 'Carrer Major', house_number: '5' })
  assert.deepEqual(result, { country: 'Spain', city: 'Altea', address: 'Carrer Major', apartment: '5' })
  assert.equal(pointAddress({ country: 'Spain' }), null)
})

test('seller map and asset match the client copy', async () => {
  for (const file of ['src/pages/SellerAddressMap.jsx', 'src/pages/SellerAddressMap.css',
    'src/utils/sellerPickerMap.js', 'src/utils/sellerMapLocation.js', 'src/utils/yandexGeocodeClient.js', 'public/images/mobile-discover/map-tiffany-pin.webp']) {
    const web = new URL('../../' + file, import.meta.url)
    const client = new URL('../../apps/client/' + file.replace('src/', 'src/legacy/'), import.meta.url)
    assert.deepEqual(await readFile(web), await readFile(client))
  }
})

test('Google picker handles clicks and marker moves without reversing latitude and longitude', async (t) => {
  const { createGooglePicker } = await import('./sellerPickerMap.js')
  const lifetime = new AbortController()
  const points = []
  let map
  let marker
  let fallback = false
  class MapStub {
    constructor() { map = this }
    addListener(event, callback) { this[event] = callback }
    setOptions(options) { this.options = options }
  }
  class MarkerStub {
    constructor(options) { marker = this; Object.assign(this, options) }
    addListener(event, callback) { this[event] = callback }
    append() {}
  }
  const maps = {
    importLibrary: async (name) => name === 'maps' ? { Map: MapStub } : { AdvancedMarkerElement: MarkerStub },
    event: { clearInstanceListeners() {} },
  }
  const before = { window: globalThis.window, document: globalThis.document }
  globalThis.window = { google: { maps } }
  globalThis.document = { createElement: () => ({ append() {} }) }
  t.after(() => {
    lifetime.abort()
    Object.assign(globalThis, before)
  })
  const picker = await createGooglePicker({
    canvas: { addEventListener() {}, replaceChildren() {} },
    signal: lifetime.signal, select: (coords) => points.push(coords), fallback: () => { fallback = true },
  })
  picker.setView([39.47, -0.37], 17)
  assert.deepEqual(map.options, { center: { lat: 39.47, lng: -0.37 }, zoom: 17 })
  map.click({ latLng: { toJSON: () => ({ lat: 39.46, lng: -0.36 }) } })
  picker.pin([39.46, -0.36])
  assert.equal(marker.gmpDraggable, true)
  marker.position = { lat: 39.45, lng: -0.38 }
  marker.dragend()
  assert.deepEqual(points, [{ lat: 39.46, lng: -0.36 }, { lat: 39.45, lng: -0.38 }])
  window.gm_authFailure()
  assert.equal(fallback, true)
  lifetime.abort()
  assert.equal(marker.map, null)
  assert.equal(window.gm_authFailure, undefined)
})
