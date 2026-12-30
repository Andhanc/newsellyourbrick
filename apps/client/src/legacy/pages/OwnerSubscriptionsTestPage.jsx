import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'
import { Link, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import {
  Menu, X, Sparkles, Home, ArrowUpRight, BarChart3, Headphones, FileText,
  Infinity, LineChart, UserRound, Crown, Plug, CalendarDays, Bot, FolderOpen,
} from 'lucide-react'
import SellerSubscriptionOffers from '../components/SellerSubscriptionOffers'
import { sellerPlans, sellerPrice, sellerUsd } from '../utils/sellerSubscriptions'
import { getUiIntlLocale } from '../utils/uiIntlLocale'
import { resolveOwnerSubscriptionPlanId } from '../utils/ownerTestProfile'
import { OST_IMAGES } from './ownerSubscriptionsTestImages'
import OwnerNotificationsButton from '../components/OwnerNotificationsButton'
import OwnerSupportButton from '../components/OwnerSupportButton'
import OwnerTestProfileMenu from '../components/OwnerTestProfileMenu'
import { useOwnerTestEmbeddedNav } from '../hooks/useOwnerTestEmbeddedNav'
import { useOwnerTestNavItems } from '../hooks/useOwnerTestNavItems'
import Confetti from '../components/Confetti'
import { useOwnerTestProfile } from '../context/OwnerTestProfileContext'
import {
  resolveProfileSubscriptionPlanId,
} from '../utils/ownerTestI18n'
import { OWNER_TEST_STANDALONE_HREF_MAP } from '../utils/ownerTestNav'
import {
  confirmCheckoutSession,
  startOwnerSubscriptionCheckout,
  translateBillingError,
} from '../utils/subscriptionCheckout'
import SiteBrandLogo from '../components/SiteBrandLogo'
import { SubscriptionScreen } from '@/components/ui/subscription-screen'
import './OwnerSubscriptionsTestPage.css'
import './OwnerSubscriptionsTestPage.mobile.css'

const PLAN_IDS = ['basic', 'standard', 'pro', 'institutional']

function normalizeReturnedPlanId(planKey) {
  const key = String(planKey || '').toLowerCase()
  if (key === 'premium') return 'pro'
  if (key === 'corporate' || key === 'vip') return 'institutional'
  return PLAN_IDS.includes(key) ? key : ''
}


const benefits = {
  standard: [
    [Home, 'ownerTest_planFeatureStandard1'],
    [BarChart3, 'sellerStudio.offers.stats'],
    [CalendarDays, 'sellerStudio.offers.calendar'],
    [Headphones, 'ownerTest_planFeatureStandard3'],
  ],
  pro: [
    [Infinity, 'ownerTest_planFeaturePro1'],
    [FileText, 'sellerStudio.offers.deck'],
    [LineChart, 'sellerStudio.offers.analytics'],
    [UserRound, 'ownerTest_planFeaturePro4'],
  ],
  institutional: [
    [Crown, 'ownerTest_planFeatureInstitutional1'],
    [Bot, 'sellerStudio.offers.assistant'],
    [Plug, 'sellerStudio.offers.plugins'],
    [FolderOpen, 'sellerStudio.offers.custom'],
  ],
}

export default function OwnerSubscriptionsTestPage({ studio }) {
  const { t, i18n } = useTranslation()
  const { isEmbedded, highlight } = useOwnerTestEmbeddedNav()
  const navItems = useOwnerTestNavItems({
    activeId: 'subscriptions',
    hrefMap: isEmbedded ? undefined : OWNER_TEST_STANDALONE_HREF_MAP,
  })
  const { profile, reloadProfile } = useOwnerTestProfile()
  const [searchParams, setSearchParams] = useSearchParams()
  const [period, setPeriod] = useState('monthly')
  const [menuOpen, setMenuOpen] = useState(false)
  const [startingPlanId, setStartingPlanId] = useState(null)
  const [checkoutError, setCheckoutError] = useState('')
  const [successPlanId, setSuccessPlanId] = useState(null)
  const [checkoutDrawer, setCheckoutDrawer] = useState(null)
  const confirmationRef = useRef(null)
  const sellerId = studio?.data.sellerId
  const reloadWorkspace = studio?.load
  const [confirming, setConfirming] = useState(false)

  const plans = useMemo(() => sellerPlans.map((plan) => ({
    ...plan,
    name: t(plan.nameKey),
    headline: t('sellerStudio.offers.' + plan.id + '.headline'),
    description: t('sellerStudio.offers.' + plan.id + '.description'),
    features: benefits[plan.id].map(([Icon, key]) => ({
      icon: <Icon size={20} aria-hidden />,
      text: t(key),
    })),
  })), [t])

  const checkoutErrorText = useMemo(
    () => ({
      already_subscribed_owner_plan: t('ownerTest_checkoutErrAlreadyOwnerPlan'),
      already_subscribed_pro: t('ownerTest_checkoutErrAlreadyPro'),
      already_subscribed_vip: t('ownerTest_checkoutErrAlreadyVip'),
      no_app_user_id: t('ownerTest_checkoutErrNoUserId'),
      user_mismatch: t('ownerTest_checkoutErrUserMismatch'),
    }),
    [t]
  )

  const closeMenu = useCallback(() => setMenuOpen(false), [])
  const openMenu = useCallback(() => {
    if (isEmbedded) {
      window.dispatchEvent(new CustomEvent('owner-test:open-menu'))
      return
    }
    setMenuOpen(true)
  }, [isEmbedded])

  const billingState = studio?.data.billing
  const activePlanId = useMemo(() => {
    if (successPlanId) return successPlanId
    const profilePlan = profile?.subscriptionPlanId || resolveProfileSubscriptionPlanId(profile?.subscription)
    const resolved = billingState
      ? resolveOwnerSubscriptionPlanId({
          stripe_subscription_state: { plan_key: billingState.plan, status: billingState.status },
        }, profilePlan)
      : profilePlan
    return normalizeReturnedPlanId(resolved) || 'basic'
  }, [billingState, profile?.subscriptionPlanId, profile?.subscription, successPlanId])

  const clearCheckoutParams = useCallback(() => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      next.delete('subscription_checkout')
      next.delete('session_id')
      next.delete('owner_plan')
      return next
    }, { replace: true })
  }, [setSearchParams])

  const handlePlanCheckout = useCallback(
    async (plan, billingCycleOverride) => {
      if (!plan || plan.id === activePlanId || startingPlanId || confirming) return

      const userId = studio?.data.sellerId ? String(studio.data.sellerId) : localStorage.getItem('userId')
      if (!userId || !/^\d+$/.test(userId)) {
        setCheckoutError(t('ownerTest_checkoutLoginRequired'))
        return
      }

      const billingCycle = billingCycleOverride || period

      setCheckoutError('')
      setStartingPlanId(plan.id)
      const returnPath = `${window.location.pathname}${window.location.search}`
      const result = await startOwnerSubscriptionCheckout({
        plan: plan.id,
        userId,
        customerEmail: profile?.email,
        billingCycle,
        returnPath,
      }).catch(() => ({ ok: false, error: 'billing_networkError' }))
      if (!result.ok) {
        setCheckoutError(
          checkoutErrorText[result.error] ||
            translateBillingError(result.error, t, 'ownerTest_checkoutStripeError')
        )
        setStartingPlanId(null)
      }
    },
    [activePlanId, confirming, checkoutErrorText, period, profile?.email, startingPlanId, t, studio?.data.sellerId]
  )

  const handlePricingStart = useCallback((planId, billingPeriod) => {
    setCheckoutError('')
    setCheckoutDrawer({ planId, period: billingPeriod })
  }, [])

  const handleDrawerSubscribe = useCallback(
    (billingCycle) => {
      if (!checkoutDrawer) return
      const plan = plans.find((item) => item.id === checkoutDrawer.planId)
      if (!plan) return
      setPeriod(billingCycle)
      void handlePlanCheckout(plan, billingCycle)
    },
    [checkoutDrawer, handlePlanCheckout, plans]
  )

  const checkoutDrawerModel = useMemo(() => {
    if (!checkoutDrawer) return null

    const plan = plans.find((item) => item.id === checkoutDrawer.planId)
    if (!plan) return null
    const amount = (cycle) => sellerUsd(sellerPrice(plan.monthly, cycle).charge, getUiIntlLocale(i18n.language))

    return {
      open: true,
      appName: t('ownerTest_subscriptionDrawerAppName'),
      planType: plan.name,
      features: plan.features,
      error: checkoutError,
      pricingOptions: [
        {
          id: 'monthly',
          price: amount('monthly'),
          period: t('ownerTest_subscriptionsBillingMonthly'),
        },
        {
          id: 'yearly',
          price: amount('yearly'),
          period: t('ownerTest_subscriptionsBillingYearly'),
          badge: t('ownerTest_subscriptionDrawerSaveBadge'),
        },
      ],
      defaultPlanId: checkoutDrawer.period,
      subscribeButtonText: t('ownerTest_subscriptionDrawerSubscribe'),
      footerText: t('ownerTest_subscriptionDrawerFooter'),
    }
  }, [checkoutDrawer, checkoutError, i18n.language, plans, t])

  const closeCheckoutDrawer = useCallback(() => {
    if (startingPlanId) return
    setCheckoutDrawer(null)
    setCheckoutError('')
  }, [startingPlanId])

  useEffect(() => {
    const checkout = searchParams.get('subscription_checkout')
    const sessionId = searchParams.get('session_id')
    const ownerPlan = searchParams.get('owner_plan')

    if (checkout === 'canceled') {
      setCheckoutError(t('ownerTest_checkoutCancelled'))
      clearCheckoutParams()
      return
    }

    if (checkout !== 'success' || !sessionId) {
      confirmationRef.current = null
      setConfirming(false)
      return
    }

    // Replayed effects must subscribe to the in-flight response without confirming twice.
    const userId = sellerId ? String(sellerId) : localStorage.getItem('userId')
    const previous = confirmationRef.current
    if (previous?.sessionId !== sessionId || previous.userId !== userId) {
      confirmationRef.current = {
        sessionId,
        userId,
        result: confirmCheckoutSession(sessionId, userId).catch(() => ({ ok: false })),
      }
    }

    let alive = true
    ;(async () => {
      setCheckoutError('')
      setConfirming(true)
      const confirmed = await confirmationRef.current.result
      if (!alive) return
      setConfirming(false)
      if (!confirmed.ok) {
        const readableError =
          checkoutErrorText[confirmed.error] || t('ownerTest_checkoutSyncError')
        setCheckoutError(readableError)
        return
      }
      const confirmedPlanId =
        normalizeReturnedPlanId(confirmed.data?.plan_key) || normalizeReturnedPlanId(ownerPlan)
      if (confirmedPlanId) {
        setSuccessPlanId(confirmedPlanId)
      }
      await Promise.all([reloadProfile(), reloadWorkspace?.()])
      if (!alive) return
      clearCheckoutParams()
    })()

    return () => {
      alive = false
    }
  }, [checkoutErrorText, clearCheckoutParams, reloadProfile, reloadWorkspace, searchParams, sellerId, t])

  const renderNavItem = useCallback(
    ({ id, label, icon: Icon, active, badge, href }) => {
      const className = `ost-nav__item${active ? ' ost-nav__item--active' : ''}`
      const inner = (
        <>
          <Icon size={20} strokeWidth={active ? 2.25 : 2} aria-hidden />
          <span>{label}</span>
          {badge != null && <span className="ost-nav__badge">{badge}</span>}
        </>
      )

      if (href) {
        return (
          <Link key={id} to={href} className={className} onClick={closeMenu}>
            {inner}
          </Link>
        )
      }

      return (
        <button key={id} type="button" className={className} onClick={closeMenu}>
          {inner}
        </button>
      )
    },
    [closeMenu]
  )

  useEffect(() => {
    if (isEmbedded) return undefined
    document.documentElement.classList.add('ost-page-active')
    return () => document.documentElement.classList.remove('ost-page-active')
  }, [isEmbedded])

  useEffect(() => {
    if (!menuOpen) return undefined
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [menuOpen])

  const successPlan = plans.find((plan) => plan.id === successPlanId)
  const successModal = successPlan ? (
    <div className={studio ? 'ost-success-modal ost-studio-success' : 'ost-success-modal'} role="dialog" aria-modal="true" aria-labelledby="ost-success-title">
      <Confetti />
      <button
        type="button"
        className="ost-success-modal__backdrop"
        aria-label={t('ownerTest_ariaCloseCelebration')}
        onClick={() => setSuccessPlanId(null)}
      />
      <div className="ost-success-modal__panel">
        <button
          type="button"
          className="ost-success-modal__close"
          aria-label={t('ownerTest_ariaClose')}
          onClick={() => setSuccessPlanId(null)}
        >
          <X size={20} strokeWidth={2.25} />
        </button>
        <div className="ost-success-modal__icon" aria-hidden>
          <Sparkles size={30} strokeWidth={2.2} />
        </div>
        <h2 id="ost-success-title" className="ost-success-modal__title">
          {t('ownerSaleCelebrationHeadline')}
        </h2>
        <p className="ost-success-modal__text">
          {t('ownerTest_planActiveSubscription')}: {successPlan.name}
        </p>
        <button
          type="button"
          className="ost-success-modal__btn"
          onClick={() => setSuccessPlanId(null)}
        >
          {t('ownerSaleCelebrationCtaVip')}
        </button>
      </div>
    </div>
  ) : null

  const showDate = billingState?.end && ['active', 'trialing', 'past_due'].includes(billingState.status)
  const openPortal = async () => {
    const result = await studio.save('/billing-portal', {})
    if (result?.url && new URL(result.url).origin === 'https://billing.stripe.com') {
      window.location.assign(result.url)
    }
  }

  const offers = (
    <SellerSubscriptionOffers
      key={activePlanId + ':' + (studio?.highlight || highlight || '')}
      plans={plans}
      activePlanId={activePlanId}
      initialPlanId={studio?.highlight || highlight}
      period={period}
      onPeriod={setPeriod}
      busy={Boolean(startingPlanId || confirming || studio?.saving)}
      error={checkoutDrawer ? '' : checkoutError}
      onSelect={handlePricingStart}
      onManage={billingState?.portal ? openPortal : undefined}
      renewal={showDate && (
        <>
          {t(billingState.cancel ? 'sellerStudio.expires' : 'sellerStudio.renew')}
          {' · '}
          <time dateTime={billingState.end}>{studio.date(billingState.end, false)}</time>
        </>
      )}
    />
  )

  const drawer = checkoutDrawerModel && (
    <SubscriptionScreen
      {...checkoutDrawerModel}
      loading={Boolean(startingPlanId)}
      onClose={closeCheckoutDrawer}
      onSubscribe={handleDrawerSubscribe}
    />
  )

  if (studio) {
    return (
      <>
        {offers}
        {drawer}
        {successModal && createPortal(successModal, document.body)}
      </>
    )
  }

  const mainColumn = (
      <div className="ost-body">
        <div className="ost-workspace ost-workspace--pricing">
          <div className="ost-pricing-scene">
            <header className="ost-pricing-hero">
              <div className="ost-pricing-hero__top">
                <button
                  type="button"
                  className="ost-pricing-hero__icon ost-pricing-hero__menu"
                  aria-label={t('ownerTest_ariaOpenMenu')}
                  onClick={openMenu}
                >
                  <Menu size={22} strokeWidth={2.2} />
                </button>
                <p className="ost-pricing-hero__brand">{t('ownerTest_subscriptionDrawerAppName')}</p>
                <div className="ost-pricing-hero__actions">
                  <OwnerSupportButton className="ost-pricing-hero__icon" iconSize={22} />
                  <OwnerNotificationsButton
                    className="ost-pricing-hero__icon"
                    badgeClassName="ost-icon-btn__badge"
                    iconSize={22}
                  />
                  <OwnerTestProfileMenu className="otpm--pricing-hero ost-pricing-hero__profile" />
                </div>
              </div>
            </header>
            {offers}
          </div>
        </div>
      </div>
  )

  if (isEmbedded) {
    return (
      <div className="ost ost--embedded">
        {mainColumn}
        {successModal}
        {drawer}
      </div>
    )
  }

  return (
    <div className={`ost${menuOpen ? ' ost--menu-open' : ''}`}>
      <header className="ost-mob-topbar ost-mobile-only" aria-label={t('ownerTest_ariaMobileHeader')}>
        <div className="ost-mob-topbar__slot ost-mob-topbar__slot--left">
          <button
            type="button"
            className="ost-mob-topbar__menu"
            aria-label={t('ownerTest_ariaOpenMenu')}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen(true)}
          >
            <Menu size={22} strokeWidth={2} />
          </button>
        </div>
        <h1 className="ost-mob-topbar__title">{t('ownerTest_subscriptionsTitle')}</h1>
        <div className="ost-mob-topbar__slot ost-mob-topbar__slot--right">
          <OwnerSupportButton className="ost-mob-topbar__bell" iconSize={22} />
          <OwnerNotificationsButton
            className="ost-mob-topbar__bell"
            badgeClassName="ost-icon-btn__badge"
            iconSize={22}
          />
        </div>
      </header>

      <div
        className="ost-drawer-backdrop ost-mobile-only"
        aria-hidden={!menuOpen}
        onClick={closeMenu}
      />
      <aside
        className={`ost-drawer ost-mobile-only${menuOpen ? ' ost-drawer--open' : ''}`}
        aria-label={t('ownerTest_ariaCabinetMenu')}
        aria-hidden={!menuOpen}
      >
        <div className="ost-drawer__head">
          <div className="ost-mob-topbar__brand">
            <SiteBrandLogo textClassName="ost-logo__text" />
          </div>
          <button type="button" className="ost-drawer__close" aria-label={t('ownerTest_ariaCloseMenu')} onClick={closeMenu}>
            <X size={22} />
          </button>
        </div>
        <div className="ost-sidebar__divider ost-sidebar__divider--drawer" aria-hidden />
        <nav className="ost-nav ost-nav--drawer">{navItems.map(renderNavItem)}</nav>
      </aside>

      <aside className="ost-sidebar ost-desktop-only">
        <div className="ost-sidebar__brand">
          <SiteBrandLogo textClassName="ost-logo__text" />
        </div>
        <div className="ost-sidebar__divider" aria-hidden />

        <nav className="ost-nav" aria-label={t('ownerTest_ariaSellerCabinet')}>
          {navItems.map(renderNavItem)}
        </nav>

        <div className="ost-sidebar-promo">
          <p className="ost-sidebar-promo__title">{t('heroPitchBecomeBuyerCta')}</p>
          <p className="ost-sidebar-promo__text">{t('heroPitchBecomeBuyerBody')}</p>
          <button type="button" className="ost-btn ost-btn--primary ost-btn--sm">
            {t('heroPitchBecomeBuyerCta')}
          </button>
          <img
            className="ost-sidebar-promo__img"
            src={OST_IMAGES.promoSidebarBuyer}
            alt=""
            loading="lazy"
          />
        </div>
      </aside>

      {mainColumn}
      {successModal}
      {drawer}
    </div>
  )
}
