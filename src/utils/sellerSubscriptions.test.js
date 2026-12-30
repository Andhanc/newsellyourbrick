import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createElement as h } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { I18nextProvider } from 'react-i18next'
import { createInstance } from 'i18next'
import { sellerPrice, sellerPlans, sellerUsd } from './sellerSubscriptions.js'

const source = path => readFile(new URL('../' + path, import.meta.url), 'utf8')

test('seller offer prices match USD checkout for both periods, including Standard cents', async () => {
  const checkout = await source('../server/stripeBilling.js')
  const annual = [[79.2, 950.4, 237.6], [392, 4704, 1176], [1200, 14400, 3600]]
  sellerPlans.forEach(({ id, monthly }, i) => {
    assert.match(checkout, new RegExp(id + ': \\{ name: [^,]+, monthlyUsd: ' + monthly + ' \\}'))
    assert.deepEqual(sellerPrice(monthly, 'monthly'), { perMonth: monthly, charge: monthly, saved: 0 })
    const { perMonth, charge, saved } = sellerPrice(monthly, 'yearly')
    assert.deepEqual([perMonth, charge, saved], annual[i])
    assert.equal(charge + saved, monthly * 12)
  })
  assert.equal(sellerUsd(950.4, 'en-US'), '$950.40')
  assert.match(sellerUsd(79.2, 'ru-RU'), /79,20\s\$/)
})

test('seller offers mirror web and mobile and recommend the next plan in all seven languages', async t => {
  for (const file of [
    'components/SellerSubscriptionOffers.jsx', 'components/SellerSubscriptionOffers.css',
    'components/ui/subscription-screen.tsx', 'components/ui/subscription-screen.css',
    'utils/sellerSubscriptions.js', 'pages/OwnerSubscriptionsTestPage.jsx',
  ]) {
    assert.equal(await source(file), await source('../apps/client/src/legacy/' + file), file)
  }
  const { createServer } = await import('vite')
  const vite = await createServer({
    configFile: false, esbuild: { jsx: 'automatic' },
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  })
  t.after(() => vite.close())
  const { default: Offers } = await vite.ssrLoadModule('/src/components/SellerSubscriptionOffers.jsx')
  for (const lng of ['ru', 'en', 'de', 'es', 'fr', 'pl', 'sv']) {
    const file = 'i18n/locales/mainPage/' + lng + '.json'
    const translation = JSON.parse(await source(file))
    const copy = translation.sellerStudio.offers
    assert.deepEqual(copy, JSON.parse(await source('../apps/client/src/legacy/' + file)).sellerStudio.offers)
    const i18n = createInstance()
    await i18n.init({ lng, resources: { [lng]: { translation } } })
    const plans = sellerPlans.map(p => ({
      ...p, name: translation[p.nameKey], ...copy[p.id], features: [{ text: copy.deck }],
    }))
    const render = (activePlanId, initialPlanId) => renderToStaticMarkup(
      h(I18nextProvider, { i18n }, h(Offers, { plans, activePlanId, initialPlanId, period: 'yearly' })),
    )
    for (const [active, expected, target] of [
      ['standard', 'pro', 'Pro'], ['pro', 'institutional', 'VIP'], ['institutional', 'institutional', null],
    ]) {
      const html = render(active)
      assert.doesNotMatch(html, /sellerStudio\.offers|{{|}}|€/)
      assert.equal(html.match(/data-chosen="true"[^>]*><button[^>]*><img[^>]*plan-(\w+)\.webp/)?.[1], expected)
      assert.equal((html.match(/data-featured="true"/g) || []).length, target ? 1 : 0)
      if (target) assert.ok(html.includes(i18n.t('sellerStudio.offers.upgrade', { plan: target })))
      else assert.doesNotMatch(html, /class="pricing-interaction__cta">/)
    }
    assert.match(render('standard', 'institutional'), /data-chosen="true"[^>]*><button[^>]*><img[^>]*plan-institutional\.webp/)
  }
})
