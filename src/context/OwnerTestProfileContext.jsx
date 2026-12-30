import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { CLERK_DB_USER_SYNCED, getStoredNumericUserId, getUserData, saveUserData } from '../services/authService'
import { fetchUserById, invalidateUserByIdCache } from '../utils/usersApi'
import {
  buildOwnerTestProfileUpdatePayload,
  getOwnerTestProfileFullName,
  mapOwnerTestProfileFromLocal,
  mergeOwnerTestProfileWithDb,
  OWNER_TEST_API_BASE_URL,
} from '../utils/ownerTestProfile'
import { getOwnerSubscriptionPlanLabel, ownerTestT } from '../utils/ownerTestI18n'

const OwnerTestProfileContext = createContext(null)

export function OwnerTestProfileProvider({ children }) {
  const { t, i18n } = useTranslation()
  const [profile, setProfile] = useState(() => mapOwnerTestProfileFromLocal(getUserData()))
  const [confirmedProfile, setConfirmedProfile] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [profileUnavailable, setProfileUnavailable] = useState(false)
  const savedUserIdRef = useRef(getStoredNumericUserId())
  const editedFieldsRef = useRef({})
  const loadVersionRef = useRef(0)
  const savingRef = useRef(false)

  const loadProfile = useCallback(async () => {
    const version = ++loadVersionRef.current
    const dbUserId = getStoredNumericUserId()
    const base = mapOwnerTestProfileFromLocal(getUserData())
    if (dbUserId !== savedUserIdRef.current) {
      savedUserIdRef.current = dbUserId
      editedFieldsRef.current = {}
      setConfirmedProfile(null)
      setProfile(base)
    }
    setLoading(true)
    try {
      const dbUser = dbUserId && await fetchUserById(OWNER_TEST_API_BASE_URL, dbUserId, { force: true })
      if (version !== loadVersionRef.current) return null
      setProfileUnavailable(Boolean(dbUserId && !dbUser))
      const confirmed = dbUser ? mergeOwnerTestProfileWithDb(base, dbUser) : null
      setConfirmedProfile(confirmed)
      if (confirmed) setProfile({ ...confirmed, ...editedFieldsRef.current })
      return confirmed
    } catch (error) {
      console.warn('OwnerTestProfile: failed to load profile', error)
      if (version === loadVersionRef.current) {
        setConfirmedProfile(null)
        setProfileUnavailable(Boolean(dbUserId))
      }
      return null
    } finally {
      if (version === loadVersionRef.current) setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadProfile()
    window.addEventListener(CLERK_DB_USER_SYNCED, loadProfile)
    return () => {
      window.removeEventListener(CLERK_DB_USER_SYNCED, loadProfile)
      loadVersionRef.current += 1
    }
  }, [loadProfile])

  const updateProfile = useCallback((field, value) => {
    editedFieldsRef.current = { ...editedFieldsRef.current, [field]: value }
    setProfile((prev) => (prev ? { ...prev, [field]: value } : prev))
  }, [])

  const saveProfile = useCallback(async () => {
    if (!profile) return { success: false, error: ownerTestT('ownerTest_profileNotLoaded') }

    const dbUserId = getStoredNumericUserId()
    if (!dbUserId || dbUserId !== savedUserIdRef.current) {
      return { success: false, error: ownerTestT('ownerTest_profileNotAuthorized') }
    }

    if (savingRef.current) return null
    savingRef.current = true
    setSaving(true)
    try {
      const edits = editedFieldsRef.current
      if (Object.keys(edits).length === 0) {
        const confirmed = confirmedProfile || await loadProfile()
        return confirmed
          ? { success: true, profile: confirmed }
          : { success: false, error: ownerTestT('ownerTest_profileLoadUnavailable') }
      }

      const response = await fetch(`${OWNER_TEST_API_BASE_URL}/users/${dbUserId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(buildOwnerTestProfileUpdatePayload(edits)),
      })

      const result = await response.json().catch(() => ({}))
      if (!response.ok || !result.success || !result.data) {
        return {
          success: false,
          error: response.status >= 500
            ? ownerTestT('ownerTest_profileNetworkSaveError')
            : result.error || ownerTestT('ownerTest_profileSaveError'),
        }
      }
      if (getStoredNumericUserId() !== dbUserId) return { success: false }

      invalidateUserByIdCache(OWNER_TEST_API_BASE_URL, dbUserId)
      loadVersionRef.current += 1
      const confirmed = mergeOwnerTestProfileWithDb({ ...profile, ...edits }, result.data)
      const pendingEdits = Object.fromEntries(
        Object.entries(editedFieldsRef.current).filter(([field, value]) => edits[field] !== value),
      )
      editedFieldsRef.current = pendingEdits
      setConfirmedProfile(confirmed)
      setProfile({ ...confirmed, ...pendingEdits })
      setProfileUnavailable(false)
      setLoading(false)

      const userData = getUserData()
      const fullName = getOwnerTestProfileFullName(confirmed)
      saveUserData(
        {
          ...userData,
          name: fullName,
          firstName: confirmed.firstName,
          lastName: confirmed.lastName,
          email: confirmed.email,
          phone: confirmed.phone,
          phoneFormatted: confirmed.phone,
          country: confirmed.country,
        },
        userData.loginMethod || 'clerk'
      )

      return { success: true, profile: confirmed, hasPendingEdits: Object.keys(pendingEdits).length > 0 }
    } catch (error) {
      console.error('OwnerTestProfile: save failed', error)
      return { success: false, error: ownerTestT('ownerTest_profileNetworkSaveError') }
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }, [profile, confirmedProfile, loadProfile])

  const localizedProfile = useMemo(() => {
    if (!profile) return profile
    const planId = profile.subscriptionPlanId || 'standard'
    return {
      ...profile,
      subscriptionPlanId: planId,
      subscription: getOwnerSubscriptionPlanLabel(planId),
    }
  }, [profile, i18n.language])

  const value = useMemo(
    () => ({
      profile: localizedProfile,
      confirmedProfile,
      profileUnavailable,
      loading,
      saving,
      fullName: getOwnerTestProfileFullName(profile),
      roleLabel: t('ownerTest_roleSeller'),
      updateProfile,
      saveProfile,
      reloadProfile: loadProfile,
    }),
    [localizedProfile, profile, confirmedProfile, profileUnavailable, loading, saving, updateProfile, saveProfile, loadProfile, t]
  )

  return (
    <OwnerTestProfileContext.Provider value={value}>{children}</OwnerTestProfileContext.Provider>
  )
}

export function useOwnerTestProfile() {
  const ctx = useContext(OwnerTestProfileContext)
  if (!ctx) {
    throw new Error('useOwnerTestProfile must be used within OwnerTestProfileProvider')
  }
  return ctx
}

export function useOwnerTestProfileOptional() {
  return useContext(OwnerTestProfileContext)
}
