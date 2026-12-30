import assert from 'node:assert/strict'
import test from 'node:test'
import { analyzeSellerValuation } from './sellerValuation.js'

const request = {
  locale: 'en-GB',
  messages: [
    { role: 'user', content: 'Apartment, 75 m², in Ruzafa, Valencia, Spain.' },
    { role: 'user', content: 'No lift. Contact: personal@example.com.' },
  ],
}
const subject = {
  country: 'Spain',
  city: 'Valencia',
  district: 'Ruzafa',
  propertyType: 'Piso',
  areaSqm: 75,
  features: ['No lift'],
}

const completion = (message) => ({ choices: [{ message }] })
const structured = (data) => completion({ content: JSON.stringify(data) })
const toolCall = (name, data) =>
  completion({
    content: null,
    tool_calls: [{ id: 'call_1', type: 'function', function: { name, arguments: JSON.stringify(data) } }],
  })

function listing(id, price, { currency = 'EUR', areaSqm = 75, url, features = [] } = {}) {
  return {
    url: url || `https://${id % 2 ? 'portal' : 'agency'}.example/for-sale/${id}`,
    title: `Apartment ${id}`,
    location: 'Ruzafa, Valencia',
    currency,
    price,
    areaSqm,
    features,
  }
}

const areaSource = {
  url: 'https://city.example/ruzafa',
  title: 'City guide',
  summary: 'A neighborhood with a public market.',
}

function valuationFixture(listings, { decision, review, planned = subject }) {
  const calls = []
  return {
    calls,
    verify: async (item) => item,
    search: async ({ scope }) => ({
      listings: scope === 'listings' ? listings : [],
      sources: scope === 'neighborhood' ? [areaSource] : [],
    }),
    complete: async (payload) => {
      calls.push(payload)
      if (payload.tools?.[0].function.name === 'submit_comparable_review') {
        const { candidates } = JSON.parse(payload.messages.at(-1).content)
        return toolCall('submit_comparable_review', {
          approved:
            review?.(candidates) ||
            candidates.map(({ id }) => ({ id, relevance: 'local', reason: 'Same area and size.' })),
        })
      }
      if (payload.tool_choice === 'required') return toolCall('delegate_market_research', planned)
      const stage = payload.response_format?.json_schema?.name
      assert.equal(stage, 'seller_valuation_decision')
      return structured({
        message: 'The offers are asking prices. The market is nearby.',
        marketSupported: true,
        sourceIds: ['S1'],
        adjustments: [],
        ...decision,
      })
    },
  }
}

test('asks for missing details in the requested locale without running web research', async () => {
  const result = await analyzeSellerValuation(
    { locale: 'es', messages: [{ role: 'user', content: 'Valencia' }] },
    {
      complete: async (payload) => {
        assert.equal(payload.tool_choice, 'required')
        assert.match(payload.messages[0].content, /Spanish/)
        return toolCall('ask_property_details', { message: '¿Qué tipo de vivienda es y cuánto mide?' })
      },
      search: () => assert.fail('did not expect a web query'),
    },
  )
  assert.deepEqual(result, {
    message: '¿Qué tipo de vivienda es y cuánto mide?',
    estimate: null,
    comparables: [],
    adjustments: [],
    sources: [],
  })
})

test('delegates four Spanish searches concurrently, independently reviews originals, and derives a grounded price and adjustment', async () => {
  const originals = [
    listing(1, 270000, { features: ['no lift'] }),
    listing(2, 300000, { features: ['lift'] }),
    listing(3, 281000, { features: ['no lift'] }),
    listing(4, 310000, { features: ['lift'] }),
  ]
  const fixture = valuationFixture(originals, {
    decision: {
      sourceIds: ['fake', 'S1', 'S1'],
      comparisons: [
        { id: 'C1', quotes: ['no lift'], reason: 'Neither apartment has a lift.' },
        { id: 'C2', quotes: ['pool'], reason: 'Unverified claim' },
      ],
      adjustments: [
        {
          title: 'Lift',
          feature: 'lift',
          subjectEvidence: 'No lift',
          explanation: 'This listing has a lift and yours does not.',
          direction: 'lower',
          evidence: { id: 'C2', quote: 'lift' },
        },
        {
          title: 'Area',
          feature: 'other',
          subjectEvidence: 'No lift',
          explanation: 'Unsupported conclusion.',
          direction: 'lower',
          evidence: { id: 'C2', quote: '75 m²' },
        },
        {
          title: 'Wrong subject',
          feature: 'lift',
          subjectEvidence: 'lift',
          explanation: 'Unsupported subject feature.',
          direction: 'higher',
          evidence: { id: 'C2', quote: 'lift' },
        },
        {
          title: 'Orientation',
          feature: 'lift',
          subjectEvidence: 'No lift',
          explanation: 'Unsupported feature.',
          direction: 'higher',
          evidence: { id: 'C1', quote: 'lift' },
        },
        {
          title: 'Pool',
          explanation: 'Invented property.',
          direction: 'higher',
          evidence: { id: 'C99', quote: 'pool' },
        },
      ],
    },
    review: (candidates) =>
      candidates
        .filter(({ id }) => id !== 'C5')
        .map(({ id }) => ({ id, relevance: 'local', reason: 'Similar size.' })),
  })

  let launchCount = 0
  let releaseMissions
  const allMissionsStarted = new Promise((resolve) => {
    releaseMissions = resolve
  })
  const search = async ({ scope, query, signal }) => {
    assert.equal(signal.aborted, false)
    assert.match(query, /Valencia/)
    assert.doesNotMatch(query, /personal@example\.com|No lift/)
    const position = ++launchCount
    if (position === 4) releaseMissions()
    await allMissionsStarted
    if (scope === 'neighborhood') return { sources: [areaSource] }
    if (position === 1)
      return {
        listings: [
          { ...originals[0], url: `${originals[0].url}?utm_source=test&fbclid=123` },
          listing(5, 280000),
          listing(6, 270000, { areaSqm: 150 }),
          listing(7, 270000, { url: 'javascript:alert(1)' }),
        ],
      }
    return { listings: originals }
  }
  const result = await analyzeSellerValuation(request, {
    complete: fixture.complete,
    search,
    verify: fixture.verify,
  })
  assert.equal(launchCount, 4)
  assert.deepEqual(
    fixture.calls.map(({ model }) => model),
    [
      process.env.SELLER_VALUATION_LEAD_MODEL || 'openai/gpt-4.1',
      process.env.SELLER_VALUATION_REVIEW_MODEL || 'openai/gpt-4.1',
      process.env.SELLER_VALUATION_LEAD_MODEL || 'openai/gpt-4.1',
    ],
  )
  const finalRequest = fixture.calls.at(-1)
  assert.equal(finalRequest.messages.at(-1).tool_call_id, 'call_1')
  assert.equal(finalRequest.tool_choice, 'none')
  assert.deepEqual(
    result.comparables.map(({ url }) => url),
    originals.map((item) => item.url),
  )
  assert.deepEqual(result.sources, [areaSource])
  assert.deepEqual(result.estimate, {
    low: 275000,
    high: 306000,
    mid: 291000,
    askingPrice: 291000,
    maxNegotiationPercent: 4.2,
    negotiationPercent: 0,
    expectedDealPrice: 291000,
    difference: 0,
    viewDelta: 0,
    currency: 'EUR',
    confidence: 'medium',
    pricePerSqm: 3873,
  })
  assert.deepEqual(
    result.adjustments.map(({ direction, references }) => [direction, references]),
    [['lower', [2]]],
  )
  assert.equal(result.comparables[0].reason, 'Neither apartment has a lift.')
  assert.equal(result.comparables[1].reason, '')
  assert.equal(result.comparables[2].pricePerSqm, 3747)
  const { approved, benchmark } = JSON.parse(finalRequest.messages.at(-1).content)
  assert.equal(approved.length, 4)
  const { negotiationPercent, expectedDealPrice, difference, ...base } = result.estimate
  assert.deepEqual(benchmark, base)
})

test('does not produce a market range by mixing currencies or padding a thin sample', async () => {
  const fixture = valuationFixture(
    [listing(1, 275000), listing(2, 280000), listing(3, 300000, { currency: 'USD' })],
    {},
  )
  const result = await analyzeSellerValuation(request, fixture)
  assert.equal(result.estimate, null)
  assert.equal(result.comparables.length, 2)
  assert.ok(result.comparables.every((item) => item.currency === 'EUR'))
})

test('keeps the explanation short when the model returns a long assessment', async () => {
  const first = 'Three nearby flats have a similar area.'
  const second = 'A lift and updated finishes affect the comparison.'
  const third = 'The range is based on asking prices.'
  const fixture = valuationFixture([listing(1, 270000), listing(2, 280000), listing(3, 290000)], {
    decision: { message: `${first} ${second} ${third} ${'Further market context. '.repeat(32)}` },
  })
  const result = await analyzeSellerValuation(request, fixture)
  assert.equal(result.message, `${first} ${second} ${third}`)
  assert.equal(result.estimate.mid, 280000)
})

test('excludes search hits that cannot be verified and never lets them into review or the price range', async () => {
  const fixture = valuationFixture([listing(1, 275000), listing(2, 280000), listing(3, 300000)], {})
  const result = await analyzeSellerValuation(request, {
    ...fixture,
    verify: async (item) =>
      item.url.endsWith('/2') ? null : { ...item, imageUrl: 'https://photos.example/real.jpg' },
  })
  assert.equal(result.estimate, null)
  assert.equal(result.verifiedCount, 2)
  assert.equal(result.comparables[0].imageUrl, 'https://photos.example/real.jpg')
  assert.ok(result.comparables.every(({ url }) => !url.endsWith('/2')))
  const review = JSON.parse(fixture.calls[1].messages.at(-1).content)
  assert.equal(review.candidates.length, 2)
})

test('never pads a thin sample with nearby districts', async () => {
  const fixture = valuationFixture([listing(1, 270000), listing(2, 280000), listing(3, 300000)], {
    review: (candidates) =>
      candidates.map(({ id }, index) => ({
        id,
        relevance: index === 0 ? 'local' : 'nearby',
        reason: 'Same floor area.',
      })),
  })
  const result = await analyzeSellerValuation(request, fixture)
  assert.equal(result.estimate, null)
  assert.equal(result.comparables.length, 1)
})

test('a provider outage is surfaced when neither listing agent completes the search', async () => {
  const fixture = valuationFixture([], {})
  await assert.rejects(
    analyzeSellerValuation(request, {
      complete: fixture.complete,
      search: async ({ scope }) => {
        if (scope === 'listings') throw new Error('Provider credentials must never reach callers')
        return { sources: [areaSource] }
      },
    }),
    { code: 'valuation_unavailable', message: 'valuation_unavailable' },
  )
  assert.equal(fixture.calls.length, 1)
})

test('rejects malformed input and propagates client cancellation before calling OpenRouter', async () => {
  const complete = () => assert.fail('did not expect a provider call')
  await assert.rejects(
    analyzeSellerValuation({ messages: [{ role: 'assistant', content: 'Valencia' }] }, { complete }),
    {
      code: 'valuation_invalid_input',
    },
  )
  const reason = new Error('test canceled')
  await assert.rejects(
    analyzeSellerValuation(request, { complete, signal: AbortSignal.abort(reason) }),
    (error) => error === reason,
  )
})

test('prioritizes the closest local listings, rejects outliers and screens every result even if the reviewer is permissive', async () => {
  const fixture = valuationFixture(
    [
      { ...listing(8, 270000), location: 'El Carmen, Valencia' },
      listing(1, 270000, { areaSqm: 64 }),
      listing(2, 280000),
      listing(3, 299000),
      listing(4, 301000),
      listing(5, 2550000),
    ],
    {},
  )
  const result = await analyzeSellerValuation(request, fixture)
  assert.deepEqual(
    result.comparables.map((c) => c.price),
    [280000, 299000, 301000, 270000],
  )
  assert.equal(result.estimate.mid, 300000)
  const candidates = JSON.parse(fixture.calls[1].messages.at(-1).content).candidates
  assert.ok(!candidates.some((c) => c.location.includes('El Carmen')))
})

test('retries once in the same district and rechecks the combined sample', async () => {
  let attempts = 0
  const fixture = valuationFixture([], {})
  const result = await analyzeSellerValuation(request, {
    ...fixture,
    search: async ({ scope, query }) => {
      if (scope === 'neighborhood') return {}
      assert.match(query, /Ruzafa/)
      attempts++
      return { listings: attempts === 4 ? [listing(3, 300000)] : [listing(1, 270000), listing(2, 280000)] }
    },
  })
  assert.equal(attempts, 4)
  assert.equal(result.comparables.length, 3)
  assert.equal(result.estimate.mid, 280000)
})

test('same syndicated listing under two portal paths counts only once', async () => {
  const fixture = valuationFixture(
    [
      listing(1, 270000, { url: 'https://www.tecnocasa.es/venta/piso/valencia/valencia/672941.html' }),
      listing(2, 270000, { url: 'https://valencia8.tecnocasa.es/valencia/piso-en-venta-672941' }),
      listing(3, 290000),
    ],
    {},
  )
  const result = await analyzeSellerValuation(request, fixture)
  assert.equal(result.estimate, null)
  assert.equal(result.comparables.length, 2)
})

test('excludes plots, townhouses and city-only matches when valuing a detached villa', async () => {
  const fixture = valuationFixture(
    [
      { ...listing(1, 270000), title: 'Semi-detached villa' },
      { ...listing(2, 280000), title: 'Plot with the structure already in place' },
      { ...listing(3, 290000), location: 'Valencia' },
      { ...listing(4, 300000), location: 'Russafa', title: 'Detached villa' },
    ],
    { planned: { ...subject, dwelling: 'detached', aliases: ['Russafa', 'Valencia'] } },
  )
  const result = await analyzeSellerValuation(request, fixture)
  assert.equal(result.estimate, null)
  assert.deepEqual(
    result.comparables.map((c) => c.price),
    [300000],
  )
})

test('Spain searches distinct groups and retries a single publisher even with enough evidence', async () => {
  const queries = []
  const fixture = valuationFixture([], {})
  const answer = await analyzeSellerValuation(request, {
    ...fixture,
    search: async ({ scope, query }) => {
      if (scope === 'neighborhood') return {}
      queries.push(query)
      if (queries.length === 4) return { listings: [listing(4, 277000)] }
      return { listings: [1, 2, 3].map((n) => listing(n, 280000 + n, { url: 'https://www.pisos.com/comprar/piso-' + n })) }
    },
  })
  assert.equal(queries.length, 4)
  assert.ok(queries[2].includes('site:gilmar.es') && !queries[2].includes('pisos.com'))
  assert.match(queries[3], /Exclude publishers already covered: pisos.com/)
  assert.equal(answer.comparables.length, 4)
})

test('retains all verified matches across missions, including those beyond the former 16-candidate limit', async () => {
  let index = 0
  const fixture = valuationFixture([], { decision: { negotiationPercent: 2 } })
  const result = await analyzeSellerValuation(request, {
    ...fixture,
    search: async ({ scope }) => scope === 'neighborhood' ? {} : {
      listings: Array.from({ length: 8 }, () => listing(++index, 200000 + 5000 * index)),
    },
  })
  assert.equal(result.verifiedCount, 24)
  assert.equal(result.comparables.length, 24)
  assert.equal(result.estimate.askingPrice, 263000)
  assert.equal(result.estimate.expectedDealPrice, 257740)
  assert.equal(result.estimate.difference, 5260)
})

test('normalizes documented sea views in both directions and never treats silence as absence', async () => {
  const run = (view, evidence, quote = evidence) => {
    const fixture = valuationFixture([1, 2, 3].map((id) => listing(id, 240000, { features: [evidence] })), {
      decision: { negotiationPercent: 75 },
      review: (items) => items.map(({ id }) => ({ id, viewEvidence: quote, relevance: 'local', reason: 'Local.' })),
    })
    return analyzeSellerValuation({ ...request, subjectView: view }, fixture)
  }
  const lower = await run('none', 'vistas panorámicas al mar')
  assert.equal(lower.estimate.mid, 200000)
  assert.equal(lower.estimate.viewDelta, -40000)
  assert.equal(lower.comparables[0].price, 240000)
  assert.equal(lower.comparables[0].adjustedPrice, 200000)
  assert.equal(lower.estimate.difference, 0)
  assert.equal((await run('sea', 'sin vistas al mar')).estimate.mid, 276000)
  assert.equal((await run('panoramic', 'no ocean view')).estimate.mid, 288000)
  assert.equal((await run('sea', 'vistas al mar')).estimate.mid, 240000)
  assert.equal((await run('none', 'partial sea view')).estimate.mid, 240000)
  assert.equal((await run('none', 'sin vistas al mar', 'vistas al mar')).estimate.mid, 240000)
  assert.equal((await run('none', 'coast', 'ocean view')).estimate.mid, 240000)
  assert.equal((await run(undefined, 'sea view')).estimate.mid, 240000)
})

test('requires a seller quote or stored amenity for automatic view and caps AI negotiation by Q1', async () => {
  const fixture = valuationFixture([200000, 240000, 260000].map((price, i) => listing(i, price)), {
    planned: { ...subject, viewEvidence: 'вид на океан' },
    decision: { negotiationPercent: 99 },
  })
  const result = await analyzeSellerValuation({ messages: [{ role: 'user', content: 'Квартира, вид на океан.' }] }, fixture)
  assert.equal(result.subject.view, 'sea')
  assert.equal(result.estimate.negotiationPercent, 8.3)
  assert.ok(result.estimate.expectedDealPrice >= 220000)
  assert.equal((await analyzeSellerValuation(request, fixture)).subject.view, 'unknown')
})

test('searches beyond the minimum even if the first three Spanish matches span two sites', async () => {
  const fixture = valuationFixture([], {})
  const originals = ['fotocasa.es', 'pisos.com', 'fotocasa.es'].map((host, i) =>
    listing(i, 250000 + 1000 * i, { url: 'https://' + host + '/sale/' + i }))
  let searches = 0
  const result = await analyzeSellerValuation(request, {
    ...fixture,
    search: async ({ scope, query }) => {
      if (scope === 'neighborhood') return {}
      if (++searches <= 3) return { listings: originals }
      assert.doesNotMatch(query, /site:(?:fotocasa.es|pisos.com)/)
      assert.match(query, /site:donpiso.com/)
      return { listings: [listing(4, 259000), ...originals] }
    },
  })
  assert.equal(searches, 4)
  assert.equal(result.comparables.length, 4)
})
