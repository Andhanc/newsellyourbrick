import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowUpRight } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import AiChatPanel from '../components/AiChatPanel'
import SellerAssistantTeamProgress from '../components/SellerAssistantTeamProgress'
import SellerValuationMessage from '../components/SellerValuationMessage'
import { SellerValuationListings, SellerValuationLoading, SellerValuationPrice } from '../components/SellerValuationResults'
import { useSiteAiChatDock } from '../hooks/useSiteAiChatDock'
import { clearOwnerValuationLoginDraft, readOwnerValuationLoginDraft, saveOwnerValuationLoginDraft } from '../utils/ownerValuationResume'
import { buildOwnerTestPath, OWNER_VIEWS } from '../utils/ownerTestNav'
import { publicAsset } from '../utils/publicAsset'
import './Home.css'
import '../components/SiteChatDock.css'
import './OwnerAssistantTestPage.css'

const backdrop = publicAsset('images/owner-orbit/syb-assistant-tiffany.webp')
const LoginModal = lazy(() => import('../components/LoginModal'))

export default function OwnerAssistantTestPage({ initialValuation = false, studio }) {
  const { t } = useTranslation()
  const chat = useSiteAiChatDock({ initialOpen: true, standalone: true, sellerTeam: true, sellerValuation: true })
  const composerInputRef = useRef(null)
  const valuationLoadingPositionRef = useRef(null)
  const [loginOpen, setLoginOpen] = useState(false)
  const initialVisit = useRef(true)
  const latestValuation = chat.chatMessages.findLast((message) => message.sender === 'bot' && message.sellerValuation)

  useEffect(() => {
    if (!initialVisit.current) return
    initialVisit.current = false
    const draft = readOwnerValuationLoginDraft()
    if (!draft && !initialValuation) return
    chat.startSellerValuation()
    if (draft) {
      chat.setChatInput(draft)
      clearOwnerValuationLoginDraft()
    }
  }, [])
  const shortcuts = [
    {
      id: 'valuation',
      label: t('ownerOrbitTest.shortcuts.valuation'),
    },
    {
      id: 'presentation',
      label: t('ownerOrbitTest.shortcuts.presentation'),
      prompt: t('ownerOrbitTest.shortcuts.presentationPrompt'),
    },
    {
      id: 'data',
      label: t('ownerOrbitTest.shortcuts.data'),
      href: buildOwnerTestPath(OWNER_VIEWS.PROFILE),
    },
    {
      id: 'questions',
      label: t('ownerOrbitTest.shortcuts.questions'),
    },
  ]

  const openComposer = (prompt = '') => {
    const isSuggestedDraft = shortcuts.some(
      (shortcut) => shortcut.prompt === chat.chatInput,
    )
    if (isSuggestedDraft || (prompt && !chat.chatInput.trim())) {
      chat.setChatInput(prompt)
    }
    composerInputRef.current?.focus()
  }

  function beginValuation() {
    chat.startSellerValuation()
    composerInputRef.current?.focus()
  }

  function signInForValuation() {
    const previous = chat.chatMessages.findLast((message) => message.sender === 'user' && message.sellerValuation)
    saveOwnerValuationLoginDraft(chat.chatInput || previous?.text)
    sessionStorage.setItem('login_modal_mode', 'login')
    sessionStorage.setItem('login_modal_user_role', 'seller')
    setLoginOpen(true)
  }

  const welcomeActions = (
    <div
      className="owner-assistant-test__shortcuts"
      role="region"
      aria-label={t('assistantStartTitle')}
      tabIndex={0}
    >
      {shortcuts.map(({ id, label, prompt, href }) => {
        const className = `owner-assistant-test__shortcut owner-assistant-test__shortcut--${id}`
        const content = (
          <>
            <img
              className="owner-assistant-test__shortcut-icon"
              src={publicAsset(`images/owner-orbit/shortcuts/${id}.webp`)}
              alt=""
              decoding="async"
            />
            <span className="owner-assistant-test__shortcut-arrow" aria-hidden="true">
              <ArrowUpRight size={17} />
            </span>
            <span className="owner-assistant-test__shortcut-title">{label}</span>
          </>
        )
        return href ? (
          <Link key={id} className={className} to={href}>{content}</Link>
        ) : (
          <button key={id} className={className} type="button" onClick={() => studio && ['valuation','presentation'].includes(id) ? studio.nav(id==='valuation'?'value':'deck') : id === 'valuation' ? beginValuation() : openComposer(prompt)}>
            {content}
          </button>
        )
      })}
    </div>
  )

  return (
    <section
      className={studio?'owner-assistant-test sf-assistant':'owner-assistant-test'}
      aria-label={t('chatTitle')}
      style={{ '--owner-assistant-backdrop': `url("${backdrop}")` }}
    >
      <div className="owner-assistant-test__layout">
        {studio?<button className="sf-tile sy-card sf-large" onClick={()=>studio.nav("tools")}><img alt="" src={studio.assets+"keys.webp"}/><h2>{t("ownerOrbitTest.assistantGreeting")}</h2></button>:<header className="owner-assistant-test__header">
          <Link to={buildOwnerTestPath(OWNER_VIEWS.TEST)} replace aria-label={t('back')}>
            <ArrowLeft size={21} aria-hidden="true" />
          </Link>
          <span>{t('ownerTest_brandName')}</span>
        </header>}
        <AiChatPanel
          chat={chat}
          inDrawer
          showHeader={false}
          welcomeContent={studio?null:<h1 className="owner-assistant-test__title">{t('ownerOrbitTest.assistantGreeting')}</h1>}
          welcomeActions={welcomeActions}
          composerInputRef={composerInputRef}
          pendingContent={chat.isValuationLoading
            ? <SellerValuationLoading progress={chat.teamProgress} positionRef={valuationLoadingPositionRef} />
            : undefined}
          beforeComposer={!chat.isValuationLoading && (
            <SellerValuationListings
              result={latestValuation?.valuationResult}
              resultId={latestValuation?.id}
              loadingPositionRef={valuationLoadingPositionRef}
            />
          )}
          renderMessageLead={(message) => message.valuationResult && (
            <SellerValuationPrice result={message.valuationResult} />
          )}
          renderMessageExtras={(message) => (message.valuationOffer || message.valuationResult?.sources?.length > 0 || message.valuationAuth) && (
            <SellerValuationMessage
              message={message}
              disabled={chat.isLoadingAI}
              onSelect={chat.selectSellerValuationProperty}
              onSignIn={signInForValuation}
              onDictate={(text) => {
                if (text.trim()) chat.setChatInput([chat.chatInput.trim(), text.trim()].filter(Boolean).join(' ').slice(0, 2400))
                composerInputRef.current?.focus()
              }}
            />
          )}
          renderTeamProgress={(progress, message) => !message?.sellerValuation && <SellerAssistantTeamProgress progress={progress} />}
        />
        {loginOpen && (
          <Suspense fallback={null}>
            <LoginModal isOpen authEntryVariant="default" onClose={() => setLoginOpen(false)} />
          </Suspense>
        )}
      </div>
    </section>
  )
}
