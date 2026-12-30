import assert from 'node:assert/strict'
import test from 'node:test'
import { sellerPaymentDays, sellerPaymentMonths } from './sellerPaymentDays.js'
import { sellerRevenue } from './sellerRevenue.js'

const now = new Date(2026, 2, 31, 12)
const row = (date, cents, channel = 'shares') => ({ date, cents, channel })

test('payment chart uses the last seven local calendar dates across the spring clock change', () => {
  const tz = process.env.TZ
  try {
    process.env.TZ = 'Europe/Madrid'
    const chart = sellerPaymentDays([
      row('2026-03-24T23:59:59', 120),
      row('2026-03-25', 50),
      row('2026-03-28T23:30:00Z', 312),
      row('2026-03-29T22:30:00Z', 70, 'test_drive'),
      row('2026-03-30', 123),
      row('2026-03-31', 12),
      row('2026-04-01', 18000),
      row(null, 800),
    ], new Date(2026, 2, 31, 12))
    assert.deepEqual(chart.days.map(d => d.date.getDate()), [25, 26, 27, 28, 29, 30, 31])
    assert.deepEqual(chart.days.map(d => d.total), [50, 0, 0, 0, 312, 193, 12])
    assert.equal(chart.days[5].sales, 123)
    assert.equal(chart.days[5].stays, 70)
    assert.equal(chart.total, 567)
  } finally {
    if (tz === undefined) delete process.env.TZ
    else process.env.TZ = tz
  }
})

test('chart skips empty historical weeks and allows returning to the current zero week', () => {
  const rows = [row('2026-03-17', 2000), row('2026-02-24', 1000)]
  const current = sellerPaymentDays(rows, now)
  assert.equal(current.total, 0)
  assert.equal(current.previous, 2)
  assert.equal(current.next, undefined)
  const older = sellerPaymentDays(rows, now, current.previous)
  assert.equal(older.previous, 5)
  assert.equal(older.next, 0)
  assert.equal(older.total, 2000)
  assert.equal(sellerPaymentDays([], now).previous, undefined)
})

test('property and currency filters give the same total as the revenue report for a single week', () => {
  const property = { key: 'properties_houses:3' }
  const sale = {
    key: 'winner:8', caseKey: 'buyer:2:properties_houses:3', propertyKey: property.key, amount: 125.35,
    kind: 'winner', channel: 'auction', stage: 'won', status: 'completed', currency: 'EUR', createdAt: '2026-03-30',
  }
  const reports = sellerRevenue([
    sale, { ...sale, key: 'reservation:1', kind: 'reservation' },
    { ...sale, key: 'share:1', kind: 'share', channel: 'shares', currency: 'USD' },
    { ...sale, key: 'share:2', kind: 'share', propertyKey: 'properties_apartments:3' },
    { ...sale, key: 'share:3', kind: 'share', stage: 'reserved' },
    { ...sale, key: 'booking:1', kind: 'booking', channel: 'test_drive', stage: 'viewing',
      stay: { paidAt: '2026-03-30', amount: 74.65, currency: 'EUR' } },
  ], property)
  const eur = reports.find(r => r.currency === 'EUR')
  assert.equal(eur.total, 200)
  const chart = sellerPaymentDays(eur.rows, now)
  assert.equal(chart.total, 20000)
  assert.equal(chart.days[5].stays, 7465)
  assert.equal(chart.days[5].sales, 12535)
})

test('income history keeps local months and years separate, newest first, including unclassified dates', () => {
  const months = sellerPaymentMonths([
    row('2025-01-21', 100), row('2026-01-01', 10), row(null, 220),
    row('2026-01-31T23:59:59', 55), row('2026-02-01T00:00:00', 337), row('invalid', 34),
  ])
  assert.deepEqual(months.map(m => m.cents), [337, 65, 100, 254])
  assert.deepEqual(months[1].rows.map(r => r.date.getDate()), [31, 1])
  assert.equal(months.at(-1).date, null)
  assert.deepEqual(sellerPaymentMonths([]), [])
})
