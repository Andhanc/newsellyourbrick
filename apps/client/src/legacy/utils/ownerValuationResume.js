import { OWNER_TEST_PATH, OWNER_VIEWS, buildOwnerTestPath } from './ownerTestNav.js'

const DRAFT_KEY = 'syb.sellerValuation.loginDraft'
const DRAFT_TTL_MS = 15 * 60_000

export function saveOwnerValuationLoginDraft(content) {
  try {
    const text = String(content || '').trim().slice(0, 2400)
    if (text) sessionStorage.setItem(DRAFT_KEY, JSON.stringify({ text, savedAt: Date.now() }))
  } catch {
    // The chat still holds the draft if browser storage is unavailable.
  }
}

export function readOwnerValuationLoginDraft() {
  try {
    const draft = JSON.parse(sessionStorage.getItem(DRAFT_KEY))
    if (typeof draft?.text === 'string' && Number.isFinite(draft.savedAt) && Date.now() - draft.savedAt < DRAFT_TTL_MS) {
      return draft.text.slice(0, 2400)
    }
  } catch {
    // Skip an unreadable draft.
  }
  return ''
}

export function clearOwnerValuationLoginDraft() {
  try {
    sessionStorage.removeItem(DRAFT_KEY)
  } catch {
    // Browser storage is optional.
  }
}

export function resolveOwnerValuationAfterLogin(path) {
  if (path === OWNER_TEST_PATH && readOwnerValuationLoginDraft()) {
    return buildOwnerTestPath(OWNER_VIEWS.VALUATION)
  }
  return path
}
