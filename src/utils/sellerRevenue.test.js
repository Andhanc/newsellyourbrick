import test from 'node:test'
import assert from 'node:assert/strict'
import ExcelJS from 'exceljs'
import { revenueWorkbook, sellerRevenue } from './sellerRevenue.js'

const sale = {
  caseKey: 'buyer:2:properties_houses:8', propertyKey: 'properties_houses:8',
  title: 'Villa', stage: 'won', status: 'completed', amount: 300000, currency: 'EUR',
  channel: 'buy_now', kind: 'reservation', createdAt: '2026-01-03',
}
const winner = { ...sale, kind: 'winner', channel: 'auction', amount: 310000 }
const share = { ...sale, kind: 'share', channel: 'shares', amount: 0.1, key: 'share:1' }
const stay = {
  ...sale, kind: 'booking', channel: 'test_drive', stage: 'viewing', status: 'paid',
  stay: { amount: 42, paidAt: '2026-11-07', currency: 'eur' },
}

test('revenue counts a completed sale once and keeps repeated share purchases and stays', () => {
  for (const pair of [[sale, winner], [winner, sale]]) {
    const [report] = sellerRevenue([
      ...pair, { ...sale, kind: 'sale' }, share, { ...share, key: 'share:2', amount: 0.2 }, stay,
      { ...sale, caseKey: 'other', channel: 'debt', amount: 14000 },
    ])
    assert.equal(report.total, 324042.3)
    assert.deepEqual(report.groups.map(g => g.amount), [310000, 0, 0.3, 14000, 42])
    assert.equal(report.rows.length, 5)
    assert.equal(report.rows[0].date, '2026-11-07')
    assert.ok(Math.abs(report.groups.reduce((n,g) => n + g.fraction, 0) - 1) < 1e-10)
  }
})

test('bids, reserved deals, cancelled or unpaid stays and invalid amounts do not affect revenue', () => {
  const [report] = sellerRevenue([
    { ...sale, kind: 'bid' }, { ...sale, stage: 'reserved', status: 'reserve_paid' },
    { ...winner, status: 'deposit_paid' }, { ...stay, stage: 'lost' }, { ...stay, stay: null },
    { ...share, amount: -1 }, { ...sale, amount: 'invalid' }, { ...sale, currency: null },
  ])
  assert.equal(report.total, 0)
  assert.equal(report.rows.length, 0)
  assert.ok(report.groups.every(g => g.fraction === 0))
})

test('property keys include the table and currency totals stay separate', () => {
  const other = { ...sale, caseKey: 'other', propertyKey: 'properties_apartments:8', currency: 'USD' }
  assert.deepEqual(sellerRevenue([sale, other]).map(r => r.currency), ['EUR', 'USD'])
  const [report] = sellerRevenue([sale, other], { key: other.propertyKey })
  assert.equal(report.currency, 'USD')
  assert.equal(report.total, 300000)
  assert.equal(sellerRevenue([], { currency: 'GBP' })[0].currency, 'GBP')
})

test('downloaded workbook contains scoped numeric totals and transaction detail without buyer data', async () => {
  const [report] = sellerRevenue([{ ...winner, buyerId: 883322, buyerCountry: 'France' }, stay])
  const file = await revenueWorkbook(report, 'Villa', key => key.split('.').pop(), 'en')
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(file)
  const [summary, detail] = workbook.worksheets
  assert.match(summary.getCell('A1').value, /Villa/)
  assert.equal(summary.getCell('D8').value, 310042)
  assert.equal(summary.getCell('E8').value, 'EUR')
  assert.equal(detail.getCell('C3').value, 'test_drive')
  assert.equal(detail.getCell('D3').value, 42)
  assert.equal(detail.getCell('D4').value, 310000)
  assert.doesNotMatch(JSON.stringify(detail.getSheetValues()), /France|883322/)
})
