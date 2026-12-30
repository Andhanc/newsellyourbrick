import { z } from 'zod'

// Only booking-related phrases cross the marketplace boundary. There is
// deliberately no recipient, arbitrary body, phone, URL or attachment field.
const phrase = z.strictObject({
  topic: z.enum(['arrival', 'keys', 'parking', 'delay', 'ready', 'confirmed']),
})
const tables = new Map([
  ['apartments', 'properties_apartments'],
  ['properties_apartments', 'properties_apartments'],
  ['houses', 'properties_houses'],
  ['properties_houses', 'properties_houses'],
  ['properties', 'properties'],
])
export async function bookingProperty(db, booking) {
  const table = tables.get(booking.property_table)
  return table
    ? db[table].findUnique({
        where: { id: booking.property_id },
        select: { id: true, user_id: true, title: true, property_type: true },
      })
    : null
}
export function attachBookingConversation(router, getPrisma, handle) {
  const path = '/test-drive/:bookingId/messages'
  const run = handle(async (req, res) => {
    const bookingId = Number(req.params.bookingId)
    if (!Number.isInteger(bookingId) || bookingId < 1 || bookingId > 2147483647) return res.sendStatus(400)
    const { sellerId, buyerSession } = res.locals
    const input = req.method === 'POST' ? phrase.parse(req.body) : null
    const result = await getPrisma().$transaction(
      async (db) => {
        const booking = await db.test_drive_bookings.findUnique({
          where: { id: bookingId },
          select: { property_id: true, property_table: true, status: true, user_id: true, end_date: true },
        })
        if (!booking) return null
        const property = await bookingProperty(db, booking)
        if (
          !property ||
          (buyerSession ? booking.user_id : property.user_id) !== sellerId ||
          booking.user_id === property.user_id
        )
          return null
        const where = { booking_id: bookingId, seller_id: property.user_id, buyer_id: booking.user_id }
        const writable =
          ['pending', 'approved', 'paid'].includes(booking.status) &&
          Date.parse(booking.end_date.slice(0, 10) + 'T23:59:59.999Z') >= Date.now()
        const select = { id: true, topic: true, from_seller: true, created_at: true }
        if (input) {
          if (!writable) return { closed: true }
          const from_seller = !buyerSession
          const recent = await db.test_drive_messages.count({
            where: { ...where, from_seller, created_at: { gte: new Date(Date.now() - 60000) } },
          })
          if (recent >= 8) return { limited: true }
          await db.test_drive_messages.create({ data: { ...where, from_seller, topic: input.topic }, select })
        }
        const rows = await db.test_drive_messages.findMany({
          where,
          select,
          orderBy: { id: 'desc' },
          take: 80,
        })
        return { writable, messages: rows.reverse() }
      },
      { isolationLevel: 'Serializable' },
    )
    if (!result) return res.sendStatus(404)
    if (result.closed) return res.sendStatus(409)
    if (result.limited) return res.sendStatus(429)
    return res.status(input ? 201 : 200).json(result)
  })
  router.get(path, run)
  router.post(path, run)
}
