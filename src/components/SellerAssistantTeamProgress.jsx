import { Check, ChevronDown, CircleAlert, Clock3, Network, ScanSearch } from 'lucide-react'
import { useTranslation } from 'react-i18next'

const STATUS_ICONS = { waiting: Clock3, running: ScanSearch, done: Check, failed: CircleAlert }

export default function SellerAssistantTeamProgress({ progress }) {
  const { t } = useTranslation()
  const { phase, agents } = progress
  const settled = phase === 'finished' || phase === 'failed'
  const active = agents.filter(({ model, status }) => model && status === 'running').length
  const completed = agents.filter(({ model, status }) => model && status === 'done').length

  return (
    <details className="seller-team-progress" data-phase={phase} open={!settled} key={settled ? 'settled' : 'active'}>
      <summary className="seller-team-progress__summary">
        <span className="seller-team-progress__mark" aria-hidden="true">
          {phase === 'finished' ? <Check size={17} /> : phase === 'failed' ? <CircleAlert size={17} /> : <Network size={17} />}
        </span>
        <span className="seller-team-progress__heading">
          <strong>{t(`ownerAssistantTeam.phase.${phase}`)}</strong>
          <small>{settled ? t('ownerAssistantTeam.completed', { count: completed }) : t('ownerAssistantTeam.active', { count: active })}</small>
        </span>
        <ChevronDown className="seller-team-progress__chevron" size={16} aria-hidden="true" />
      </summary>
      <ul className="seller-team-progress__list">
        {agents.map(({ id, task, status, model }) => {
          const Icon = STATUS_ICONS[status]
          return (
            <li key={id} className="seller-team-progress__agent" data-status={status}>
              <span className="seller-team-progress__agent-icon" aria-hidden="true"><Icon size={15} /></span>
              <span className="seller-team-progress__agent-details">
                <strong>{t(`ownerAssistantTeam.task.${task}`)}</strong>
                {model && <small>{model}</small>}
              </span>
              <span className="seller-team-progress__status">{t(`ownerAssistantTeam.status.${status}`)}</span>
            </li>
          )
        })}
      </ul>
    </details>
  )
}
