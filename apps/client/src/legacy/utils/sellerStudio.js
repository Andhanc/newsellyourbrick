import { resolveCountryIso } from './localizeCountryName.js'

const day = 86400000
export function localDate(value) {
  return new Date(/^\d{4}-\d\d-\d\d$/.test(value) ? value + 'T00:00:00' : (value ?? NaN))
}
export function localInput(value) {
  const d = localDate(value)
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
export function sellerCalendarRows(activities, deadlines) {
  const tasks = activities
    .filter((task) => task.kind !== 'note')
    .map((task) => ({ task, at: +localDate(task.due_at) }))
  const completed = (row) => Boolean(row.task?.completed_at)
  return [...tasks, ...deadlines].sort(
    (a, b) => Number(completed(a)) - Number(completed(b)) || a.at - b.at,
  )
}
export function sellerListingChannel(property) {
  const type = String(property.sale_type || '')
  if (property.debt || type.startsWith('debt')) return 'debt'
  if (type.includes('share')) return 'shares'
  return Number(property.is_auction) || type.startsWith('auction') ? 'auction' : 'buy_now'
}

export function filterSellerListings(listings, strategy, search) {
  const query = search.trim().toLowerCase()
  return listings.filter((p) =>
    (strategy === 'all' || sellerListingChannel(p) === strategy) &&
    (!query || [p.title, p.location].join(' ').toLowerCase().includes(query)),
  )
}

export function sellerCardListings(properties, inbound, limit) {
  const bidByListing = new Map()
  for (const event of inbound) {
    if (event.kind === 'bid' && event.status === 'leading_bid') {
      bidByListing.set(event.propertyKey, event.amount)
    }
  }
  return properties.slice(0, limit).map((listing) => {
    const active = listing.moderation_status === 'approved' && Number(listing.is_auction) === 1
    return {
      ...listing,
      source_table: listing.key.split(':')[0],
      isAuction: active,
      auction_end_date: active ? listing.auction_end_date : null,
      test_timer_end_date: active ? listing.test_timer_end_date : null,
      currentBid: bidByListing.get(listing.key),
      is_sold: Boolean(listing.buy_now_completed_at),
      is_reserved: Boolean(listing.reserved_until),
    }
  })
}

export function sellerDeadlines({ properties, inbound, billing }, now = Date.now()) {
  const byKey = new Map(properties.map((p) => [p.key, p]))
  const rows = []
  const latest = new Map()
  const closed = new Set()
  for (const event of inbound) {
    const p = byKey.get(event.propertyKey)
    if (!p) continue
    // A cancelled booking or lost bid still counts as buyer activity.
    latest.set(p.key, Math.max(latest.get(p.key) || 0, +localDate(event.createdAt) || 0))
    if (event.stage === 'lost') continue
    if (event.kind !== 'share' && ['won', 'reserved'].includes(event.stage)) closed.add(p.key)
    if (event.kind === 'booking' && ['pending', 'approved', 'paid', 'confirmed'].includes(event.status)) {
      const until = localDate(event.endDate)
      until.setHours(23, 59, 59, 999)
      const start = +localDate(event.date)
      if (+until >= now && Number.isFinite(start)) rows.push({ p, type: 'drive', at: start, event })
    }
    if (
      event.kind === 'winner' &&
      event.stage === 'working' &&
      event.dueAt &&
      Number.isFinite(+localDate(event.dueAt))
    ) {
      rows.push({ p, type: 'deposit', at: +localDate(event.dueAt), event })
      closed.add(p.key)
    }
  }
  for (const p of properties) {
    if (
      p.buy_now_completed_at ||
      closed.has(p.key) ||
      p.moderation_status !== 'approved' ||
      +localDate(p.reserved_until) > now
    )
      continue
    const pre = +localDate(p.auction_end_date)
    const end = +localDate(p.test_timer_end_date)
    if (Number(p.is_auction)) {
      if (pre > now && !(p.test_timer_duration > 0 && end)) rows.push({ p, type: 'start', at: pre })
      else if (end > now) rows.push({ p, type: 'end', at: end })
    } else {
      const at = Math.max(latest.get(p.key) || 0, +localDate(p.created_at)) + 45 * day
      if (at <= now) rows.push({ p, type: 'review', at })
    }
  }
  const sub = billing
  if (sub && ['active', 'trialing'].includes(sub.status) && +localDate(sub.end) > now) {
    rows.push({
      p: { key: 'billing', title: sub.plan, image: '/images/seller-studio/pro.webp' },
      at: +localDate(sub.end),
      type: sub.cancel ? 'expires' : 'renew',
    })
  }
  return rows.sort((a, b) => a.at - b.at)
}

export function sellerStats(inbound, days, now = Date.now()) {
  const start = new Date(now)
  start.setHours(0, 0, 0, 0)
  start.setDate(start.getDate() - days + 1)
  // The graph uses whole local dates. Some historical timestamps carry no zone.
  const end = new Date(now)
  end.setHours(23, 59, 59, 999)
  const bins = Array(Math.min(days, 12)).fill(0)
  const buyers = new Map()
  const channels = new Map()
  let total = 0
  for (const e of inbound) {
    const time = +localDate(e.createdAt)
    if (!(time >= +start && time <= +end)) continue
    const calendarDay = new Date(time)
    calendarDay.setHours(0, 0, 0, 0)
    const offset = Math.round((calendarDay - start) / day)
    const index = Math.min(bins.length - 1, Math.floor((offset / days) * bins.length))
    bins[index]++
    total++
    channels.set(e.channel, (channels.get(e.channel) || 0) + 1)
    if (e.buyerId) {
      if (!buyers.has(e.buyerId)) buyers.set(e.buyerId, { id: e.buyerId, region: e.buyerCountry, events: [] })
      const buyer = buyers.get(e.buyerId)
      buyer.region ||= e.buyerCountry
      buyer.events.push(e)
    }
  }
  return {
    start,
    bins,
    total,
    channels: Array.from(channels).sort((a, b) => b[1] - a[1]),
    buyers: Array.from(buyers.values()).sort((a, b) => b.events.length - a.events.length),
  }
}

export function sellerBuyerRows(buyers, channel) {
  const rows = []
  const regions = new Map()
  for (const buyer of buyers) {
    const events = channel ? buyer.events.filter((e) => e.channel === channel) : buyer.events
    if (!events.length) continue
    const iso = resolveCountryIso(buyer.region)
    regions.set(iso, (regions.get(iso) || 0) + 1)
    rows.push({ ...buyer, iso, events })
  }
  return {
    rows: rows.sort((a, b) => b.events.length - a.events.length),
    regions: [...regions].sort((a, b) => b[1] - a[1]),
  }
}

// Chat belongs to a booking, even when it predates the selected chart period.
export function sellerBuyerBookings(inbound, buyerId) {
  return inbound
    .filter((e) => e.buyerId === buyerId && e.kind === 'booking' && Number.isInteger(e.id) && e.id > 0)
    .sort((a, b) => +localDate(b.createdAt) - +localDate(a.createdAt))
}
