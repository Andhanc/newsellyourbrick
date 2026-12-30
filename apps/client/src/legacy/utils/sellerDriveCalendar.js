import { localDay } from './ownerCrmCalendar.js'

const visibleStatuses = new Set(['pending', 'paid', 'approved', 'confirmed', 'completed'])

// The CRM supplies calendar dates (YYYY-MM-DD), including the last day of the stay.
export function sellerDriveMonth(bookings, month) {
  const year = month.getFullYear()
  const index = month.getMonth()
  const first = new Date(year, index, 1, 12)
  const last = new Date(year, index + 1, 0, 12)
  const from = localDay(first)
  const through = localDay(last)
  const rows = bookings.filter((b) =>
    visibleStatuses.has(b.status) && b.date <= through && b.endDate >= from && b.date <= b.endDate,
  ).sort((a, b) => a.date.localeCompare(b.date))
  const days = Array.from({ length: last.getDate() }, (_, i) => {
    const date = new Date(year, index, i + 1, 12)
    const key = localDay(date)
    const stays = rows.filter((b) => b.date <= key && b.endDate >= key)
    return {
      date, key, stays,
      arrivals: stays.filter((b) => b.date === key),
      // Round the ends of each week, but never repeat a check-in photo on the next row.
      joinsLeft: i > 0 && date.getDay() !== 1 && stays.some((b) => b.date < key),
      joinsRight: i + 1 < last.getDate() && date.getDay() !== 0 && stays.some((b) => b.endDate > key),
    }
  })
  return { days, rows, offset: (first.getDay() + 6) % 7 }
}

export function upcomingSellerDrives(bookings, today) {
  return bookings.filter((b) =>
    visibleStatuses.has(b.status) && b.status !== 'completed' && b.endDate >= today && b.date <= b.endDate,
  ).sort((a, b) => a.date.localeCompare(b.date))
}

export function driveDuration(start, end) {
  const days = (Date.parse(end) - Date.parse(start)) / 86400000 + 1
  return Number.isInteger(days) && days > 0 ? days : null
}

// The checkout total may include a refundable deposit. Prefer the recorded stay amount.
export function driveCharges(stay, payment) {
  const currency = payment?.paid_currency?.toUpperCase()
  const deposit = payment?.insurance_deposit_amount
  const cents = payment?.paid_amount_cents
  let amount = stay?.amount
  if (amount == null && currency && cents != null && deposit != null) {
    // Match the zero-decimal currencies in server/stripeBilling.js.
    const zeroDecimal = /^(BIF|CLP|DJF|GNF|JPY|KMF|KRW|MGA|PYG|RWF|UGX|VND|VUV|XAF|XOF|XPF)$/
    const scale = zeroDecimal.test(currency) ? 1 : 100
    const subtotal = (cents - Math.round(deposit * scale)) / scale
    if (subtotal > 0) amount = subtotal
  }
  return { amount, currency: stay?.currency || currency, deposit, depositCurrency: currency }
}
