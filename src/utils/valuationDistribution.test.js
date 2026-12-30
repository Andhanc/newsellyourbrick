import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { valuationDistribution } from './valuationDistribution.js'

const prices = (...amounts) => amounts.map((adjustedPrice) => ({ adjustedPrice }))

test('Gaussian fit centers on normalized offers and preserves their original card order', () => {
  const values = prices(110, 100, 90, 100)
  const { curve, mean, sigma, offers } = valuationDistribution(values)
  assert.equal(mean, 100)
  assert.equal(sigma, Math.sqrt(50))
  assert.equal(curve[60].y, 1)
  assert.equal(curve[60].x, mean)
  assert.deepEqual(offers.map(({ x }) => x), values.map(({ adjustedPrice }) => adjustedPrice))
  assert.equal(offers[0].y, offers[2].y)
  assert.ok(Math.abs(offers[0].y - Math.exp(-1)) < 1e-10)
  assert.ok(curve[0].x < 90 && curve.at(-1).x > 110)
})

test('no invented spread for insufficient, invalid, or identical prices', () => {
  for (const items of [[], prices(100, 150), prices(1, 2, NaN), prices(123, 123, 123)]) {
    assert.equal(valuationDistribution(items), null)
  }
})

test('seller valuation UI and chart are identical in web and legacy', async () => {
  for (const path of ['pages/OwnerValuationPage.jsx', 'pages/OwnerValuationPage.css', 'components/SellerPriceDistribution.jsx',
    'components/SellerValuationResults.jsx', 'utils/valuationDistribution.js']) {
    const read = (dir) => readFile(new URL('../../' + dir + '/' + path, import.meta.url), 'utf8')
    assert.equal(await read('src'), await read('apps/client/src/legacy'), path)
  }
})
