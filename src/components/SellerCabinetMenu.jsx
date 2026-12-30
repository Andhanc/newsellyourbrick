import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useClerk, useUser } from '@clerk/clerk-react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { DRAWER_DISMISS_MS, useDrawerDismiss } from '../hooks/useDrawerDismiss'
import { getMobileAuthToken, getUserData } from '../services/authService'
import { useOwnerTestProfile } from '../context/OwnerTestProfileContext'
import { publicAsset } from '../utils/publicAsset'
import { setSiteNavDrawerOpen } from '../utils/siteNavDrawerDocumentFlag'
import { performOwnerTestLogout } from './OwnerTestProfileMenu'
import SidebarMenu from './SidebarMenu'
import './SellerCabinetMenu.css'

function SellerMenuDialog({ onClose, children }) {
  const { t } = useTranslation()
  const ref = useRef(null)
  const { isClosing, requestClose } = useDrawerDismiss(true, onClose, { duration: DRAWER_DISMISS_MS.menu })

  useEffect(() => {
    const dialog = ref.current
    dialog.showModal()
    setSiteNavDrawerOpen(true)
    return () => {
      dialog.close()
      setSiteNavDrawerOpen(false)
    }
  }, [])

  const dismiss = () => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) onClose()
    else requestClose()
  }

  return createPortal(
    <dialog
      className={`seller-menu-dialog${isClosing ? ' is-closing' : ''}`}
      ref={ref}
      aria-label={t('ownerTest_ariaCabinetMenu')}
      onCancel={(event) => {
        event.preventDefault()
        dismiss()
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) dismiss()
      }}
    >
      {children(dismiss)}
    </dialog>,
    document.body,
  )
}

function SellerProOffer({ onClick }) {
  const { t } = useTranslation()
  return (
    <button type="button" className="seller-pro-offer" onClick={onClick}>
      <span className="seller-pro-offer__plan">{t('sellerStudio.proOfferPlan')}</span>
      <strong>{t('sellerStudio.proOfferTitle')}</strong>
      <img src={publicAsset('images/seller-studio/pro-70.webp')} alt="" width="480" height="270" />
    </button>
  )
}

export default function SellerCabinetMenu({ columns, photo, onProfile, onLogin, onPro, onClose, children }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { profile } = useOwnerTestProfile()
  const { user } = useUser()
  const { signOut } = useClerk()

  const isLoggedIn = Boolean(user || getUserData().isLoggedIn || getMobileAuthToken())

  const openLogin = () => {
    onClose?.()
    if (onLogin) return onLogin()
    sessionStorage.setItem('login_modal_mode', 'login')
    sessionStorage.setItem('login_modal_user_role', 'seller')
    sessionStorage.setItem('login_modal_force_open', 'true')
    navigate('/')
  }

  const renderMenu = (dismiss) => (
    <SidebarMenu
      columns={columns}
      promotion={<SellerProOffer onClick={onPro} />}
      menuUser={{
        firstName: profile?.firstName || user?.firstName,
        lastName: profile?.lastName || user?.lastName,
        email: profile?.email || user?.primaryEmailAddress?.emailAddress,
        role: 'seller',
        picture: photo,
        isLoggedIn,
      }}
      onHome={() => {
        onClose?.()
        navigate('/')
      }}
      onProfile={isLoggedIn ? onProfile : openLogin}
      onLogout={() => performOwnerTestLogout({ t, user, signOut })}
      onClose={dismiss}
    >
      {children}
    </SidebarMenu>
  )

  return onClose ? <SellerMenuDialog onClose={onClose}>{renderMenu}</SellerMenuDialog> : renderMenu()
}
