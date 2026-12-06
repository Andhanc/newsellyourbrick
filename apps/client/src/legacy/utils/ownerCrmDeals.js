export const crmSaleChannels = ['auction', 'buy_now', 'debt', 'shares', 'test_drive', 'manual']

const priority = { booking: 1, bid: 2, share: 3, reservation: 4, winner: 4, sale: 5 }

function activityTime(event) {
  return Date.parse(event.updatedAt || event.createdAt) || 0
}

function currentEvent(events) {
  const latestByKind = new Map()
  for (const event of events) {
    const key = `${event.kind}:${event.channel}`
    const current = latestByKind.get(key)
    if (!current || activityTime(event) > activityTime(current)) latestByKind.set(key, event)
  }

  return [...latestByKind.values()].sort((a, b) =>
    Number(b.stage === 'won') - Number(a.stage === 'won')
    || (priority[b.kind] ?? 0) - (priority[a.kind] ?? 0)
    || Number(b.stage === 'reserved') - Number(a.stage === 'reserved')
    || activityTime(b) - activityTime(a))[0]
}

function buildBuyerDirectory(listings, contacts) {
  const accountIdsByContact = new Map()
  for (const { contact, platform } of listings) {
    const accountId = platform?.event.buyerId
    if (!contact || !accountId) continue
    if (!accountIdsByContact.has(contact.id)) accountIdsByContact.set(contact.id, new Set())
    accountIdsByContact.get(contact.id).add(accountId)
  }

  const accountIdFor = (contact) => {
    if (!contact || contact.buyer_id) return contact?.buyer_id
    const accounts = accountIdsByContact.get(contact.id)
    return accounts?.size === 1 ? accounts.values().next().value : undefined
  }

  const buyers = new Map()
  function entryFor(accountId, contactId) {
    const id = accountId ?? contactId
    if (id == null) return null
    const key = accountId != null ? `buyer:${id}` : `contact:${id}`
    if (!buyers.has(key)) buyers.set(key, { key, id, country: null, rows: [] })
    return buyers.get(key)
  }

  for (const row of listings) {
    const buyer = entryFor(row.platform?.event.buyerId ?? accountIdFor(row.contact), row.contact?.id)
    if (!buyer) continue
    row.buyerKey = buyer.key
    buyer.rows.push(row)
    buyer.country ||= row.platform?.events.find((event) => event.buyerCountry)?.buyerCountry ?? null
  }
  for (const contact of contacts) entryFor(accountIdFor(contact), contact.id)
  return buyers
}

export function buildCrmDealView({ deals = [], inbound = [], contacts = [] }) {
  const contactById = new Map(contacts.map((item) => [item.id, item]))
  const contactByBuyer = new Map(contacts.filter((item) => item.buyer_id).map((item) => [item.buyer_id, item]))
  const cases = new Map()
  for (const event of inbound) {
    const key = event.caseKey || event.key || `${event.kind}:${event.id}`
    if (!cases.has(key)) cases.set(key, [])
    cases.get(key).push(event)
  }

  const caseByDeal = new Map()
  const listings = []
  for (const [key, events] of cases) {
    const event = currentEvent(events)
    const dealId = events.find((item) => item.dealId)?.dealId
    const platform = {
      id: key,
      event,
      events,
      propertyKey: event.propertyKey,
      contact: contactByBuyer.get(event.buyerId),
      buyerKey: event.buyerId ? `buyer:${event.buyerId}` : `case:${key}`,
      channels: [...new Set(events.map((item) => item.channel).filter(Boolean))],
      timestamp: events.reduce((latest, item) => Math.max(latest, activityTime(item)), 0),
    }
    if (dealId) {
      caseByDeal.set(dealId, platform)
    } else {
      listings.push({
        id: `platform:${key}`, title: event.title, stage: event.stage || 'new', platform,
        propertyKey: event.propertyKey, contact: platform.contact, buyerKey: platform.buyerKey,
        channels: platform.channels, timestamp: platform.timestamp,
      })
    }
  }

  for (const deal of deals) {
    const platform = caseByDeal.get(deal.id)
    const contact = contactById.get(deal.contact_id)
    listings.push({
      id: `crm:${deal.id}`, title: deal.title, stage: platform?.event.stage ?? deal.stage, deal, platform, contact,
      propertyKey: deal.property_key || platform?.propertyKey,
      buyerKey: platform?.buyerKey || (contact?.buyer_id ? `buyer:${contact.buyer_id}` : `contact:${deal.contact_id}`),
      channels: platform?.channels ?? ['manual'],
      timestamp: Math.max(platform?.timestamp ?? 0, Date.parse(deal.created_at) || 0),
    })
  }

  const knownBuyers = new Map(listings.filter((row) => row.contact && row.buyerKey).map((row) => [row.buyerKey, row.contact]))
  for (const row of listings) {
    row.contact ??= knownBuyers.get(row.buyerKey)
  }
  listings.sort((a, b) => b.timestamp - a.timestamp)

  return { listings, cases, caseByDeal, buyers: buildBuyerDirectory(listings, contacts) }
}
