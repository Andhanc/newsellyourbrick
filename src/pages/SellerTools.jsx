import { useState } from 'react'
import { ChevronRight, Info, LockKeyhole } from 'lucide-react'
import { PiSparkleFill } from 'react-icons/pi'
import { publicAsset } from '../utils/publicAsset'
import { resolveOwnerSubscriptionPlanId } from '../utils/ownerTestProfile'
import { localDate } from '../utils/sellerStudio'
import './SellerTools.css'

const plans = [
  ['standard', 'ownerTest_planStandard', 'ownerTest_planFeatureStandard1'],
  ['pro', 'ownerTest_planPro', 'ownerTest_planFeaturePro2'],
  ['institutional', 'ownerTest_planVip', 'ownerTest_planFeatureInstitutional3'],
]

const toolGroups = [
  ['toolListing', ['value', 'deck', 'promotion']],
  ['toolDeals', ['records', 'calendar', 'drive']],
  ['toolAnalytics', ['bids', 'report', 'forecast']],
  ['menuServices', ['assistant', 'plugins']],
]
// Preview only. All rows keep their existing navigation and permissions.
const minimumPlan = {
  deck: 'pro',
  report: 'pro',
  forecast: 'pro',
  assistant: 'institutional',
  plugins: 'institutional',
}
const toolIds = toolGroups.flatMap(([, tools]) => tools)
const planIndex = (id) =>
  Math.max(
    0,
    plans.findIndex(([planId]) => planId === id),
  )

function PlanSlider({ studio, current, ordered, onPreview }) {
  const { data, nav, lang, t, now, profile } = studio
  const { billing } = data
  const end = localDate(billing?.end ?? profile?.subscriptionPeriodEnd)
  const validUntil =
    +end > now && (!billing || ['active', 'trialing'].includes(billing.status))
      ? t('sellerStudio.toolShelf.until', { date: end.toLocaleDateString(lang) })
      : null
  function previewNearest({ currentTarget: track }) {
    const range = track.scrollWidth - track.clientWidth
    if (range <= 0) return
    const progress = Math.max(0, Math.min(1, track.scrollLeft / range))
    onPreview(Math.round(progress * (ordered.length - 1)))
  }

  function reveal(card) {
    card?.scrollIntoView({ block: 'nearest', inline: 'start' })
  }

  return (
    <section className="st-plans" aria-label={t('ownerTest_subscriptionsTitle')} onScroll={previewNearest}>
      {ordered.map(([id, name, feature]) => (
        <button
          key={id}
          type="button"
          className={'st-plan st-plan--' + id}
          aria-current={current === id ? 'true' : undefined}
          onClick={(event) => {
            const card = event.currentTarget
            const track = card.parentElement.getBoundingClientRect()
            const box = card.getBoundingClientRect()
            if (box.left < track.left - 2 || box.right > track.right + 2) reveal(card)
            else nav('plans', id)
          }}
          onKeyDown={(event) => {
            if (!['ArrowLeft', 'ArrowRight'].includes(event.key)) return
            event.preventDefault()
            const card = event.currentTarget
            const next = event.key === 'ArrowRight' ? card.nextElementSibling : card.previousElementSibling
            next?.focus({ preventScroll: true })
            reveal(next)
          }}
        >
          <span className="st-plan-copy">
            <span className="st-plan-tag">
              {t(current === id ? 'sellerStudio.toolShelf.current' : 'sellerStudio.toolShelf.plan')}
            </span>
            <strong>{t(name)}</strong>
            <span className="st-plan-detail">
              <span>{current === id && validUntil ? validUntil : t(feature)}</span>
              <Info size={13} aria-hidden="true" />
            </span>
          </span>
          <img
            alt=""
            draggable={false}
            src={publicAsset('images/seller-studio/plan-' + id + '.webp')}
            width="360"
            height="360"
          />
        </button>
      ))}
    </section>
  )
}

function ToolRow({ id, required, studio }) {
  const { t, nav, label } = studio
  const planLabel = required && t(plans[planIndex(required)][1])
  return (
    <li>
      <button
        type="button"
        onClick={() => nav(id)}
        aria-describedby={required ? 'sf-hint-' + id + ' sf-access-' + id : 'sf-hint-' + id}
        aria-labelledby={'sf-name-' + id}
        data-requires={required}
      >
        <img src={publicAsset('images/seller-studio/tools/' + id + '.webp')} alt="" width="40" height="40" />
        <span>
          <span id={'sf-name-' + id}>{id === 'records' ? t('ownerCrm.tabs.deals') : label(id)}</span>
          <small id={'sf-hint-' + id}>{t('sellerStudio.toolShelf.' + id)}</small>
        </span>
        {required ? (
          <span
            className="st-access"
            id={'sf-access-' + id}
            role="img"
            aria-label={t('sellerStudio.toolShelf.requires', { plan: planLabel })}
          >
            <LockKeyhole size={13} aria-hidden="true" />
            {planLabel}
          </span>
        ) : (
          <ChevronRight className="st-next" size={18} aria-hidden="true" />
        )}
      </button>
    </li>
  )
}

function ToolPreview({ studio, current }) {
  const { t } = studio
  const [slide, setSlide] = useState(0)
  const first = planIndex(current)
  const ordered = [...plans.slice(first), ...plans.slice(0, first)]
  const tier = planIndex(ordered[slide][0])
  const locked = (id) => planIndex(minimumPlan[id]) > tier
  const available = toolIds.filter((id) => !locked(id)).length

  return (
    <div className="sf-tools">
      <PlanSlider studio={studio} current={current} ordered={ordered} onPreview={setSlide} />
      <h1 className="st-title" aria-live="polite" aria-atomic="true">
        <PiSparkleFill aria-hidden="true" />
        <span>
          {t('sellerStudio.toolShelf.available')}{' '}
          <em>{t('sellerStudio.toolShelf.title', { available, total: toolIds.length })}</em>
        </span>
        <PiSparkleFill aria-hidden="true" />
      </h1>
      {toolGroups.map(([group, tools]) => (
        <section key={group} className="st-group" aria-labelledby={'sf-' + group}>
          <h2 id={'sf-' + group}>{t('sellerStudio.' + group)}</h2>
          <ul>
            {tools.map((id) => (
              <ToolRow key={id} id={id} required={locked(id) ? minimumPlan[id] : undefined} studio={studio} />
            ))}
          </ul>
        </section>
      ))}
    </div>
  )
}

export default function SellerTools({ studio }) {
  const { data, profile } = studio
  const { billing } = data
  const current =
    data.sellerId &&
    resolveOwnerSubscriptionPlanId(
      { stripe_subscription_state: { plan_key: billing?.plan, status: billing?.status } },
      profile?.subscriptionPlanId,
    )
  return <ToolPreview key={current} studio={studio} current={current} />
}
