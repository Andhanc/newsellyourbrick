import { useCallback, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, ChevronRight, LogIn, LogOut } from 'lucide-react'
import { FiX } from 'react-icons/fi'
import { SiteBrandWordmark } from './SiteBrandLogo'
import { APP_VERSION } from '../utils/appVersion'
import './HeaderMegaMenu.css'

function getInitialOpenSections(columns) {
  const open = {}
  let hasActive = false

  for (const column of columns) {
    const active = column.links.some((link) => link.active)
    if (active) {
      open[column.id] = true
      hasActive = true
    }
  }

  if (!hasActive && columns.length) {
    open[columns[0].id] = true
  }

  return open
}

function getUserInitials(firstName, lastName, email) {
  const first = firstName?.[0] || ''
  const last = lastName?.[0] || ''
  if (first || last) return `${first}${last}`.toUpperCase()
  if (email) return email[0].toUpperCase()
  return '?'
}

function getMegaMenuRoleLabel(role, t) {
  if (role === 'admin') return t('headerMegaMenuRoleAdmin')
  if (role === 'seller' || role === 'owner') return t('roleSeller')
  if (role === 'buyer' || role === 'client') return t('roleBuyer')
  return t('headerMegaMenuRoleGuest')
}

export default function SidebarMenu({ columns, menuUser, onProfile, onLogout, onHome, onClose, promotion, children }) {
  const { t } = useTranslation()
  const emptyValue = t('buyerData_notSpecified')
  const roleLabel = getMegaMenuRoleLabel(menuUser.role, t)
  const [openSections, setOpenSections] = useState(() =>
    getInitialOpenSections(columns),
  )

  const toggleSection = useCallback((sectionId) => {
    setOpenSections((prev) => ({ ...prev, [sectionId]: !prev[sectionId] }))
  }, [])

  const version = (
    <p className="header-mega-menu__version" aria-label={t('headerMenuVersionLabel', { version: APP_VERSION })}>
      {t('headerMenuVersion', { version: APP_VERSION })}
    </p>
  )

  const renderFooter = () => {
    if (!menuUser.isLoggedIn) {
      return (
        <div className="header-mega-menu__footer">
          <button
            type="button"
            className="header-mega-menu__login-btn"
            onClick={onProfile}
          >
            <LogIn size={18} strokeWidth={2} aria-hidden />
            <span>{t('logIn')}</span>
          </button>
          {version}
        </div>
      )
    }

    const initials = getUserInitials(menuUser.firstName, menuUser.lastName, menuUser.email)
    const fullName = [menuUser.firstName, menuUser.lastName].filter(Boolean).join(' ') || emptyValue

    return (
      <div className="header-mega-menu__footer">
        <div className="header-mega-menu__user-plate">
          <button
            type="button"
            className="header-mega-menu__user-plate-main"
            onClick={onProfile}
            aria-label={t('profile')}
          >
            <span className="header-mega-menu__user-avatar" aria-hidden>
              {menuUser.picture ? (
                <img src={menuUser.picture} alt="" className="header-mega-menu__user-avatar-img" />
              ) : (
                <span className="header-mega-menu__user-avatar-fallback">{initials}</span>
              )}
            </span>

            <span className="header-mega-menu__user-card-info">
              <span className="header-mega-menu__user-card-name">{fullName}</span>
              <span className="header-mega-menu__user-card-email">{menuUser.email || emptyValue}</span>
              <span className={`header-mega-menu__user-card-role header-mega-menu__user-card-role--${menuUser.role}`}>
                {roleLabel}
              </span>
            </span>
          </button>

          <button
            type="button"
            className="header-mega-menu__user-logout"
            onClick={onLogout}
            aria-label={t('logOutLabel')}
            title={t('logOutLabel')}
          >
            <LogOut size={20} strokeWidth={1.85} aria-hidden />
          </button>
        </div>
        {version}
      </div>
    )
  }

  const renderSection = (column) => {
    const SectionIcon = column.icon
    const isOpen = Boolean(openSections[column.id])

    return (
      <section
        key={column.id}
        className={`header-mega-menu__section${isOpen ? ' is-open' : ''}`}
      >
        <button
          type="button"
          className="header-mega-menu__section-toggle"
          onClick={() => toggleSection(column.id)}
          aria-expanded={isOpen}
          aria-controls={`mega-mobile-${column.id}`}
        >
          <span className="header-mega-menu__section-icon" aria-hidden>
            <SectionIcon size={18} strokeWidth={1.85} />
          </span>
          <span className="header-mega-menu__section-label">{t(column.titleKey)}</span>
          <ChevronDown
            size={18}
            strokeWidth={1.85}
            className="header-mega-menu__section-chevron"
            aria-hidden
          />
        </button>

        <div
          id={`mega-mobile-${column.id}`}
          className="header-mega-menu__section-panel"
          aria-hidden={!isOpen}
        >
          <ul className="header-mega-menu__section-children">
            {column.links.map((link, index) => {
              const isActive = link.active
              const LinkIcon = link.icon || ChevronRight
              const isLast = index === column.links.length - 1

              return (
                <li
                  key={`${column.id}-${link.id}`}
                  className={`header-mega-menu__child-row${isLast ? ' is-last' : ''}`}
                >
                  <button
                    type="button"
                    className={`header-mega-menu__child-link${isActive ? ' is-active' : ''}`}
                    onClick={link.onClick}
                    aria-current={isActive ? 'page' : undefined}
                    tabIndex={isOpen ? 0 : -1}
                  >
                    <span className="header-mega-menu__child-link-icon">
                      <LinkIcon size={15} strokeWidth={1.75} aria-hidden />
                    </span>
                    <span className="header-mega-menu__child-link-text">{link.label}</span>
                    {link.badge != null && <span className="header-mega-menu__badge">{link.badge}</span>}
                    {isActive ? (
                      <ChevronRight size={16} strokeWidth={1.85} className="header-mega-menu__child-link-arrow" aria-hidden />
                    ) : null}
                  </button>
                </li>
              )
            })}
          </ul>
        </div>
      </section>
    )
  }

  return (
    <div className="header-mega-menu header-mega-menu--sidebar">
      <div className="header-mega-menu__mobile-top">
        <button
          type="button"
          className="header-mega-menu__brand site-brand site-brand--header"
          onClick={onHome}
        >
          <span className="site-brand__text"><SiteBrandWordmark /></span>
        </button>
        {onClose && (
          <button
            type="button"
            className="header-mega-menu__close"
            onClick={onClose}
            aria-label={t('closeMenu')}
          >
            <FiX size={20} />
          </button>
        )}
      </div>

      <div className="header-mega-menu__body">
        <div className="header-mega-menu__scroll">
          {promotion}
          <nav className="header-mega-menu__mobile-list" aria-label={t('menu')}>
            {columns.map(renderSection)}
          </nav>
          {children}
        </div>
        {renderFooter()}
      </div>
    </div>
  )
}
