import { getApiBaseUrlSync } from '../utils/apiConfig'
import { getMobileAuthToken } from './authService'
import { readSellerProgressResponse } from '../utils/readSellerProgressResponse'

let nativeActions
const nativeProgressListeners = new Map()

export function publishNativeSellerValuationProgress(requestId, progress) {
  nativeProgressListeners.get(requestId)?.(progress)
}

export function setNativeSellerValuationActions(actions) {
  nativeActions = actions
}

export function usesNativeSellerValuationSession() {
  return Boolean(nativeActions?.run)
}

function readValuationResult(data, status) {
  if (data?.success && typeof data.message === 'string') return data
  const code = data?.code || (status === 401 ? 'valuation_auth_required' : 'valuation_unavailable')
  throw Object.assign(new Error(code), { code })
}

async function valuationRequest(payload, { getToken, signal, onProgress } = {}) {
  signal?.throwIfAborted()
  const actions = nativeActions
  if (actions?.run) {
    const requestId = globalThis.crypto?.randomUUID?.() ?? String(Math.random())
    const cancel = () => {
      nativeProgressListeners.delete(requestId)
      void actions.cancel?.(requestId).catch(() => {})
    }
    signal?.addEventListener('abort', cancel, { once: true })
    if (onProgress) nativeProgressListeners.set(requestId, onProgress)
    try {
      const data = await actions.run(requestId, payload)
      signal?.throwIfAborted()
      return data
    } finally {
      signal?.removeEventListener('abort', cancel)
      nativeProgressListeners.delete(requestId)
    }
  }

  const isList = payload.operation === 'properties'
  const endpoint = `${getApiBaseUrlSync()}/seller/valuation${isList ? `/properties?offset=${payload.offset}` : ''}`
  const send = (token) => fetch(endpoint, {
    method: isList ? 'GET' : 'POST',
    signal,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      ...(onProgress ? { Accept: 'application/x-ndjson' } : {}),
    },
    body: isList ? undefined : JSON.stringify(payload),
  })

  let response
  const mobileToken = getMobileAuthToken()
  if (mobileToken) response = await send(mobileToken)
  if (!response || response.status === 401 || response.status === 403) {
    const clerkToken = await getToken?.().catch(() => null)
    if (clerkToken && clerkToken !== mobileToken) response = await send(clerkToken)
  }
  if (!response) return { code: 'valuation_auth_required' }
  if (response.ok && response.headers.get('content-type')?.includes('application/x-ndjson')) {
    return readSellerProgressResponse(response, {
      onProgress, isAnswer: (answer) => typeof answer?.message === 'string',
      unavailableCode: 'valuation_unavailable',
    })
  }
  return await response.json().catch(() => null) || { code: response.status === 401 ? 'valuation_auth_required' : 'valuation_unavailable' }
}

export async function requestSellerValuation(payload, options) {
  return readValuationResult(await valuationRequest(payload, options))
}

export async function listSellerValuationProperties(offset, options) {
  const result = await valuationRequest({ operation: 'properties', offset }, options)
  if (result?.success && Array.isArray(result.properties)) return result
  throw Object.assign(new Error(result?.code || 'valuation_unavailable'), { code: result?.code })
}

export function openSellerValuationLink(event, url) {
  if (!nativeActions?.openLink || event.defaultPrevented) return
  event.preventDefault()
  void nativeActions.openLink(url).catch(() => {})
}
