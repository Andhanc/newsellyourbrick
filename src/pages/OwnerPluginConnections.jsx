import { ArrowUpRight, CalendarDays, Check, Clock3 } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import OwnerAiPlugins from '../components/OwnerAiPlugins'
import { useOwnerCalendarConnection } from '../hooks/useOwnerCalendarConnection'
import './OwnerPluginConnections.css'

export default function OwnerPluginConnections() {
  const { t } = useTranslation()
  const { act, busy, messageKey, status } = useOwnerCalendarConnection()
  const button = {
    connected: ['disconnect', 'disconnect'],
    disconnected: ['connect', 'connect'],
    reconnect: ['connect', 'reconnect'],
    error: ['retry', 'retry'],
  }[status]
  const secondary = status === 'connected'

  return (
    <main className="owner-plugin-connections" aria-labelledby="owner-plugin-connections-title">
      <header className="owner-plugin-connections__header">
        <h1 id="owner-plugin-connections-title">{t('ownerPlugins.nav')}</h1>
      </header>
      <OwnerAiPlugins />
      <section className="owner-plugin-connections__card" aria-labelledby="owner-calendar-title">
        <div className="owner-plugin-connections__copy">
          <div className="owner-plugin-connections__icon">
            <CalendarDays size={30} strokeWidth={1.8} aria-hidden="true" />
          </div>
          <h2 id="owner-calendar-title">{t('ownerPlugins.provider')}</h2>
          <p>{t('ownerPlugins.description')}</p>
          <span className="owner-plugin-connections__status" data-status={status} role="status">
            <span aria-hidden="true" />
            {t(`ownerPlugins.status.${status}`)}
          </span>
          {button && (
            <button
              type="button"
              className={`owner-plugin-connections__button${secondary ? ' owner-plugin-connections__button--secondary' : ''}`}
              disabled={busy}
              onClick={() => void act(button[0])}
            >
              {t(busy ? 'ownerPlugins.working' : `ownerPlugins.${button[1]}`)}
              {!secondary && <ArrowUpRight size={19} aria-hidden="true" />}
            </button>
          )}
          {messageKey && <p className="owner-plugin-connections__notice" role="status">{t(messageKey)}</p>}
        </div>
        <div className="owner-plugin-connections__preview">
          <div className="owner-plugin-connections__calendar">
            <div className="owner-plugin-connections__calendar-header" aria-hidden="true">
              <CalendarDays size={20} />
              <span />
            </div>
            <div className="owner-plugin-connections__event owner-plugin-connections__event--pending">
              <Clock3 size={19} aria-hidden="true" />
              <div><strong>{t('ownerPlugins.testDrive')}</strong><span>{t('ownerPlugins.pending')}</span></div>
            </div>
            <div className="owner-plugin-connections__event owner-plugin-connections__event--confirmed">
              <Check size={19} aria-hidden="true" />
              <div><strong>{t('ownerPlugins.testDrive')}</strong><span>{t('ownerPlugins.confirmed')}</span></div>
            </div>
          </div>
        </div>
      </section>
    </main>
  )
}
