const listingTables = ['properties_apartments', 'properties_houses', 'properties']
export const crmPlatformKinds = ['booking', 'reservation', 'bid', 'winner', 'share', 'sale']

const identity = { country: true }
const listingSelect = {
  id: true, title: true, location: true, price: true, currency: true, photos: true, property_type: true,
  auction_starting_price: true,
  created_at: true, area: true, description: true, is_auction: true, test_timer_end_date: true, auction_end_date: true, moderation_status: true,
}
const saleSelect = {
  is_shared_ownership:true, test_timer_duration: true, sale_type: true, is_debt: true, has_debt: true, purchase_request_id: true, reserved_until: true,
  buy_now_completed_at: true, buy_now_winner_user_id: true,
}
const reservationSelect = {
  id: true, buyer_id: true, status: true,
  property_id: true, property_table: true, property_type: true, property_title: true,
  property_price: true, property_currency: true, request_date: true, updated_at: true,
}
const bookingSelect = {
  id: true, user_id: true, property_id: true, property_table: true, status: true,
  start_date: true, end_date: true, created_at: true,
  users: { select: identity },
}
const bidSelect = {
  id: true, user_id: true, property_id: true, property_table: true, bid_amount: true,
  created_at: true, users: { select: identity },
}
const winnerSelect = {
  id: true, user_id: true, property_id: true, property_table: true, winning_bid_amount: true, currency: true,
  won_at: true, updated_at: true, status: true, deposit_paid: true, deposit_due_date: true, deposit_amount: true, users: { select: identity },
}
const shareSelect = {
  id: true, buyer_id: true, property_id: true, property_type: true, total_price: true, currency: true,
  shares_count: true, purchase_date: true, users: { select: identity },
}
const failed = new Set(['cancelled', 'rejected', 'declined', 'expired', 'forfeited'])

function canonicalTable(table) {
  if (table === 'apartments') return 'properties_apartments'
  if (table === 'houses') return 'properties_houses'
  return table
}

function tableForType(type) {
  if (type === 'house' || type === 'villa') return 'properties_houses'
  if (type === 'apartment' || type === 'commercial') return 'properties_apartments'
  return null
}

function positiveId(value) {
  const number = Number(value)
  return Number.isInteger(number) && number > 0 ? number : null
}

function paymentDetails(row) {
  try {
    return JSON.parse(row.billing_reason)
  } catch {
    return null
  }
}

export function crmIntakeKey(event) {
  if (!event.buyerId || !event.propertyKey) return `${event.kind}:${event.id}`
  const group = `buyer:${event.buyerId}:${event.propertyKey}`
  return event.kind === 'share' ? `${group}:shares` : group
}

export function crmEventKey(event) {
  return event.kind === 'sale' ? `sale:${event.propertyKey}` : `${event.kind}:${event.id}`
}

export async function readCrmListings(prisma, sellerId) {
  const all = await Promise.all(listingTables.map(async (table) => {
    const select = {
      ...listingSelect,
      ...(table === 'properties' ? { rejection_reason: true } : saleSelect),
      ...(table !== 'properties_houses' && { rooms: true, floor: true, total_floors: true }),
      ...(table !== 'properties_apartments' && { bedrooms: true, land_area: true }),
      ...(table === 'properties_houses' && { floors: true }),
    }
    const rows = await prisma[table].findMany({ where: { user_id: sellerId }, select })
    return rows.map((row) => ({
      ...row, table, key: `${table}:${row.id}`,
      sale_type:row.is_shared_ownership?'shares':row.sale_type,
      debt: row.sale_type === 'debt' || row.is_debt === 1 || row.has_debt === 1,
    }))
  }))
  const records = all.flat()
  const pending = new Set(records.filter(r=>r.table==='properties' && r.moderation_status==='pending' && /^EDIT:\d+$/.test(r.rejection_reason)).map(r=>r.property_type+':'+r.rejection_reason.slice(5)))
  return records.filter(r=>r.table!=='properties'||! /^(EDIT|DELETE):\d+$/.test(r.rejection_reason))
    .map(r=>({...r,editPending:pending.has(r.property_type+':'+r.id)})).sort((a, b) => b.id - a.id)
}

function keyedScope(listings, includeUntyped = false) {
  return listingTables.flatMap((table) => {
    const ids = listings.filter((listing) => listing.table === table).map((listing) => listing.id)
    if (!ids.length) return []
    const alias = table.replace('properties_', '')
    const scopes = [{ property_id: { in: ids }, property_table: { in: [...new Set([table, alias])] } }]
    if (includeUntyped && table === 'properties_apartments') {
      scopes.push({ property_id: { in: ids }, property_table: null })
    }
    return scopes
  })
}

function shareScope(listings) {
  const idsByType = new Map()
  for (const listing of listings) {
    if (listing.table !== tableForType(listing.property_type)) continue
    const types = listing.property_type === 'commercial' ? ['commercial', 'apartment'] : [listing.property_type]
    for (const type of types) {
      const ids = idsByType.get(type) ?? []
      ids.push(listing.id)
      idsByType.set(type, ids)
    }
  }
  return Array.from(idsByType, ([type, ids]) => ({ property_type: type, property_id: { in: ids } }))
}

function reservationListing(row, listings, byKey) {
  if (row.property_table) return byKey.get(`${canonicalTable(row.property_table)}:${row.property_id}`)
  const typed = tableForType(row.property_type)
  const matching = typed && byKey.get(`${typed}:${row.property_id}`)
  if (matching) return matching
  const candidates = listings.filter((item) => item.id === row.property_id && (!row.property_type || item.property_type === row.property_type))
  return candidates.length === 1 ? candidates[0] : null
}

function saleChannel(listing, fallback) {
  return listing?.debt ? 'debt' : fallback
}

function auctionBid(row, byKey, leaderIds, closedKeys) {
  const listing = byKey.get(`${canonicalTable(row.property_table) ?? 'properties_apartments'}:${row.property_id}`)
  if (!listing) return null
  const activeUntil = Date.parse(listing.test_timer_end_date || listing.auction_end_date)
  const active = listing.moderation_status === 'approved' && Number(listing.is_auction) === 1
    && activeUntil > Date.now() && !closedKeys.has(listing.key)
  return {
    id: row.id, kind: 'bid', status: active && leaderIds.get(listing.key) === row.id ? 'leading_bid' : 'bid_placed',
    stage: 'working', channel: saleChannel(listing, 'auction'), propertyKey: listing.key, title: listing.title,
    amount: row.bid_amount, currency: listing.currency, createdAt: row.created_at,
    buyerId: row.user_id, buyerCountry: row.users?.country,
  }
}

// A checkout may also contain a refundable insurance deposit. Only expose the stay.
export async function attachPaidStays(prisma, sellerId, inbound) {
  const bookings = new Map(inbound
    .filter(e => e.kind === 'booking' && ['paid', 'confirmed', 'approved', 'completed'].includes(e.status))
    .map(e => [e.id, e]))
  if (!bookings.size) return
  const userIds = [...new Set([...bookings.values()].map(e => e.buyerId).filter(Boolean))]
  const payments = await prisma.stripe_payments.findMany({
    where: { user_id: { in: userIds }, plan_key: 'test_drive_booking', status: 'paid' },
    select: { billing_reason: true, user_id: true, paid_at: true },
    orderBy: [{ paid_at: 'desc' }, { id: 'desc' }],
  })
  for (const payment of payments) {
    const detail = paymentDetails(payment)
    if (detail?.type !== 'test_drive_booking' || positiveId(detail.owner_user_id) !== sellerId) continue
    const booking = bookings.get(positiveId(detail.booking_id))
    if (!booking || booking.stay || booking.buyerId !== payment.user_id ||
        booking.propertyKey !== `${canonicalTable(detail.property_table)}:${detail.property_id}`) continue
    const amount = Number(detail.stay_major)
    const currency = String(detail.currency).toUpperCase()
    if (Number.isFinite(amount) && amount > 0 && /^[A-Z]{3}$/.test(currency)) {
      booking.stay = { amount, currency, paidAt: payment.paid_at }
    }
  }
}

export async function readCrmPlatformEvents(prisma, sellerId, listings) {
  const byKey = new Map(listings.map((listing) => [listing.key, listing]))
  const owned = keyedScope(listings)
  const bidOwned = keyedScope(listings, true)
  const ownedShares = shareScope(listings)
  const [bookings, reservations, bids, winners, shares] = await Promise.all([
    owned.length ? prisma.test_drive_bookings.findMany({ where: { OR: owned }, select: bookingSelect }) : [],
    prisma.purchase_requests.findMany({ where: { seller_id: String(sellerId) }, select: reservationSelect }),
    bidOwned.length ? prisma.bids.findMany({
      where: { OR: bidOwned }, select: bidSelect,
      orderBy: [{ bid_amount: 'desc' }, { created_at: 'desc' }, { id: 'desc' }],
    }) : [],
    owned.length ? prisma.auction_winners.findMany({ where: { OR: owned }, select: winnerSelect }) : [],
    ownedShares.length ? prisma.property_shares.findMany({
      where: { OR: ownedShares, status: 'completed' }, select: shareSelect,
    }) : [],
  ])

  const buyerByRequest = new Map(reservations.map((row) => [row.id, positiveId(row.buyer_id)]))
  const reservationBuyers = [...new Set([...buyerByRequest.values()].filter(Boolean))]
  const soldListings = listings.filter((listing) => listing.buy_now_completed_at && listing.buy_now_winner_user_id)
  const buyerIds = [...new Set([...reservationBuyers, ...soldListings.map((listing) => listing.buy_now_winner_user_id)])]
  const [payments, buyers] = await Promise.all([
    reservationBuyers.length ? prisma.stripe_payments.findMany({
      where: { user_id: { in: reservationBuyers }, plan_key: 'property_reservation', status: 'paid' },
      select: { billing_reason: true, user_id: true, paid_at: true },
      orderBy: [{ paid_at: 'desc' }, { id: 'desc' }],
    }) : [],
    buyerIds.length ? prisma.users.findMany({ where: { id: { in: buyerIds } }, select: { id: true, ...identity } }) : [],
  ])
  const buyerProfiles = new Map(buyers.map((buyer) => [buyer.id, buyer]))
  const paymentByRequest = new Map()
  for (const payment of payments) {
    const detail = paymentDetails(payment)
    const requestId = positiveId(detail?.purchase_request_id)
    if (buyerByRequest.get(requestId) === payment.user_id && !paymentByRequest.has(requestId)) {
      paymentByRequest.set(requestId, { buyerId: payment.user_id, variant: detail.purchase_variant, paidAt: payment.paid_at })
    }
  }

  const closedKeys = new Set(winners.map((row) => `${canonicalTable(row.property_table)}:${row.property_id}`))
  const leaderIds = new Map()
  for (const row of bids) {
    const key = `${canonicalTable(row.property_table) ?? 'properties_apartments'}:${row.property_id}`
    if (!leaderIds.has(key)) leaderIds.set(key, row.id)
  }

  const events = []
  for (const row of bookings) {
    const listing = byKey.get(`${canonicalTable(row.property_table)}:${row.property_id}`)
    if (!listing) continue
    const status = row.status
    const stage = failed.has(status) ? 'lost' : ['approved','completed','confirmed'].includes(status) ? 'viewing' : 'new'
    events.push({
      id: row.id, kind: 'booking', status, stage, channel: 'test_drive', propertyKey: listing.key, title: listing.title,
      date: row.start_date.slice(0, 10), endDate: row.end_date.slice(0, 10), createdAt: row.created_at,
      buyerId: row.user_id, buyerCountry: row.users?.country,
    })
  }

  for (const row of reservations) {
    const listing = reservationListing(row, listings, byKey)
    if (!listing) continue
    const buyerId = positiveId(row.buyer_id)
    const payment = paymentByRequest.get(row.id)
    const paid = Boolean(payment && payment.buyerId === buyerId)
    const held = listing?.purchase_request_id === row.id && Date.parse(listing.reserved_until) > Date.now()
    const complete = row.status === 'completed'
    const cancelled = failed.has(row.status)
    const stage = complete ? 'won' : cancelled ? 'lost' : held || paid ? 'reserved' : row.status === 'pending' ? 'new' : 'working'
    const status = complete || cancelled ? row.status : paid ? 'reserve_paid' : held ? 'reserve_held' : row.status
    events.push({
      id: row.id, kind: 'reservation', status, stage, channel: saleChannel(listing, paid && payment.variant === 'auctionWinner' ? 'auction' : 'buy_now'),
      propertyKey: listing?.key || null, title: listing?.title || row.property_title,
      amount: row.property_price, currency: row.property_currency || listing?.currency,
      createdAt: row.request_date, updatedAt: row.updated_at || (paid ? payment.paidAt : null),
      buyerId, buyerCountry: buyerProfiles.get(buyerId)?.country,
    })
  }

  for (const row of winners) {
    const listing = byKey.get(`${canonicalTable(row.property_table)}:${row.property_id}`)
    if (!listing) continue
    const complete = row.status === 'completed'
    const cancelled = failed.has(row.status)
    const paid = Number(row.deposit_paid) === 1 || row.status === 'deposit_paid'
    const stage = complete ? 'won' : cancelled ? 'lost' : paid ? 'reserved' : 'working'
    events.push({
      id: row.id, kind: 'winner', status: complete || cancelled ? row.status : paid ? 'reserve_paid' : row.status,
      stage, channel: saleChannel(listing, 'auction'), propertyKey: listing.key, title: listing.title,
      amount: row.winning_bid_amount, currency: row.currency || listing.currency,
      dueAt: stage === "working" ? row.deposit_due_date : null, deposit: row.deposit_amount, createdAt: row.won_at, updatedAt: row.updated_at, buyerId: row.user_id, buyerCountry: row.users?.country,
    })
  }

  const closedPairs = new Set(events.filter((event) => event.stage === 'won').map(crmIntakeKey))
  for (const listing of soldListings) {
    const buyer = buyerProfiles.get(listing.buy_now_winner_user_id)
    const event = {
      id: listing.id, kind: 'sale', status: 'completed', stage: 'won',
      channel: saleChannel(listing, 'buy_now'), propertyKey: listing.key, title: listing.title,
      amount: listing.price, currency: listing.currency, createdAt: listing.buy_now_completed_at,
      buyerId: listing.buy_now_winner_user_id, buyerCountry: buyer?.country,
    }
    if (!closedPairs.has(crmIntakeKey(event))) events.push(event)
  }

  for (const row of shares) {
    const listing = byKey.get(`${tableForType(row.property_type)}:${row.property_id}`)
    if (!listing) continue
    events.push({
      id: row.id, kind: 'share', status: 'completed', stage: 'won', channel: 'shares',
      propertyKey: listing.key, title: listing.title, amount: row.total_price, currency: row.currency || listing.currency,
      quantity: row.shares_count, createdAt: row.purchase_date, buyerId: row.buyer_id, buyerCountry: row.users?.country,
    })
  }

  for (const row of bids) {
    const event = auctionBid(row, byKey, leaderIds, closedKeys)
    if (event) events.push(event)
  }

  return events.sort((a, b) => (Date.parse(b.createdAt) || 0) - (Date.parse(a.createdAt) || 0) || b.id - a.id)
}
