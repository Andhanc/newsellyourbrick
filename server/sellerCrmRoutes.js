import { attachSellerDeck } from './services/sellerDeck.js'
import { attachListingBoosts } from './services/listingBoosts.js'
import { attachPriceReview } from './services/sellerPriceReview.js'
import { attachBookingConversation } from './services/bookingConversation.js'
import { attachSellerWhatsApp } from './services/sellerWhatsApp.js'
import express from 'express'
import { z } from 'zod'
import {
  crmEventKey,
  crmIntakeKey,
  crmPlatformKinds,
  readCrmListings,
  readCrmPlatformEvents,
  attachPaidStays,
} from './services/sellerCrmPlatform.js'

const stages = ['new', 'working', 'viewing', 'negotiation', 'reserved', 'won', 'lost']
const id = z
  .union([z.number(), z.string().regex(/^[1-9]\d{0,9}$/)])
  .pipe(z.coerce.number().int().positive().max(2147483647))
const shortText = z.string().trim().min(1).max(180)
const optionalText = z.string().trim().max(180).nullish()
const contactReference = { id: true, buyer_id: true }
const propertyInput = z.strictObject({
  title: shortText,
  location: optionalText,
  price: z.number().min(0).max(1e12).nullish(),
  currency: z.enum(['EUR', 'USD', 'GBP', 'PLN', 'SEK']).default('EUR'),
})
const propertyKeyInput = z
  .string()
  .regex(/^(crm|properties|properties_apartments|properties_houses):[1-9]\d{0,9}$/)
  .nullish()
const dealInput = z.strictObject({
  title: shortText,
  contact_id: id,
  property_key: propertyKeyInput,
  stage: z.enum(stages).default('new'),
})
const timerInput = z.strictObject({
  minutes: z.number().int().min(1).max(365 * 1440 + 1439),
  mode: z.enum(['push', 'sound']),
  locale: z.enum(['ru', 'en', 'de', 'es', 'fr', 'pl', 'sv']),
})

function activitySchedule(dueAt, timer) {
  return {
    due_at: timer ? new Date(Date.now() + timer.minutes * 60000) : dueAt ? new Date(dueAt) : null,
    timer_minutes: timer?.minutes ?? null,
    timer_mode: timer?.mode ?? null,
    timer_locale: timer?.locale ?? null,
    timer_notified_at: null,
  }
}

const activityInput = z
  .strictObject({
    deal_id: id.nullish(),
    kind: z.enum(['task', 'call', 'viewing', 'note']),
    title: z.string().trim().min(1).max(1600),
    due_at: z.iso.datetime().nullish(),
    timer: timerInput.optional(),
  })
  .refine((data) => (data.kind === 'note' ? !data.due_at && !data.timer && !!data.deal_id : !!data.due_at !== !!data.timer))

const projectKey = z.string().regex(/^(properties|properties_apartments|properties_houses):[1-9]\d{0,9}$/)
const cash = z.number().min(0).max(1e12)
const projectInput = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('forecast'),
    propertyKey: projectKey,
    content: z.strictObject({ price: cash, fee: z.number().min(0).max(100), cost: cash }),
  }),
  z.strictObject({
    kind: z.literal('deck'),
    propertyKey: projectKey,
    content: z.strictObject({
      title: shortText,
      description: z.string().max(800),
      style: z.enum(['light', 'dark', 'magazine']),
      photos: z.array(z.number().int().min(0).max(19)).max(20),
      price: z.boolean(),
      location: z.boolean(),
    }),
  }),
])

async function hasProperty(prisma, sellerId, key) {
  if (!key) return true
  const [table, rawId] = key.split(':')
  const propertyId = id.safeParse(rawId).data
  if (!propertyId) return false
  const property =
    table === 'crm'
      ? await prisma.seller_crm_properties.findFirst({
          where: { id: propertyId, seller_id: sellerId },
          select: { id: true },
        })
      : await prisma[table].findFirst({ where: { id: propertyId, user_id: sellerId }, select: { id: true } })
  return Boolean(property)
}

async function importIntake(prisma, sellerId, event, dealId) {
  const key = crmIntakeKey(event)
  const where = { seller_id_intake_key: { seller_id: sellerId, intake_key: key } }
  const run = () =>
    prisma.$transaction(async (tx) => {
      const existing = await tx.seller_crm_deals.findUnique({ where })
      if (existing) return !dealId || existing.id === dealId ? existing : null

      if (dealId) {
        const deal = await tx.seller_crm_deals.findFirst({
          where: { id: dealId, seller_id: sellerId, intake_key: null },
          include: { contact: { select: { buyer_id: true } } },
        })
        if (
          !deal ||
          (deal.property_key && event.propertyKey && deal.property_key !== event.propertyKey) ||
          (deal.contact.buyer_id && event.buyerId && deal.contact.buyer_id !== event.buyerId)
        )
          return null
        const { count } = await tx.seller_crm_deals.updateMany({
          where: { id: deal.id, seller_id: sellerId, intake_key: null },
          data: { intake_key: key, property_key: deal.property_key || event.propertyKey },
        })
        return count ? tx.seller_crm_deals.findUnique({ where: { id: deal.id } }) : null
      }

      const contactData = {
        seller_id: sellerId,
        buyer_id: event.buyerId,
        name: `#${event.buyerId || event.id}`,
      }
      const contact = event.buyerId
        ? await tx.seller_crm_contacts.upsert({
            where: { seller_id_buyer_id: { seller_id: sellerId, buyer_id: event.buyerId } },
            create: contactData,
            update: {},
          })
        : await tx.seller_crm_contacts.create({ data: contactData })

      return tx.seller_crm_deals.create({
        data: {
          seller_id: sellerId,
          contact_id: contact.id,
          property_key: event.propertyKey,
          intake_key: key,
          title: event.title,
          stage: event.stage,
        },
      })
    })
  try {
    return await run()
  } catch (error) {
    if (error.code !== 'P2002') throw error
    return run()
  }
}

export function registerSellerCrmRoutes(app, { getPrisma, resolveSession, createSellerBillingPortal, getStripe, whatsAppReady }) {
  const router = express.Router()
  const handle = (handler) => (req, res, next) => Promise.resolve(handler(req, res)).catch(next)
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store')
    const buyerSession = /^\/test-drive\/[1-9]\d*\/messages$/.test(req.path) && req.query.side === 'buyer'
    res.locals.buyerSession = buyerSession
    resolveSession(req, buyerSession ? 'buyer' : 'seller')
      .then((session) => {
        if (!session) return res.sendStatus(401)
        const seller = id.safeParse(session.user?.id)
        if (
          !seller.success ||
          !(buyerSession ? ['buyer', 'client'] : ['seller', 'owner']).includes(session.user.role) ||
          Number(session.user.is_blocked) === 1
        ) {
          return res.sendStatus(403)
        }
        res.locals.sellerId = seller.data
        return next()
      })
      .catch(next)
  })
  app.use('/api/seller/crm', router)

  router.use('/deck/analyze', express.json({ limit: '600kb' }))
  router.use(express.json({ limit: '12kb' }))
  attachSellerDeck(router, getPrisma, handle)

  attachListingBoosts(router, getPrisma, handle, getStripe)
  attachPriceReview(router, getPrisma, handle)
  attachBookingConversation(router, getPrisma, handle)
  attachSellerWhatsApp(router, getPrisma, handle, whatsAppReady)
  router.post(
    '/billing-portal',
    handle(async (req, res) => {
      z.strictObject({}).parse(req.body)
      const account = await getPrisma().stripe_subscription_state.findUnique({
        where: { user_id: res.locals.sellerId },
        select: { stripe_customer_id: true },
      })
      if (!account?.stripe_customer_id) return res.sendStatus(404)
      const url = await createSellerBillingPortal(req, account.stripe_customer_id)
      return url ? res.json({ url }) : res.sendStatus(503)
    }),
  )
  router.post(
    '/projects',
    handle(async (req, res) => {
      const prisma = getPrisma()
      const { kind, propertyKey, content } = projectInput.parse(req.body)
      const seller_id = res.locals.sellerId
      if (!(await hasProperty(prisma, seller_id, propertyKey))) return res.sendStatus(404)
      const key = { seller_id, property_key: propertyKey, kind }
      const result = await prisma.seller_studio_projects.upsert({
        where: { seller_id_property_key_kind: key },
        create: { ...key, content },
        update: { content, updated_at: new Date() },
      })
      res.json(result)
    }),
  )
  router.get(
    '/wallet',
    handle(async (_req, res) => {
      const prisma = getPrisma()
      const seller_id = res.locals.sellerId
      const [account, history, requests] = await prisma.$transaction([
        prisma.users.findUnique({ where: { id: seller_id }, select: { deposit_amount: true } }),
        prisma.transactions.findMany({
          where: { user_id: seller_id },
          select: { id: true, amount: true, created_at: true },
          orderBy: { id: 'desc' },
          take: 100,
        }),
        prisma.seller_withdrawal_requests.findMany({
          where: { seller_id },
          orderBy: { id: 'desc' },
          take: 100,
        }),
      ])
      if (!account) return res.sendStatus(404)
      res.json({ balance: account.deposit_amount || 0, history, requests })
    }),
  )
  // Record requests for review only. Never reduce a balance without a verified settlement.
  router.post(
    '/withdrawals',
    handle(async (req, res) => {
      const { cents } = z.strictObject({ cents: z.number().int().positive().max(2147483647) }).parse(req.body)
      const seller_id = res.locals.sellerId
      const row = await getPrisma().$transaction(
        async (tx) => {
          const account = await tx.users.findUnique({
            where: { id: seller_id },
            select: { deposit_amount: true },
          })
          if (!(Math.round((account?.deposit_amount || 0) * 100) >= cents)) return null
          return tx.seller_withdrawal_requests.create({ data: { seller_id, cents } })
        },
        { isolationLevel: 'Serializable' },
      )
      return row ? res.status(201).json(row) : res.sendStatus(409)
    }),
  )
  router.patch(
    '/withdrawals/:id',
    handle(async (req, res) => {
      z.strictObject({ status: z.literal('cancelled') }).parse(req.body)
      const { count } = await getPrisma().seller_withdrawal_requests.updateMany({
        where: { id: id.parse(req.params.id), seller_id: res.locals.sellerId, status: 'pending' },
        data: { status: 'cancelled' },
      })
      return count ? res.json({ ok: true }) : res.sendStatus(404)
    }),
  )
  router.get(
    ['/', '/workspace'],
    handle(async (_req, res) => {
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
        id: event.id,
        key: crmEventKey(event),
        caseKey: crmIntakeKey(event),
        buyerId: event.buyerId,
        kind: event.kind,
        status: event.status,
        stage: event.stage,
        channel: event.channel,
        title: event.title,
        propertyKey: event.propertyKey,
        date: event.date ?? null,
        endDate: event.endDate ?? null,
        dueAt: event.dueAt ?? null,
        deposit: event.deposit ?? null,
        amount: event.amount ?? null,
        currency: event.currency ?? null,
        quantity: event.quantity ?? null,
        createdAt: event.createdAt,
        updatedAt: event.updatedAt,
        buyerCountry: event.buyerCountry ?? null,
        dealId: dealByIntake.get(crmIntakeKey(event)) ?? null,
      }))
      const workspace = _req.path === '/workspace'
      if (workspace) await attachPaidStays(prisma, sellerId, inbound)
      const billing = workspace
        ? await prisma.stripe_subscription_state.findUnique({
            where: { user_id: sellerId },
            select: {
              current_period_end: true,
              cancel_at_period_end: true,
              status: true,
              plan_key: true,
              stripe_customer_id: true,
            },
          })
        : null
      const keys = listings.map((p) => p.key)
      const projects =
        workspace && keys.length
          ? await prisma.seller_studio_projects.findMany({
              where: { seller_id: sellerId, property_key: { in: keys }, kind: { in: ['forecast', 'deck'] } },
              select: { kind: true, property_key: true, content: true, updated_at: true },
            })
          : []
      res.json({
        ...(workspace && {
          projects,
          billing: billing
            ? {
                end: billing.current_period_end,
                cancel: !!billing.cancel_at_period_end,
                plan: billing.plan_key,
                status: billing.status,
                portal: !!billing.stripe_customer_id,
              }
            : null,
        }),
        sellerId,
        contacts,
        deals,
        activities,
        inbound,
        properties: [
          ...listings.map(
            ({
              id,
              key,
              title,
              price,
              location,
              photos,
              currency,
              editPending,
              rooms,
              bedrooms,
              floors,
              floor,
              total_floors,
              land_area,
              auction_starting_price,
              area,
              description,
              created_at,
              is_auction,
              auction_end_date,
              test_timer_duration,
              test_timer_end_date,
              moderation_status,
              buy_now_completed_at,
              reserved_until,
              debt,
              sale_type,
              property_type,
            }) => ({
              id,
              key,
              title,
              price,
              location,
              photos,
              currency,
              ...(workspace && {
                editPending,
                rooms: rooms || bedrooms,
                total_floors: total_floors || floors,
                floor,
                land_area,
                auction_starting_price,
                area,
                description,
                created_at,
                is_auction,
                auction_end_date,
                test_timer_duration,
                test_timer_end_date,
                moderation_status,
                buy_now_completed_at,
                reserved_until,
                debt,
                sale_type,
                property_type,
              }),
            }),
          ),
          ...manualProperties.map((row) => ({ ...row, key: `crm:${row.id}` })),
        ],
      })
    }),
  )

  router.post(
    '/properties',
    handle(async (req, res) => {
      const row = await getPrisma().seller_crm_properties.create({
        data: { ...propertyInput.parse(req.body), seller_id: res.locals.sellerId },
      })
      res.status(201).json(row)
    }),
  )

  router.patch(
    '/properties/:id',
    handle(async (req, res) => {
      const { count } = await getPrisma().seller_crm_properties.updateMany({
        where: { id: id.parse(req.params.id), seller_id: res.locals.sellerId },
        data: propertyInput.parse(req.body),
      })
      return count ? res.json({ ok: true }) : res.sendStatus(404)
    }),
  )

  router.post(
    '/deals',
    handle(async (req, res) => {
      const data = dealInput.parse(req.body)
      const prisma = getPrisma()
      const sellerId = res.locals.sellerId
      const [contact, property] = await Promise.all([
        prisma.seller_crm_contacts.findFirst({
          where: { seller_id: sellerId, id: data.contact_id },
          select: { id: true },
        }),
        hasProperty(prisma, sellerId, data.property_key),
      ])
      if (!contact || !property) return res.sendStatus(404)
      const row = await prisma.seller_crm_deals.create({ data: { ...data, seller_id: sellerId } })
      res.status(201).json(row)
    }),
  )

  router.patch(
    '/deals/:id',
    handle(async (req, res) => {
      const { stage } = z.strictObject({ stage: z.enum(stages) }).parse(req.body)
      const { count } = await getPrisma().seller_crm_deals.updateMany({
        where: { id: id.parse(req.params.id), seller_id: res.locals.sellerId },
        data: { stage },
      })
      return count ? res.json({ ok: true }) : res.sendStatus(404)
    }),
  )

  router.post(
    '/activities',
    handle(async (req, res) => {
      const { due_at, timer, ...data } = activityInput.parse(req.body)
      const prisma = getPrisma()
      const sellerId = res.locals.sellerId
      if (
        data.deal_id &&
        !(await prisma.seller_crm_deals.findFirst({
          where: { seller_id: sellerId, id: data.deal_id },
          select: { id: true },
        }))
      )
        return res.sendStatus(404)
      const row = await prisma.seller_crm_activities.create({
        data: { ...data, ...activitySchedule(due_at, timer), seller_id: sellerId },
      })
      res.status(201).json(row)
    }),
  )

  router.patch(
    '/activities/:id',
    handle(async (req, res) => {
      const data = z
        .strictObject({ completed: z.boolean().optional(), due_at: z.iso.datetime().optional(), timer: timerInput.optional() })
        .refine((patch) => !(patch.due_at && patch.timer) && (patch.completed !== undefined || patch.due_at || patch.timer))
        .parse(req.body)
      const { count } = await getPrisma().seller_crm_activities.updateMany({
        where: { id: id.parse(req.params.id), seller_id: res.locals.sellerId, kind: { not: 'note' } },
        data: {
          completed_at: data.completed === undefined ? undefined : data.completed ? new Date() : null,
          ...(data.timer || data.due_at ? activitySchedule(data.due_at, data.timer) : {}),
        },
      })
      return count ? res.json({ ok: true }) : res.sendStatus(404)
    }),
  )

  router.delete(
    '/activities/:id',
    handle(async (req, res) => {
      const { count } = await getPrisma().seller_crm_activities.deleteMany({
        where: { id: id.parse(req.params.id), seller_id: res.locals.sellerId, kind: { not: 'note' } },
      })
      return count ? res.json({ ok: true }) : res.sendStatus(404)
    }),
  )

  router.post(
    '/inbound/:kind/:id',
    handle(async (req, res) => {
      const kind = z.enum(crmPlatformKinds).parse(req.params.kind)
      const eventId = id.parse(req.params.id)
      const { dealId, propertyKey } = z
        .strictObject({ dealId: id.optional(), propertyKey: propertyKeyInput })
        .parse(req.body ?? {})
      const prisma = getPrisma()
      const sellerId = res.locals.sellerId
      const listings = await readCrmListings(prisma, sellerId)
      const matches = (await readCrmPlatformEvents(prisma, sellerId, listings)).filter(
        (item) =>
          item.kind === kind && item.id === eventId && (!propertyKey || item.propertyKey === propertyKey),
      )
      const event = matches.length === 1 ? matches[0] : null
      if (!event) return res.sendStatus(404)
      const deal = await importIntake(prisma, sellerId, event, dealId)
      return deal ? res.json(deal) : res.sendStatus(409)
    }),
  )

  router.use((error, _req, res, next) => {
    if (res.headersSent) return next(error)
    if (error instanceof z.ZodError || error.status === 400) return res.sendStatus(400)
    if (error.status === 413) return res.sendStatus(413)
    if (error.code === 'P2034' || error.code === 'P2002') return res.sendStatus(409)
    if (error.code === 'P2003') return res.sendStatus(404)
    console.error('[seller-crm]', error.code || error.name)
    return res.sendStatus(500)
  })
}
