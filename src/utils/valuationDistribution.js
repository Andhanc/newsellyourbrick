// A fitted normal density describes the spread of normalized offers, not sale probabilities.
export function valuationDistribution(comparables) {
  const values = comparables.map((item) => item.adjustedPrice)
  if (values.length < 3 || values.some((value) => !Number.isFinite(value) || value <= 0)) return null
  const mean = values.reduce((sum, value) => sum + value, 0) / values.length
  const sigma = Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / values.length)
  if (!sigma) return null
  const radius = Math.max(3 * sigma, ...values.map((value) => Math.abs(mean - value) * 1.05))
  const point = (x) => ({ x, y: Math.exp(-0.5 * ((x - mean) / sigma) ** 2) })
  return {
    mean,
    sigma,
    curve: Array.from({ length: 121 }, (_, i) => point(mean + (i - 60) * radius / 60)),
    offers: values.map(point),
  }
}
