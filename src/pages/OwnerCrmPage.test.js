import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { buildCrmDealView } from '../utils/ownerCrmDeals.js'
import { buildCrmPropertyTimeline, countCrmTimelineCountries, crmTimelineBuyerReference, filterCrmPropertyTimeline } from '../utils/ownerCrmPropertyTimeline.js'
import { addDays, dateFromDay, layoutCrmWeek, localDay, weekStart } from '../utils/ownerCrmCalendar.js'
import { isNavItemActive, isTabbarView, ownerTestHref, resolveOwnerTestRoute } from '../utils/ownerTestNav.js'

test('seller CRM has its own cabinet route and localized client mirrors', async () => {
  assert.equal(ownerTestHref('crm'), '/owner-test/crm')
  assert.equal(resolveOwnerTestRoute({ routeView: 'crm' }).view, 'crm')
  assert.equal(isNavItemActive('crm', 'crm'), true)
  assert.equal(isTabbarView('crm'), false)

  const web = new URL('../', import.meta.url)
  const legacy = new URL('../../apps/client/src/legacy/', import.meta.url)
  for (const file of ['pages/OwnerCrmPage.jsx', 'pages/OwnerCrmPage.css', 'pages/OwnerCrmWeekSchedule.jsx', 'pages/OwnerCrmWeekSchedule.css', 'pages/OwnerCrmPropertyTimeline.jsx', 'pages/OwnerCrmPropertyTimeline.css', 'utils/ownerCrmPropertyTimeline.js', 'utils/ownerCrmCalendar.js', 'utils/ownerCrmDeals.js', 'services/sellerCrmApi.js']) {
    assert.equal(await readFile(new URL(file, web), 'utf8'), await readFile(new URL(file, legacy), 'utf8'), file)
  }
  for (const locale of ['ru', 'en', 'de', 'es', 'fr', 'pl', 'sv']) {
    const file = `i18n/locales/mainPage/${locale}.json`
    const load = async (base) => JSON.parse(await readFile(new URL(file, base), 'utf8')).ownerCrm
    assert.deepEqual(await load(web), await load(legacy), locale)
  }
})

test('CRM weekly schedule spans days, reuses lanes, and clips bookings across month boundaries', () => {
  const first = weekStart(dateFromDay('2026-12-06'))
  const days = Array.from({ length: 7 }, (_, index) => localDay(addDays(first, index)))
  assert.equal(days[0], '2026-11-30')
  assert.equal(days[6], '2026-12-06')

  const { cards, laneCount } = layoutCrmWeek([
    { id: 'previous', start: '2026-11-28', end: '2026-11-29' },
    { id: 'booking', start: '2026-11-29', end: '2026-12-02' },
    { id: 'call', start: '2026-11-30', end: '2026-11-30' },
    { id: 'meeting', start: '2026-12-01', end: '2026-12-01' },
    { id: 'long-visit', start: '2026-12-03', end: '2026-12-08' },
  ], days)

  assert.equal(laneCount, 2)
  assert.deepEqual(cards.map(({ event, start, end, lane }) => [event.id, start, end, lane]), [
    ['booking', 0, 2, 0], ['call', 0, 0, 1], ['meeting', 1, 1, 1], ['long-visit', 3, 6, 0],
  ])
})

test('CRM unifies platform stages, buyers, property cases, and attached manual work', () => {
  const base = { buyerId: 42, buyerCountry: 'ES', propertyKey: 'properties_houses:12', title: 'Villa' }
  const caseKey = 'buyer:42:properties_houses:12'
  const inbound = [
    { ...base, caseKey, id: 1, dealId: 7, kind: 'booking', channel: 'test_drive', stage: 'viewing' },
    { ...base, caseKey, id: 2, dealId: 7, kind: 'bid', channel: 'auction', stage: 'working' },
    { ...base, caseKey, id: 3, dealId: 7, kind: 'reservation', channel: 'auction', stage: 'reserved' },
    { ...base, caseKey: caseKey + ':shares', id: 4, kind: 'share', channel: 'shares', stage: 'won' },
  ]
  const deal = { id: 7, title: 'Villa', contact_id: 3, property_key: base.propertyKey, stage: 'new' }
  const contact = { id: 3, name: 'Existing buyer' }
  const { listings, buyers, caseByDeal } = buildCrmDealView({ deals: [deal], contacts: [contact], inbound })
  const linked = listings.find((row) => row.deal?.id === deal.id)
  const share = listings.find((row) => row.platform?.event.kind === 'share')
  assert.equal(listings.length, 2)
  assert.equal(linked.stage, 'reserved')
  assert.equal(linked.deal.stage, 'new')
  assert.deepEqual(linked.channels, ['test_drive', 'auction'])
  assert.equal(caseByDeal.get(7).events.length, 3)
  assert.equal(share.contact.id, 3)
  assert.equal(buyers.size, 1)
  assert.equal(buyers.get('buyer:42').rows.length, 2)
  assert.equal(buyers.get('buyer:42').country, 'ES')
  assert.equal(buildCrmDealView({ inbound: [inbound[3]] }).buyers.get('buyer:42').id, 42)
})

test('buyer directory preserves local IDs and groups linked accounts without personal fields', () => {
  const contacts = [{ id: 42, name: 'Offline name', email: 'hidden@example.test' }, { id: 7, buyer_id: 43 }]
  const inbound = [
    { id: 1, caseKey: 'share-one', buyerId: 42, kind: 'share', buyerCountry: 'ES' },
    { id: 2, caseKey: 'share-two', buyerId: 42, kind: 'share', buyerCountry: 'ES' },
    { id: 3, caseKey: 'unknown', kind: 'reservation' },
  ]
  const { buyers } = buildCrmDealView({ contacts, inbound })
  assert.deepEqual([...buyers.keys()], ['buyer:42', 'contact:42', 'buyer:43'])
  assert.deepEqual(Object.keys(buyers.get('contact:42')), ['key', 'id', 'country', 'rows'])
  assert.equal(buyers.get('buyer:42').rows.length, 2)
  assert.equal(buyers.get('buyer:42').country, 'ES')
})

test('property timeline keeps each event across all buyers and counts each buyer once per chart', () => {
  const propertyKey = 'properties_houses:12'
  const inbound = [
    { id: 1, caseKey: 'a', kind: 'bid', channel: 'auction', buyerId: 42, buyerCountry: 'ES', dealId: 7, createdAt: '2026-12-04T12:00:00' },
    { id: 2, caseKey: 'a', kind: 'bid', channel: 'auction', buyerId: 42, buyerCountry: 'ES', dealId: 7, createdAt: '2026-12-04T13:00:00' },
    { id: 3, caseKey: 'b', kind: 'reservation', channel: 'buy_now', buyerId: 43, buyerCountry: 'DE', createdAt: '2026-12-05T14:00:00' },
    { id: 4, caseKey: 'c', kind: 'booking', channel: 'test_drive', buyerId: 44, createdAt: '2026-12-04T14:00:00' },
  ].map((event) => ({ ...event, propertyKey, title: 'Villa', stage: 'working' }))
  const deals = [
    { id: 7, property_key: propertyKey, stage: 'working', created_at: '2026-12-06T12:00:00' },
    { id: 8, title: 'Offline', stage: 'new', created_at: '2026-12-03T12:00:00' },
  ]
  const activities = [{ id: 1, deal_id: 7, kind: 'call', due_at: '2026-12-05T18:00:00' }]
  const { listings } = buildCrmDealView({ deals, inbound })
  const groups = buildCrmPropertyTimeline(listings, new Map([[propertyKey, { title: 'Villa with garden' }]]), activities)
  const [villa, other] = groups
  assert.equal(villa.title, 'Villa with garden')
  assert.equal(other.events[0].kind, 'manual')
  assert.deepEqual(villa.events.map((event) => event.kind), ['call', 'reservation', 'booking', 'bid', 'bid'])
  assert.deepEqual(countCrmTimelineCountries(villa.events, (country) => country), [['DE', 1], ['ES', 1]])

  const [day] = filterCrmPropertyTimeline(groups, (event) => event.day === '2026-12-04')
  assert.deepEqual(day.events.map((event) => event.kind), ['booking', 'bid', 'bid'])
  assert.equal(villa.events.length, 5)
})

test('property timeline references return only a buyer identifier and country', () => {
  const event = { buyerId: 42, buyerCountry: 'ES', buyerName: 'Private name' }
  const contact = { id: 5, buyer_id: 43, name: 'Private name', email: 'hidden@example.test', phone: '+30000000000' }
  assert.deepEqual(crmTimelineBuyerReference(event, contact), { id: 42, country: 'ES' })
  assert.deepEqual(crmTimelineBuyerReference(null, contact), { id: 43, country: undefined })
  assert.deepEqual(crmTimelineBuyerReference(null, { id: 5 }), { id: 5, country: undefined })
  assert.deepEqual(crmTimelineBuyerReference({}, null), { id: undefined, country: undefined })
})
