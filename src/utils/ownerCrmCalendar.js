export function localDay(date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function dateFromDay(value) {
  return new Date(`${value}T12:00:00`)
}

export function addDays(date, amount) {
  const next = new Date(date)
  next.setDate(next.getDate() + amount)
  return next
}

export function weekStart(date) {
  return addDays(date, -((date.getDay() + 6) % 7))
}

function scheduleOverlaps(event, start, end) {
  return event.start <= end && event.end >= start
}

export function layoutCrmWeek(events, days) {
  const first = days[0]
  const last = days[days.length - 1]
  const availableLanes = []

  const cards = events
    .filter((event) => scheduleOverlaps(event, first, last))
    .map((event) => ({
      event,
      start: days.indexOf(event.start < first ? first : event.start),
      end: days.indexOf(event.end > last ? last : event.end),
    }))
    .filter(({ start, end }) => start >= 0 && end >= start)
    .sort((a, b) => a.start - b.start
      || b.end - a.end
      || (a.event.order ?? 0) - (b.event.order ?? 0))
    .map(({ event, start, end }) => {
      const available = availableLanes.findIndex((until) => until < start)
      const lane = available < 0 ? availableLanes.length : available
      availableLanes[lane] = end
      return { event, start, end, lane }
    })

  return { cards, laneCount: availableLanes.length }
}
