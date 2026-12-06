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
  country: 'Spain', city: 'Valencia', district: 'Ruzafa', propertyType: 'Piso', areaSqm: 75, features: ['No lift'],
}

const completion = (message) => ({ choices: [{ message }] })
const structured = (data) => completion({ content: JSON.stringify(data) })
const toolCall = (name, data) => completion({
  content: null,
  tool_calls: [{ id: 'call_1', type: 'function', function: { name, arguments: JSON.stringify(data) } }],
})

function listing(id, price, { currency = 'EUR', areaSqm = 75, url, features = [] } = {}) {
  return {
    url: url || `https://${id % 2 ? 'portal' : 'agency'}.example/for-sale/${id}`,
    title: `Apartment ${id}`,
    location: 'Ruzafa, Valencia',
    currency, price, areaSqm, features,
  }
}

const areaSource = { url: 'https://city.example/ruzafa', title: 'City guide', summary: 'A neighborhood with a public market.' }

function valuationFixture(listings, { decision, review }) {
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
          approved: review?.(candidates) || candidates.map(({ id }) => ({ id, relevance: 'local', reason: 'Same area and size.' })),
        })
      }
      if (payload.tool_choice === 'required') return toolCall('delegate_market_research', subject)
      const stage = payload.response_format?.json_schema?.name
      assert.equal(stage, 'seller_valuation_decision')
      const { approved } = JSON.parse(payload.messages.at(-1).content)
      return structured({
        message: 'The offers are asking prices. The market is nearby.',
        marketSupported: true,
        comparableIds: approved.map(({ id }) => id),
        sourceIds: ['S1'],
        adjustments: [],
        ...decision,
      })
    },
  }
}

test('asks for missing details in the requested locale without running web research', async () => {
  const result = await analyzeSellerValuation({ locale: 'es', messages: [{ role: 'user', content: 'Valencia' }] }, {
    complete: async (payload) => {
      assert.equal(payload.tool_choice, 'required')
      assert.match(payload.messages[0].content, /Spanish/)
      return toolCall('ask_property_details', { message: '¿Qué tipo de vivienda es y cuánto mide?' })
    },
    search: () => assert.fail('did not expect a web query'),
  })
  assert.deepEqual(result, {
    message: '¿Qué tipo de vivienda es y cuánto mide?', estimate: null, comparables: [], adjustments: [], sources: [],
  })
})

test('delegates three searches concurrently, independently reviews originals, and derives a grounded price and adjustment', async () => {
  const originals = [
    listing(1, 270000, { features: ['no lift'] }),
    listing(2, 300000, { features: ['lift'] }),
    listing(3, 281000, { features: ['no lift'] }),
    listing(4, 310000, { features: ['lift'] }),
  ]
  const fixture = valuationFixture(originals, { decision: {
    comparableIds: ['C2', 'C1', 'C3', 'C4', 'C5', 'C2', 'unseen'],
    sourceIds: ['fake', 'S1', 'S1'],
    adjustments: [
      { title: 'Lift', explanation: 'Comparable flats without a lift are offered lower.', evidencePairs: [
        { subjectLikeId: 'C1', oppositeId: 'C2' },
        { subjectLikeId: 'C3', oppositeId: 'C4' },
      ] },
      { title: 'Orientation', explanation: 'A quieter exposure may be attractive.', evidencePairs: [
        { subjectLikeId: 'C1', oppositeId: 'C2' },
        { subjectLikeId: 'C1', oppositeId: 'C4' },
      ] },
    ],
  }, review: (candidates) => candidates.filter(({ id }) => id !== 'C5').map(({ id }) => ({ id, relevance: 'local', reason: 'Similar size.' })) })

  let launchCount = 0
  let releaseMissions
  const allMissionsStarted = new Promise((resolve) => { releaseMissions = resolve })
  const search = async ({ scope, query, signal }) => {
    assert.equal(signal.aborted, false)
    assert.match(query, /Valencia/)
    assert.doesNotMatch(query, /personal@example\.com|No lift/)
    const position = ++launchCount
    if (position === 3) releaseMissions()
    await allMissionsStarted
    if (scope === 'neighborhood') return { sources: [areaSource] }
    if (position === 1) return { listings: [
      { ...originals[0], url: `${originals[0].url}?utm_source=test&fbclid=123` },
      listing(5, 280000),
      listing(6, 270000, { areaSqm: 150 }),
      listing(7, 270000, { url: 'javascript:alert(1)' }),
    ] }
    return { listings: originals }
  }
  const result = await analyzeSellerValuation(request, { complete: fixture.complete, search, verify: fixture.verify })
  assert.equal(launchCount, 3)
  assert.deepEqual(fixture.calls.map(({ model }) => model), [
    process.env.SELLER_VALUATION_LEAD_MODEL || 'openai/gpt-6.2-astra',
    process.env.SELLER_VALUATION_REVIEW_MODEL || 'openai/gpt-5.6-luna',
    process.env.SELLER_VALUATION_LEAD_MODEL || 'openai/gpt-6.2-astra',
  ])
  const finalRequest = fixture.calls.at(-1)
  assert.equal(finalRequest.messages.at(-1).tool_call_id, 'call_1')
  assert.equal(finalRequest.tool_choice, 'none')
  assert.deepEqual(result.comparables.map(({ url }) => url), [originals[1].url, originals[0].url, originals[2].url, originals[3].url])
  assert.deepEqual(result.sources, [areaSource])
  assert.deepEqual(result.estimate, { low: 275000, high: 306000, mid: 291000, currency: 'EUR', confidence: 'medium', pricePerSqm: 3873 })
  assert.deepEqual(result.adjustments.map(({ lowPct, highPct }) => [lowPct, highPct]), [[-10, -9], [null, null]])
})

test('does not produce a market range by mixing currencies or padding a thin sample', async () => {
  const fixture = valuationFixture([
    listing(1, 275000),
    listing(2, 280000),
    listing(3, 300000, { currency: 'USD' }),
  ], {})
  const result = await analyzeSellerValuation(request, fixture)
  assert.equal(result.estimate, null)
  assert.equal(result.comparables.length, 3)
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
    verify: async (item) => item.url.endsWith('/2') ? null : { ...item, imageUrl: 'https://photos.example/real.jpg' },
  })
  assert.equal(result.estimate, null)
  assert.equal(result.verifiedCount, 2)
  assert.equal(result.comparables[0].imageUrl, 'https://photos.example/real.jpg')
  assert.ok(result.comparables.every(({ url }) => !url.endsWith('/2')))
  const review = JSON.parse(fixture.calls[1].messages.at(-1).content)
  assert.equal(review.candidates.length, 2)
})

test('degrades confidence if a viable price sample needs comparable nearby districts', async () => {
  const fixture = valuationFixture([listing(1, 270000), listing(2, 280000), listing(3, 300000)], {
    review: (candidates) => candidates.map(({ id }, index) => ({
      id, relevance: index === 0 ? 'local' : 'nearby', reason: 'Same floor area.',
    })),
  })
  const result = await analyzeSellerValuation(request, fixture)
  assert.equal(result.estimate?.confidence, 'low')
  assert.equal(result.estimate?.mid, 280000)
})

test('a provider outage is surfaced when neither listing agent completes the search', async () => {
  const fixture = valuationFixture([], {})
  await assert.rejects(analyzeSellerValuation(request, {
    complete: fixture.complete,
    search: async ({ scope }) => {
      if (scope === 'listings') throw new Error('Provider credentials must never reach callers')
      return { sources: [areaSource] }
    },
  }), { code: 'valuation_unavailable', message: 'valuation_unavailable' })
  assert.equal(fixture.calls.length, 1)
})

test('rejects malformed input and propagates client cancellation before calling OpenRouter', async () => {
  const complete = () => assert.fail('did not expect a provider call')
  await assert.rejects(analyzeSellerValuation({ messages: [{ role: 'assistant', content: 'Valencia' }] }, { complete }), {
    code: 'valuation_invalid_input',
  })
  const reason = new Error('test canceled')
  await assert.rejects(analyzeSellerValuation(request, { complete, signal: AbortSignal.abort(reason) }), (error) => error === reason)
})
