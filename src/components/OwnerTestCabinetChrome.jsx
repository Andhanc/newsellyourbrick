import { useState, useCallback, useEffect } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowRight, BriefcaseBusiness, Building2, LayoutGrid, Menu, PlusCircle } from 'lucide-react'
import SellerCabinetMenu from './SellerCabinetMenu'
import { useOwnerTestUserPhoto } from '../hooks/useOwnerTestUserPhoto'
import OwnerTestProfileMenu from './OwnerTestProfileMenu'
import OwnerNotificationsButton from './OwnerNotificationsButton'
import OwnerProfileCompletionBanner from './OwnerProfileCompletionBanner'
import OwnerSupportButton from './OwnerSupportButton'
import SiteChatDock from './SiteChatDock'
import { useOwnerTestNav } from '../context/OwnerTestNavigationContext'
import { useOwnerTestNavItems } from '../hooks/useOwnerTestNavItems'
import { useOwnerWelcomeUi } from './OwnerCabinetWelcomeHost'
import { openOwnerManagerChat } from '../utils/ownerCabinetChat'
import {
  isNavItemActive,
  NAV_ID_TO_VIEW,
  OWNER_VIEWS,
} from '../utils/ownerTestNav'
import {
  readPendingSellPurchasedProperty,
} from '../utils/purchasedPropertyListingPrefill'
import './OwnerTestCabinetChrome.css'

export default function OwnerTestCabinetChrome({ children }) {
  const { t } = useTranslation()
  const photo = useOwnerTestUserPhoto()
  const { view, goTo } = useOwnerTestNav()
  const { gateLocked, warnGateLocked } = useOwnerWelcomeUi()
  const navItems = useOwnerTestNavItems()
  const [menuOpen, setMenuOpen] = useState(false)
  const [managerChatOpen, setManagerChatOpen] = useState(false)
  const [pendingPurchasedListing] = useState(() => readPendingSellPurchasedProperty())
  const showPurchasedDraftHint =
    Boolean(pendingPurchasedListing?.id || pendingPurchasedListing?.propertyId) &&
    (view === OWNER_VIEWS.HOME || view === OWNER_VIEWS.PROPERTIES)

  const closeMenu = useCallback(() => setMenuOpen(false), [])

  useEffect(() => {
    const openMenu = () => setMenuOpen(true)
    window.addEventListener('owner-test:open-menu', openMenu)
    return () => window.removeEventListener('owner-test:open-menu', openMenu)
  }, [])

  useEffect(() => {
    const onManager = (event) => setManagerChatOpen(Boolean(event.detail?.isOpen))
    window.addEventListener('managerChatStateChange', onManager)
    return () => {
      window.removeEventListener('managerChatStateChange', onManager)
    }
  }, [])

  const handleNavClick = useCallback(
    (navId) => {
      const target = navId === 'add' ? OWNER_VIEWS.ADD_PROPERTY : NAV_ID_TO_VIEW[navId]
      if (!target) return
      if (gateLocked && target !== OWNER_VIEWS.PROFILE) {
        warnGateLocked()
        goTo(OWNER_VIEWS.PROFILE, { tab: 'personal' })
        closeMenu()
        return
      }
      goTo(target)
      closeMenu()
    },
    [goTo, closeMenu, gateLocked, warnGateLocked]
  )

  const items = navItems.map((item) => ({
    ...item,
    active: item.action === 'managerChat' ? managerChatOpen : isNavItemActive(item.id, view),
    onClick: () => {
      if (item.action === 'managerChat') {
        openOwnerManagerChat()
        closeMenu()
      } else {
        handleNavClick(item.id)
      }
    },
  }))
  const sales = new Set(['home', 'crm', 'properties', 'valuation', 'testdrive'])
  const columns = [
    {
      id: 'sales',
      titleKey: 'sellerStudio.menuSales',
      icon: BriefcaseBusiness,
      links: [
        { id: 'add', label: t('ownerTest_ariaAddProperty'), icon: PlusCircle, onClick: () => handleNavClick('add') },
        ...items.filter((item) => sales.has(item.id)),
      ],
    },
    {
      id: 'services',
      titleKey: 'sellerStudio.menuServices',
      icon: LayoutGrid,
      links: items.filter((item) => !sales.has(item.id)),
    },
  ]
  const menu = (
    <SellerCabinetMenu
      key={view}
      columns={columns}
      photo={photo}
      onProfile={() => handleNavClick('settings')}
      onPro={() => handleNavClick('subscriptions')}
      onClose={menuOpen ? closeMenu : undefined}
    >
      <OwnerProfileCompletionBanner onNavigate={closeMenu} />
    </SellerCabinetMenu>
  )

  return (
    <SiteChatDock hideFab wrapperClassName="owner-cabinet-chat-dock">
      <div
        className={`otc${menuOpen ? ' otc--menu-open' : ''}${
          view === OWNER_VIEWS.HOME ? ' otc--home' : ''
        }${view === OWNER_VIEWS.PROPERTIES ? ' otc--properties' : ''}${
          view === OWNER_VIEWS.PROPERTY_ANALYTICS ? ' otc--property-analytics' : ''
        }${view === OWNER_VIEWS.TEST_DRIVE ? ' otc--testdrive' : ''}${
          view === OWNER_VIEWS.SUBSCRIPTIONS ? ' otc--subscriptions' : ''
        }${view === OWNER_VIEWS.WALLET ? ' otc--wallet' : ''}${
          view === OWNER_VIEWS.PROFILE ? ' otc--profile' : ''
        }`}
      >
      {view !== OWNER_VIEWS.PROPERTY_ANALYTICS && (
        <header className="otc-mob-topbar otc-mobile-only" aria-label={t('ownerTest_ariaMobileHeader')}>
          <div className="otc-mob-topbar__slot otc-mob-topbar__slot--left">
            <button
              type="button"
              className="otc-mob-topbar__menu"
              aria-label={t('ownerTest_ariaOpenMenu')}
              aria-expanded={menuOpen}
              onClick={() => window.dispatchEvent(new CustomEvent('owner-test:open-menu'))}
            >
              <Menu size={22} strokeWidth={2.2} aria-hidden />
            </button>
          </div>
          <p className="otc-mob-topbar__title">{t('ownerTest_brandName')}</p>
          <div className="otc-mob-topbar__slot otc-mob-topbar__slot--right">
            <OwnerSupportButton className="otc-mob-topbar__bell" iconSize={22} />
            <OwnerNotificationsButton
              className="otc-mob-topbar__bell"
              badgeClassName="otc-icon-btn__badge"
              iconSize={22}
            />
            <OwnerTestProfileMenu className="otpm--topbar-compact" />
          </div>
        </header>
      )}

      <aside className="otc-sidebar otc-desktop-only" aria-label={t('ownerTest_ariaSellerCabinet')}>
        {menu}
      </aside>

      <div className="otc-stage">
        {showPurchasedDraftHint ? (
          <aside className="otc-purchased-draft-hint" aria-label={t('ownerTest_purchasedDraftAria')}>
            <span className="otc-purchased-draft-hint__icon" aria-hidden>
              <Building2 size={20} strokeWidth={2.1} />
            </span>
            <span className="otc-purchased-draft-hint__copy">
              <strong>{t('ownerTest_purchasedDraftTitle')}</strong>
              <small>
                {pendingPurchasedListing.title
                  ? t('ownerTest_purchasedDraftContinue', { title: pendingPurchasedListing.title })
                  : t('ownerTest_purchasedDraftHint')}
              </small>
            </span>
            <button
              type="button"
              onClick={() => {
                if (gateLocked) {
                  warnGateLocked()
                  goTo(OWNER_VIEWS.PROFILE, { tab: 'personal' })
                  return
                }
                goTo(OWNER_VIEWS.ADD_PROPERTY)
              }}
            >
              <span>{t('ownerTest_purchasedDraftGo')}</span>
              <ArrowRight size={17} aria-hidden />
            </button>
          </aside>
        ) : null}
        {children}
      </div>

      </div>
    </SiteChatDock>
  )
}
