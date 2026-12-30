import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import {
  LayoutDashboard,
  ContactRound,
  Building2,
  ChartNoAxesCombined,
  Car,
  Orbit,
  CreditCard,
  MessageSquare,
  Settings,
  Plug,
  Home,
  Briefcase,
  Bot,
  Menu,
  User,
} from 'lucide-react'
import {
  CLERK_DB_USER_SYNCED,
  OWNER_TEST_DRIVE_BOOKINGS_CHANGED,
  fetchOwnerTestDriveNavBadgeCount,
  formatOwnerNavBadge,
  getOwnerTestDriveUserId,
} from '../utils/ownerTestDriveList'

function useOwnerTestDriveNavBadge() {
  const [count, setCount] = useState(0)

  useEffect(() => {
    let cancelled = false

    const load = async (userId) => {
      const uid = userId || getOwnerTestDriveUserId()
      if (!uid) {
        if (!cancelled) setCount(0)
        return
      }
      const next = await fetchOwnerTestDriveNavBadgeCount(uid)
      if (!cancelled) setCount(next)
    }

    void load()

    const onSync = (event) => {
      void load(event?.detail?.userId)
    }
    const onChanged = () => {
      void load()
    }

    window.addEventListener(CLERK_DB_USER_SYNCED, onSync)
    window.addEventListener(OWNER_TEST_DRIVE_BOOKINGS_CHANGED, onChanged)
    window.addEventListener('focus', onChanged)
    return () => {
      cancelled = true
      window.removeEventListener(CLERK_DB_USER_SYNCED, onSync)
      window.removeEventListener(OWNER_TEST_DRIVE_BOOKINGS_CHANGED, onChanged)
      window.removeEventListener('focus', onChanged)
    }
  }, [])

  return formatOwnerNavBadge(count)
}

/** Sidebar navigation for owner-test cabinet (desktop + mobile drawer). */
export function useOwnerTestNavItems(options = {}) {
  const { t } = useTranslation()
  const { activeId, hrefMap = {} } = options
  const testDriveBadge = useOwnerTestDriveNavBadge()

  return useMemo(
    () => [
      {
        id: 'home',
        label: t('ownerTest_navAnalytics'),
        icon: LayoutDashboard,
        active: activeId === 'home',
        href: hrefMap.home,
      },
      {
        id: 'crm',
        label: t('ownerCrm.nav'),
        icon: ContactRound,
        active: activeId === 'crm',
        href: hrefMap.crm,
      },
      {
        id: 'properties',
        label: t('ownerTest_navMyProperties'),
        icon: Building2,
        active: activeId === 'properties',
        href: hrefMap.properties,
      },
      {
        id: 'valuation',
        label: t('ownerValuation.nav'),
        icon: ChartNoAxesCombined,
        active: activeId === 'valuation',
        href: hrefMap.valuation,
      },
      {
        id: 'testdrive',
        label: t('ownerTest_navTestDrive'),
        icon: Car,
        active: activeId === 'testdrive',
        href: hrefMap.testdrive,
        badge: testDriveBadge,
      },
      {
        id: 'subscriptions',
        label: t('ownerTest_navSubscriptions'),
        icon: CreditCard,
        active: activeId === 'subscriptions',
        href: hrefMap.subscriptions,
      },
      {
        id: 'messages',
        label: t('ownerTest_navMessages'),
        icon: MessageSquare,
        badge: 3,
        action: 'managerChat',
      },
      {
        id: 'plugins',
        label: t('ownerPlugins.nav'),
        icon: Plug,
        active: activeId === 'plugins',
        href: hrefMap.plugins,
      },
      {
        id: 'test',
        label: t('ownerOrbitTest.nav'),
        icon: Orbit,
        active: activeId === 'test',
        href: hrefMap.test,
      },
      {
        id: 'settings',
        label: t('ownerTest_navSettings'),
        icon: Settings,
        active: activeId === 'settings',
        href: hrefMap.settings,
      },
    ],
    [t, activeId, hrefMap, testDriveBadge]
  )
}

/** Bottom tab bar (mobile). */
export function useOwnerTestTabItems(options = {}) {
  const { t } = useTranslation()
  const { activeId, variant = 'default' } = options

  return useMemo(() => {
    if (variant === 'wallet') {
      return [
        { id: 'home', label: t('ownerTest_tabHome'), icon: Home, href: options.hrefMap?.home },
        {
          id: 'properties',
          label: t('ownerTest_tabProperties'),
          icon: Briefcase,
          href: options.hrefMap?.properties,
        },
        {
          id: 'messages',
          label: t('ownerTest_navMessages'),
          icon: MessageSquare,
          badge: 3,
          href: options.hrefMap?.messages,
        },
        {
          id: 'profile',
          label: t('ownerTest_tabProfile'),
          icon: User,
          href: options.hrefMap?.profile,
        },
      ]
    }

    return [
      {
        id: 'home',
        label: t('ownerTest_tabAnalytics'),
        icon: LayoutDashboard,
        active: activeId === 'home',
        href: options.hrefMap?.home,
      },
      {
        id: 'properties',
        label: t('ownerTest_tabProperties'),
        icon: Building2,
        active: activeId === 'properties',
        href: options.hrefMap?.properties,
      },
      { id: 'fab', fab: true },
      {
        id: 'ai',
        label: t('ownerTest_tabAi'),
        icon: Bot,
        action: 'aiChat',
        active: activeId === 'ai',
      },
      {
        id: 'more',
        label: t('ownerTest_tabMore'),
        icon: Menu,
      },
    ]
  }, [t, activeId, variant, options.hrefMap])
}
