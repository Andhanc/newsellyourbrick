import { localDay } from './ownerCrmCalendar.js'

export function crmTimelineBuyerReference(event, contact) {
  return {
    id: event?.buyerId ?? contact?.buyer_id ?? contact?.id,
    country: event?.buyerCountry,
  }
}

export function buildCrmPropertyTimeline(listings, properties, activities) {
  const groups = new Map()
  const groupByDeal = new Map()
  const eventsByGroup = new Map()

  function add(group, row, { id, source, kind, item, date }) {
    const timestamp = Date.parse(date)
    const events = eventsByGroup.get(group.key)
    if (!events.has(id)) {
      events.set(id, {
        id, row, source, kind, item, date, timestamp: timestamp || 0,
        day: Number.isFinite(timestamp) ? localDay(new Date(timestamp)) : null,
      })
    }
  }

  for (const row of listings) {
    const key = row.propertyKey || row.id
    if (!groups.has(key)) {
      const property = properties.get(row.propertyKey)
      groups.set(key, { key, title: property?.title || row.title, property })
      eventsByGroup.set(key, new Map())
    }
    const group = groups.get(key)
    if (row.platform) {
      for (const event of row.platform.events) {
        add(group, row, {
          id: event.key || `platform:${event.kind}:${event.id}`,
          kind: event.kind, source: 'platform', item: event, date: event.createdAt || event.updatedAt,
        })
      }
    }
    if (row.deal) {
      groupByDeal.set(row.deal.id, { group, row })
      if (!row.platform) {
        add(group, row, { id: row.id, kind: 'manual', source: 'deal', item: row.deal, date: row.deal.created_at })
      }
    }
  }

  for (const activity of activities) {
    const linked = groupByDeal.get(activity.deal_id)
    if (!linked) continue
    add(linked.group, linked.row, {
      id: `activity:${activity.id}`, kind: activity.kind, source: 'activity', item: activity,
      date: activity.due_at || activity.created_at,
    })
  }

  return [...groups.values()].map((group) => ({
    ...group,
    events: [...eventsByGroup.get(group.key).values()].sort((a, b) => b.timestamp - a.timestamp),
  })).sort(compareLatest)
}

function compareLatest(a, b) {
  return (b.events[0]?.timestamp ?? 0) - (a.events[0]?.timestamp ?? 0)
}

export function filterCrmPropertyTimeline(timeline, matches) {
  return timeline.map((group) => ({ ...group, events: group.events.filter(matches) }))
    .filter((group) => group.events.length)
    .sort(compareLatest)
}

export function countCrmTimelineCountries(events, countryCode) {
  const buyers = new Set()
  const countries = new Map()
  for (const event of events) {
    if (event.source !== 'platform') continue
    const { buyerId, buyerCountry } = event.item
    if (!buyerId || buyers.has(buyerId)) continue
    const code = countryCode(buyerCountry)
    if (!code) continue
    buyers.add(buyerId)
    countries.set(code, (countries.get(code) || 0) + 1)
  }
  return [...countries].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
}
