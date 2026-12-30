import { formatPhoneForDisplayByCountry } from './profilePhoneFormat'
import { getApiBaseUrlSync } from './apiConfig'
import {
  getOwnerProfileFieldLabel,
  getOwnerTestIntlLocale,
  ownerTestT,
} from './ownerTestI18n'

const API_BASE_URL = getApiBaseUrlSync()

export const NEW_OWNER_CABINET_HOME_PATH = '/owner-test'
export const OWNER_WELCOME_MIN_COMPLETE_PCT = 78

const PROFILE_UPDATE_FIELDS = {
  firstName: 'first_name',
  lastName: 'last_name',
  email: 'email',
  phone: 'phone_number',
  country: 'country',
  address: 'address',
  passportNumber: 'passport_number',
  identificationNumber: 'identification_number',
}

const EMPTY_PROFILE = {
  firstName: '',
  lastName: '',
  country: '',
  phone: '',
  email: '',
  address: '',
  passportNumber: '',
  identificationNumber: '',
  subscriptionPlanId: 'standard',
  subscriptionPeriodEnd: null,
  depositStatus: 'Paid',
  depositStatusKey: 'paid',
  memberSince: '',
}

const STRIPE_OWNER_SUBSCRIPTION_PLAN_IDS = {
  standard: 'standard',
  premium: 'pro',
  corporate: 'institutional',
  institutional: 'institutional',
  pro: 'pro',
  vip: 'institutional',
}

const ACTIVE_SUBSCRIPTION_STATUSES = new Set(['active', 'trialing', 'past_due', 'paused'])

export function resolveOwnerSubscriptionPlanId(dbUser, fallback = 'standard') {
  const sub = dbUser?.stripe_subscription_state
  const status = String(sub?.status || '').toLowerCase()
  const planKey = String(sub?.plan_key || '').toLowerCase()
  const planId = STRIPE_OWNER_SUBSCRIPTION_PLAN_IDS[planKey]
  if (ACTIVE_SUBSCRIPTION_STATUSES.has(status) && planId) return planId
  return fallback || 'standard'
}

function resolveOwnerSubscriptionPeriodEnd(dbUser) {
  const end = dbUser?.stripe_subscription_state?.current_period_end
  if (!end) return null
  const date = new Date(end)
  return Number.isFinite(date.getTime()) ? end : null
}

function splitFullName(fullName) {
  const parts = String(fullName || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  return {
    firstName: parts[0] || '',
    lastName: parts.slice(1).join(' '),
  }
}

function formatMemberSince(value, lang) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const formatted = date.toLocaleDateString(getOwnerTestIntlLocale(lang), {
    month: 'long',
    year: 'numeric',
  })
  return ownerTestT('ownerTest_profileMemberSince', { date, lng: lang })
}

export const OWNER_PROFILE_COMPLETION_FIELDS = [
  'firstName',
  'lastName',
  'country',
  'phone',
  'email',
  'address',
  'passportNumber',
  'identificationNumber',
]

export function getOwnerProfileCompletionRows(profile) {
  return OWNER_PROFILE_COMPLETION_FIELDS.map((key) => ({
    key,
    label: getOwnerProfileFieldLabel(key, profile?.country),
    filled: String(profile?.[key] || '').trim().length > 0,
  }))
}

export function getOwnerProfileCompletion(profile) {
  const total = OWNER_PROFILE_COMPLETION_FIELDS.length
  if (!profile) return { filled: 0, total, pct: 0, rows: getOwnerProfileCompletionRows(null) }
  const rows = getOwnerProfileCompletionRows(profile)
  const filled = rows.filter((row) => row.filled).length
  const pct = total === 0 ? 0 : Math.round((filled / total) * 100)
  return { filled, total, pct, rows }
}

export function mapOwnerTestProfileFromLocal(userData) {
  const { firstName, lastName } = splitFullName(userData?.name)
  return {
    ...EMPTY_PROFILE,
    firstName: userData?.firstName || firstName,
    lastName: userData?.lastName || lastName,
    email: userData?.email || '',
    phone: formatPhoneForDisplayByCountry(
      userData?.phoneFormatted || userData?.phone || '',
      userData?.country || ''
    ),
    country: userData?.country || '',
  }
}

export function mergeOwnerTestProfileWithDb(base, dbUser) {
  if (!dbUser) return base
  const dbField = (name, fallback) => dbUser[name] === undefined ? fallback : dbUser[name] ?? ''
  const country = dbField('country', base.country)

  return {
    ...base,
    firstName: dbField('first_name', base.firstName),
    lastName: dbField('last_name', base.lastName),
    email: dbField('email', base.email),
    phone: formatPhoneForDisplayByCountry(
      dbField('phone_number', base.phone),
      country,
    ),
    country,
    address: dbField('address', base.address),
    passportNumber: dbField('passport_number', base.passportNumber),
    identificationNumber: dbField('identification_number', base.identificationNumber),
    subscriptionPlanId: resolveOwnerSubscriptionPlanId(dbUser, base.subscriptionPlanId),
    subscriptionPeriodEnd: resolveOwnerSubscriptionPeriodEnd(dbUser) || base.subscriptionPeriodEnd || null,
    memberSince: formatMemberSince(dbUser.created_at, ownerTestT.language) || base.memberSince,
  }
}

export function buildOwnerTestProfileUpdatePayload(profile) {
  return Object.fromEntries(
    Object.entries(PROFILE_UPDATE_FIELDS)
      .filter(([field]) => Object.hasOwn(profile, field))
      .map(([field, column]) => [column, profile[field]?.trim() || null]),
  )
}

export function getOwnerTestProfileFullName(profile) {
  const fullName = `${profile?.firstName || ''} ${profile?.lastName || ''}`.trim()
  return fullName || ownerTestT('ownerTest_roleSeller')
}

export { API_BASE_URL as OWNER_TEST_API_BASE_URL }
