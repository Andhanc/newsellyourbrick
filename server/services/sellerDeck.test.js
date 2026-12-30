import test from 'node:test'
import assert from 'node:assert/strict'
import { listingFacts, makeSellerDeck } from './sellerDeck.js'

const base = { propertyKey: 'properties_houses:9', locale: 'ru' }
const listing = {
  price: 840000,
  currency: 'EUR',
  area: 210,
  bedrooms: 4,
  property_type: 'house',
  user_id: 8,
  ownership_document: 'private',
  description: 'Терраса. example@example.org +49 1234567890',
}
const section = { icon: 'plan', title: 'Планировка', hint: 'Четыре спальни', keys: ['area', 'bedrooms'] }
const prices = { icon: 'price', title: 'Цена', hint: 'Стоимость', keys: ['price'] }
const slide = {
  heading: 'Площадь',
  body: 'В доме четыре спальни.',
  layout: 'tiles',
  photo: 12,
  items: [{ key: 'area', label: 'Площадь', value: '555 м²' }],
}
const reply = (data) => ({ choices: [{ message: { content: JSON.stringify(data) } }] })
function options(row = listing) {
  return {
    sellerId: 8,
    phase: 'analyze',
    body: { ...base, photoIds: [] },
    prisma: {
      properties_houses: {
        findFirst: async ({ where, select }) => {
          assert.deepEqual(where, { user_id: 8, id: 9 })
          for (const field of [
            'user_id',
            'ownership_document',
            'address',
            'test_drive_data',
            'minimum_sale_price',
            'coordinates',
          ])
            assert.equal(select[field], undefined)
          return row
        },
      },
    },
    complete: async (payload, { provider }) => {
      assert.equal(provider.id, 'openrouter')
      assert.equal(payload.response_format.json_schema.strict, true)
      assert.equal(payload.provider.data_collection, 'deny')
      assert.doesNotMatch(JSON.stringify(payload), /example@|1234567890|private/)
      return reply({ sections: [section, prices], shots: [] })
    },
  }
}

test('analysis and writing use seller data, selected keys and authoritative numbers', async () => {
  const args = options()
  const plan = await makeSellerDeck(args)
  assert.deepEqual(plan.sections[1].keys, ['price', 'price_per_m2'])
  const body = { ...base, ...plan, template: 'lime', sections: plan.sections.slice(0, 1) }
  const data = await makeSellerDeck({
    ...args,
    phase: 'generate',
    body,
    complete: async (payload, { provider }) => {
      assert.equal(provider.id, 'openrouter')
      assert.match(payload.messages[0].content, /Cinematic/)
      assert.doesNotMatch(JSON.stringify(payload.messages[1]), /EUR|price|private|Терраса/)
      return reply({ heading: 'Дом', subtitle: 'Четыре спальни', slides: { s0: slide } })
    },
  })
  assert.equal(data.price, null)
  assert.equal(data.slides[0].items[0].value, '210 м²')
  assert.equal(data.slides[0].photo, -1)
  const priced = await makeSellerDeck({
    ...args,
    phase: 'generate',
    body: { ...body, sections: [plan.sections[1]] },
    complete: async () => reply({ heading: 'Дом', subtitle: 'Цена', slides: { s0: slide } }),
  })
  assert.deepEqual(
    priced.slides[0].items.map((item) => item.value.replace(/\s/g, '')),
    ['840000EUR', '4000EUR/м²'],
  )
})

test('malformed, unowned and stale listings cannot reach the model', async () => {
  const args = options()
  const plan = await makeSellerDeck(args)
  const complete = async () => assert.fail('unexpected AI call')
  await assert.rejects(makeSellerDeck({ ...options(null), complete }), { status: 404 })
  await assert.rejects(makeSellerDeck({ ...args, body: { ...args.body, propertyKey: 'users:9' }, complete }), {
    status: 400,
  })
  const body = { ...base, ...plan, template: 'frame' }
  await assert.rejects(
    makeSellerDeck({ ...options({ ...listing, price: 200 }), phase: 'generate', body, complete }),
    { status: 409 },
  )
  await assert.rejects(
    makeSellerDeck({
      ...args,
      phase: 'generate',
      body: { ...body, sections: [{ ...section, keys: ['ownership_document'] }] },
      complete,
    }),
    { status: 400 },
  )
  await assert.rejects(makeSellerDeck({ ...args, phase: 'generate', body: { ...body, sections: [] }, complete }), {
    status: 400,
  })
})

test('vision sees only the contact sheet and never adds new photo IDs', async () => {
  const args = options()
  const sheet = 'data:image/jpeg;base64,/9j/AAAA'
  const result = await makeSellerDeck({
    ...args,
    body: { ...base, sheet, photoIds: [2] },
    complete: async (payload) => {
      assert.equal(payload.messages[1].content[1].image_url.url, sheet)
      return reply({
        sections: [section, prices],
        shots: [
          { id: 2, scene: 'Гостиная', cover: true },
          { id: 4, scene: 'Гараж', cover: false },
        ],
      })
    },
  })
  assert.deepEqual(
    result.shots.map((s) => s.id),
    [2],
  )
  await assert.rejects(
    makeSellerDeck({ ...args, body: { ...base, sheet: 'https://example.com/image.jpg', photoIds: [2] } }),
    { status: 400 },
  )
  await assert.rejects(makeSellerDeck({ ...args, complete: async () => reply({ sections: [] }) }))
})

test('auction and share prices are not presented as ordinary unit prices', () => {
  const auction = listingFacts({ ...listing, is_auction: 1, auction_starting_price: 250000 }, 'en')
  assert.equal(auction.starting_bid, '250,000 EUR')
  assert.equal(auction.price, undefined)
  assert.equal(auction.price_per_m2, undefined)
  assert.equal(listingFacts({ ...listing, is_shared_ownership: 1 }, 'en').price_per_m2, undefined)
})
