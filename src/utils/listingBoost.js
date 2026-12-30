// Fixed one-time prices, in euro cents. The server never accepts an amount from the browser.
export const boostPrices = Object.freeze({ 15: 1900, 45: 3900 })

// Compare equal durations using complete purchases of the shortest plan.
export function boostPlanDetails(days) {
  const base = Math.min(...Object.keys(boostPrices))
  const price = boostPrices[days]
  const comparison = days % base === 0 ? (days / base) * boostPrices[base] : price
  return {
    daily: Math.round(price / days),
    comparison,
    discount: Math.max(0, Math.round((1 - price / comparison) * 100)),
  }
}

export function compareListingBoosts(a, b, now = Date.now()) {
  const active = (p) => (p?.boost_until && Date.parse(p.boost_until) > now ? 1 : 0)
  return active(b) - active(a)
}
