import { test } from 'node:test'
import assert from 'node:assert/strict'
import { priceReviewDraft } from './sellerPriceReview.js'

test('fixed-price review enters EDIT moderation and leaves a live listing unchanged', () => {
  const row = {
    id: 21,
    user_id: 2,
    title: 'Casa Luna',
    property_type: 'villa',
    price: 320000,
    sale_type: 'buy_now',
    moderation_status: 'approved',
    photos: '[]',
    minimum_sale_price: 320000,
    private_club_only: 1,
  }
  const make = (delta = {}) => priceReviewDraft({ ...row, ...delta }, 'properties_houses', 320000, 310000)
  const result = make()
  assert.equal(result.price, 310000)
  assert.equal(result.minimum_sale_price, 310000)
  assert.equal(result.moderation_status, 'pending')
  assert.equal(result.rejection_reason, 'EDIT:21')
  assert.equal(result.private_club_only, 1)
  assert.equal(row.price, 320000)
  assert.equal(result.id, undefined)
  for (const change of [
    { is_auction: 1 },
    { is_shared_ownership: 1 },
    { is_debt: 1 },
    { sale_type: 'development' },
    { price: 330000 },
    { buy_now_completed_at: '2026-10-12' },
    { purchase_request_id: 55 },
    { moderation_status: 'pending' },
    { property_type: 'apartment' },
  ]) {
    assert.equal(make(change), null)
  }
})
