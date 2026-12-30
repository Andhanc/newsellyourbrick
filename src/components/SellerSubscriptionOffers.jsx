import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowRight, ArrowUpRight, Check } from 'lucide-react'
import { publicAsset } from '../utils/publicAsset'
import { getUiIntlLocale } from '../utils/uiIntlLocale'
import { getNextOwnerSubscriptionPlanId } from '../utils/ownerTestI18n'
import { sellerPrice, sellerUsd } from '../utils/sellerSubscriptions'
import './BuyerSubscriptionOffers.css'
import './ui/pricing-interaction.css'
import './SellerSubscriptionOffers.css'

function PlanBenefits({ plan, period, action, busy, onAction }) {
  const { t, i18n } = useTranslation()
  const price = sellerPrice(plan.monthly, period)
  const money = (amount) => sellerUsd(amount, getUiIntlLocale(i18n.language))
  return (
    <div className="seller-offer__details">
      <div key={plan.id} className="seller-offer__copy">
        <h2>{plan.headline}</h2>
        <p>{plan.description}</p>
        <ul>
          {plan.features.map(({ text }) => (
            <li key={text}><Check size={16} aria-hidden />{text}</li>
          ))}
        </ul>
      </div>
      {price.saved > 0 && (
        <div className="seller-offer__savings">
          <span>{t('ownerTest_planPerYear', { price: money(price.charge) })}</span>
          <b>{t('sellerStudio.offers.saving', { amount: money(price.saved) })}</b>
        </div>
      )}
      <button type="button" className="pricing-interaction__cta" disabled={busy || !onAction} onClick={onAction}>
        {action}{onAction && <ArrowRight size={18} aria-hidden />}
      </button>
    </div>
  )
}

export default function SellerSubscriptionOffers({
  plans, activePlanId, initialPlanId, period, onPeriod, onSelect, busy, error, onManage, renewal,
}) {
  const { t, i18n } = useTranslation()
  const nextId = getNextOwnerSubscriptionPlanId(activePlanId)
  const next = plans.find(({ id }) => id === nextId)
  const active = plans.find(({ id }) => id === activePlanId)
  const [picked, setPicked] = useState(initialPlanId)
  const selected = plans.find(({ id }) => id === picked) || next || active || plans[0]
  const yearly = period === 'yearly'
  const locale = getUiIntlLocale(i18n.language)

  const lead = nextId === 'standard' ? t('sellerStudio.offers.standard.description')
    : nextId === 'pro' ? t('sellerStudio.offers.toPro')
    : nextId === 'institutional' ? t('sellerStudio.offers.toVip')
    : t('sellerStudio.offers.top')

  function details(plan, compact) {
    const current = plan === active
    const upgrade = plans.indexOf(plan) > plans.indexOf(active)
    const previewNext = compact && !upgrade && next
    const action = upgrade
      ? t('sellerStudio.offers.upgrade', { plan: plan.name })
      : previewNext ? t('sellerStudio.offers.preview', { plan: next.name })
      : current ? t('ownerTest_planCurrent') : t('sellerStudio.offers.included', { plan: active.name })
    const onAction = upgrade ? () => onSelect(plan.id, period)
      : previewNext ? () => setPicked(next.id) : undefined
    return <PlanBenefits {...{ plan, period, action, busy, onAction }} />
  }

  return (
    <section className="seller-offers" aria-labelledby="seller-pricing-title">
      <div className="buyer-subscription-offers__hero">
        <h1 className="buyer-subscription-offers__title" id="seller-pricing-title">
          <span>{t('ownerTest_subscriptionsHeroBefore')}</span>
          <span><span className="buyer-subscription-offers__pill">{t('ownerTest_subscriptionsHeroHighlight')}</span>{' '}{t('ownerTest_subscriptionsHeroAfter')}</span>
        </h1>
        <p className="buyer-subscription-offers__lead">
          {lead}
        </p>
      </div>
      <div className="pricing-interaction seller-offers__panel">
        <div className="pricing-interaction__period" role="group" aria-label={t('buyerPricing_billingGroupAria')}>
          <div className="pricing-interaction__period-indicator" style={{ transform: yearly ? 'translateX(100%)' : 'none' }} aria-hidden />
          {['monthly', 'yearly'].map((cycle) => (
            <button type="button" key={cycle} className="pricing-interaction__period-btn"
              aria-pressed={period === cycle} disabled={busy} onClick={() => onPeriod(cycle)}>
              {t(cycle === 'yearly' ? 'ownerTest_subscriptionsBillingYearly' : 'ownerTest_subscriptionsBillingMonthly')}
              {cycle === 'yearly' && <span>{t('ownerTest_subscriptionsYearlySaveBadge')}</span>}
            </button>
          ))}
        </div>
        <div className="seller-offers__grid" role="group" aria-label={t('sellerStudio.pickPlan')}>
          {plans.map((plan) => {
            const chosen = plan === selected
            const featured = plan === next
            const price = sellerPrice(plan.monthly, period)
            return (
              <article key={plan.id} className={'seller-offer' + (featured ? ' pricing-interaction__plan--popular' : '')}
                data-chosen={chosen} data-featured={featured}>
                <button type="button" className="seller-offer__option" aria-pressed={chosen} disabled={busy}
                  onClick={() => setPicked(plan.id)}>
                  <img width="58" height="58" alt="" src={publicAsset('images/seller-studio/plan-' + plan.id + '.webp')} />
                  <span className="pricing-interaction__plan-copy">
                    <span className="pricing-interaction__plan-title-row">
                      <span className="pricing-interaction__plan-title">{plan.name}</span>
                      {featured && <span className="pricing-interaction__plan-badge">{t('buyerPricing_badgeBest')}</span>}
                      {active === plan && <span className="seller-offer__current">{t('sellerStudio.offers.current')}</span>}
                    </span>
                    <span className="seller-offer__price" key={period}>
                      {yearly && <s aria-hidden="true">{sellerUsd(plan.monthly, locale)}</s>}
                      <b>{sellerUsd(price.perMonth, locale)}</b>
                      {t('buyerPricing_perMonth')}
                    </span>
                  </span>
                  <span className={'pricing-interaction__radio' + (chosen ? ' pricing-interaction__radio--selected' : '')} aria-hidden>
                    <span className={'pricing-interaction__radio-dot' + (chosen ? ' pricing-interaction__radio-dot--visible' : '')} />
                  </span>
                </button>
                <div className="seller-offer__desktop">{details(plan, false)}</div>
              </article>
            )
          })}
        </div>
        <div className="seller-offer__mobile" aria-live="polite">{details(selected, true)}</div>
        {error && <p role="alert">{error}</p>}
      </div>
      {(renewal || onManage) && (
        <div className="seller-offers__account">
          {renewal && <span>{renewal}</span>}
          {onManage && <button type="button" disabled={busy} onClick={onManage}>
            {t('sellerStudio.billing')} <ArrowUpRight size={16} aria-hidden />
          </button>}
        </div>
      )}
    </section>
  )
}
