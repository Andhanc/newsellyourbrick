import { useState, useRef, useEffect } from 'react'
import { useAuth } from '@clerk/clerk-react'
import { useTranslation } from 'react-i18next'
import { MessageCircle } from 'lucide-react'
import { requestSellerCrm } from '../services/sellerCrmApi'
import './BookingConversation.css'

const topics = ['arrival', 'keys', 'parking', 'delay', 'ready', 'confirmed']
export default function BookingConversation({ bookingId, buyer = false, scrollOnOpen = false, toggleLabels }) {
  const { t, i18n } = useTranslation()
  const { getToken, userId } = useAuth()
  const [open, setOpen] = useState(false)
  const [data, setData] = useState(null)
  const [error, setError] = useState(false)
  const [busy, setBusy] = useState(false)
  const path = '/test-drive/' + bookingId + '/messages' + (buyer ? '?side=buyer' : '')
  const refresh = useRef(null)
  const log = useRef(null)
  const conversation = useRef(null)
  useEffect(() => {
    if (!open) return
    const controller = new AbortController()
    let pending = false
    async function read(topic) {
      if (pending) return
      pending = true
      setBusy(true)
      try {
        const result = await requestSellerCrm(path, {
          getToken,
          signal: controller.signal,
          ...(topic && { method: 'POST', body: { topic } }),
        })
        if (!controller.signal.aborted) {
          setData(result)
          setError(false)
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setData(null)
          setError(true)
        }
      } finally {
        pending = false
        if (!controller.signal.aborted) setBusy(false)
      }
    }
    setData(null)
    refresh.current = read
    read()
    const timer = setInterval(() => {
      if (!document.hidden) read()
    }, 20000)
    return () => {
      clearInterval(timer)
      controller.abort()
    }
  }, [open, path, userId, getToken])
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }, [data?.messages.at(-1)?.id, open])
  const ready = Boolean(data || error)
  useEffect(() => {
    if (scrollOnOpen && open && ready) conversation.current?.scrollIntoView({ block: 'start' })
  }, [scrollOnOpen, open, ready])
  return (
    <section className="sy-conversation" ref={conversation}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}>
        <MessageCircle size={18} />
        {toggleLabels ? (open ? toggleLabels.close : toggleLabels.open) : t('sellerStudio.chat')}
      </button>
      {open && (
        <>
          {error && (
            <button type="button" role="alert" onClick={() => refresh.current()}>
              {t('ownerCrm.actions.retry')}
            </button>
          )}
          {!data && busy && <progress />}
          {data && (
            <>
              <div role="log" ref={log}>
                {data.messages.map((m) => (
                  <p key={m.id} data-own={m.from_seller !== buyer}>
                    {t('sellerStudio.' + m.topic)}
                    <time>
                      {new Date(m.created_at).toLocaleString(i18n.language, {
                        dateStyle: 'short',
                        timeStyle: 'short',
                      })}
                    </time>
                  </p>
                ))}
              </div>
              {data.writable ? (
                <div>
                  {topics.map((key) => (
                    <button type="button" key={key} disabled={busy} onClick={() => refresh.current(key)}>
                      {t('sellerStudio.' + key)}
                    </button>
                  ))}
                </div>
              ) : (
                <small>{t('sellerStudio.closed')}</small>
              )}
            </>
          )}
        </>
      )}
    </section>
  )
}
