import { localDate } from './sellerStudio.js'

// Use local calendar days, including the 23/25-hour days at DST transitions.
function dayNumber(date) {
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86400000
}

export function sellerPaymentDays(rows, now, offset = 0) {
  const today = localDate(now)
  const weeks = new Set([0])
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(today)
    date.setHours(0, 0, 0, 0)
    date.setDate(today.getDate() - offset * 7 - 6 + index)
    return { date, sales: 0, stays: 0, total: 0 }
  })
  const end = dayNumber(today)
  for (const row of rows) {
    const age = end - dayNumber(localDate(row.date))
    if (!Number.isFinite(age) || age < 0) continue
    const week = Math.floor(age / 7)
    weeks.add(week)
    if (week !== offset) continue
    const day = days[6 - (age % 7)]
    if (row.channel === 'test_drive') day.stays += row.cents
    else day.sales += row.cents
    day.total += row.cents
  }
  const available = [...weeks].sort((a, b) => a - b)
  return {
    days,
    total: days.reduce((sum, day) => sum + day.total, 0),
    previous: available.find((week) => week > offset),
    next: available.filter((week) => week < offset).at(-1),
  }
}

// Group by the seller's local calendar, keeping undated receipts in the total.
export function sellerPaymentMonths(items) {
  const months = new Map()
  for (const item of items) {
    const date = localDate(item.date)
    const valid = Number.isFinite(+date)
    const key = valid ? date.getFullYear() * 12 + date.getMonth() : -Infinity
    if (!months.has(key)) months.set(key, { key, date: valid ? date : null, cents: 0, rows: [] })
    const month = months.get(key)
    month.cents += item.cents
    month.rows.push({ title: item.title, date: valid ? date : null, cents: item.cents })
  }
  for (const month of months.values()) month.rows.sort((a, b) => b.date - a.date)
  return [...months.values()].sort((a, b) => b.key - a.key)
}
