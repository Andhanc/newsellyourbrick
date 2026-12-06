import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '@clerk/clerk-react'
import { useTranslation } from 'react-i18next'
import { useSearchParams } from 'react-router-dom'
import { getMobileAuthToken } from '../services/authService'
import { requestSellerCalendar } from '../services/sellerCalendarApi'

export function useOwnerCalendarConnection() {
  const { i18n } = useTranslation()
  const { getToken, isLoaded, userId } = useAuth()
  const hasSession = Boolean(userId || getMobileAuthToken())
  const [query] = useSearchParams()
  const [notice, setNotice] = useState(null)
  const [status, setStatus] = useState('loading')
  const [busy, setBusy] = useState(false)
  const completion = useRef(null)

  const loadStatus = useCallback(async (signal) => {
    try {
      const data = await requestSellerCalendar('status', { getToken, signal })
      if (!signal?.aborted) setStatus(data.status)
    } catch {
      if (!signal?.aborted) setStatus('error')
    }
  }, [getToken])

  useEffect(() => {
    if (!isLoaded) return undefined
    if (!hasSession) {
      setStatus('disconnected')
      return undefined
    }
    const controller = new AbortController()
    if (!completion.current || completion.current.userId !== userId) {
      completion.current = null
      const fragment = new URLSearchParams(window.location.hash.slice(1))
      const code = fragment.get('calendarCode')
      const state = fragment.get('calendarState')
      if (code && state) {
        const { pathname, search } = window.location
        window.history.replaceState(window.history.state, '', pathname + search)
        completion.current = {
          userId,
          request: requestSellerCalendar('complete', { getToken, grant: { code, state } }),
        }
      }
    }
    if (completion.current) {
      void completion.current.request.then((data) => {
        if (controller.signal.aborted) return
        setStatus(data.status)
        setNotice(data.result)
      }).catch(() => {
        if (controller.signal.aborted) return
        setNotice('error')
        void loadStatus(controller.signal)
      })
    } else {
      void loadStatus(controller.signal)
    }
    return () => controller.abort()
  }, [getToken, hasSession, isLoaded, loadStatus, userId])

  async function act(action) {
    setBusy(true)
    setNotice('')
    try {
      if (action === 'retry') {
        setStatus('loading')
        await loadStatus()
        return
      }
      const data = await requestSellerCalendar(action, {
        getToken,
        locale: i18n.resolvedLanguage || i18n.language,
      })
      if (data.status) setStatus(data.status)
      if (data.result) {
        setNotice(data.result)
        if (!data.status) await loadStatus()
      }
    } catch {
      setNotice('error')
    } finally {
      setBusy(false)
    }
  }

  const callbackResult = notice ?? query.get('calendar')
  const messageKey = {
    error: status === 'unavailable' ? 'ownerPlugins.status.unavailable' : 'ownerPlugins.connectError',
    cancelled: 'ownerPlugins.cancelled',
    connected: status === 'connected' ? 'ownerPlugins.syncStarted' : null,
  }[callbackResult]

  return { act, busy, hasSession, isLoaded, messageKey, status }
}
