import test from 'node:test'
import assert from 'node:assert/strict'
import { driveCharges, driveDuration, sellerDriveMonth, upcomingSellerDrives } from './sellerDriveCalendar.js'

const booking = (date, endDate, status = 'approved') => ({ date, endDate, status })

test('stays include the last day and show the arrival only once across weeks and years', () => {
  const stay = booking('2026-12-27', '2027-01-03')
  const december = sellerDriveMonth([stay], new Date(2026, 11, 31))
  assert.equal(december.offset, 1)
  assert.deepEqual(december.days[26].arrivals, [stay])
  assert.equal(december.days[26].joinsRight, false)
  assert.equal(december.days[27].joinsLeft, false)
  assert.equal(december.days[27].joinsRight, true)
  assert.equal(december.days[30].joinsRight, false)
  const january = sellerDriveMonth([stay], new Date(2027, 0, 1))
  assert.equal(january.offset, 4)
  assert.deepEqual(january.days.flatMap((d) => d.arrivals), [])
  assert.equal(january.days[0].joinsLeft, false)
  assert.deepEqual(january.days[2].stays, [stay])
  assert.deepEqual(january.days[3].stays, [])
})

test('coincident arrivals share one day, adjacent stays stay distinct, inactive requests do not fill days', () => {
  const from = '2024-02-28'
  const to = '2024-02-29'
  const first = booking(from, from, 'completed')
  const second = booking(to, to, 'paid')
  const third = booking(to, to, 'pending')
  const inactive = ['declined', 'cancelled', 'expired', 'rejected'].map((status) => booking(from, to, status))
  const list = [...inactive, second, first, third, booking(to, from)]
  const { days, rows } = sellerDriveMonth(list, new Date(2024, 1, 1))
  assert.equal(days.length, 29)
  assert.equal(days[27].joinsRight, false)
  assert.equal(days[28].joinsLeft, false)
  assert.deepEqual(days[28].arrivals, [second, third])
  assert.deepEqual(rows, [first, second, third])
  assert.deepEqual(upcomingSellerDrives(list, from), [second, third])
})

test('upcoming bookings include ongoing stays and exclude completed and past stays', () => {
  const stay = booking('2026-03-28', '2026-03-30', 'confirmed')
  const past = booking('2026-03-25', '2026-03-26')
  const next = booking('2026-04-04', '2026-04-05')
  assert.deepEqual(upcomingSellerDrives([next, past, stay], '2026-03-30'), [stay, next])
  const { days } = sellerDriveMonth([stay], new Date(2026, 2, 1))
  assert.deepEqual(days.filter((d) => d.stays.length).map((d) => d.key),
    ['2026-03-28', '2026-03-29', '2026-03-30'])
})

test('drawer counts both booked dates across DST, year boundaries and single-day bookings', () => {
  assert.equal(driveDuration('2026-03-28', '2026-03-30'), 3)
  assert.equal(driveDuration('2026-12-29', '2027-01-03'), 6)
  assert.equal(driveDuration('2024-02-29', '2024-02-29'), 1)
  assert.equal(driveDuration('2026-12-04', '2026-12-01'), null)
})

test('drawer separates stay from deposit and never treats an unknown charge as a free stay', () => {
  const payment = { paid_amount_cents: 90000, insurance_deposit_amount: 500, paid_currency: 'eur' }
  assert.equal(driveCharges({ amount: 375, currency: 'EUR' }, payment).amount, 375)
  assert.deepEqual(driveCharges(null, payment), {
    amount: 400, currency: 'EUR', deposit: 500, depositCurrency: 'EUR',
  })
  assert.equal(driveCharges(null, { ...payment, paid_currency: 'jpy' }).amount, 89500)
  assert.equal(driveCharges(null, { ...payment, insurance_deposit_amount: null }).amount, undefined)
  assert.equal(driveCharges(null, null).amount, undefined)
})
