export function taskSchedulePayload(form, dateField) {
  const mode = form.get('timerMode')
  if (!mode) return { due_at: new Date(form.get(dateField)).toISOString() }
  const minutes = Number(form.get('days')) * 1440 + Number(form.get('hours')) * 60 + Number(form.get('minutes'))
  return { timer: { minutes, mode, locale: form.get('timerLocale') } }
}

export function remainingTime(dueAt, now) {
  const seconds = Math.max(0, Math.ceil((Date.parse(dueAt) - now) / 1000))
  const days = Math.floor(seconds / 86400)
  const clock = [Math.floor(seconds / 3600) % 24, Math.floor(seconds / 60) % 60, seconds % 60]
    .map((value) => String(value).padStart(2, '0')).join(':')
  return { expired: seconds === 0, days, clock }
}

// Rebuild on every workspace update so deleted, completed and moved tasks lose their alarms.
export function watchTaskTimers(activities, since, onExpire) {
  const timers = activities
    .filter((task) => task.timer_mode && !task.completed_at && Date.parse(task.due_at) > since)
    .sort((a, b) => Date.parse(a.due_at) - Date.parse(b.due_at))
  let timeout
  function check() {
    clearTimeout(timeout)
    const now = Date.now()
    while (timers.length && Date.parse(timers[0].due_at) <= now) onExpire(timers.shift())
    if (timers.length) timeout = setTimeout(check, Math.min(2147483647, Date.parse(timers[0].due_at) - now))
  }
  check()
  document.addEventListener('visibilitychange', check)
  return () => {
    clearTimeout(timeout)
    document.removeEventListener('visibilitychange', check)
  }
}
