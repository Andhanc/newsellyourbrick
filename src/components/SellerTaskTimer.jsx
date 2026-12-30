import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import { AlarmClock, Bell, CalendarDays, Timer, Volume2, X } from 'lucide-react'
import { isNativeSellerCrm } from '../services/sellerCrmApi'
import { remainingTime, watchTaskTimers } from '../utils/sellerTaskTimer'
import './SellerTaskTimer.css'

let audio
function prepareSound() {
  try {
    const Context = window.AudioContext || window.webkitAudioContext
    if (!Context) return false
    audio ??= new Context()
    if (audio.state === 'suspended') void audio.resume().catch(() => {})
    return true
  } catch {
    return false
  }
}

function chime() {
  if (!prepareSound()) return
  for (const [index, frequency] of [659, 880, 988].entries()) {
    const start = audio.currentTime + 0.18 * index
    const tone = audio.createOscillator()
    const gain = audio.createGain()
    tone.frequency.value = frequency
    gain.gain.setValueAtTime(0, start)
    gain.gain.linearRampToValueAtTime(0.13, start + 0.025)
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.58)
    tone.connect(gain).connect(audio.destination)
    tone.start(start)
    tone.stop(start + 0.6)
  }
}

async function browserNotification(task, title) {
  if (isNativeSellerCrm() || window.Notification?.permission !== 'granted') return
  const options = { body: task.title, tag: 'seller-task-' + task.id, silent: true, data: { url: '/owner-test/crm' } }
  try {
    const registration = await navigator.serviceWorker?.getRegistration()
    if (registration) return await registration.showNotification(title, options)
    const notification = new Notification(title, options)
    notification.onclick = () => { window.focus(); notification.close() }
  } catch {
    // The in-app alert stays available when the browser blocks system notifications.
  }
}

export function TaskTimerAlerts({ activities }) {
  const { t } = useTranslation()
  const [alert, setAlert] = useState(null)
  const since = useRef(Date.now())
  useEffect(() => {
    if (!activities) return
    const start = since.current
    since.current = Date.now()
    const stop = watchTaskTimers(activities, start, (task) => {
      since.current = Date.now()
      setAlert(task)
      const key = 'seller-task-alarm:' + task.seller_id + ':' + task.id
      try {
        if (localStorage.getItem(key) === task.due_at) return
        localStorage.setItem(key, task.due_at)
      } catch {
        // Private browsing may disable storage.
      }
      if (task.timer_mode === 'sound') chime()
      else void browserNotification(task, t('sellerStudio.taskTimer.expired'))
    })
    // Browsers require a user gesture to resume audio after a reload.
    const sound = activities.some((a) => !a.completed_at && a.timer_mode === 'sound' && Date.parse(a.due_at) > Date.now())
    if (sound) {
      window.addEventListener('click', prepareSound, { once: true })
      window.addEventListener('keydown', prepareSound, { once: true })
    }
    return () => {
      stop()
      window.removeEventListener('click', prepareSound)
      window.removeEventListener('keydown', prepareSound)
    }
  }, [activities, t])
  useEffect(() => {
    if (!alert) return
    const timeout = setTimeout(() => setAlert(null), 12000)
    return () => clearTimeout(timeout)
  }, [alert])
  if (!alert || !activities?.some((a) => a.id === alert.id && a.due_at === alert.due_at && !a.completed_at)) return null
  return createPortal(
    <div role="alert" className="seller-alarm">
      <AlarmClock size={23} />
      <div><strong>{t('sellerStudio.taskTimer.expired')}</strong><span>{alert.title}</span></div>
      <button type="button" aria-label={t('ownerCrm.actions.close')} onClick={() => setAlert(null)}><X size={18} /></button>
    </div>,
    document.body,
  )
}

export function TaskTimerBadge({ task }) {
  if (!task?.timer_mode || task.completed_at) return null
  return <Countdown key={task.due_at} task={task} />
}

function Countdown({ task }) {
  const { t } = useTranslation()
  const [now, setNow] = useState(Date.now)
  const { days, clock, expired } = remainingTime(task.due_at, now)
  useEffect(() => {
    if (expired) return
    const refresh = () => setNow(Date.now())
    const id = setInterval(refresh, 1000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      clearInterval(id)
      document.removeEventListener('visibilitychange', refresh)
    }
  }, [expired])
  const Icon = expired ? AlarmClock : task.timer_mode === 'push' ? Bell : Volume2
  return (
    <span className="seller-countdown" data-expired={expired} role={expired ? 'status' : 'timer'}>
      <Icon aria-hidden="true" size={15} />
      {expired ? t('sellerStudio.taskTimer.expired') : (days ? t('sellerStudio.taskTimer.dayShort', { days }) + ' ' : '') + clock}
    </span>
  )
}

export function SellerTaskSchedule({ task, dateName, defaultDate }) {
  const { t, i18n } = useTranslation()
  const [timed, setTimed] = useState(Boolean(task?.timer_mode))
  const [mode, setMode] = useState(task?.timer_mode || 'sound')
  const [permission, setPermission] = useState(() => globalThis.Notification?.permission)
  const total = task?.timer_minutes ?? 15
  const [duration, setDuration] = useState({
    days: Math.floor(total / 1440), hours: Math.floor(total / 60) % 24, minutes: total % 60,
  })
  const zero = !Object.values(duration).some(Number)
  const text = (name) => t('sellerStudio.taskTimer.' + name)
  const native = isNativeSellerCrm()
  const soundAvailable = Boolean(globalThis.AudioContext || globalThis.webkitAudioContext)
  const hint = mode === 'sound' ? (soundAvailable ? 'soundHint' : 'unavailable')
    : native ? 'appHint' : permission === 'granted' ? 'pushHint' : 'blocked'
  useEffect(() => {
    if (!timed || mode !== 'sound') return
    window.addEventListener('submit', prepareSound, true)
    return () => window.removeEventListener('submit', prepareSound, true)
  }, [timed, mode])

  async function choose(next) {
    setMode(next)
    if (next === 'push' && !native && window.Notification?.permission === 'default') {
      try { setPermission(await Notification.requestPermission()) } catch { setPermission('denied') }
    }
  }
  return (
    <div className="seller-schedule">
      <div className="seller-schedule-switch">
        <button type="button" aria-pressed={!timed} onClick={() => setTimed(false)}>
          <CalendarDays size={17} />{t('ownerCrm.labels.dateTime')}
        </button>
        <button type="button" aria-pressed={timed} onClick={() => setTimed(true)}>
          <Timer size={18} />{text('timer')}
        </button>
      </div>
      <div hidden={timed}>
        <input type="datetime-local" name={dateName} aria-label={t('ownerCrm.labels.dateTime')}
          required disabled={timed} defaultValue={defaultDate} />
      </div>
      {timed && (
        <div className="seller-timer-options">
          <input type="hidden" name="timerLocale" value={(i18n.resolvedLanguage || i18n.language || 'en').split('-')[0]} />
          <input type="hidden" name="timerMode" value={mode} />
          {task?.timer_mode && <div className="seller-restart"><TaskTimerBadge task={task} />{text('restart')}</div>}
          <div className="seller-duration">
            {Object.entries({ days: 365, hours: 23, minutes: 59 }).map(([name, max]) => (
              <label key={name}>{text(name)}
                <input type="number" inputMode="numeric" name={name} min={zero && name === 'minutes' ? 1 : 0}
                  required={zero && name === 'minutes'} max={max} value={duration[name]}
                  onFocus={(event) => event.target.select()}
                  onChange={(event) => setDuration({ ...duration, [name]: event.target.value })} />
              </label>
            ))}
          </div>
          {zero && <span className="seller-timer-warning" role="alert">{text('minimum')}</span>}
          <strong>{text('alert')}</strong>
          <div className="seller-schedule-switch seller-alert-switch">
            {['sound', 'push'].map((value) => (
              <button key={value} type="button" aria-pressed={mode === value} onClick={() => choose(value)}>
                {value === 'push' ? <Bell size={18} /> : <Volume2 size={18} />}{text(value)}
              </button>
            ))}
          </div>
          <div className="seller-timer-hint" role="status">{text(hint)}</div>
        </div>
      )}
    </div>
  )
}
