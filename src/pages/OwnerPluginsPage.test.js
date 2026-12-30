import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { isNavItemActive, isTabItemActive, resolveOwnerTestRoute } from '../utils/ownerTestNav.js'

test('seller plugins open from the cabinet navigation and keep web and native mirrors aligned', async () => {
  assert.equal(resolveOwnerTestRoute({ routeView: 'plugins' }).view, 'plugins')
  assert.equal(isNavItemActive('plugins', 'plugins'), true)
  assert.equal(isTabItemActive('more', 'plugins'), true)

  const files = [
    'pages/OwnerPluginsPage.jsx',
    'pages/OwnerPluginsPage.css',
    'pages/OwnerPluginConnections.jsx',
    'pages/OwnerPluginConnections.css',
    'pages/OwnerTestPage.jsx',
    'hooks/useOwnerTestNavItems.js',
    'hooks/useOwnerCalendarConnection.js',
    'utils/ownerTestNav.js',
    'services/sellerCalendarApi.js',
    'components/OwnerAiPlugins.jsx',
    'components/OwnerAiPlugins.css',
    'services/sellerMcpApi.js',
    'utils/ownerMcpConsent.js',
    'utils/cabinetEntryPreloader.js',
  ]
  for (const locale of ['de', 'en', 'es', 'fr', 'pl', 'ru', 'sv']) {
    files.push(`i18n/locales/mainPage/${locale}.json`)
  }
  for (const file of files) {
    const [web, legacy] = await Promise.all([
      readFile(new URL(`../${file}`, import.meta.url), 'utf8'),
      readFile(new URL(`../../apps/client/src/legacy/${file}`, import.meta.url), 'utf8'),
    ])
    if (file.endsWith('.json')) {
      assert.deepEqual(JSON.parse(legacy).ownerPlugins, JSON.parse(web).ownerPlugins, file)
    } else {
      assert.equal(legacy, web, file)
    }
  }
  for (const image of ['mcp-claude', 'mcp-chatgpt', 'mcp-gemini', 'plugins-hero']) {
    const path = `public/images/owner-plugins/${image}.webp`
    const [web, legacy] = await Promise.all([
      readFile(new URL(`../../${path}`, import.meta.url)),
      readFile(new URL(`../../apps/client/${path}`, import.meta.url)),
    ])
    assert.deepEqual(legacy, web, path)
  }
})
