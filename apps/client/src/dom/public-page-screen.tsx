import { useCallback, useEffect, useRef, useState } from 'react'
import Constants from 'expo-constants'
import { fetch as streamFetch } from 'expo/fetch'
import { StatusBar } from 'expo-status-bar'
import { openAuthSessionAsync } from 'expo-web-browser'
import { useClerk } from '@clerk/expo'
import { Redirect, useRouter } from 'expo-router'
import { ActivityIndicator, Linking, Platform, StyleSheet, Vibration, View } from 'react-native'

import PublicPage, {
  type SellerCalendarAction,
  type SellerCalendarInput,
  type SellerMcpAction,
  type SellerMcpProvider,
  type SellerValuationInput,
  type SellerValuationProgress,
} from './public-page-v4.dom'
import { getApiBaseUrl } from '../api/client'
import { secureStorage } from '../platform/storage'
import { useAuth } from '../auth/session'
import { scheduleFirstFavoriteNotification } from '../notifications/push'
import { readSellerProgressResponse } from '../legacy/utils/readSellerProgressResponse'

type PublicPageScreenProps = {
  initialPath: string
}

function normalizeLegacyPath(target: string) {
  const match = target.match(/^([^?#]*)(.*)$/)
  const pathname = match?.[1] || '/'
  const suffix = match?.[2] || ''
  const segments = pathname.split('/').filter(Boolean)
  const propertyIndex = segments.lastIndexOf('property')

  if (propertyIndex >= 0 && segments[propertyIndex + 1]) {
    const propertyPath = `/property/${encodeURIComponent(decodeURIComponent(segments[propertyIndex + 1]))}`
    const nestedPath = segments[propertyIndex + 2] === 'test-drive' ? '/test-drive' : ''
    return `${propertyPath}${nestedPath}${suffix}`
  }

  if ((segments[0] === 'shares' || segments[0] === 'co-investment') && segments[1]) {
    return `/property/${encodeURIComponent(decodeURIComponent(segments[1]))}${suffix}`
  }

  const aliases: Record<string, string> = {
    '/data': '/profile',
    '/deposit': '/wallet',
    '/main': '/auction',
    '/mobile-discover': '/',
    '/shares': '/co-investment',
  }

  return `${aliases[pathname] || pathname}${suffix}`
}

function requiresNativeSession(target: string) {
  const pathname = target.split(/[?#]/, 1)[0] || '/'
  return pathname === '/profile' || pathname.startsWith('/profile/') || pathname.startsWith('/owner-test')
}

export function PublicPageScreen({ initialPath }: PublicPageScreenProps) {
  const router = useRouter()
  const { user, loading, logout, adoptSession } = useAuth()
  const { signOut: clerkSignOut } = useClerk()
  const [domReady, setDomReady] = useState(false)
  const [sellerValuationProgress, setSellerValuationProgress] = useState<SellerValuationProgress | null>(null)
  const valuationRequests = useRef(new Map<string, AbortController>())
  const nativeAppVersion = Constants.expoConfig?.version || '0.0.0'

  useEffect(() => {
    const requests = valuationRequests.current
    return () => {
      for (const controller of requests.values()) controller.abort()
      requests.clear()
    }
  }, [user?.id])

  const handleSellerValuation = useCallback(async (requestId: string, input: SellerValuationInput) => {
    const requests = valuationRequests.current
    if (requests.has(requestId)) return { success: false, code: 'valuation_rate_limited' }
    const controller = new AbortController()
    requests.set(requestId, controller)
    const timeout = setTimeout(() => controller.abort(), 155_000)
    try {
      const token = await secureStorage.getItem('authToken')
      if (!token) return { success: false, code: 'valuation_auth_required' }
      const listingPage = 'operation' in input ? `/properties?offset=${input.offset}` : ''
      const response = await streamFetch(`${getApiBaseUrl()}/seller/valuation${listingPage}`, {
        method: listingPage ? 'GET' : 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          Accept: listingPage ? 'application/json' : 'application/x-ndjson',
        },
        body: listingPage ? undefined : JSON.stringify(input),
        signal: controller.signal,
      })
      if (response.ok && response.headers.get('content-type')?.includes('application/x-ndjson')) {
        return await readSellerProgressResponse(response, {
          unavailableCode: 'valuation_unavailable',
          isAnswer: (answer: Record<string, unknown> | null) => typeof answer?.message === 'string',
          onProgress: (progress: Record<string, unknown>) => {
            if (!controller.signal.aborted) setSellerValuationProgress({ requestId, progress })
          },
        })
      }
      return await response.json()
    } catch (error) {
      const code = error && typeof error === 'object' && 'code' in error ? error.code : null
      return { success: false, code: typeof code === 'string' && code.startsWith('valuation_') ? code : 'valuation_unavailable' }
    } finally {
      clearTimeout(timeout)
      requests.delete(requestId)
    }
  }, [])

  const handleCancelSellerValuation = useCallback(async (requestId: string) => {
    valuationRequests.current.get(requestId)?.abort()
  }, [])

  const handleOpenSellerPluginLink = useCallback(async (url: string) => {
    const target = new URL(url)
    if (['https:', 'http:'].includes(target.protocol) && !target.username && !target.password) {
      await Linking.openURL(target.href)
    }
  }, [])

  const handleSellerMcp = useCallback(async (action: SellerMcpAction, provider?: SellerMcpProvider) => {
    const suffix = action === 'status' ? '/status' : provider ? `/personal/${encodeURIComponent(provider)}` : ''
    const url = `${getApiBaseUrl()}/seller/plugins/mcp${suffix}`
    const token = action === 'status' ? null : await secureStorage.getItem('authToken')
    if (action !== 'status' && !token) return { status: 401, data: null }
    const response = await fetch(url, {
      method: (action === 'disconnect' || action === 'revokePersonal') ? 'DELETE' : action === 'createPersonal' ? 'PUT' : 'GET',
      headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    })
    return { status: response.status, data: response.ok ? await response.json() : null }
  }, [])

  const handleSellerCalendar = useCallback(async (action: SellerCalendarAction, input?: SellerCalendarInput) => {
    const path = `${getApiBaseUrl()}/seller/plugins/google-calendar`
    const native = Platform.OS !== 'web'
    try {
      const token = await secureStorage.getItem('authToken')
      if (!token) return { error: true }
      const send = async (operation: SellerCalendarAction, payload?: SellerCalendarInput & { native?: boolean }) => {
        const response = await fetch(payload ? `${path}/${operation}` : path, {
          method: payload ? 'POST' : operation === 'disconnect' ? 'DELETE' : 'GET',
          headers: {
            Authorization: `Bearer ${token}`,
            ...(payload ? { 'Content-Type': 'application/json' } : {}),
          },
          body: payload ? JSON.stringify(payload) : undefined,
        })
        if (!response.ok) return { error: true }
        return response.json()
      }
      if (action !== 'connect') return await send(action, action === 'complete' ? input : undefined)
      const data = await send('connect', { locale: input?.locale, native })
      if (data.error) return data

      const consent = new URL(data.url)
      if (consent.origin !== 'https://accounts.google.com') return { error: true }
      if (!native) {
        window.location.assign(consent.href)
        return {}
      }
      const result = await openAuthSessionAsync(consent.href, 'sellyourbrick://owner-test/plugins')
      if (result.type !== 'success') return { result: 'cancelled' }
      const callback = new URL(result.url)
      const grant = new URLSearchParams(callback.hash.slice(1))
      const code = grant.get('calendarCode')
      const state = grant.get('calendarState')
      if (code && state) return await send('complete', { code, state })
      return { result: callback.searchParams.get('calendar') || 'error' }
    } catch {
      return { error: true }
    }
  }, [])

  const handleNavigate = useCallback(
    async (target: string) => {
      router.push(normalizeLegacyPath(target) as never)
    },
    [router],
  )
  const handleLogout = useCallback(async () => {
    await logout()
    router.replace('/login')
  }, [logout, router])
  const handleSwitchSession = useCallback(
    async (input: {
      user: { id: string; name?: string; email?: string; phone?: string; role?: string }
      authToken?: string | null
      path: string
    }) => {
      try {
        await clerkSignOut().catch(() => undefined)
        await adoptSession(input.user, input.authToken)
        router.replace(normalizeLegacyPath(input.path) as never)
        return { success: true }
      } catch (error) {
        return {
          success: false,
          error: error instanceof Error ? error.message : 'Не удалось переключить кабинет',
        }
      }
    },
    [adoptSession, clerkSignOut, router],
  )
  const handleProfileSavedVibration = useCallback(async () => {
    // Nearly two seconds of distinct pulses are easier to notice than one short haptic.
    Vibration.cancel()
    Vibration.vibrate([0, 350, 120, 350, 120, 450, 120, 450], false)
  }, [])
  const handlePublishSuccessVibration = useCallback(async (active: boolean) => {
    Vibration.cancel()
    if (active) {
      Vibration.vibrate(
        Platform.OS === 'ios'
          ? [0, 250, 300, 350, 400]
          : [
              0, 100, 80, 100, 160, 180, 240, 100, 100, 180, 420,
              200, 250, 100, 100, 220, 300, 200, 300, 160,
            ],
        false,
      )
    }
  }, [])
  const handleFirstFavoriteNotification = useCallback(
    async ({ body }: { body: string }) => {
      try {
        return await scheduleFirstFavoriteNotification(body)
      } catch (error) {
        console.warn(
          '[notifications] first favorite notification failed:',
          error instanceof Error ? error.message : String(error || ''),
        )
        return false
      }
    },
    [],
  )
  const handleDomReady = useCallback(async () => {
    setDomReady(true)
  }, [])

  if (loading) {
    return (
      <View style={[styles.screen, styles.center]}>
        <StatusBar hidden />
        <ActivityIndicator color="#32b9b2" />
      </View>
    )
  }

  if (!user && requiresNativeSession(initialPath)) {
    return <Redirect href="/login" />
  }

  return (
    <View style={styles.screen}>
      <StatusBar hidden />
      <PublicPage
        initialPath={initialPath}
        onNavigate={handleNavigate}
        onLogout={handleLogout}
        onSwitchSession={handleSwitchSession}
        onProfileSavedVibration={handleProfileSavedVibration}
        onPublishSuccessVibration={handlePublishSuccessVibration}
        onFirstFavoriteNotification={handleFirstFavoriteNotification}
        onSellerCalendar={handleSellerCalendar}
        onSellerMcp={handleSellerMcp}
        onSellerValuation={handleSellerValuation}
        sellerValuationProgress={sellerValuationProgress}
        onCancelSellerValuation={handleCancelSellerValuation}
        onOpenSellerPluginLink={Platform.OS === 'web' ? undefined : handleOpenSellerPluginLink}
        onReady={handleDomReady}
        nativeAppVersion={nativeAppVersion}
        nativeUser={
          user
            ? {
                id: String(user.id),
                name: user.name,
                email: user.email,
                phone: user.phone,
                role: user.role,
              }
            : null
        }
        dom={{
          contentInsetAdjustmentBehavior: 'never',
          style: styles.dom,
        }}
      />
      {!domReady ? (
        <View pointerEvents="none" style={[styles.domFallback, styles.center]}>
          <ActivityIndicator color="#32b9b2" />
        </View>
      ) : null}
    </View>
  )
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#fff',
  },
  dom: {
    flex: 1,
    backgroundColor: '#fff',
  },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  domFallback: {
    ...StyleSheet.absoluteFill,
    backgroundColor: '#fff',
  },
})
