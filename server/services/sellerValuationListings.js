const residentialTypes = ['apartment', 'apartments', 'studio', 'penthouse', 'duplex', 'house', 'villa', 'townhouse', 'bungalow', 'chalet', 'cottage']
const properties = {
  properties_apartments: ['country', 'city', 'rooms', 'floor', 'balcony', 'elevator'],
  properties_houses: ['country', 'city', 'bedrooms', 'floors', 'land_area', 'garden', 'garage', 'pool'],
  properties: ['rooms', 'bedrooms', 'floor', 'balcony', 'elevator', 'land_area', 'garden', 'garage', 'pool'],
}
const sharedFields = ['area', 'living_area', 'property_type', 'year_built', 'bathrooms', 'condition', 'renovation', 'parking', 'furniture']
const positiveAmenities = ['parking', 'furniture', 'balcony', 'elevator', 'garden', 'garage', 'pool']
const storedAmenities = new Set([
  ...positiveAmenities, 'underground_parking', 'covered_parking', 'open_parking', 'parking_space',
  'storage_room', 'rooftop_terrace', 'terrace', 'air_conditioning', 'underfloor_heating',
  'sea_view', 'mountain_view', 'security', 'concierge', 'gym', 'sauna', 'smart_home',
])

export async function listSellerValuationProperties(prisma, sellerId, offset = 0) {
  const where = { user_id: sellerId, property_type: { in: residentialTypes } }
  const size = 50
  const rows = await Promise.all(Object.keys(properties).map(async (table) => {
    const listings = await prisma[table].findMany({
      where,
      select: { id: true, title: true, area: true, created_at: true },
      orderBy: [{ created_at: { sort: 'desc', nulls: 'last' } }, { id: 'desc' }],
      take: offset + size + 1,
    })
    return listings.map(({ id, title, area, created_at }) => ({
      ref: `${table}:${id}`,
      id, title, area, createdAt: Date.parse(created_at) || 0,
    }))
  }))
  const ordered = rows.flat().sort((a, b) => b.createdAt - a.createdAt || b.id - a.id || a.ref.localeCompare(b.ref))
  return {
    properties: ordered.slice(offset, offset + size).map(({ ref, title, area }) => ({ ref, title, area })),
    nextOffset: ordered.length > offset + size && offset < 950 ? offset + size : null,
  }
}

export async function readSellerValuationProperty(prisma, sellerId, ref) {
  const [, table, id] = /^(properties(?:_apartments|_houses)?):([1-9]\d{0,9})$/.exec(ref) || []
  if (!table || Number(id) > 2147483647) return null
  const fields = [...sharedFields, ...properties[table]]
  const row = await prisma[table].findFirst({
    where: { id: Number(id), user_id: sellerId, property_type: { in: residentialTypes } },
    select: { ...Object.fromEntries(fields.map((field) => [field, true])), tz_amenities_json: true },
  })
  if (!row) return null

  const { tz_amenities_json: amenitiesJson, ...facts } = row
  let amenities = []
  if (typeof amenitiesJson === 'string' && amenitiesJson.length <= 6000) {
    try {
      const keys = JSON.parse(amenitiesJson)
      if (Array.isArray(keys)) amenities = [...new Set(keys.filter((key) => storedAmenities.has(key)))]
    } catch {
      // Older records can have malformed or plain-text amenities.
    }
  }
  const property = Object.fromEntries(Object.entries(facts).filter(([key, value]) => {
    if (positiveAmenities.includes(key)) return value === 1
    return value != null && value !== ''
  }))
  return { ...property, ...(amenities.length ? { amenities } : {}) }
}
