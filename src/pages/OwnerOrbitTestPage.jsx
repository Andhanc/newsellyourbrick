import { useState } from 'react'
import { ArrowUpRight, Pause, Play } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useOwnerWelcomeUi } from '../components/OwnerCabinetWelcomeHost'
import { OWNER_VIEWS, useOwnerTestNav } from '../context/OwnerTestNavigationContext'
import { publicAsset } from '../utils/publicAsset'
import './OwnerOrbitTestPage.css'

const ORBITS = [
  {
    id: 'outer',
    items: [
      { name: 'sideboard', angle: -66 },
      { name: 'house', angle: -29 },
      { name: 'townhouse', angle: 12 },
      { name: 'apartments', angle: 49 },
    ],
  },
  {
    id: 'inner',
    items: [
      { name: 'dresser', angle: -46 },
      { name: 'chair', angle: 22 },
      { name: 'lamp', angle: 85 },
      { name: 'sofa', angle: 145 },
      { name: 'sun-chair', angle: 241 },
    ],
  },
]

export default function OwnerOrbitTestPage() {
  const { t } = useTranslation()
  const { goTo } = useOwnerTestNav()
  const { warnGateLocked } = useOwnerWelcomeUi()
  const [paused, setPaused] = useState(false)
  const motionLabel = t(paused ? 'ownerOrbitTest.resume' : 'ownerOrbitTest.pause')

  const openAssistant = () => {
    if (warnGateLocked()) {
      goTo(OWNER_VIEWS.PROFILE, { tab: 'personal' })
      return
    }
    goTo(OWNER_VIEWS.TEST_ASSISTANT)
  }

  return (
    <main className="owner-orbit" aria-labelledby="owner-orbit-title">
      <div className="owner-orbit__layout">
        <div className="owner-orbit__scene" aria-hidden="true" data-paused={paused}>
          {ORBITS.map(({ id, items }) => (
            <div key={id} className={`owner-orbit__track owner-orbit__track--${id}`}>
              {items.map(({ name, angle }) => (
                <span key={name} className="owner-orbit__position" style={{ '--orbit-angle': `${angle}deg` }}>
                  <span className={`owner-orbit__object owner-orbit__object--${name}`}>
                    <img src={publicAsset(`images/owner-orbit/${name}.webp`)} alt="" decoding="async" />
                  </span>
                </span>
              ))}
            </div>
          ))}
          <span className="owner-orbit__center">
            <img src={publicAsset('images/owner-orbit/emblem.webp')} alt="" decoding="async" />
          </span>
        </div>

        <div className="owner-orbit__copy">
          <p className="owner-orbit__brand">{t('ownerTest_brandName')}</p>
          <h1 id="owner-orbit-title">
            {t('ownerOrbitTest.title')} <span>{t('ownerOrbitTest.accent')}</span>
          </h1>
          <button className="owner-orbit__action" type="button" onClick={openAssistant}>
            <span>{t('ownerOrbitTest.continue')}</span>
            <ArrowUpRight size={20} aria-hidden="true" />
          </button>
        </div>
      </div>
      <button
        type="button"
        className="owner-orbit__motion"
        aria-label={motionLabel}
        title={motionLabel}
        onClick={() => setPaused((value) => !value)}
      >
        {paused ? <Play size={18} aria-hidden="true" /> : <Pause size={18} aria-hidden="true" />}
      </button>
    </main>
  )
}
