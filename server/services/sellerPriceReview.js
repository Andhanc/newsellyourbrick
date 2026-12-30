import { z } from 'zod'

const change = z.strictObject({
  propertyKey: z.string().regex(/^properties_(apartments|houses):[1-9]\d{0,9}$/),
  expectedPrice: z.number().positive().max(1e12),
  price: z.number().positive().max(1e12).multipleOf(0.01),
})

// Use the same legacy EDIT queue as the listing editor. Never mutate the published row.
export function priceReviewDraft(row, table, expectedPrice, price) {
  const types = table === 'properties_houses' ? ['house', 'villa'] : ['apartment', 'commercial']
  if (
    !types.includes(row.property_type) ||
    row.moderation_status !== 'approved' ||
    row.price !== expectedPrice ||
    price === expectedPrice ||
    row.is_auction ||
    row.is_debt ||
    row.has_debt ||
    row.is_shared_ownership ||
    row.purchase_request_id ||
    row.buy_now_completed_at ||
    row.buy_now_winner_user_id ||
    row.reserved_until ||
    !['buy_now', 'sale', '', null].includes(row.sale_type)
  )
    return null
  const fields = [
    'user_id',
    'property_type',
    'title',
    'description',
    'currency',
    'is_auction',
    'buy_now_enabled',
    'area',
    'rooms',
    'bedrooms',
    'bathrooms',
    'floor',
    'total_floors',
    'year_built',
    'location',
    'balcony',
    'parking',
    'elevator',
    'land_area',
    'garage',
    'pool',
    'garden',
    'commercial_type',
    'business_hours',
    'renovation',
    'condition',
    'heating',
    'water_supply',
    'sewerage',
    'electricity',
    'internet',
    'security',
    'furniture',
    'photos',
    'videos',
    'additional_documents',
    'ownership_document',
    'no_debts_document',
    'test_drive',
    'test_drive_data',
    'living_area',
    'building_type',
    'additional_amenities',
    'tz_amenities_json',
    'tz_parameters_json',
    'private_club_only',
  ]
  return {
    ...Object.fromEntries(fields.filter((k) => Object.hasOwn(row, k)).map((k) => [k, row[k]])),
    price,
    minimum_sale_price: price,
    moderation_status: 'pending',
    rejection_reason: 'EDIT:' + row.id,
  }
}
export function attachPriceReview(router, getPrisma, handle) {
  router.post(
    '/price-review',
    handle(async (req, res) => {
      const { propertyKey, expectedPrice, price } = change.parse(req.body)
      const [table, id] = propertyKey.split(':')
      const seller_id = res.locals.sellerId
      const result = await getPrisma().$transaction(
        async (tx) => {
          const row = await tx[table].findFirst({
            where: { id: z.coerce.number().int().max(2147483647).parse(id), user_id: seller_id },
          })
          if (!row) return 404
          const draft = priceReviewDraft(row, table, expectedPrice, price)
          if (!draft) return 409
          const existing = await tx.properties.findFirst({
            where: {
              user_id: seller_id,
              moderation_status: 'pending',
              rejection_reason: draft.rejection_reason,
            },
            select: { id: true },
          })
          if (existing) return 409
          return tx.properties.create({ data: draft, select: { id: true, moderation_status: true } })
        },
        { isolationLevel: 'Serializable' },
      )
      return typeof result === 'number' ? res.sendStatus(result) : res.status(201).json(result)
    }),
  )
}
