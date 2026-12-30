import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { sellerStats, sellerBuyerRows, sellerBuyerBookings, sellerDeadlines, sellerCalendarRows, sellerCardListings, filterSellerListings, localInput } from './sellerStudio.js'

const now = +new Date('2026-12-25T10:00:00')
const p = { key: 'properties_houses:2', moderation_status: 'approved', created_at: '2026-12-01' }
const e = {
  propertyKey: p.key,
  kind: 'booking',
  channel: 'test_drive',
  status: 'approved',
  buyerId: 2,
  buyerCountry: 'ES',
  date: '2026-12-24',
  endDate: '2026-12-25',
  createdAt: '2026-12-23',
}
const dates = (property, events = []) =>
  sellerDeadlines({ properties: [property], inbound: events }, now).map((d) => d.type)

test('calendar keeps open tasks and deadlines ahead of completed tasks and restores reopened tasks', () => {
  const early = { id: 1, kind: 'task', due_at: now, completed_at: now }
  const later = { id: 2, kind: 'viewing', due_at: now + 2000 }
  const done = { id: 3, kind: 'task', due_at: now + 1000, completed_at: now }
  const deadline = { type: 'drive', at: now + 3000 }
  const order = () =>
    sellerCalendarRows([later, done, early, { kind: 'note' }], [deadline]).map(
      (row) => row.task?.id ?? row.type,
    )
  assert.deepEqual(order(), [2, 'drive', 1, 3])
  early.completed_at = null
  assert.deepEqual(order(), [1, 2, 'drive', 3])
})

test('seller deadlines distinguish pre-auction, timer override, paid and unlisted properties', () => {
  const listing = { ...p, is_auction: 1, auction_end_date: '2026-12-29', test_timer_end_date: '2026-12-30' }
  assert.deepEqual(dates(listing), ['start'])
  assert.deepEqual(dates({ ...listing, test_timer_duration: 3 }), ['end'])
  assert.deepEqual(dates({ ...listing, auction_end_date: '2026-12-23' }), ['end'])
  assert.deepEqual(dates({ ...listing, buy_now_completed_at: '2026-12-23' }), [])
  assert.deepEqual(dates({ ...listing, moderation_status: 'pending' }), [])
  assert.deepEqual(dates(p), [])
  assert.deepEqual(dates(p, [e]), ['drive'])
  assert.deepEqual(dates(p, [{ ...e, endDate: '2026-12-24' }]), [])
  assert.deepEqual(dates(p, [{ ...e, kind: 'winner', stage: 'working', dueAt: '2026-12-29' }]), ['deposit'])
  assert.deepEqual(dates(p, [{ ...e, kind: 'winner', stage: 'reserved', dueAt: '2026-12-29' }]), [])
  assert.equal(localInput(now), '2026-12-25T10:00')
})

test('price review requires 45 full days since both publication and the last buyer action', () => {
  const cutoff = now - 45 * 86400000
  const listing = { ...p, created_at: cutoff }
  assert.deepEqual(dates(listing), ['review'])
  assert.deepEqual(dates({ ...p, created_at: cutoff + 1 }), [])
  assert.deepEqual(dates(listing, [{ ...e, stage: 'lost', status: 'cancelled' }]), [])
  const bid = { ...e, kind: 'bid', createdAt: cutoff }
  assert.deepEqual(dates(listing, [bid]), ['review'])
  assert.deepEqual(dates(listing, [{ ...bid, createdAt: cutoff + 1 }, bid]), [])
  assert.deepEqual(dates(listing, [{ ...e, propertyKey: 'properties_houses:9' }]), ['review'])
  assert.deepEqual(dates({ ...listing, moderation_status: 'pending' }), [])
  assert.deepEqual(dates({ ...listing, buy_now_completed_at: now }), [])
  assert.deepEqual(dates(listing, [{ ...e, kind: 'reservation', stage: 'reserved', createdAt: cutoff }]), [])
})

test('buyer interest chart counts events once, across channels and calendar boundaries', () => {
  const data = sellerStats(
    [
      e,
      { ...e, channel: 'auction' },
      { ...e, buyerId: 3, createdAt: '2026-12-19' },
      { ...e, createdAt: '2026-12-18T23:59' },
      { ...e, createdAt: '2026-12-26' },
    ],
    7,
    now,
  )
  assert.equal(sellerStats([{ ...e, createdAt: '2026-12-25T18:00' }], 7, now).total, 1)
  assert.equal(data.total, 3)
  assert.deepEqual(data.channels, [
    ['test_drive', 2],
    ['auction', 1],
  ])
  assert.equal(data.buyers.length, 2)
  assert.equal(
    data.bins.reduce((a, b) => a + b),
    data.total,
  )
  assert.deepEqual(sellerStats([], 7, now).buyers, [])
})

test('buyer rows count unique people by ISO country and respect the active channel', () => {
  const { buyers } = sellerStats([
    { ...e, buyerCountry: null },
    { ...e, buyerCountry: 'Австрия', channel: 'auction' },
    { ...e, buyerId: 3, buyerCountry: 'AT' },
    { ...e, buyerId: 4, buyerCountry: 'Аландские острова' },
    { ...e, buyerId: 5, buyerCountry: 'invalid' },
    { ...e, buyerId: 6, buyerCountry: '' },
  ], 7, now)
  assert.deepEqual(sellerBuyerRows(buyers).regions, [['AT', 2], [null, 2], ['AX', 1]])
  const filtered = sellerBuyerRows(buyers, 'auction')
  assert.deepEqual(filtered.regions, [['AT', 1]])
  assert.deepEqual(filtered.rows.map((b) => [b.id, b.events.length]), [[2, 1]])
  assert.equal(buyers[0].events.length, 2)
})

test('buyer chat only uses actual bookings for this buyer, newest first, independent of chart dates', () => {
  const events = [
    { ...e, id: 1, createdAt: '2026-10-10' },
    { ...e, id: 2, buyerId: 3 },
    { ...e, id: 3, kind: 'bid' },
    { ...e, id: 4, kind: 'reservation', buyerId: 4 },
    { ...e, id: 5 },
    { ...e, id: null },
  ]
  assert.deepEqual(sellerBuyerBookings(events, 2).map((b) => b.id), [5, 1])
  assert.deepEqual(sellerBuyerBookings(events, 4), [])
  assert.deepEqual(sellerBuyerBookings(events, 5), [])
})

test('studio and conversation stay in sync on web and mobile in all seven locales', async () => {
  const web = new URL('../', import.meta.url)
  const mobile = new URL('../../apps/client/src/legacy/', import.meta.url)
  const read = (root, f) => readFile(new URL(f, root), 'utf8')
  for (const file of [
    'components/AuctionPropertyCard.jsx',
    'components/BookingConversation.jsx',
    'components/BookingConversation.css',
    'pages/SellerStudioFlows.jsx',
    'pages/SellerDriveCalendar.jsx',
    'pages/SellerDriveDrawer.jsx',
    'pages/SellerDriveDrawer.css',
    'pages/SellerDriveCalendar.css',
    'utils/sellerDriveCalendar.js',
    'pages/SellerPayments.jsx',
    'pages/SellerPayments.css',
    'utils/sellerPaymentDays.js',
    'pages/SellerRevenue.jsx',
    'pages/SellerRevenueDownload.jsx',
    'pages/SellerRevenue.css',
    'utils/sellerRevenue.js',
    'pages/SellerTools.jsx',
    'pages/SellerTools.css',
    'pages/SellerPromotion.jsx',
    'pages/SellerPromotion.css',
    'pages/SellerPublish.jsx',
    'pages/SellerPublish.css',
    'pages/OwnerAddPropertyVerificationStep.jsx',
    'pages/OwnerAddPropertyDocumentsStep.jsx',
    'components/OapListingFeeDrawer.jsx',
    'components/OapListingFeeDrawer.css',
    'components/OapAddPropertyMobileMedia.jsx',
    'components/SellerMediaGallery.jsx',
    'components/Footer.jsx',
    'utils/oapPricingValidation.js',
    'utils/oapPublishProperty.js',
    'pages/SellerStudioFlows.css',
    'utils/sellerDeckPdf.js',
    'utils/sellerDeckRender.js',
    'pages/SellerDeckStudio.jsx',
    'pages/SellerDeckStudio.css',
    'pages/OwnerTestPage.jsx',
    'pages/OwnerProfileTestPage.jsx',
    'pages/OwnerValuationPage.jsx',
    'pages/OwnerValuationPage.css',
    'pages/OwnerSubscriptionsTestPage.jsx',
    'pages/OwnerSubscriptionsTestPage.mobile.css',
    'pages/OwnerPropertiesTestPage.jsx',
    'pages/OwnerAddPropertyTestPage.jsx',
    'pages/OwnerPluginsPage.jsx',
    'pages/OwnerAssistantTestPage.jsx',
    'pages/ownerTestLegacyRedirects.jsx',
    'components/OwnerCabinetOnboardingDrawer.jsx',
    'components/OwnerCabinetOnboardingDrawer.css',
    'pages/SellerStudioPage.jsx',
    'pages/SellerStudioPage.css',
    'pages/SellerPortfolio.jsx',
    'pages/SellerPortfolio.css',
    'utils/listingBoost.js',
    'utils/sellerStudio.js',
    'components/SellerTaskTimer.jsx',
    'components/SellerTaskTimer.css',
    'utils/sellerTaskTimer.js',
    'services/sellerCrmApi.js',
  ]) {
    assert.equal(await read(web, file), await read(mobile, file))
  }
  const heroes = ['promotion', 'valuation', 'deck', 'subscriptions', 'revenue'].map(name => name + '-hero.webp')
  const shortcuts = ['welcome', 'deals', 'stay'].map(name => 'shortcuts/' + name + '.webp')
  const stepArt = ['description', 'address', 'params', 'photos', 'pricing', 'documents', 'review']
    .map(name => 'steps/' + name + '.webp')
  const studio = await read(web, 'pages/SellerStudioPage.jsx')
  assert.deepEqual(studio.match(/shortcuts\/[a-z-]+\.webp/g), shortcuts)
  for (const name of [...heroes, ...shortcuts, ...stepArt, 'parameters.webp', 'document-icons.webp', 'portfolio-hero.webp', 'price-review.webp', 'boost-rocket.svg', 'boost-plane.svg']) {
    const path = 'public/images/seller-studio/' + name
    assert.deepEqual(
      await readFile(new URL('../../' + path, import.meta.url)),
      await readFile(new URL('../../apps/client/' + path, import.meta.url)),
      path,
    )
  }
  let keys
  for (const locale of ['ru', 'en', 'de', 'es', 'fr', 'pl', 'sv']) {
    const file = 'i18n/locales/mainPage/' + locale + '.json'
    const { sellerStudio: dict, ownerValuation } = JSON.parse(await read(web, file))
    const legacy = JSON.parse(await read(mobile, file))
    assert.deepEqual(dict, legacy.sellerStudio)
    for (const key of ['docsCount', 'docsLimit', 'docsTotalLimit']) assert.ok(dict[key]?.trim())
    assert.ok(dict.sellNow.title.trim() && dict.sellNow.info.trim())
    for (const mode of ['auction', 'shares']) {
      assert.ok(dict.sellNow[mode].how.trim() && dict.sellNow[mode].price.trim())
    }
    for (const mode of ['auction', 'shares', 'debt', 'development']) {
      for (const section of ['how', 'benefit', 'audience']) {
        assert.ok(dict.saleGuide[section].trim())
        assert.ok(dict.saleGuide[mode][section].trim(), locale + ' ' + mode + ' ' + section)
      }
      if (mode !== 'development') assert.ok(dict.saleGuide[mode].combinedHow.trim())
    }
    assert.deepEqual(ownerValuation.studioForm, legacy.ownerValuation.studioForm)
    assert.deepEqual(ownerValuation.market, legacy.ownerValuation.market)
    for (const key of ['newProperty', 'description', 'example', 'submit']) {
      assert.ok(ownerValuation.studioForm[key]?.trim(), locale + ': ' + key)
    }
    keys ??= Object.keys(dict)
    assert.deepEqual(Object.keys(dict), keys)
    if (locale !== 'ru') assert.doesNotMatch(JSON.stringify(dict), /[а-яё]/i)
  }
})

test('subscription dates distinguish renewal, expiration and an inactive account', () => {
  const state = { properties: [], inbound: [], billing: { status: 'active', end: '2026-12-30', plan: 'pro' } }
  assert.equal(sellerDeadlines(state, now)[0].type, 'renew')
  state.billing.cancel = true
  assert.equal(sellerDeadlines(state, now)[0].type, 'expires')
  state.billing.status = 'canceled'
  assert.equal(sellerDeadlines(state, now).length, 0)
  assert.deepEqual(dates(p, [{ ...e, status: 'confirmed' }]), ['drive'])
})

test('PDF export has an indexed page tree and real raster images', async () => {
  const { assembleDeckPdf } = await import('./sellerDeckPdf.js')
  const sharp = (await import('sharp')).default
  const jpeg = await sharp(new URL('../../public/images/seller-studio/hero2.webp', import.meta.url).pathname)
    .resize(180, 240)
    .jpeg()
    .toBuffer()
  const page = { jpeg, width: 180, height: 240 }
  const landscape = assembleDeckPdf([{width:1600,height:900,jpeg}])
  const content = Buffer.from(await landscape.arrayBuffer()).toString('latin1')
  assert.match(content, /MediaBox \[0 0 960 540\]/)
  assert.match(content, /960 0 0 540 0 0 cm/)
  const blob = assembleDeckPdf([page, page])
  const pdf = Buffer.from(await blob.arrayBuffer()).toString('latin1')
  assert.equal(blob.type, 'application/pdf')
  assert.ok(pdf.includes('/Count 2'))
  assert.equal(pdf.match(/\/Subtype \/Image/g).length, 2)
  const offset = Number(pdf.match(/startxref\n(\d+)/)[1])
  assert.equal(pdf.slice(offset, offset + 4), 'xref')
  const xref = pdf.slice(offset).split('\n')
  for (let i = 1; i <= 8; i++) assert.ok(pdf.slice(Number(xref[i + 2].slice(0, 10))).startsWith(i + ' 0 obj'))
})

test('seller auction dates keep the chosen day across time zones and daylight saving time', async () => {
  const { createServer } = await import('vite')
  const vite = await createServer({
    configFile: false,
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  })
  const original = process.env.TZ
  try {
    const { getMinAuctionEndDate, getTodayDateString } = await vite.ssrLoadModule(
      '/src/utils/oapPricingValidation.js',
    )
    for (const zone of ['Europe/Madrid', 'America/New_York', 'Asia/Tokyo']) {
      process.env.TZ = zone
      const now = new Date()
      assert.equal(getTodayDateString(), localInput(now).slice(0, 10))
      assert.equal(getMinAuctionEndDate('2026-12-25', 6, 0), '2027-06-25')
      assert.equal(getMinAuctionEndDate('2026-12-25'), '2027-04-09')
    }
  } finally {
    if (original === undefined) delete process.env.TZ
    else process.env.TZ = original
    await vite.close()
  }
})

test('seller filters use the base sale format and search across title and location before limiting cards', () => {
  const sale = { title: 'Вилла', location: 'Марбелья', sale_type: 'sale' }
  const debt = { sale_type: 'debt', is_auction: 1 }
  const shares = { sale_type: 'shares_buy_now' }
  const auction = { sale_type: 'auction_buy_now', title: 'Вилла', location: 'Аликанте' }
  const rows = [sale, debt, shares, auction]
  assert.deepEqual(filterSellerListings(rows, 'all', ' виЛЛа '), [sale, auction])
  assert.deepEqual(filterSellerListings(rows, 'auction', ''), [auction])
  assert.deepEqual(filterSellerListings(rows, 'shares', ''), [shares])
  assert.deepEqual(filterSellerListings(rows, 'debt', ''), [debt])
  assert.deepEqual(filterSellerListings(rows, 'buy_now', 'марбелья'), [sale])
  assert.deepEqual(filterSellerListings(rows, 'auction', 'марбелья'), [])
  assert.deepEqual(filterSellerListings([...Array(8).fill(sale), auction], 'all', 'аликант'), [auction])
})

test('seller slider limits listings and matches bids by table and id, without timers for pending listings', () => {
  const auction = { ...p, is_auction: 1, auction_end_date: '2099-01-01', auction_starting_price: 51000 }
  const apartment = { ...auction, key: 'properties_apartments:2' }
  const pending = { ...auction, key: 'properties:3', moderation_status: 'pending', test_timer_end_date: '2099-02-01' }
  const properties = [auction, apartment, pending, ...[4, 5, 6, 7].map(id => ({ ...p, key: 'properties:' + id }))]
  const cards = sellerCardListings(
    properties,
    [
      { kind: 'bid', status: 'leading_bid', propertyKey: auction.key, amount: 61000 },
      { kind: 'bid', status: 'bid_placed', propertyKey: auction.key, amount: 59000 },
      { kind: 'reservation', propertyKey: apartment.key, amount: 101000 },
    ],
    6,
  )
  assert.equal(cards.length, 6)
  assert.deepEqual(sellerCardListings(properties, []).map(row => row.key), properties.map(row => row.key))
  assert.equal(cards[0].currentBid, 61000)
  assert.equal(cards[1].source_table, 'properties_apartments')
  assert.equal(cards[1].currentBid, undefined)
  assert.equal(cards[1].auction_starting_price, 51000)
  assert.equal(cards[2].isAuction, false)
  assert.equal(cards[2].auction_end_date, null)
  assert.equal(cards[2].test_timer_end_date, null)
  assert.deepEqual(sellerCardListings([], []), [])
})

test('promotion discount compares the same duration without changing checkout prices', async () => {
  const { boostPrices, boostPlanDetails } = await import('./listingBoost.js')
  assert.deepEqual(boostPlanDetails(15), { daily: 127, comparison: 1900, discount: 0 })
  assert.deepEqual(boostPlanDetails(45), { daily: 87, comparison: 5700, discount: 32 })
  assert.deepEqual(boostPrices, { 15: 1900, 45: 3900 })
})

test('promotion guide renders both plan prices before positions load in every locale', async (t) => {
  const { createServer } = await import('vite')
  const { createElement: h } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { StaticRouter } = await import('react-router-dom/server.js')
  const { I18nextProvider } = await import('react-i18next')
  const { createInstance } = await import('i18next')
  const { boostPrices } = await import('./listingBoost.js')
  const vite = await createServer({
    configFile: false,
    esbuild: { jsx: 'automatic' },
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  })
  t.after(() => vite.close())
  const { default: Promotion } = await vite.ssrLoadModule('/src/pages/SellerPromotion.jsx')
  for (const lang of ['ru', 'en', 'de', 'es', 'fr', 'pl', 'sv']) {
    const file = new URL('../i18n/locales/mainPage/' + lang + '.json', import.meta.url)
    const translation = JSON.parse(await readFile(file, 'utf8'))
    const i18n = createInstance()
    await i18n.init({ lng: lang, resources: { [lang]: { translation } } })
    const money = (amount, currency) => new Intl.NumberFormat(lang, { style: 'currency', currency }).format(amount)
    const studio = { lang, data: {}, properties: [], money }
    const html = renderToStaticMarkup(
      h(
        StaticRouter,
        { location: '/owner-test?tab=promotion' },
        h(I18nextProvider, { i18n }, h(Promotion, { studio })),
      ),
    )
    assert.doesNotMatch(html, /{{|}}/)
    for (const days of [15, 45]) assert.ok(html.includes(money(boostPrices[days] / 100, 'EUR')), lang)
  }
})

test('tools show all three plans, with the seller’s plan first and no invented expiry', async (t) => {
  const { createServer } = await import('vite')
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { createInstance } = await import('i18next')
  const vite = await createServer({
    configFile: false,
    esbuild: { jsx: 'automatic' },
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  })
  t.after(() => vite.close())
  const { default: Tools } = await vite.ssrLoadModule('/src/pages/SellerTools.jsx')
  const translation = JSON.parse(await readFile(new URL('../i18n/locales/mainPage/ru.json', import.meta.url)))
  const i18n = createInstance()
  await i18n.init({ lng: 'ru', resources: { ru: { translation } } })
  const render = (data) => renderToStaticMarkup(createElement(Tools, {
    studio: { t: i18n.t.bind(i18n), lang: 'ru', data, now, label: (id) => id },
  }))
  const guest = render({})
  assert.doesNotMatch(guest, /aria-current|Действует до/)
  const paths = [...guest.matchAll(/src="[^"]*images\/seller-studio\/([^"]+.webp)"/g)].map((match) => match[1])
  assert.equal(new Set(paths).size, 14)
  for (const name of paths) {
    const path = 'public/images/seller-studio/' + name
    assert.deepEqual(await readFile(new URL('../../' + path, import.meta.url)),
      await readFile(new URL('../../apps/client/' + path, import.meta.url)), name)
  }
  const proTools = ['deck', 'report', 'forecast']
  const vipTools = ['assistant', 'plugins']
  for (const [plan, id, locked] of [
    ['standard', 'standard', [...proTools, ...vipTools]],
    ['premium', 'pro', vipTools],
    ['corporate', 'institutional', []],
  ]) {
    const html = render({ sellerId: 7, billing: { status: 'active', end: '2028-07-31', plan } })
    assert.equal(html.match(/st-plan--([a-z]+)/)[1], id)
    assert.equal(html.match(/aria-current="true"/g).length, 1)
    assert.match(html, /Действует до 31.07.2028/)
    assert.ok(html.includes((11 - locked.length) + ' из 11 инструментов'))
    assert.equal((html.match(/data-requires=/g) || []).length, locked.length)
    assert.doesNotMatch(html, /disabled=/)
    for (const tool of locked) {
      const minPlan = vipTools.includes(tool) ? 'institutional' : 'pro'
      assert.ok(html.includes('aria-labelledby="sf-name-' + tool + '" data-requires="' + minPlan + '"'))
    }
  }
  assert.doesNotMatch(render({ sellerId: 7, billing: { status: 'canceled', end: '2025-03-10' } }), /Действует до/)
})

async function loadSellerPublish(t) {
  const { createServer } = await import('vite')
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const vite = await createServer({
    configFile: false,
    esbuild: { jsx: 'automatic' },
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  })
  t.after(() => vite.close())
  const { default: Publish } = await vite.ssrLoadModule('/src/pages/SellerPublish.jsx')
  return (props) => renderToStaticMarkup(createElement(Publish, {
    studio: { t: (key) => key, assets: '/images/seller-studio/' },
    ...props,
  }))
}

test('seller pricing offers only listing currencies and keeps the valuation in euros', async (t) => {
  const render = await loadSellerPublish(t)
  const currencies = ['USD', 'EUR', 'GBP', 'AED']
  for (const listingCurrency of currencies) {
    const html = render({
      mobileScreen: 6,
      form: { listingMode: 'shares', listingCurrency },
      validatePricingStep: () => ({}),
    })
    const choices = html.split('class="sp-param-options"')[1].split('</dialog>')[0]
    assert.equal((choices.match(/<button /g) || []).length, currencies.length)
    assert.equal((choices.match(/aria-pressed="true"/g) || []).length, 1)
    assert.ok(choices.includes('aria-pressed="true"><span class="sp-currency-coin" data-code="' + listingCurrency + '"'))
    for (const code of currencies) assert.ok(choices.includes('currencyName_' + code))
    assert.equal(html.includes('sy-card sp-guide'), listingCurrency === 'EUR')
  }
})

test('seller strategy fan centers the saved mode and keeps combined options on their base card', async (t) => {
  const render = await loadSellerPublish(t)
  for (const [mode, combined] of [
    ['auction', 'auction_buy_now'],
    ['shares', 'shares_buy_now'],
    ['debt', 'debt_auction'],
    ['development'],
  ]) {
    for (const listingMode of [mode, combined].filter(Boolean)) {
      const html = render({ mobileScreen: 5, form: { listingMode } })
      const cards = html.match(/<button [^>]*role="radio"[^>]*>/g)
      assert.doesNotMatch(html, /sp-step-heading/)
      assert.equal(cards.length, 4)
      assert.doesNotMatch(html, /sp-option-sale/)
      const how = listingMode === combined ? 'combinedHow' : 'how'
      for (const field of [how, 'benefit', 'audience']) {
        assert.ok(html.includes('<dd>sellerStudio.saleGuide.' + mode + '.' + field + '</dd>'))
      }
      const checked = cards.filter((tag) => tag.includes('aria-checked="true"'))
      assert.equal(checked.length, 1)
      assert.ok(checked[0].includes('sp-option-' + mode + '"'), listingMode)
      assert.match(checked[0], /data-offset="0"/)
      assert.match(checked[0], /tabindex="0"/i)
      const toggle = html.match(/<button [^>]*role="switch"[^>]*>/)?.[0]
      if (mode === 'auction' || mode === 'shares') {
        assert.match(html, /sellerStudio\.sellNow\.title/)
        assert.match(html, /<\/button><button [^>]*aria-label="sellerStudio.sellNow.info" aria-haspopup="dialog"/)
      } else {
        assert.doesNotMatch(html, /sp-sell-info/)
      }
      if (combined) assert.ok(toggle.includes('aria-checked="' + (listingMode === combined) + '"'))
      else assert.equal(toggle, undefined)
    }
  }
  const oldDraft = render({ mobileScreen: 5, form: { listingMode: 'sale' } })
  assert.doesNotMatch(oldDraft, /sp-option-sale|aria-checked="true"/)
  assert.match(oldDraft, /oap_err_listingMode/)
  assert.match(oldDraft, /class="sy-pill black" disabled/)
})

test('seller gallery keeps the cover first, offers both upload sources and respects media limits', async (t) => {
  const { createServer } = await import('vite')
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const { createInstance } = await import('i18next')
  const { I18nextProvider } = await import('react-i18next')
  const i18n = createInstance()
  await i18n.init({ lng: 'en', resources: { en: { translation: {} } } })
  const vite = await createServer({
    configFile: false,
    esbuild: { jsx: 'automatic' },
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  })
  t.after(() => vite.close())
  const { default: Gallery } = await vite.ssrLoadModule('/src/components/SellerMediaGallery.jsx')
  const render = (photos, videos) => renderToStaticMarkup(createElement(I18nextProvider, { i18n },
    createElement(Gallery, { photos, videos, maxPhotos: 2, maxVideos: 1 })))
  const empty = render([], [])
  assert.match(empty, /oap_journeyMediaAddCard/)
  assert.match(empty, /oap_journeyMediaVideoEmpty/)
  const photos = [{ id: 'a', preview: '/villa.jpg' }, { id: 'b', preview: '/pool.jpg' }]
  const videos = [{ id: 'c', url: '/walkthrough.mp4', type: 'file' }]
  const gallery = render(photos, [])
  assert.match(gallery, /sp-media-preview"><img src="\/villa.jpg"/)
  assert.match(gallery, /sp-media-add[\s\S]*sp-media-thumbs/)
  assert.match(gallery, /sellerStudio.cover/)
  const full = render([...photos].reverse(), videos)
  assert.match(full, /sp-media-preview"><img src="\/pool.jpg"/)
  assert.doesNotMatch(full, /sp-media-add/)
  const onlyVideo = render([], videos)
  assert.match(onlyVideo, /sp-media-preview"><video/)
  assert.match(onlyVideo, /oap_publishPhotoRequired/)
  assert.doesNotMatch(onlyVideo, /sp-media-cover/)
})

test('deck picker shows four styles, one selection and only the requested preview pages', async (t) => {
  const { createServer } = await import('vite')
  const { createElement } = await import('react')
  const { renderToStaticMarkup } = await import('react-dom/server')
  const vite = await createServer({
    configFile: false,
    esbuild: { jsx: 'automatic' },
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  })
  t.after(() => vite.close())
  const { TemplatePicker } = await vite.ssrLoadModule('/src/pages/SellerDeckStudio.jsx')
  const render = (images, topics, busy = false) => renderToStaticMarkup(createElement(TemplatePicker, {
    t: (key) => key, title: 'Seaside home', template: 'atlas', images, topics, busy,
  }))
  const html = render([{ url: '/front.webp' }, { url: '/garden.webp' }], [{ title: 'Layout' }])
  assert.equal((html.match(/aria-pressed=/g) || []).length, 4)
  assert.equal((html.match(/aria-pressed="true"/g) || []).length, 1)
  assert.match(html, /aria-pressed="true" aria-label="Atlas"/)
  assert.match(html, /src="\/front.webp"/)
  assert.match(html, /src="\/garden.webp"/)
  assert.equal((html.match(/aria-haspopup="dialog"/g) || []).length, 2)
  const empty = render([], [], true)
  assert.doesNotMatch(empty, /<img/)
  assert.equal((empty.match(/<canvas/g) || []).length, 5)
  assert.equal((empty.match(/<button[^>]*disabled/g) || []).length, 5)
})
