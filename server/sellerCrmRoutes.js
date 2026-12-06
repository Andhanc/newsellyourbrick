import express from 'express'
import { z } from 'zod'
import { crmEventKey, crmIntakeKey, crmPlatformKinds, readCrmListings, readCrmPlatformEvents } from './services/sellerCrmPlatform.js'

const stages = ['new', 'working', 'viewing', 'negotiation', 'reserved', 'won', 'lost']
const id = z.union([z.number(), z.string().regex(/^[1-9]\d{0,9}$/)]).pipe(z.coerce.number().int().positive().max(2147483647))
const shortText = z.string().trim().min(1).max(180)
const optionalText = z.string().trim().max(180).nullish()
const email = z.string().trim().max(180).pipe(z.union([z.email(), z.literal('')])).nullish()
const phone = z.string().trim().max(40).nullish()
const contactInput = z.object({ name: shortText, email, phone })
const contactReference = { id: true, buyer_id: true }
const propertyInput = z.object({
  title: shortText, location: optionalText,
  price: z.number().min(0).max(1e12).nullish(),
  currency: z.enum(['EUR', 'USD', 'GBP', 'PLN', 'SEK']).default('EUR'),
})
const propertyKeyInput = z.string().regex(/^(crm|properties|properties_apartments|properties_houses):[1-9]\d{0,9}$/).nullish()
const dealInput = z.object({
  title: shortText, contact_id: id, property_key: propertyKeyInput,
  stage: z.enum(stages).default('new'),
})
const activityInput = z.object({
  deal_id: id.nullish(),
  kind: z.enum(['task', 'call', 'viewing', 'note']),
  title: z.string().trim().min(1).max(1600),
  due_at: z.iso.datetime().nullish(),
}).refine((data) => data.kind === 'note' ? !data.due_at && !!data.deal_id : !!data.due_at)

async function hasProperty(prisma, sellerId, key) {
  if (!key) return true
  const [table, rawId] = key.split(':')
  const propertyId = id.safeParse(rawId).data
  if (!propertyId) return false
  const property = table === 'crm'
    ? await prisma.seller_crm_properties.findFirst({ where: { id: propertyId, seller_id: sellerId }, select: { id: true } })
    : await prisma[table].findFirst({ where: { id: propertyId, user_id: sellerId }, select: { id: true } })
  return Boolean(property)
}

async function importIntake(prisma, sellerId, event, dealId) {
  const key = crmIntakeKey(event)
  const where = { seller_id_intake_key: { seller_id: sellerId, intake_key: key } }
  const run = () => prisma.$transaction(async (tx) => {
    const existing = await tx.seller_crm_deals.findUnique({ where })
    if (existing) return !dealId || existing.id === dealId ? existing : null

    if (dealId) {
      const deal = await tx.seller_crm_deals.findFirst({
        where: { id: dealId, seller_id: sellerId, intake_key: null },
        include: { contact: { select: { buyer_id: true } } },
      })
      if (!deal || (deal.property_key && event.propertyKey && deal.property_key !== event.propertyKey)
        || (deal.contact.buyer_id && event.buyerId && deal.contact.buyer_id !== event.buyerId)) return null
      const { count } = await tx.seller_crm_deals.updateMany({
        where: { id: deal.id, seller_id: sellerId, intake_key: null },
        data: { intake_key: key, property_key: deal.property_key || event.propertyKey },
      })
      return count ? tx.seller_crm_deals.findUnique({ where: { id: deal.id } }) : null
    }

    const contactData = {
      seller_id: sellerId, buyer_id: event.buyerId,
      name: event.buyerName?.trim().slice(0, 180) || event.email || event.title || `#${event.buyerId || event.id}`,
      email: event.email, phone: event.phone,
    }
    const contact = event.buyerId
      ? await tx.seller_crm_contacts.upsert({
        where: { seller_id_buyer_id: { seller_id: sellerId, buyer_id: event.buyerId } },
        create: contactData,
        update: {},
      })
      : await tx.seller_crm_contacts.create({ data: contactData })

    return tx.seller_crm_deals.create({ data: {
      seller_id: sellerId, contact_id: contact.id, property_key: event.propertyKey, intake_key: key,
      title: event.title, stage: event.stage,
    } })
  })
  try {
    return await run()
  } catch (error) {
    if (error.code !== 'P2002') throw error
    return run()
  }
}

export function registerSellerCrmRoutes(app, { getPrisma, resolveSession }) {
  const router = express.Router()
  const handle = (handler) => (req, res, next) => Promise.resolve(handler(req, res)).catch(next)
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store')
    resolveSession(req).then((session) => {
      if (!session) return res.sendStatus(401)
      const seller = id.safeParse(session.user?.id)
      if (!seller.success || !['seller', 'owner'].includes(session.user.role) || Number(session.user.is_blocked) === 1) {
        return res.sendStatus(403)
      }
      res.locals.sellerId = seller.data
      return next()
    }).catch(next)
  })
  app.use('/api/seller/crm', router)

  router.use(express.json({ limit: '12kb' }))

  router.get('/', handle(async (_req, res) => {
    const prisma = getPrisma()
    const sellerId = res.locals.sellerId
    const scoped = { where: { seller_id: sellerId }, orderBy: { id: 'desc' } }
    const [contacts, manualProperties, deals, activities, listings] = await Promise.all([
      prisma.seller_crm_contacts.findMany({ ...scoped, select: contactReference }),
      prisma.seller_crm_properties.findMany(scoped),
      prisma.seller_crm_deals.findMany(scoped),
      prisma.seller_crm_activities.findMany(scoped),
      readCrmListings(prisma, sellerId),
    ])
    const dealByIntake = new Map(deals.map((deal) => [deal.intake_key, deal.id]))
    const inbound = (await readCrmPlatformEvents(prisma, sellerId, listings)).map((event) => ({
      id: event.id, key: crmEventKey(event), caseKey: crmIntakeKey(event), buyerId: event.buyerId,
      kind: event.kind, status: event.status, stage: event.stage, channel: event.channel, title: event.title,
      propertyKey: event.propertyKey, date: event.date ?? null, endDate: event.endDate ?? null,
      amount: event.amount ?? null, currency: event.currency ?? null, quantity: event.quantity ?? null,
      createdAt: event.createdAt, updatedAt: event.updatedAt, buyerCountry: event.buyerCountry ?? null,
      dealId: dealByIntake.get(crmIntakeKey(event)) ?? null,
    }))
    res.json({
      sellerId, contacts, deals, activities, inbound,
      properties: [
        ...listings.map(({ id, key, title, price, location, photos, currency }) => ({ id, key, title, price, location, photos, currency })),
        ...manualProperties.map((row) => ({ ...row, key: `crm:${row.id}` })),
      ],
    })
  }))

  router.post('/contacts', handle(async (req, res) => {
    const data = contactInput.parse(req.body)
    const row = await getPrisma().seller_crm_contacts.create({
      data: { ...data, seller_id: res.locals.sellerId },
      select: contactReference,
    })
    res.status(201).json(row)
  }))

  router.post('/properties', handle(async (req, res) => {
    const row = await getPrisma().seller_crm_properties.create({
      data: { ...propertyInput.parse(req.body), seller_id: res.locals.sellerId },
    })
    res.status(201).json(row)
  }))

  router.patch('/contacts/:id', handle(async (req, res) => {
    const { count } = await getPrisma().seller_crm_contacts.updateMany({
      where: { id: id.parse(req.params.id), seller_id: res.locals.sellerId },
      data: contactInput.parse(req.body),
    })
    return count ? res.json({ ok: true }) : res.sendStatus(404)
  }))

  router.patch('/properties/:id', handle(async (req, res) => {
    const { count } = await getPrisma().seller_crm_properties.updateMany({
      where: { id: id.parse(req.params.id), seller_id: res.locals.sellerId },
      data: propertyInput.parse(req.body),
    })
    return count ? res.json({ ok: true }) : res.sendStatus(404)
  }))

  router.post('/deals', handle(async (req, res) => {
    const data = dealInput.parse(req.body)
    const prisma = getPrisma()
    const sellerId = res.locals.sellerId
    const [contact, property] = await Promise.all([
      prisma.seller_crm_contacts.findFirst({ where: { seller_id: sellerId, id: data.contact_id }, select: { id: true } }),
      hasProperty(prisma, sellerId, data.property_key),
    ])
    if (!contact || !property) return res.sendStatus(404)
    const row = await prisma.seller_crm_deals.create({ data: { ...data, seller_id: sellerId } })
    res.status(201).json(row)
  }))

  router.patch('/deals/:id', handle(async (req, res) => {
    const { stage } = z.object({ stage: z.enum(stages) }).parse(req.body)
    const { count } = await getPrisma().seller_crm_deals.updateMany({
      where: { id: id.parse(req.params.id), seller_id: res.locals.sellerId },
      data: { stage },
    })
    return count ? res.json({ ok: true }) : res.sendStatus(404)
  }))

  router.post('/activities', handle(async (req, res) => {
    const { due_at, ...data } = activityInput.parse(req.body)
    const prisma = getPrisma()
    const sellerId = res.locals.sellerId
    if (data.deal_id && !await prisma.seller_crm_deals.findFirst({
      where: { seller_id: sellerId, id: data.deal_id }, select: { id: true },
    })) return res.sendStatus(404)
    const row = await prisma.seller_crm_activities.create({
      data: { ...data, due_at: due_at ? new Date(due_at) : null, seller_id: sellerId },
    })
    res.status(201).json(row)
  }))

  router.patch('/activities/:id', handle(async (req, res) => {
    const data = z.object({ completed: z.boolean().optional(), due_at: z.iso.datetime().optional() })
      .refine((patch) => patch.completed !== undefined || patch.due_at).parse(req.body)
    const { count } = await getPrisma().seller_crm_activities.updateMany({
      where: { id: id.parse(req.params.id), seller_id: res.locals.sellerId, kind: { not: 'note' } },
      data: {
        completed_at: data.completed === undefined ? undefined : data.completed ? new Date() : null,
        due_at: data.due_at ? new Date(data.due_at) : undefined,
      },
    })
    return count ? res.json({ ok: true }) : res.sendStatus(404)
  }))

  router.post('/inbound/:kind/:id', handle(async (req, res) => {
    const kind = z.enum(crmPlatformKinds).parse(req.params.kind)
    const eventId = id.parse(req.params.id)
    const { dealId, propertyKey } = z.object({ dealId: id.optional(), propertyKey: propertyKeyInput }).parse(req.body ?? {})
    const prisma = getPrisma()
    const sellerId = res.locals.sellerId
    const listings = await readCrmListings(prisma, sellerId)
    const matches = (await readCrmPlatformEvents(prisma, sellerId, listings))
      .filter((item) => item.kind === kind && item.id === eventId && (!propertyKey || item.propertyKey === propertyKey))
    const event = matches.length === 1 ? matches[0] : null
    if (!event) return res.sendStatus(404)
    const deal = await importIntake(prisma, sellerId, event, dealId)
    return deal ? res.json(deal) : res.sendStatus(409)
  }))

  router.use((error, _req, res, next) => {
    if (res.headersSent) return next(error)
    if (error instanceof z.ZodError || error.status === 400) return res.sendStatus(400)
    if (error.status === 413) return res.sendStatus(413)
    if (error.code === 'P2003') return res.sendStatus(404)
    console.error('[seller-crm]', error.code || error.name)
    return res.sendStatus(500)
  })
}
