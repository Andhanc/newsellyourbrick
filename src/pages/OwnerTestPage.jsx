import { Suspense, useEffect, useSyncExternalStore } from 'react'
import { OwnerTestNavigationProvider, useOwnerTestNav } from '../context/OwnerTestNavigationContext'
import OwnerTestCabinetChrome from '../components/OwnerTestCabinetChrome'
import OwnerCabinetWelcomeHost from '../components/OwnerCabinetWelcomeHost'
import OwnerTestCabinetPageFallback from '../components/OwnerTestCabinetPageFallback'
import { isTabbarView, OWNER_VIEWS, VIEW_PAGE_ACTIVE } from '../utils/ownerTestNav'
import { lazyWithRetry } from '../utils/lazyWithRetry'
import SellerPurchasedPropertyArrivalDrawer from '../components/SellerPurchasedPropertyArrivalDrawer'
import RoleSwitchArrival, { useRoleSwitchArrival } from '../components/RoleSwitchArrival'

const SellerStudioPage = lazyWithRetry(() => import('./SellerStudioPage'))
const query = '(max-width: 900px)'
function watchMobile(refresh) {
  const media = window.matchMedia(query)
  media.addEventListener('change', refresh)
  return () => media.removeEventListener('change', refresh)
}
const isMobile = () => window.matchMedia(query).matches
const OwnerCrmPage = lazyWithRetry(() => import('./OwnerCrmPage'))
const MainOwnerTestPage = lazyWithRetry(() => import('./MainOwnerTestPage'))
const OwnerPropertiesTestPage = lazyWithRetry(() => import('./OwnerPropertiesTestPage'))
const OwnerPluginsPage = lazyWithRetry(() => import('./OwnerPluginsPage'))
const OwnerOrbitTestPage = lazyWithRetry(() => import('./OwnerOrbitTestPage'))
const OwnerAssistantTestPage = lazyWithRetry(() => import('./OwnerAssistantTestPage'))
const OwnerPropertyAnalyticsTestPage = lazyWithRetry(() => import('./OwnerPropertyAnalyticsTestPage'))
const OwnerTestDrivePage = lazyWithRetry(() => import('./OwnerTestDrivePage'))
const OwnerSubscriptionsTestPage = lazyWithRetry(() => import('./OwnerSubscriptionsTestPage'))
const OwnerWalletTestPage = lazyWithRetry(() => import('./OwnerWalletTestPage'))
const OwnerProfileTestPage = lazyWithRetry(() => import('./OwnerProfileTestPage'))
const OwnerAddPropertyTestPage = lazyWithRetry(() => import('./OwnerAddPropertyTestPage'))

function OwnerTestViewRouter() {
  const { view } = useOwnerTestNav()

  useEffect(() => {
    const cls = VIEW_PAGE_ACTIVE[view] || VIEW_PAGE_ACTIVE[OWNER_VIEWS.HOME]
    document.documentElement.classList.add(cls)
    return () => document.documentElement.classList.remove(cls)
  }, [view])

  switch (view) {
    case OWNER_VIEWS.CRM:
      return <OwnerCrmPage />
    case OWNER_VIEWS.PROPERTIES:
      return <OwnerPropertiesTestPage />
    case OWNER_VIEWS.PLUGINS:
      return <OwnerPluginsPage />
    case OWNER_VIEWS.TEST:
      return <OwnerOrbitTestPage />
    case OWNER_VIEWS.TEST_ASSISTANT:
      return <OwnerAssistantTestPage />
    case OWNER_VIEWS.PROPERTY_ANALYTICS:
      return <OwnerPropertyAnalyticsTestPage />
    case OWNER_VIEWS.TEST_DRIVE:
      return <OwnerTestDrivePage />
    case OWNER_VIEWS.SUBSCRIPTIONS:
      return <OwnerSubscriptionsTestPage />
    case OWNER_VIEWS.WALLET:
      return <OwnerWalletTestPage />
    case OWNER_VIEWS.PROFILE:
      return <OwnerProfileTestPage />
    case OWNER_VIEWS.ADD_PROPERTY:
      return <OwnerAddPropertyTestPage />
    case OWNER_VIEWS.HOME:
    default:
      return <MainOwnerTestPage />
  }
}

function OwnerTestPageContent() {
  const { view } = useOwnerTestNav()
  const mobile = useSyncExternalStore(watchMobile, isMobile, () => false)
  const studio = mobile || view === OWNER_VIEWS.VALUATION
  const roleArrivalActive = useRoleSwitchArrival()
  const viewTree = (
    <Suspense fallback={<OwnerTestCabinetPageFallback />}>
      {studio ? <SellerStudioPage /> : <OwnerTestViewRouter />}
    </Suspense>
  )

  if (studio || !isTabbarView(view)) {
    return (
      <OwnerCabinetWelcomeHost>
        {viewTree}
        {!roleArrivalActive && <SellerPurchasedPropertyArrivalDrawer />}
      </OwnerCabinetWelcomeHost>
    )
  }

  return (
    <OwnerCabinetWelcomeHost>
      <OwnerTestCabinetChrome>
        {viewTree}
      </OwnerTestCabinetChrome>
      {!roleArrivalActive && <SellerPurchasedPropertyArrivalDrawer />}
    </OwnerCabinetWelcomeHost>
  )
}

export default function OwnerTestPage() {
  return (
    <OwnerTestNavigationProvider>
      <RoleSwitchArrival role="seller">
        <OwnerTestPageContent />
      </RoleSwitchArrival>
    </OwnerTestNavigationProvider>
  )
}
