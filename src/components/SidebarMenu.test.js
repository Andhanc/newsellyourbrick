import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { createInstance } from 'i18next'
import { I18nextProvider } from 'react-i18next'
import { createServer } from 'vite'

test('sidebar expands the active group, keeps the account footer and limits promotions to the supplied slot', async (t) => {
  const vite = await createServer({
    configFile: false,
    esbuild: { jsx: 'automatic' },
    server: { middlewareMode: true, hmr: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  })
  t.after(() => vite.close())
  const { default: SidebarMenu } = await vite.ssrLoadModule('/src/components/SidebarMenu.jsx')
  const i18n = createInstance()
  await i18n.init({ lng: 'en', resources: {} })
  function render(role, active, isLoggedIn = true) {
    return renderToStaticMarkup(createElement(I18nextProvider, { i18n }, createElement(SidebarMenu, {
      columns: ['sales', 'services'].map((id) => ({
        id, titleKey: id, icon: () => null,
        links: [{ id, label: id, active: id === active, badge: id === 'sales' ? 3 : undefined }],
      })),
      menuUser: { isLoggedIn, role, firstName: 'Ada', lastName: 'Lee' },
      promotion: role === 'seller' ? createElement('button', null, 'PRO') : null,
    })))
  }
  const seller = render('seller', 'services')
  assert.match(seller, /PRO[\s\S]*<nav/)
  assert.match(seller, /aria-expanded="false" aria-controls="mega-mobile-sales"/)
  assert.match(seller, /aria-expanded="true" aria-controls="mega-mobile-services"/)
  assert.match(seller, /aria-current="page" tabindex="0"/i)
  assert.match(seller, /header-mega-menu__badge">3</)
  assert.match(seller, /Ada Lee[\s\S]*roleSeller[\s\S]*user-logout/)
  const buyer = render('buyer')
  assert.match(buyer, /aria-expanded="true" aria-controls="mega-mobile-sales"/)
  assert.match(buyer, /roleBuyer/)
  assert.doesNotMatch(buyer, /PRO/)
  const guest = render('client', null, false)
  assert.match(guest, /login-btn/)
  assert.doesNotMatch(guest, /user-logout/)
})

test('seller offer, navigation and translations match on web and legacy', async () => {
  const web = new URL('../../', import.meta.url)
  const legacy = new URL('apps/client/', web)
  for (const file of [
    'components/SidebarMenu.jsx', 'components/HeaderMegaMenu.jsx', 'components/HeaderMegaMenu.css',
    'components/SellerCabinetMenu.jsx', 'components/SellerCabinetMenu.css',
    'components/OwnerTestCabinetChrome.jsx', 'components/OwnerTestCabinetChrome.css',
    'pages/SellerStudioPage.jsx', 'pages/SellerStudioPage.css',
  ]) {
    assert.equal(await readFile(new URL('src/' + file, web), 'utf8'),
      await readFile(new URL('src/legacy/' + file, legacy), 'utf8'), file)
  }
  const menu = await readFile(new URL('src/components/SellerCabinetMenu.jsx', web), 'utf8')
  assert.doesNotMatch(menu, /<Diamond\b|sellerStudio\.proOfferDiscount|seller-pro-offer__discount/)
  const image = 'public/images/seller-studio/pro-70.webp'
  assert.deepEqual(await readFile(new URL(image, web)), await readFile(new URL(image, legacy)))
  for (const lang of ['ru', 'en', 'de', 'es', 'fr', 'pl', 'sv']) {
    const file = 'i18n/locales/mainPage/' + lang + '.json'
    const dict = JSON.parse(await readFile(new URL('src/' + file, web), 'utf8')).sellerStudio
    const mirror = JSON.parse(await readFile(new URL('src/legacy/' + file, legacy), 'utf8')).sellerStudio
    for (const key of ['proOfferPlan', 'proOfferTitle']) {
      assert.ok(dict[key]?.trim(), lang + ' ' + key)
      assert.equal(dict[key], mirror[key])
    }
    assert.match(dict.proOfferPlan, /PRO/)
  }
})
