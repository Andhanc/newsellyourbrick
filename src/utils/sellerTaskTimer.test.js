import test from 'node:test'
import assert from 'node:assert/strict'
import { remainingTime, taskSchedulePayload, watchTaskTimers } from './sellerTaskTimer.js'

test('task form sends either a date or the full duration and the selected alert', () => {
  const values = new FormData()
  values.set('at', '2026-12-30T12:00:00Z')
  assert.deepEqual(taskSchedulePayload(values, 'at'), { due_at: '2026-12-30T12:00:00.000Z' })
  for (const [field, value] of Object.entries({ days: 1, hours: 2, minutes: 3, timerMode: 'push', timerLocale: 'ru' })) {
    values.set(field, value)
  }
  assert.deepEqual(taskSchedulePayload(values, 'at'), { timer: { minutes: 1563, mode: 'push', locale: 'ru' } })
})

test('timer counts down across days and switches to expired only at its deadline', () => {
  const now = Date.now()
  const at = (delta) => new Date(now + delta).toISOString()
  assert.deepEqual(remainingTime(at(90061000), now), { expired: false, days: 1, clock: '01:01:01' })
  assert.equal(remainingTime(at(1), now).clock, '00:00:01')
  assert.deepEqual(remainingTime(at(0), now), { expired: true, days: 0, clock: '00:00:00' })
  assert.equal(remainingTime(at(-60000), now).expired, true)
})

test('alarms survive a suspended tab, fire once and cancel on completion, removal or rescheduling', (t) => {
  const now = Date.now()
  const previous = globalThis.document
  globalThis.document = new EventTarget()
  t.after(() => { globalThis.document = previous })
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now })
  const task = (id, offset) => ({ id, due_at: new Date(now + offset).toISOString(), timer_mode: 'sound' })
  const calls = []
  const fire = (row) => calls.push(row.id)
  const cancel = watchTaskTimers([task(1, 1500), task(2, 2000), task(3, 3000)], now, fire)
  t.mock.timers.tick(1000)
  cancel()
  const stop = watchTaskTimers([
    { ...task(1, 1500), completed_at: new Date(now) },
    task(2, 5000), task(4, -1), task(5, 4000), { ...task(6, 2500), timer_mode: null },
  ], Date.now(), fire)
  t.mock.timers.tick(2500)
  assert.deepEqual(calls, [])
  t.mock.timers.setTime(now + 6000)
  document.dispatchEvent(new Event('visibilitychange'))
  t.mock.timers.tick(5000)
  assert.deepEqual(calls, [5, 2])
  stop()
})
