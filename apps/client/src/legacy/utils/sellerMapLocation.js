export function validPoint(value) {
  if (!Array.isArray(value) || value.length !== 2) return null
  if (value.some((v) => v == null || String(v).trim() === '')) return null
  const [lat, lng] = value.map(Number)
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? [lat, lng] : null
}

export function mapAddressLine({ country, city, address, apartment }) {
  return [country, city, address, apartment].filter(Boolean).join(', ')
}

// Try the most specific address first. Never search for a house number alone.
export function mapQueries(form) {
  const [country, city, street, house] = [form.country, form.city, form.address, form.apartment]
    .map((part) => String(part || '').trim())
  const queries = []
  const add = (parts, zoom) => queries.push({ query: parts.filter(Boolean).join(', '), zoom })
  if (street && house) add([street + ' ' + house, city, country], 18)
  if (street) add([street, city, country], 16)
  if (city) add([city, country], 12)
  if (country) add([country], 5)
  return queries
}

export function pointAddress(address) {
  if (!address) return null
  const fields = {
    country: address.country || '',
    city: address.city || address.town || address.village || address.municipality || address.hamlet || '',
    address: address.road || address.street || address.pedestrian || address.residential || '',
    apartment: address.house_number || '',
  }
  return fields.city || fields.address ? fields : null
}

export function mapView(hit, zoom) {
  const center = validPoint([hit?.lat, hit?.lon])
  if (!center) return null
  const fields = pointAddress(hit.address)
  const exact = zoom === 18 && Boolean(fields?.apartment)
  const level = fields?.address ? 16 : fields?.city ? 12 : 5
  const view = { center, zoom: exact ? 18 : Math.min(level, zoom), exact }
  if (zoom === 5 && Array.isArray(hit.boundingbox)) {
    const [south, north, west, east] = hit.boundingbox.map(Number)
    if (north > south && east > west && validPoint([south, west]) && validPoint([north, east])) {
      view.bounds = [[south, west], [north, east]]
    }
  }
  return view
}
