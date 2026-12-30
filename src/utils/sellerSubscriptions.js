// Stripe's owner_subscription checkout charges in USD for the full selected cycle.
export const sellerPlans = [
  { id: 'standard', nameKey: 'ownerTest_planStandard', monthly: 99 },
  { id: 'pro', nameKey: 'ownerTest_planPro', monthly: 490 },
  { id: 'institutional', nameKey: 'ownerTest_planVip', monthly: 1500 },
]

export function sellerPrice(monthly, cycle) {
  const cents = monthly * 100
  const rate = cycle === 'yearly' ? Math.round(cents * 0.8) : cents
  return {
    perMonth: rate / 100,
    charge: rate * (cycle === 'yearly' ? 12 : 1) / 100,
    saved: (cents - rate) * 12 / 100,
  }
}

export function sellerUsd(amount, locale) {
  return amount.toLocaleString(locale, {
    style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol',
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
  })
}
