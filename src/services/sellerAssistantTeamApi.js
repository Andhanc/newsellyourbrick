import { getMobileAuthToken } from './authService'
import { getApiBaseUrlSync } from '../utils/apiConfig'
import { readSellerProgressResponse } from '../utils/readSellerProgressResponse'

const teamError = (code) => Object.assign(new Error(code), { code })

export async function askSellerAssistantTeam(payload, { getToken, onProgress, signal } = {}) {
  const endpoint = `${getApiBaseUrlSync()}/seller/assistant-team`
  const send = (token) => fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
    signal,
  })

  const mobileToken = getMobileAuthToken()
  let response = mobileToken ? await send(mobileToken) : null
  if (!response || response.status === 401 || response.status === 403) {
    const token = await getToken?.().catch(() => null)
    if (token && token !== mobileToken) response = await send(token)
  }
  if (!response) throw teamError('team_auth_required')
  if (!response.ok) {
    const data = await response.json().catch(() => null)
    throw teamError(data?.code || 'team_unavailable')
  }
  return readSellerProgressResponse(response, {
    onProgress, isAnswer: (answer) => typeof answer?.text === 'string',
    unavailableCode: 'team_unavailable',
  })
}
