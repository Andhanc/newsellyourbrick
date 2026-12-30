import assert from 'node:assert/strict'
import test from 'node:test'
import { searchSellerValuationWeb, verifySellerValuationListing } from './sellerValuationSearch.js'

const idealista = 'https://www.idealista.com/inmueble/12345678/'
const kyero = 'https://www.kyero.com/en/property/21585609-apartment-for-sale-valencia'

test('verifies the original sale page before exposing its own property photo', async () => {
  const listing = { url: idealista, price: 345000, currency: 'EUR', areaSqm: 83.5 }
  const page = (body, metadata = '') => new Response(`
    <html><head><link rel="canonical" href="${idealista}">
    <meta property="og:title" content="Piso en venta en Russafa">
    <meta property="og:image" content="https://images.example/flat.jpg">${metadata}</head><body><main>${body}</main></body></html>
  `, { headers: { 'Content-Type': 'text/html' } })
  const result = await verifySellerValuationListing(listing, {
    fetchPage: async (url, options) => {
      assert.equal(url, idealista)
      assert.equal(options.redirect, 'manual')
      return page('<h1>Piso en venta</h1><p>345.000 €; 83,5 m² construidos</p>')
    },
  })
  assert.equal(result.imageUrl, 'https://images.example/flat.jpg')
  assert.equal(result.title, 'Piso en venta')

  for (const body of [
    'Anuncio desactivado. 345.000 €; 83,5 m²',
    '365.000 €; 83,5 m²',
    '345.000 £; 83,5 m²',
    '345.000 €; 103,5 m²',
  ]) {
    assert.equal(await verifySellerValuationListing(listing, { fetchPage: async () => page(body) }), null)
  }
  assert.equal(await verifySellerValuationListing(listing, {
    fetchPage: async () => page('345.000 €; 83,5 m²', '<meta property="og:price:amount" content="365000">'),
  }), null)
  for (const destination of ['https://www.idealista.com/venta-viviendas/', 'https://www.idealista.com/inmueble/99999999/', 'https://127.0.0.1/inmueble/12345678/']) {
    assert.equal(await verifySellerValuationListing(listing, {
      fetchPage: async (url) => {
        assert.equal(url, idealista)
        return new Response(null, { status: 302, headers: { Location: destination } })
      },
    }), null)
  }
})

test('takes the current primary price and headline from Pisos when the search result is stale', async () => {
  const url = 'https://www.pisos.com/comprar/piso-russafa-64264683396_101800/'
  const result = await verifySellerValuationListing({ url, price: 380000, currency: 'EUR', areaSqm: 85, title: 'Piso por 380.000 €' }, {
    fetchPage: async () => new Response(
      '<meta property="og:title" content="Piso en venta por 380.000 €"><main><h1>Piso en venta en Russafa por 367.000 €</h1><div class="jsPriceValue">367.000 €</div><p>85 m² construidos</p></main>',
      { headers: { 'Content-Type': 'text/html' } },
    ),
  })
  assert.equal(result.title, 'Piso en venta en Russafa')
  assert.equal(result.price, 367000)
})

function citation(url, title, content) {
  return { type: 'url_citation', url_citation: { url, title, content } }
}

function openRouterResponse(content, annotations) {
  return { choices: [{ message: { role: 'assistant', content: JSON.stringify(content), annotations } }] }
}

test('searches with capped OpenRouter tooling and returns only source-backed listing fields', async () => {
  const controller = new AbortController()
  const response = await searchSellerValuationWeb({
    scope: 'listings', query: 'Valencia Ruzafa apartment 80 m² owner@example.org https://example.org/owner', signal: controller.signal,
  }, {
    async complete(payload, options) {
      assert.equal(options.signal, controller.signal)
      assert.equal(payload.tools[0].type, 'openrouter:web_search')
      assert.equal(payload.tools[0].parameters.engine, 'exa')
      assert.equal(payload.tools[0].parameters.max_uses, 2)
      assert.doesNotMatch(payload.messages[1].content, /owner|example\.org/)
      return openRouterResponse({
        listings: [
          {
            url: idealista,
            priceEvidence: '345.000 €',
            areaEvidence: '83,5 m²',
            location: 'Russafa, València',
            features: ['ascensor', 'sin ascensor', 'terraza', 'garaje'],
            imageUrl: 'https://unverified.example.org/flat.jpg',
          },
          { url: kyero, priceEvidence: '€ 210,000', areaEvidence: 'Build size 93 m²', location: 'Valencia' },
          { url: idealista, priceEvidence: '345.000 €', areaEvidence: '83,5 m²' },
          { url: 'https://www.idealista.com/inmueble/99999999/', priceEvidence: '345.000 €', areaEvidence: '83,5 m²' },
        ],
      }, [
        citation(`${idealista}?utm_source=example`, 'Piso en venta en Russafa, València', '345.000 €; 83,5 m² construidos; sin ascensor; terraza'),
        citation(kyero, 'Apartment in Valencia', '€ 210,000; Build size 93 m² Plot size 929 m²'),
      ])
    },
  })

  assert.deepEqual(response, {
    listings: [
      {
        url: idealista,
        title: 'Piso en venta en Russafa, València',
        location: 'Russafa, València',
        price: 345000,
        currency: 'EUR',
        areaSqm: 83.5,
        source: 'idealista.com',
        features: ['sin ascensor', 'terraza'],
        imageUrl: null,
      },
      {
        url: kyero,
        title: 'Apartment in Valencia',
        location: 'Valencia',
        price: 210000,
        currency: 'EUR',
        areaSqm: 93,
        source: 'kyero.com',
        features: [],
        imageUrl: null,
      },
    ],
    sources: [],
  })
})

test('discards category pages, incomplete amounts, rates, plot-only areas and removed listings', async () => {
  const fixtures = [
    ['https://www.idealista.com/venta-viviendas/valencia/', '350.000 €; 80 m²', '350.000 €', '80 m²'],
    [idealista, '150.250 €; 80 m²', '250 €', '80 m²'],
    ['https://www.idealista.com/inmueble/12345679/', '2.300 €/m²; 80 m²', '2.300 €', '80 m²'],
    ['https://www.idealista.com/inmueble/12345680/', '350.000 €; Parcela: 80 m²', '350.000 €', '80 m²'],
    ['https://www.idealista.com/inmueble/12345681/', 'Este inmueble ya no está disponible. 350.000 €; 80 m²', '350.000 €', '80 m²'],
    ['https://www.fotocasa.es/es/alquiler/vivienda/valencia/12345678/d', '1.800 €; 80 m²', '1.800 €', '80 m²'],
    ['http://127.0.0.1/property/12345678', '350.000 €; 80 m²', '350.000 €', '80 m²'],
    ['https://www.idealista.com/inmueble/12345682/', '350.000 €; 80 m²', '400.000 €', '80 m²'],
    ['https://www.fotocasa.es/es/comprar/vivienda/valencia/12345678/d', '350.000 €; 80 m². Cuota mensual estimada 3.507 €', '3.507 €', '80 m²'],
    ['https://www.pisos.com/comprar/piso-russafa-65917629739_101800/', 'El anunciante de este piso ha desactivado su anuncio. 350.000 €; 80 m²', '350.000 €', '80 m²'],
    ['https://agency.example.com/properties/valencia', '350.000 €; 80 m²', '350.000 €', '80 m²'],
  ]
  const result = await searchSellerValuationWeb({ scope: 'listings', query: 'Valencia 80 m² apartment' }, {
    async complete() {
      return openRouterResponse({
        listings: fixtures.map(([url, , priceEvidence, areaEvidence]) => ({ url, priceEvidence, areaEvidence })),
      }, fixtures.map(([url, content]) => citation(url, 'Sale in Valencia', content)))
    },
  })
  assert.deepEqual(result, { listings: [], sources: [] })
})

test('converts a quoted floor area in sq ft and recognizes explicit or locally identifiable currencies', async () => {
  const rightmove = 'https://www.rightmove.co.uk/properties/150062117'
  const zillow = 'https://www.zillow.com/homedetails/Main-St/1234567_zpid/'
  const result = await searchSellerValuationWeb({ scope: 'listings', query: 'Apartment market examples' }, {
    async complete() {
      return openRouterResponse({
        listings: [
          { url: rightmove, priceEvidence: '£450,000', areaEvidence: '970 sq ft' },
          { url: zillow, priceEvidence: '$550,000', areaEvidence: '1,120 sqft' },
        ],
      }, [
        citation(rightmove, 'Flat for sale', 'Guide Price £450,000; 970 sq ft'),
        citation(zillow, 'Home for sale', 'Asking price $550,000; living space 1,120 sqft'),
      ])
    },
  })
  assert.deepEqual(result.listings.map(({ price, currency, areaSqm }) => ({ price, currency, areaSqm })), [
    { price: 450000, currency: 'GBP', areaSqm: 90.1 },
    { price: 550000, currency: 'USD', areaSqm: 104.1 },
  ])
})

test('includes neighborhood facts only with an exact excerpt and an independent cited source', async () => {
  const valid = 'https://www.metrovalencia.es/en/stations/russafa/'
  const second = 'https://www.valencia.es/en/parks/central'
  const text = 'Russafa station is served by line 10.'
  const result = await searchSellerValuationWeb({ scope: 'neighborhood', query: 'Valencia, Russafa' }, {
    async complete() {
      return openRouterResponse({
        sources: [
          { url: valid, summary: text },
          { url: second, summary: 'The park is a three-minute walk from the subject property.' },
          { url: idealista, summary: 'There are shops and services in the area.' },
          { url: 'https://unverified.example.org/', summary: text },
        ],
      }, [
        citation(valid, 'Russafa station', text),
        citation(second, 'Central Park', 'This park is located in the center of the city.'),
        citation(idealista, 'Property for sale', 'There are shops and services in the area.'),
      ])
    },
  })
  assert.deepEqual(result, {
    listings: [],
    sources: [{ url: valid, title: 'Russafa station', summary: text }],
  })
})

test('uses a matching source excerpt when a neighborhood worker paraphrases its quote', async () => {
  const url = 'https://www.valencia.es/parks/russafa'
  const excerpt = 'El Parque de Manuel Granero ha sido objeto de una ampliación y mejora de su zona infantil.'
  const result = await searchSellerValuationWeb({ scope: 'neighborhood', query: 'Valencia, Russafa parks' }, {
    async complete() {
      return openRouterResponse({
        sources: [{ url, summary: "Manuel Granero Park recently expanded the children's play area." }],
      }, [citation(url, 'Russafa', `Introducción. [...] ${excerpt} El mobiliario se ha actualizado.`)])
    },
  })
  assert.deepEqual(result.sources, [{ url, title: 'Russafa', summary: excerpt }])
})

test('returns no evidence when a model repeats links without any OpenRouter citations', async () => {
  const result = await searchSellerValuationWeb({ scope: 'listings', query: 'Valencia 80 m² apartment' }, {
    async complete() {
      return openRouterResponse({
        listings: [{ url: idealista, priceEvidence: '345.000 €', areaEvidence: '83,5 m²' }],
      }, [])
    },
  })
  assert.deepEqual(result, { listings: [], sources: [] })
})

test('reports incomplete provider responses separately from a valid search without usable evidence', async () => {
  const fixtures = [{ error: { message: 'failed' } }, {}, { choices: [{ finish_reason: 'error', message: {} }] }]
  for (const payload of fixtures) {
    await assert.rejects(searchSellerValuationWeb(
      { scope: 'listings', query: 'Valencia 80 m² apartment' },
      { async complete() { return payload } },
    ), /provider returned an incomplete response/)
  }
})

test('verifies five additional Spanish publishers and rejects collections and arbitrary subdomains', async () => {
  const urls = [
    'https://www.gilmar.es/inmueble/islas-canarias-222525/',
    'https://www.donpiso.com/pisos-y-casas/307902_piso-en-venta-almendralejo',
    'https://www.servihabitat.com/es/venta/vivienda-piso/ceuta-ceuta-ceuta/60580148',
    'https://www.idealpropertytenerife.com/apartment-in-playa-de-las-americas-ponderosa-with-swimming-pool-gb1692388.html',
    'https://www.luxinmo.com/es/inmueble/piso-moderno-de-3-habitaciones-en-carrio-ortenbach-2816',
  ]
  const verify = (url, fetchPage) => verifySellerValuationListing({ url, price: 325000, currency: 'EUR', areaSqm: 82 }, { fetchPage })
  for (const url of urls) {
    const listing = await verify(url, async () => new Response('<h1>Piso en venta en Valencia</h1><p>325.000 € · 82 m²</p>', {
      headers: { 'Content-Type': 'text/html' },
    }))
    assert.equal(listing.url, url)
    for (const invalid of [new URL('.', url).origin + '/venta/', url.replace('www.', 'ads.')]) {
      assert.equal(await verify(invalid, () => assert.fail('Unexpected fetch')), null)
    }
  }
})
