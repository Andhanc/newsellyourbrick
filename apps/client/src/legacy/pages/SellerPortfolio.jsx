import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, ArrowUpRight, Menu, Plus, Search, X } from 'lucide-react'
import { PiBuildingsFill, PiChartPieSliceFill, PiCoinsFill, PiGavelFill, PiSquaresFourFill, PiTagFill } from 'react-icons/pi'
import { publicAsset } from '../utils/publicAsset'
import './SellerPortfolio.css'

const categories = [
  ['all', 'ownerCrm.stage.all', PiSquaresFourFill],
  ['auction', 'ownerCrm.channel.auction', PiGavelFill],
  ['buy_now', 'ownerCrm.channel.buy_now', PiTagFill],
  ['shares', 'ownerCrm.channel.shares', PiChartPieSliceFill],
  ['debt', 'ownerCrm.channel.debt', PiCoinsFill],
]
const homeFormats = [
  ['all', 'ownerCrm.stage.all'],
  ['auction', 'oap_listingModeAuction'],
  ['buy_now', 'sellerStudio.fixed'],
  ['shares', 'sellerStudio.pieces'],
  ['debt', 'sellerStudio.debt'],
  ['development', 'sellerStudio.develop'],
]
const services = [
  ['deck', 'deck-hero'],
  ['promotion', 'promotion-hero'],
  ['value', 'valuation-hero'],
]

function headingStyle(words) {
  return { '--longest': Math.max(...words.map((word) => word.length)) }
}

export function PortfolioCover({ label, nav, back, ready, menuOpen }) {
  const { t } = useTranslation()
  const track = useRef(null)
  const [active, setActive] = useState(0)
  const words = label('portfolio').split(' ')
  return (
    <header className="pf-cover">
      <div className="pf-tools">
        <button type="button" aria-label={t('ownerTestDriveDetailBack')} onClick={back}>
          <ArrowLeft size={21} />
        </button>
        <PiBuildingsFill size={30} aria-hidden />
        <button type="button" aria-label={label('menu')} aria-haspopup="dialog" aria-expanded={menuOpen} onClick={() => nav('menu')}>
          <Menu size={23} aria-hidden />
        </button>
      </div>
      <div
        ref={track}
        className="pf-slides"
        onScroll={({ currentTarget: el }) => setActive(Math.round(el.scrollLeft / el.clientWidth))}
      >
        <div className="pf-intro">
          <img src={publicAsset('images/seller-studio/portfolio-hero.webp')} fetchPriority="high" alt="" />
          <h1 style={headingStyle(words)}>
            {words.map((word, i) => <span key={i}>{word} </span>)}
          </h1>
        </div>
        {ready && services.map(([id, image]) => (
          <button
            key={id}
            type="button"
            className="pf-service"
            style={headingStyle(label(id).split(' '))}
            onClick={() => nav(id)}
          >
            <strong>{label(id)} <ArrowUpRight size="0.85em" /></strong>
            <img src={publicAsset('images/seller-studio/' + image + '.webp')} alt="" draggable={false} />
          </button>
        ))}
      </div>
      {ready && (
        <div className="pf-dots">
          {['portfolio', ...services.map(([id]) => id)].map((id, i) => (
            <button
              type="button"
              key={id}
              aria-label={label(id)}
              aria-current={i === active ? 'true' : undefined}
              onClick={() => track.current.scrollTo({ left: i * track.current.clientWidth })}
            />
          ))}
        </div>
      )}
    </header>
  )
}

export function PortfolioFilters({ search, setSearch, strategy, setStrategy, home = false }) {
  const { t } = useTranslation()
  const [expanded, setExpanded] = useState(Boolean(search))
  const toggle = useRef(null)
  function close() {
    setSearch('')
    setExpanded(false)
    toggle.current.focus()
  }
  return (
    <div className="pf-filters">
      <div className="pf-bar">
        <button
          type="button"
          className="pf-toggle"
          ref={toggle}
          aria-expanded={expanded}
          aria-label={t(expanded ? 'ownerCrm.actions.close' : 'ownerCrm.labels.search')}
          onClick={() => expanded ? close() : setExpanded(true)}
        >
          {expanded ? <X size={20} /> : <Search size={20} />}
        </button>
        <div className="pf-categories">
          {(home ? homeFormats : categories).map(([id, key, Icon]) => (
            <button
              type="button"
              key={id}
              aria-pressed={strategy === id}
              onClick={(event) => {
                setStrategy(id)
                event.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' })
              }}
            >
              {Icon && <Icon size={20} aria-hidden />}
              {t(key)}
            </button>
          ))}
        </div>
      </div>
      {expanded && (
        <input
          autoFocus
          type="search"
          aria-label={t('ownerCrm.labels.search')}
          placeholder={t('ownerCrm.labels.search')}
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Escape') close() }}
        />
      )}
    </div>
  )
}

export function PortfolioActions({ label, nav }) {
  const { t } = useTranslation()
  return (
    <button
      type="button"
      className="sy-pill black pf-add"
      aria-label={label('add')}
      onClick={() => nav('add')}
    >
      <Plus size={22} />
      {t('ownerTest_dashAdd')}
    </button>
  )
}
