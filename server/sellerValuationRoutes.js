import express from 'express'
import { listSellerValuationProperties, readSellerValuationProperty } from './services/sellerValuationListings.js'

const WINDOW_MS = 15 * 60_000
const REQUESTS_PER_WINDOW = 8
const MAX_ACTIVE_REQUESTS = 6
const REQUEST_TIMEOUT_MS = 150_000

const isSeller = (user) => ['seller', 'owner'].includes(String(user?.role || '').toLowerCase())
const sendError = (res, status, code) => res.status(status).json({ success: false, code })

export function registerSellerValuationRoutes(app, { resolveSession, analyze, getPrisma }) {
  const requestWindows = new Map()
  const activeSellers = new Set()

  app.get('/api/seller/valuation/properties', async (req, res) => {
    res.set('Cache-Control', 'no-store')
    try {
      const session = await resolveSession(req)
      if (!session) return sendError(res, 401, 'valuation_auth_required')
      const user = session.user
      if (!user?.id || !isSeller(user) || Number(user.is_blocked) === 1) {
        return sendError(res, 403, 'valuation_forbidden')
      }
      const offset = Number(req.query.offset ?? 0)
      if (!Number.isInteger(offset) || offset < 0 || offset > 950) return sendError(res, 400, 'valuation_invalid_input')
      const page = await listSellerValuationProperties(getPrisma(), Number(user.id), offset)
      return res.json({ success: true, ...page })
    } catch {
      return sendError(res, 503, 'valuation_unavailable')
    }
  })

  app.post('/api/seller/valuation', express.json({ limit: '96kb' }), async (req, res) => {
    res.set('Cache-Control', 'no-store')
    const sendEvent = (event) => {
      if (!res.destroyed && !res.writableEnded) res.write(`${JSON.stringify(event)}\n`)
    }

    try {
      const session = await resolveSession(req)
      if (!session) return sendError(res, 401, 'valuation_auth_required')
      const user = session.user
      if (!user?.id || !isSeller(user) || Number(user.is_blocked) === 1) {
        return sendError(res, 403, 'valuation_forbidden')
      }
      if (res.destroyed) return

      const sellerId = String(user.id)
      const now = Date.now()
      for (const [id, window] of requestWindows) {
        if (window.expiresAt <= now) requestWindows.delete(id)
      }
      const window = requestWindows.get(sellerId) ?? { count: 0, expiresAt: now + WINDOW_MS }
      if (window.count >= REQUESTS_PER_WINDOW) {
        res.set('Retry-After', String(Math.ceil((window.expiresAt - now) / 1000)))
        return sendError(res, 429, 'valuation_rate_limited')
      }
      if (activeSellers.has(sellerId) || activeSellers.size >= MAX_ACTIVE_REQUESTS) {
        return sendError(res, 429, 'valuation_rate_limited')
      }

      const controller = new AbortController()
      const cancel = () => controller.abort()
      const timeout = setTimeout(cancel, REQUEST_TIMEOUT_MS)
      res.once('close', cancel)
      activeSellers.add(sellerId)
      window.count += 1
      requestWindows.set(sellerId, window)
      let heartbeat
      try {
        const { locale, messages, propertyRef, subjectView } = req.body || {}
        let property
        if (propertyRef != null) {
          if (typeof propertyRef !== 'string') return sendError(res, 400, 'valuation_invalid_input')
          property = await readSellerValuationProperty(getPrisma(), Number(user.id), propertyRef)
          if (!property) return sendError(res, 404, 'valuation_property_unavailable')
        }
        const input = property ? { locale, messages, property } : { locale, messages }
        if (subjectView != null) {
          if (!['none', 'sea', 'panoramic'].includes(subjectView)) return sendError(res, 400, 'valuation_invalid_input')
          input.subjectView = subjectView
        }
        const stream = req.get('Accept')?.includes('application/x-ndjson')
        if (stream) {
          res.set('Cache-Control', 'no-store, no-transform')
          res.set('X-Accel-Buffering', 'no')
          res.type('application/x-ndjson').flushHeaders()
          heartbeat = setInterval(() => sendEvent({ type: 'heartbeat' }), 12_000)
        }
        const result = await analyze(input, {
          signal: controller.signal,
          onProgress: stream ? (progress) => sendEvent({ type: 'progress', progress }) : undefined,
        })
        if (res.destroyed) return
        const answer = { success: true, ...result }
        if (!stream) return res.json(answer)
        sendEvent({ type: 'answer', answer })
        return res.end()
      } finally {
        clearInterval(heartbeat)
        clearTimeout(timeout)
        res.off('close', cancel)
        activeSellers.delete(sellerId)
      }
    } catch (error) {
      if (res.destroyed) return
      if (res.headersSent) {
        sendEvent({ type: 'error', code: error?.code?.startsWith?.('valuation_') ? error.code : 'valuation_unavailable' })
        return res.end()
      }
      if (error?.code === 'valuation_invalid_input') return sendError(res, 400, error.code)
      if (error?.code === 'valuation_not_configured') return sendError(res, 503, error.code)
      console.warn('[seller-valuation] request failed', error?.code || error?.name)
      return sendError(res, 503, 'valuation_unavailable')
    }
  }, (error, _req, res, next) => {
    if (!['entity.parse.failed', 'entity.too.large'].includes(error?.type)) return next(error)
    return sendError(res, error.status, 'valuation_invalid_input')
  })
}
