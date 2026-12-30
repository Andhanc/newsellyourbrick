import test from 'node:test'
import assert from 'node:assert/strict'
import { sellerAccess, sellerSafeNotification, sellerBooking } from './sellerPrivacy.js'

test('seller booking and historical notification never expose contact fields, survey credentials or cancellation text', () => {
  const personal = {
    email: 'private',
    buyer_name: 'private',
    buyer_display: 'private',
    phone: 'private',
    survey_token: 'private',
    cancellation_reason: 'private',
    cancelled_by: 'buyer',
  }
  const row = sellerBooking({ ...personal, id: 15, user_id: 48 }, 'DE')
  assert.equal(row.buyer_display, '#48 · DE')
  assert.doesNotMatch(JSON.stringify(row), /private/)
  for (const type of ['test_drive_request', 'test_drive_buyer_cancelled']) {
    const result = sellerSafeNotification({
      type,
      message: 'private',
      data: JSON.stringify({ ...personal, buyer_id: 48, booking_id: 15 }),
    })
    assert.equal(JSON.parse(result.data).booking_id, 15)
    assert.doesNotMatch(JSON.stringify(result), /private/)
  }
})
test('booking and sales middleware requires the matching account and role', async () => {
  const check = (role, id = 1, side = 'seller', blocked = 0) =>
    sellerAccess(
      async () => role && { user: { role, id, is_blocked: blocked } },
      () => 1,
      side,
    )({}, { set() {}, sendStatus: (n) => n }, () => 200)
  assert.equal(await check(null), 401)
  assert.equal(await check('seller', 2), 403)
  assert.equal(await check('buyer'), 403)
  assert.equal(await check('seller', 1, 'seller', 1), 403)
  assert.equal(await check('seller'), 200)
  assert.equal(await check('owner'), 200)
  assert.equal(await check('client', 1, 'buyer'), 200)
  assert.equal(await check('seller', 1, 'buyer'), 403)
})
