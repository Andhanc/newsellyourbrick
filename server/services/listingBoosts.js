import { z } from 'zod'
import { compareShareOrder } from '../database/shareMarketplaceQueries.js'
import { resolvePublicFrontendBase } from '../publicFrontendUrl.js'
import { invalidatePropertyLists } from '../middleware/publicPropertyListsCache.js'
import { boostPrices, compareListingBoosts } from '../../src/utils/listingBoost.js'
import { hasBuyNowOption } from '../../src/utils/hasBuyNowOption.js'
import { isShareBuyNowEnabled } from '../../src/utils/shareBuyNow.js'
import { resolvePropertySourceTable } from '../../src/utils/propertySourceTable.js'
import {
  getListingAuctionTimerSortMeta,
  sortListingsByAuctionTimer,
} from '../../src/utils/sortListingsByAuctionTimer.js'

const tables = ['properties_apartments', 'properties_houses']
const propertyKey = z
  .string()
  .regex(/^properties_(apartments|houses):[1-9]\d{0,9}$/)
  .refine((value) => Number(value.split(':')[1]) <= 2147483647)
const days = z.union([z.literal(15), z.literal(45)])
const checkoutInput = z.strictObject({ propertyKey, days })
const sessionId = z.string().regex(/^cs_(test|live)_[A-Za-z0-9]{5,200}$/)
const keyFor = (p) => resolvePropertySourceTable(p) + ':' + p.id
const fields = Object.fromEntries(
  [
    'id',
    'user_id',
    'moderation_status',
    'is_auction',
    'auction_end_date',
    'auction_starting_price',
    'test_timer_end_date',
    'test_timer_duration',
    'private_club_only',
    'buy_now_completed_at',
    'is_shared_ownership',
    'total_shares',
    'shares_sold',
    'price',
    'has_debt',
    'is_debt',
    'debt_severity',
    'property_type',
    'buy_now_enabled',
    'sale_type',
    'reviewed_at',
    'created_at',
  ].map((name) => [name, true]),
)

function category(p) {
  if (!p || p.moderation_status !== 'approved' || p.buy_now_completed_at) return null
  const types = p.source_table === 'properties_houses' ? ['villa', 'house'] : ['apartment', 'commercial']
  if (!types.includes(p.property_type)) return null
  if (p.is_shared_ownership) return p.total_shares > (p.shares_sold || 0) ? 'shares' : null
  if (
    p.sale_type === 'debt' ||
    p.is_debt ||
    p.has_debt ||
    ['red', 'yellow', 'green'].includes(p.debt_severity)
  )
    return 'debts'
  if (p.test_timer_end_date || p.is_auction) {
    return p.test_timer_end_date || p.auction_end_date || p.auction_starting_price != null ? 'auction' : null
  }
  return p.price > 0 && p.sale_type !== 'share' ? 'sale' : null
}

async function ownedListing(db, sellerId, key) {
  const [table, id] = key.split(':')
  const row = await db[table].findFirst({ where: { id: Number(id), user_id: sellerId }, select: fields })
  return row && { ...row, source_table: table }
}

export async function activeBoosts(db, now = new Date()) {
  const rows = await db.seller_listing_boosts.findMany({
    where: { ends_at: { gt: now } },
    select: { property_key: true, seller_id: true, ends_at: true },
    orderBy: { ends_at: 'asc' },
  })
  // Additional paid periods immediately follow the current one.
  return new Map(rows.map((row) => [row.seller_id + '/' + row.property_key, row.ends_at.toISOString()]))
}

export function markBoosts(rows, active) {
  for (const p of rows) {
    const until = active.get(p.user_id + '/' + keyFor(p))
    if (until) p.boost_until = until
  }
  return rows
}

export async function promoteCatalog(db, rows) {
  if (!rows.length) return
  const active = await activeBoosts(db)
  if (active.size) markBoosts(rows, active).sort((a, b) => compareListingBoosts(a, b))
}

// One current rank per property in its primary unfiltered catalogue, before pagination.
export function sellerPositions(rows, sellerId, now = Date.now()) {
  const groups = { auction: [], debts: [], sale: [], shares: [] }
  for (const p of rows) {
    const kind = category(p)
    if (kind) groups[kind].push(p)
  }
  // The buy-now feed also contains eligible auctions, debts and shares.
  // Count these as competitors without reporting the same property twice.
  const directSales = new Set(groups.sale)
  const created = (p) => Date.parse(p.created_at) || 0
  const published = (p) => Date.parse(p.reviewed_at || p.created_at) || 0
  groups.shares.sort(compareShareOrder)
  groups.debts.sort((a, b) => created(b) - created(a))
  groups.auction.sort((a, b) => new Date(a.auction_end_date) - new Date(b.auction_end_date))
  const activeShares = groups.shares.filter(isShareBuyNowEnabled)
  groups.sale = [
    ...groups.auction.filter((p) => !p.private_club_only && hasBuyNowOption(p)),
    ...[...groups.sale, ...activeShares].sort((a, b) => published(b) - published(a)),
    ...groups.debts.filter((p) => hasBuyNowOption(p)),
  ]
  const positions = []
  for (const [kind, listings] of Object.entries(groups)) {
    const ordered =
      kind === 'shares'
        ? listings.sort((a, b) => compareListingBoosts(a, b, now))
        : sortListingsByAuctionTimer(listings, { now, privateClubFirst: kind !== 'debts' })
    ordered.forEach((p, index) => {
      if (kind === 'sale' && !directSales.has(p)) return
      if (p.user_id !== sellerId || getListingAuctionTimerSortMeta(p, now).bucket === 2) return
      positions.push({ key: keyFor(p), rank: index + 1, until: p.boost_until || null })
    })
  }
  const average = positions.length ? positions.reduce((sum, p) => sum + p.rank, 0) / positions.length : null
  return { positions, average }
}

export async function readPromotion(db, sellerId) {
  const [active, ...sets] = await Promise.all([
    activeBoosts(db),
    ...tables.map(async (table) => {
      const rows = await db[table].findMany({ where: { moderation_status: 'approved' }, select: fields })
      return rows.map((row) => ({ ...row, source_table: table }))
    }),
  ])
  return sellerPositions(markBoosts(sets.flat(), active), sellerId)
}

export function boostCheckoutParams(req, sellerId, key, duration) {
  const page =
    resolvePublicFrontendBase(process.env, req) +
    '/owner-test?tab=promotion&highlight=' +
    encodeURIComponent(key)
  return {
    mode: 'payment',
    payment_method_types: ['card'],
    success_url: page + '&boost_session={CHECKOUT_SESSION_ID}',
    cancel_url: page + '&boost_cancel=' + duration,
    client_reference_id: String(sellerId),
    metadata: {
      checkout_purpose: 'listing_boost',
      seller_id: String(sellerId),
      property_key: key,
      days: String(duration),
    },
    line_items: [
      {
        quantity: 1,
        price_data: {
          currency: 'eur',
          unit_amount: boostPrices[duration],
          product_data: { name: 'SellYourBrick · Listing boost · ' + duration + ' days' },
        },
      },
    ],
  }
}

// Both the signed webhook and the authenticated return path retrieve the session from Stripe.
export async function fulfillBoost(db, stripe, id, expectedSeller) {
  sessionId.parse(id)
  const session = await stripe.checkout.sessions.retrieve(id)
  const meta = session.metadata
  const sellerId = Number(meta?.seller_id)
  const duration = Number(meta?.days)
  if (
    session.id !== id ||
    session.mode !== 'payment' ||
    meta?.checkout_purpose !== 'listing_boost' ||
    !Number.isSafeInteger(sellerId) ||
    sellerId < 1 ||
    session.client_reference_id !== String(sellerId) ||
    (expectedSeller != null && sellerId !== expectedSeller) ||
    !propertyKey.safeParse(meta.property_key).success ||
    !days.safeParse(duration).success ||
    session.amount_total !== boostPrices[duration] ||
    session.currency !== 'eur'
  )
    return null
  if (session.status !== 'complete' || session.payment_status !== 'paid') return null

  const key = meta.property_key
  const record = await db.$transaction(async (tx) => {
    // Serialize parallel checkouts for this listing, including webhook/redirect races.
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${sellerId} FOR UPDATE`
    const ledger = tx.seller_listing_boosts
    const existing = await ledger.findUnique({ where: { session_id: id } })
    if (existing) return existing
    if (!(await ownedListing(tx, sellerId, key))) throw new Error('Boost listing no longer owned')
    const last = await ledger.findFirst({
      where: { seller_id: sellerId, property_key: key },
      orderBy: { ends_at: 'desc' },
    })
    const start = Math.max(Date.now(), last?.ends_at.getTime() || 0)
    return ledger.create({
      data: {
        session_id: id,
        seller_id: sellerId,
        property_key: key,
        days: duration,
        cents: session.amount_total,
        starts_at: new Date(start),
        ends_at: new Date(start + duration * 86400000),
      },
    })
  })
  invalidatePropertyLists()
  return { key: record.property_key, until: record.ends_at }
}

export function attachListingBoosts(router, getPrisma, handle, getStripe) {
  router.get(
    '/promotion',
    handle(async (_req, res) => {
      res.json(await readPromotion(getPrisma(), res.locals.sellerId))
    }),
  )
  router.post(
    '/promotion/checkout',
    handle(async (req, res) => {
      const { propertyKey: key, days: duration } = checkoutInput.parse(req.body)
      const sellerId = res.locals.sellerId
      const listing = await ownedListing(getPrisma(), sellerId, key)
      if (!category(listing) || getListingAuctionTimerSortMeta(listing).bucket === 2)
        return res.sendStatus(404)
      const stripe = getStripe?.()
      if (!stripe) return res.sendStatus(503)
      const session = await stripe.checkout.sessions.create(boostCheckoutParams(req, sellerId, key, duration))
      res.json({ url: session.url })
    }),
  )
  router.post(
    '/promotion/confirm',
    handle(async (req, res) => {
      const { id } = z.strictObject({ id: sessionId }).parse(req.body)
      const stripe = getStripe?.()
      if (!stripe) return res.sendStatus(503)
      const result = await fulfillBoost(getPrisma(), stripe, id, res.locals.sellerId)
      return result ? res.json(result) : res.sendStatus(409)
    }),
  )
}
