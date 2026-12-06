import { Prisma } from '@prisma/client'

const tables = ['properties_apartments', 'properties_houses', 'properties']

function ownedProperties(sellerId) {
  return Prisma.join(tables.map((table) => Prisma.sql`
    SELECT id, LEFT(title, 180) AS title, ${table}::text AS property_table, property_type, price, currency,
           moderation_status, is_auction, auction_end_date, test_timer_end_date
    FROM ${Prisma.raw(table)} WHERE user_id = ${sellerId}
  `), ' UNION ALL ')
}

// The old bidding API treated bids without a source table as apartment bids.
// Keep that convention and match all explicitly typed records on their composite key.
function propertyTable(source, fallback) {
  return Prisma.sql`CASE ${source}
    WHEN 'apartments' THEN 'properties_apartments'
    WHEN 'houses' THEN 'properties_houses'
    ELSE COALESCE(${source}, ${fallback}) END`
}

const sources = {
  properties: Prisma.sql`
    SELECT id AS property_id, property_table, title, property_type, price, currency,
           moderation_status AS status, is_auction = 1 AS is_auction,
           COALESCE(NULLIF(test_timer_end_date, ''), auction_end_date) AS auction_ends_at
    FROM owned
  `,
  bids: Prisma.sql`
    SELECT b.id AS bid_id, p.id AS property_id, p.property_table, p.title, b.bid_amount AS amount,
           p.currency, b.created_at
    FROM owned p JOIN bids b ON b.property_id = p.id
      AND p.property_table = ${propertyTable(Prisma.sql`b.property_table`, 'properties_apartments')}
  `,
  bookings: Prisma.sql`
    SELECT b.id AS booking_id, p.id AS property_id, p.property_table, p.title,
           b.start_date, b.end_date, b.status, b.created_at
    FROM owned p JOIN test_drive_bookings b ON b.property_id = p.id
      AND p.property_table = ${propertyTable(Prisma.sql`b.property_table`, null)}
  `,
}

const ordering = {
  properties: Prisma.sql`property_id DESC, property_table`,
  bids: Prisma.sql`created_at DESC NULLS LAST, bid_id DESC`,
  bookings: Prisma.sql`start_date DESC, booking_id DESC`,
}

export async function getSellerMcpData(prisma, sellerId, kind, {
  property_id: propertyId, property_table: table, limit = 20, offset = 0,
} = {}) {
  const today = new Date().toISOString().slice(0, 10)
  const filter = propertyId == null ? Prisma.empty : Prisma.sql`WHERE property_id = ${propertyId} AND property_table = ${table}`
  const summary = kind === 'bids' ? Prisma.sql`'{}'::jsonb` : Prisma.sql`COALESCE((
    SELECT jsonb_object_agg(status, count) FROM (
      SELECT COALESCE(NULLIF(status, ''), 'unknown') AS status, COUNT(*)::int AS count
      FROM matching GROUP BY 1
    ) counts
  ), '{}'::jsonb)`
  const active = kind === 'bookings' ? Prisma.sql`(
    SELECT COUNT(*)::int FROM matching WHERE status IN ('pending', 'paid', 'approved') AND end_date >= ${today}
  )` : Prisma.sql`NULL`
  const [result] = await prisma.$queryRaw`
    WITH owned AS (${ownedProperties(sellerId)}),
    scoped AS (${sources[kind]}),
    matching AS (SELECT * FROM scoped ${filter}),
    page AS (SELECT * FROM matching ORDER BY ${ordering[kind]} LIMIT ${limit} OFFSET ${offset})
    SELECT
      (SELECT COUNT(*)::int FROM matching) AS total,
      ${summary} AS by_status,
      ${active} AS active,
      COALESCE((SELECT jsonb_agg(to_jsonb(page) ORDER BY ${ordering[kind]}) FROM page), '[]'::jsonb) AS items
  `
  const { items, total } = result
  return {
    total,
    ...(kind === 'bids' ? {} : { by_status: result.by_status }),
    ...(kind === 'bookings' ? { active: result.active } : {}),
    items,
    next_offset: offset + items.length < total ? offset + items.length : null,
  }
}
