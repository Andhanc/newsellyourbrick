import express from 'express'
import { isSellerTeamConfigured, runSellerAssistantTeam } from './sellerTeam.js'

const WINDOW_MS = 15 * 60_000
const REQUESTS_PER_WINDOW = 8
const MAX_ACTIVE_REQUESTS = 6
const sendError = (res, status, code) => res.status(status).json({ code })

export function registerSellerAssistantTeamRoutes(app, {
  resolveSession, run = runSellerAssistantTeam, isConfigured = isSellerTeamConfigured,
}) {
  const windows = new Map()
  const active = new Set()

  app.post('/api/seller/assistant-team', async (req, res, next) => {
    res.set('Cache-Control', 'no-store, no-transform')
    try {
      const session = await resolveSession(req)
      if (res.destroyed) return
      if (!session) return sendError(res, 401, 'team_auth_required')
      const user = session.user
      if (!user?.id || !['seller', 'owner'].includes(String(user.role).toLowerCase()) || Number(user.is_blocked) === 1) {
        return sendError(res, 403, 'team_forbidden')
      }
      res.locals.sellerTeamId = String(user.id)
      next()
    } catch (error) {
      console.warn('[seller-assistant-team] session lookup failed', error?.code || error?.name)
      if (!res.destroyed) sendError(res, 503, 'team_unavailable')
    }
  }, express.json({ limit: '12mb' }), async (req, res) => {
    if (res.destroyed) return
    if (!isConfigured()) return sendError(res, 503, 'team_not_configured')

    const id = res.locals.sellerTeamId
    const now = Date.now()
    for (const [key, window] of windows) if (window.expiresAt <= now) windows.delete(key)
    const window = windows.get(id) ?? { count: 0, expiresAt: now + WINDOW_MS }
    if (window.count >= REQUESTS_PER_WINDOW || active.has(id) || active.size >= MAX_ACTIVE_REQUESTS) {
      const wait = window.count >= REQUESTS_PER_WINDOW ? Math.ceil((window.expiresAt - now) / 1000) : 10
      res.set('Retry-After', String(wait))
      return sendError(res, 429, 'team_rate_limited')
    }
    window.count += 1
    windows.set(id, window)
    active.add(id)

    const controller = new AbortController()
    const cancel = () => controller.abort()
    const send = (value) => {
      if (!res.destroyed && !res.writableEnded) res.write(`${JSON.stringify(value)}\n`)
    }
    res.once('close', cancel)
    res.set({ 'Content-Type': 'application/x-ndjson; charset=utf-8', 'X-Accel-Buffering': 'no' })
    res.flushHeaders()
    const heartbeat = setInterval(() => send({ type: 'heartbeat' }), 12_000)
    try {
      const answer = await run(req.body, {
        signal: controller.signal,
        onProgress: (progress) => send({ type: 'progress', progress }),
      })
      send({ type: 'answer', answer })
    } catch (error) {
      if (res.destroyed) return
      if (error?.code !== 'team_invalid_input') console.warn('[seller-assistant-team]', error?.code || error?.name)
      const code = ['team_invalid_input', 'team_review_failed', 'team_not_configured'].includes(error?.code)
        ? error.code
        : 'team_unavailable'
      send({ type: 'error', code })
    } finally {
      clearInterval(heartbeat)
      res.off('close', cancel)
      active.delete(id)
      if (!res.destroyed) res.end()
    }
  }, (error, _req, res, next) => {
    if (!['entity.parse.failed', 'entity.too.large'].includes(error?.type)) return next(error)
    return sendError(res, error.status, 'team_invalid_input')
  })
}
