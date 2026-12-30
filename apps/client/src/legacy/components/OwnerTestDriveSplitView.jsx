import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useTranslation } from 'react-i18next'
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  Inbox,
  MousePointerClick,
  X,
} from 'lucide-react'
import OwnerEmptyStatePanel from './OwnerEmptyStatePanel'
import OwnerEmptyPropertiesIllustration from './OwnerEmptyPropertiesIllustration'
import OwnerEmptyBookingsIllustration from './OwnerEmptyBookingsIllustration'
import OwnerTestDriveSplitSkeleton from './OwnerTestDriveSplitSkeleton'
import { useOwnerTestEmbeddedNav } from '../hooks/useOwnerTestEmbeddedNav'
import { OWNER_VIEWS, scrollOwnerCabinetToTop } from '../utils/ownerTestNav'
import OwnerTestDriveDetailModal from './OwnerTestDriveDetailModal'
import { fetchOwnerProperties } from '../utils/ownerPropertiesList'
import {
  CLERK_DB_USER_SYNCED,
  countOwnerTestDriveByTab,
  fetchOwnerTestDriveBookings,
  filterOwnerTestDriveRows,
  getOwnerTestDriveUserId,
} from '../utils/ownerTestDriveList'
import { sheetHandleDragProps, useBottomSheetDrag } from '../hooks/useBottomSheetDrag'
import { DRAWER_DISMISS_MS, useDrawerDismiss } from '../hooks/useDrawerDismiss'
import { publicAsset } from '../utils/publicAsset'
import '../components/OwnerTestDriveSection.css'
import './OwnerTestDriveSplitView.css'

const FALLBACK_PROPERTY_IMAGE =
  '/images/external/photo-1568605114967-8130f3a36994-bc29e86e2f.jpg'
const SELECT_EMPTY_IMAGE = publicAsset('images/owner-properties-test/owner-testdrive-select-empty.png')
const PROPERTY_CALENDAR_COLORS = ['#f65bad', '#78dc58', '#9bdfe7', '#ffd45b', '#b797f4', '#ff8a65']
const PAGE_SIZE = 10

function getVisiblePages(currentPage, totalPages) {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => ({ type: 'page', value: index + 1 }))
  }

  const items = [{ type: 'page', value: 1 }]
  if (currentPage > 3) items.push({ type: 'ellipsis' })

  const start = Math.max(2, currentPage - 1)
  const end = Math.min(totalPages - 1, currentPage + 1)
  for (let page = start; page <= end; page += 1) {
    items.push({ type: 'page', value: page })
  }

  if (currentPage < totalPages - 2) items.push({ type: 'ellipsis' })
  if (totalPages > 1) items.push({ type: 'page', value: totalPages })
  return items
}

function TestDrivePropertiesPagination({ currentPage, totalPages, totalItems, onPageChange }) {
  const { t } = useTranslation()
  const pageStart = totalItems === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1
  const pageEnd = Math.min(currentPage * PAGE_SIZE, totalItems)
  const pageItems = getVisiblePages(currentPage, totalPages)

  return (
    <footer className="otd-pagination">
      <p className="otd-pagination__info">
        {totalItems === 0
          ? t('ownerTest_propertiesNoItems')
          : `${pageStart}–${pageEnd} / ${totalItems} ${t('ownerTest_tabProperties')}`}
      </p>
      {totalPages > 1 ? (
        <div className="otd-pagination__controls">
          <button
            type="button"
            className="otd-page-btn"
            aria-label={t('ownerTest_paginationPrev')}
            disabled={currentPage <= 1}
            onClick={() => onPageChange(currentPage - 1)}
          >
            <ChevronLeft size={18} />
          </button>
          {pageItems.map((item, index) =>
            item.type === 'ellipsis' ? (
              <span key={`ellipsis-${index}`} className="otd-page-ellipsis" aria-hidden>
                …
              </span>
            ) : (
              <button
                key={item.value}
                type="button"
                className={`otd-page-btn${item.value === currentPage ? ' otd-page-btn--active' : ''}`}
                aria-label={`${t('ownerTest_tabProperties')} ${item.value}`}
                aria-current={item.value === currentPage ? 'page' : undefined}
                onClick={() => onPageChange(item.value)}
              >
                {item.value}
              </button>
            )
          )}
          <button
            type="button"
            className="otd-page-btn"
            aria-label={t('ownerTest_paginationNext')}
            disabled={currentPage >= totalPages}
            onClick={() => onPageChange(currentPage + 1)}
          >
            <ChevronRight size={18} />
          </button>
        </div>
      ) : null}
    </footer>
  )
}

function hasTestDriveFlag(prop) {
  const raw = prop?.raw ?? prop
  const v = raw?.test_drive
  return v === 1 || v === true || v === '1' || v === 'true'
}

function propertyKeyFromParts(id, table) {
  return `${table || 'properties_apartments'}:${Number(id)}`
}

function propertyKeyFromBooking(row) {
  return propertyKeyFromParts(row.propertyId, row.propertyTable)
}

function parseBookingDate(str) {
  if (!str) return null
  const raw = String(str).trim().slice(0, 10)
  const d = new Date(`${raw}T12:00:00`)
  return Number.isNaN(d.getTime()) ? null : d
}

function rangesOverlap(aStart, aEnd, bStart, bEnd) {
  return aStart <= bEnd && aEnd >= bStart
}

function calendarMonthGrid(year, monthIndex) {
  const first = new Date(year, monthIndex, 1)
  const startWeekday = (first.getDay() + 6) % 7
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate()
  const cells = []
  for (let i = 0; i < startWeekday; i += 1) cells.push({ type: 'pad', key: `before-${i}` })
  for (let d = 1; d <= daysInMonth; d += 1) {
    cells.push({ type: 'day', key: `d-${d}`, date: new Date(year, monthIndex, d, 12, 0, 0, 0) })
  }
  while (cells.length < 42) cells.push({ type: 'pad', key: `after-${cells.length}` })
  return cells
}

function bookingDateKey(date) {
  if (!date) return ''
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function startOfCalendarWeek(date) {
  const result = new Date(date)
  const mondayOffset = (result.getDay() + 6) % 7
  result.setDate(result.getDate() - mondayOffset)
  result.setHours(12, 0, 0, 0)
  return result
}

function calendarWeekGrid(anchorDate) {
  const monday = startOfCalendarWeek(anchorDate)
  return Array.from({ length: 7 }, (_, index) => {
    const date = new Date(monday)
    date.setDate(monday.getDate() + index)
    return { type: 'day', key: `w-${bookingDateKey(date)}`, date }
  })
}

export default function OwnerTestDriveSplitView({
  userId: userIdProp,
  isMobile = false,
}) {
  // Mobile calendar toolbar (menu / month / profile) removed — chrome header covers it.
  const { t, i18n } = useTranslation()
  const { isEmbedded, goTo, highlight } = useOwnerTestEmbeddedNav()
  const userId = userIdProp || getOwnerTestDriveUserId()
  const [properties, setProperties] = useState([])
  const [bookings, setBookings] = useState([])
  const [loading, setLoading] = useState(true)
  const [selectedKey, setSelectedKey] = useState(null)
  const [activeTab, setActiveTab] = useState('all')
  const [selectedRow, setSelectedRow] = useState(null)
  const openedBooking = useRef(null)
  useEffect(() => {
    if (!highlight || openedBooking.current === highlight) return
    const match = bookings.find(row => String(row.bookingId) === highlight)
    if (match) {
      openedBooking.current = highlight
      setSelectedRow(match)
    }
  }, [bookings, highlight])
  const [calYear, setCalYear] = useState(() => new Date().getFullYear())
  const [calMonth, setCalMonth] = useState(() => new Date().getMonth())
  const [selectedAggregateDate, setSelectedAggregateDate] = useState('')
  const [selectedPropertyCalendarOnly, setSelectedPropertyCalendarOnly] = useState(false)
  const [mobileDrawerTop, setMobileDrawerTop] = useState(null)
  const [currentPage, setCurrentPage] = useState(1)
  const calendarView = 'month'
  const [calWeekStart, setCalWeekStart] = useState(() => startOfCalendarWeek(new Date()))
  const calendarInitializedRef = useRef(false)
  const mobileCalendarRef = useRef(null)

  const locale =
    i18n.language === 'ru'
      ? 'ru-RU'
      : i18n.language === 'de'
        ? 'de-DE'
        : i18n.language === 'es'
          ? 'es-ES'
          : i18n.language === 'fr'
            ? 'fr-FR'
            : i18n.language === 'sv'
              ? 'sv-SE'
              : 'en-US'

  const loadData = useCallback(async () => {
    if (!userId) {
      setProperties([])
      setBookings([])
      setLoading(false)
      return
    }
    setLoading(true)
    try {
      const [props, bookingRows] = await Promise.all([
        fetchOwnerProperties(userId),
        fetchOwnerTestDriveBookings(userId),
      ])
      setProperties(Array.isArray(props) ? props : [])
      setBookings(Array.isArray(bookingRows) ? bookingRows : [])
    } catch (error) {
      console.warn('OwnerTestDriveSplitView: load failed', error)
      setProperties([])
      setBookings([])
    } finally {
      setLoading(false)
    }
  }, [userId])

  useEffect(() => {
    void loadData()
  }, [loadData])

  useEffect(() => {
    if (loading || calendarInitializedRef.current) return
    calendarInitializedRef.current = true

    const datedBookings = bookings
      .map((booking) => ({ booking, date: parseBookingDate(booking.startDate) }))
      .filter((entry) => entry.date)
      .sort((a, b) => a.date - b.date)
    if (!datedBookings.length) return

    const today = new Date()
    today.setHours(0, 0, 0, 0)
    const target = datedBookings.find((entry) => entry.date >= today) || datedBookings.at(-1)
    setCalYear(target.date.getFullYear())
    setCalMonth(target.date.getMonth())
    setCalWeekStart(startOfCalendarWeek(target.date))
  }, [bookings, loading])

  useEffect(() => {
    const onSync = () => void loadData()
    window.addEventListener(CLERK_DB_USER_SYNCED, onSync)
    return () => window.removeEventListener(CLERK_DB_USER_SYNCED, onSync)
  }, [loadData])

  const bookingCountByKey = useMemo(() => {
    const map = new Map()
    for (const row of bookings) {
      const key = propertyKeyFromBooking(row)
      map.set(key, (map.get(key) || 0) + 1)
    }
    return map
  }, [bookings])

  const propertyOptions = useMemo(() => {
    const map = new Map()
    for (const row of properties) {
      if (!hasTestDriveFlag(row)) continue
      const table =
        row.raw?.source_table === 'properties_houses'
          ? 'properties_houses'
          : row.raw?.source_table || 'properties_apartments'
      const key = propertyKeyFromParts(row.id, table)
      map.set(key, {
        key,
        id: row.id,
        property_table: table,
        title: row.title,
        location: row.location,
        image: row.image,
        displayId: row.displayId || `OB-${row.id}`,
      })
    }
    for (const row of bookings) {
      const key = propertyKeyFromBooking(row)
      if (map.has(key)) continue
      map.set(key, {
        key,
        id: row.propertyId,
        property_table: row.propertyTable || 'properties_apartments',
        title: row.title,
        location: row.location,
        image: row.image,
        displayId: row.propertyId ? `OB-${row.propertyId}` : '',
      })
    }
    return [...map.values()].sort((a, b) =>
      String(a.title).localeCompare(String(b.title), locale)
    )
  }, [properties, bookings, locale])

  const totalPropertyPages = Math.max(1, Math.ceil(propertyOptions.length / PAGE_SIZE))
  const safeCurrentPage = Math.min(currentPage, totalPropertyPages)
  const paginatedPropertyOptions = useMemo(() => {
    const start = (safeCurrentPage - 1) * PAGE_SIZE
    return propertyOptions.slice(start, start + PAGE_SIZE)
  }, [propertyOptions, safeCurrentPage])

  useEffect(() => {
    setCurrentPage(1)
  }, [propertyOptions.length])

  useEffect(() => {
    if (currentPage > totalPropertyPages) {
      setCurrentPage(totalPropertyPages)
    }
  }, [currentPage, totalPropertyPages])

  const handlePageChange = useCallback((nextPage) => {
    setCurrentPage(nextPage)
    requestAnimationFrame(() => {
      scrollOwnerCabinetToTop()
    })
  }, [])

  const propertyBookings = useMemo(() => {
    if (!selectedKey) return []
    return bookings.filter((row) => propertyKeyFromBooking(row) === selectedKey)
  }, [bookings, selectedKey])

  const calendarPropertyMeta = useMemo(() => {
    const meta = new Map()
    propertyOptions.forEach((property, index) => {
      meta.set(property.key, {
        ...property,
        color: PROPERTY_CALENDAR_COLORS[index % PROPERTY_CALENDAR_COLORS.length],
        bookings: bookingCountByKey.get(property.key) || 0,
      })
    })
    return meta
  }, [bookingCountByKey, propertyOptions])

  const calendarLegendItems = useMemo(
    () => propertyOptions
      .map((property) => calendarPropertyMeta.get(property.key))
      .filter((property) => property?.bookings > 0)
      .filter((property) => !selectedPropertyCalendarOnly || property.key === selectedKey),
    [calendarPropertyMeta, propertyOptions, selectedKey, selectedPropertyCalendarOnly]
  )

  const filterTabDefs = useMemo(
    () => [
      { id: 'all', label: t('ownerTest_testDriveTabAll') },
      { id: 'pending', label: t('ownerTest_testDriveTabPending') },
      { id: 'confirmed', label: t('ownerTest_testDriveTabConfirmed') },
      { id: 'cancelled', label: t('ownerTest_testDriveTabCancelled') },
    ],
    [t]
  )

  const tabCounts = useMemo(() => countOwnerTestDriveByTab(propertyBookings), [propertyBookings])
  const filterTabs = useMemo(
    () => filterTabDefs.map((tab) => ({ ...tab, count: tabCounts[tab.id] ?? 0 })),
    [filterTabDefs, tabCounts]
  )

  const filteredRows = useMemo(
    () => filterOwnerTestDriveRows(propertyBookings, activeTab),
    [propertyBookings, activeTab]
  )

  const calendarCells = useMemo(() => calendarMonthGrid(calYear, calMonth), [calYear, calMonth])
  const calendarWeekCells = useMemo(() => calendarWeekGrid(calWeekStart), [calWeekStart])
  const visibleCalendarCells = calendarView === 'week' ? calendarWeekCells : calendarCells
  const now = new Date()

  const aggregateCalendarBookings = useMemo(
    () => selectedPropertyCalendarOnly && selectedKey ? propertyBookings : bookings,
    [bookings, propertyBookings, selectedKey, selectedPropertyCalendarOnly]
  )

  const bookingsForCalendarDay = useCallback(
    (dayDate, sourceRows = propertyBookings) => {
      if (!dayDate) return []
      return sourceRows.filter((row) => {
        const s = parseBookingDate(row.startDate)
        const e = parseBookingDate(row.endDate)
        if (!s || !e) return false
        return rangesOverlap(s, e, dayDate, dayDate)
      })
    },
    [propertyBookings, selectedKey]
  )

  const weekdayLabels = useMemo(() => {
    const base = new Date(2024, 0, 1)
    return Array.from({ length: 7 }, (_, i) => {
      const d = new Date(base)
      d.setDate(base.getDate() + i)
      return d.toLocaleDateString(locale, { weekday: 'short' })
    })
  }, [locale])

  const calLabel = new Date(calYear, calMonth, 1).toLocaleDateString(locale, {
    month: 'long',
    year: 'numeric',
  })

  const weekLabel = useMemo(() => {
    const first = calendarWeekCells[0]?.date
    const last = calendarWeekCells.at(-1)?.date
    if (!first || !last) return ''

    const firstLabel = first.toLocaleDateString(locale, {
      day: 'numeric',
      month: first.getMonth() === last.getMonth() ? undefined : 'short',
    })
    const lastLabel = last.toLocaleDateString(locale, {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    })
    return `${firstLabel} – ${lastLabel}`
  }, [calendarWeekCells, locale])

  const calendarDisplayLabel = calendarView === 'week' ? weekLabel : calLabel

  const shiftVisibleCalendar = (delta) => {
    if (calendarView === 'week') {
      setCalWeekStart((current) => {
        const next = new Date(current)
        next.setDate(current.getDate() + delta * 7)
        return next
      })
      setSelectedAggregateDate('')
      return
    }
    shiftCal(delta)
  }

  const shiftCal = (delta) => {
    const d = new Date(calYear, calMonth + delta, 1)
    setCalYear(d.getFullYear())
    setCalMonth(d.getMonth())
    setSelectedAggregateDate('')
  }

  const updateMobileDrawerTop = useCallback(() => {
    if (!isMobile || !mobileCalendarRef.current || typeof window === 'undefined') return
    const rect = mobileCalendarRef.current.getBoundingClientRect()
    const raiseBy = Math.round(window.innerHeight * 0.1)
    const minimumDrawerHeight = Math.min(420, Math.round(window.innerHeight * 0.46))
    const nextTop = Math.max(
      0,
      Math.min(Math.round(rect.bottom - raiseBy), window.innerHeight - minimumDrawerHeight)
    )
    setMobileDrawerTop(nextTop)
  }, [isMobile])

  const selectProperty = (key, { dateKey = '' } = {}) => {
    if (dateKey) setSelectedAggregateDate(dateKey)
    setSelectedKey(key)
    setActiveTab('all')
    setSelectedPropertyCalendarOnly(false)

    if (!isMobile || !mobileCalendarRef.current) return
    mobileCalendarRef.current.scrollIntoView({ behavior: 'auto', block: 'start' })
    updateMobileDrawerTop()
    window.requestAnimationFrame(updateMobileDrawerTop)
  }

  const selectedAggregateBookings = useMemo(() => {
    if (!selectedAggregateDate) return []
    const selectedDate = parseBookingDate(selectedAggregateDate)
    return bookingsForCalendarDay(selectedDate, aggregateCalendarBookings)
  }, [aggregateCalendarBookings, bookingsForCalendarDay, selectedAggregateDate])

  const selectedAggregateProperties = useMemo(() => {
    const grouped = new Map()
    selectedAggregateBookings.forEach((booking) => {
      const key = propertyKeyFromBooking(booking)
      const current = grouped.get(key)
      if (current) {
        current.count += 1
        return
      }
      grouped.set(key, {
        key,
        count: 1,
        property: calendarPropertyMeta.get(key) || {
          key,
          title: booking.title,
          color: '#0099a9',
        },
      })
    })
    return [...grouped.values()]
  }, [calendarPropertyMeta, selectedAggregateBookings])

  const selectedProperty = useMemo(
    () => propertyOptions.find((property) => property.key === selectedKey) ?? null,
    [propertyOptions, selectedKey]
  )

  const mobileDrawerOpen = isMobile && Boolean(selectedKey)
  const {
    visible: drawerVisible,
    isClosing: drawerClosing,
    requestClose: requestDrawerClose,
  } = useDrawerDismiss(mobileDrawerOpen, () => {
    setSelectedKey(null)
    setSelectedAggregateDate('')
    setSelectedPropertyCalendarOnly(false)
    setMobileDrawerTop(null)
  }, {
    duration: DRAWER_DISMISS_MS.spring,
  })
  const sheetDrag = useBottomSheetDrag({
    isOpen: mobileDrawerOpen,
    visible: drawerVisible,
    isClosing: drawerClosing,
    requestClose: requestDrawerClose,
    dismissOnly: true,
  })

  const showPropertyList = true
  const showDetailPanel = !isMobile

  useEffect(() => {
    if (!drawerVisible) return undefined

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const handleKeyDown = (event) => {
      if (event.key !== 'Escape') return
      requestDrawerClose()
    }

    const handleResize = () => updateMobileDrawerTop()

    document.addEventListener('keydown', handleKeyDown)
    window.addEventListener('resize', handleResize)
    return () => {
      document.body.style.overflow = previousOverflow
      document.removeEventListener('keydown', handleKeyDown)
      window.removeEventListener('resize', handleResize)
    }
  }, [drawerVisible, requestDrawerClose, updateMobileDrawerTop])

  useEffect(() => {
    const closeOnMenuOpen = () => {
      if (!selectedKey && !drawerVisible) return
      requestDrawerClose()
    }
    window.addEventListener('owner-test:open-menu', closeOnMenuOpen)
    return () => window.removeEventListener('owner-test:open-menu', closeOnMenuOpen)
  }, [selectedKey, drawerVisible, requestDrawerClose])

  const renderMobileHero = () => (
    <article
      ref={mobileCalendarRef}
      className={`otd-mob-booking-calendar otd-mobile-only${calendarView === 'week' ? ' is-week' : ''}${selectedPropertyCalendarOnly ? ' is-property-filtered' : ''}`}
      aria-label={t('ownerTest_navTestDrive')}
    >
      <div className="otd-mob-booking-calendar__month-row">
        <button
          type="button"
          onClick={() => shiftVisibleCalendar(-1)}
          aria-label={calendarView === 'week'
            ? (t('ownerTestDriveSplitPrevWeek'))
            : t('ownerTestDriveCalendarPrev')}
        >
          <ChevronLeft size={20} strokeWidth={2.1} aria-hidden />
        </button>
        <strong>{calendarDisplayLabel}</strong>
        <button
          type="button"
          onClick={() => shiftVisibleCalendar(1)}
          aria-label={calendarView === 'week'
            ? (t('ownerTestDriveSplitNextWeek'))
            : t('ownerTestDriveCalendarNext')}
        >
          <ChevronRight size={20} strokeWidth={2.1} aria-hidden />
        </button>
      </div>

      <div className="otd-mob-booking-calendar__weekdays" aria-hidden>
        {weekdayLabels.map((weekday, index) => <span key={index}>{weekday}</span>)}
      </div>

      <div className="otd-mob-booking-calendar__grid" role="grid" aria-label={calendarDisplayLabel}>
        {visibleCalendarCells.map((cell) => {
          if (cell.type === 'pad') {
            return <span key={cell.key} className="otd-mob-booking-calendar__pad" aria-hidden />
          }

          const dayBookings = bookingsForCalendarDay(cell.date, aggregateCalendarBookings)
          const propertyKeys = [...new Set(dayBookings.map(propertyKeyFromBooking))]
          const dateKey = bookingDateKey(cell.date)
          const isSelected = dateKey === selectedAggregateDate
          const isToday = dateKey === bookingDateKey(now)
          const dayColor = calendarPropertyMeta.get(propertyKeys[0])?.color || '#9bdfe7'
          const bookingTitles = propertyKeys
            .map((key) => calendarPropertyMeta.get(key)?.title)
            .filter(Boolean)
            .join(', ')

          if (!propertyKeys.length) {
            return (
              <span
                key={cell.key}
                className={`otd-mob-booking-calendar__day${isToday ? ' is-today' : ''}`}
                aria-label={cell.date.toLocaleDateString(locale, { day: 'numeric', month: 'long' })}
              >
                <span>{cell.date.getDate()}</span>
              </span>
            )
          }

          return (
            <button
              type="button"
              key={cell.key}
              className={`otd-mob-booking-calendar__day${propertyKeys.length ? ' has-bookings' : ''}${isToday ? ' is-today' : ''}${isSelected ? ' is-selected' : ''}`}
              onClick={() => selectProperty(propertyKeys[0], { dateKey })}
              style={{ '--otd-day-color': dayColor }}
              aria-pressed={isSelected}
              aria-label={`${cell.date.toLocaleDateString(locale, { day: 'numeric', month: 'long' })}${bookingTitles ? `: ${bookingTitles}` : ''}`}
            >
              <span>{cell.date.getDate()}</span>
              {propertyKeys.length ? (
                <span className="otd-mob-booking-calendar__dots" aria-hidden>
                  {propertyKeys.slice(0, 4).map((key) => (
                    <i key={key} style={{ '--otd-booking-color': calendarPropertyMeta.get(key)?.color || '#0099a9' }} />
                  ))}
                  {propertyKeys.length > 4 ? <em>+{propertyKeys.length - 4}</em> : null}
                </span>
              ) : null}
            </button>
          )
        })}
      </div>

      <div className="otd-mob-booking-calendar__legend" aria-label={t('ownerTestDriveSplitCalendarLegend')}>
        {calendarLegendItems.length ? calendarLegendItems.map((property) => (
          <button
            type="button"
            key={property.key}
            onClick={() => selectProperty(property.key)}
            style={{ '--otd-booking-color': property.color }}
          >
            <i aria-hidden />
            <span>{property.title}</span>
            <small>{property.bookings}</small>
          </button>
        )) : (
          <p>{t('ownerTestDriveSplitBookingsEmpty')}</p>
        )}
      </div>

      {selectedAggregateProperties.length && !mobileDrawerOpen ? (
        <div className="otd-mob-booking-calendar__day-list">
          <span>{new Date(`${selectedAggregateDate}T12:00:00`).toLocaleDateString(locale, { day: 'numeric', month: 'long' })}</span>
          <div>
            {selectedAggregateProperties.map(({ key, count, property }) => (
              <button
                type="button"
                key={key}
                onClick={() => selectProperty(key)}
                style={{ '--otd-booking-color': property.color }}
              >
                <i aria-hidden />
                <span>{property.title}</span>
                <small>{count}</small>
                <ChevronRight size={16} aria-hidden />
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </article>
  )

  const handleAddProperty = useCallback(() => {
    if (isEmbedded && goTo) {
      goTo(OWNER_VIEWS.ADD_PROPERTY)
      return
    }
    window.location.assign('/owner-add-property-test')
  }, [goTo, isEmbedded])

  const renderEmptyProperties = () => {
    if (properties.length === 0) {
      return (
        <OwnerEmptyStatePanel
          className="otd-split__empty-panel"
          illustration={OwnerEmptyPropertiesIllustration}
          title={t('ownerTest_emptyNoPropertiesTitle')}
          description={t('ownerTest_emptyNoPropertiesDesc')}
          actionLabel={t('ownerTest_ariaAddProperty')}
          onAction={handleAddProperty}
        />
      )
    }

    return (
      <div className="otd-split__empty otd-split__empty--list">
        <div className="otd-split__empty-icon" aria-hidden>
          <Inbox size={36} strokeWidth={1.25} />
        </div>
        <p className="otd-split__empty-title">{t('ownerTestDriveNoTdListingsTitle')}</p>
        <p className="otd-split__empty-text">{t('ownerTestDriveNoTdListingsText')}</p>
      </div>
    )
  }

  const renderSelectHint = () => (
    <div className="otd-split__empty otd-split__empty--hint">
      <div className="otd-split__empty-art" aria-hidden>
        <img
          src={SELECT_EMPTY_IMAGE}
          alt=""
          className="otd-split__empty-image"
          loading="lazy"
        />
      </div>
      <div className="otd-split__empty-tip">
        <span className="otd-split__empty-icon otd-split__empty-icon--hint" aria-hidden>
          <MousePointerClick size={22} strokeWidth={1.8} />
        </span>
        <span className="otd-split__empty-copy">
          <span className="otd-split__empty-title">{t('ownerTestDriveSplitSelectTitle')}</span>
          <span className="otd-split__empty-text">{t('ownerTestDriveSplitSelectText')}</span>
        </span>
      </div>
    </div>
  )

  const renderPropertyCards = () => (
    <ul className="otd-split__cards">
      {paginatedPropertyOptions.map((property) => {
        const active = property.key === selectedKey
        const count = bookingCountByKey.get(property.key) || 0
        const rawLocation = String(property.location || '').trim()
        const locationLabel =
          rawLocation &&
          rawLocation !== t('buyerData_notSpecified') &&
          rawLocation !== t('admin_notSpecified') &&
          rawLocation !== t('ownerTest_locationFallback') &&
          rawLocation !== t('ownerSales_locationUnknown') &&
          rawLocation !== t('ownerTdLocationUnknown')
            ? rawLocation
            : null
        return (
          <li key={property.key}>
            <button
              type="button"
              className={`otd-split-card${active ? ' otd-split-card--active' : ''}`}
              onClick={() => selectProperty(property.key)}
              aria-pressed={active}
            >
              <img
                src={property.image || FALLBACK_PROPERTY_IMAGE}
                alt=""
                className="otd-split-card__thumb"
                loading="lazy"
                onError={(e) => {
                  e.currentTarget.src = FALLBACK_PROPERTY_IMAGE
                }}
              />
              <span className="otd-split-card__body">
                <span className="otd-split-card__title">{property.title || t('ownerPropertyFallback')}</span>
                {locationLabel ? (
                  <span className="otd-split-card__meta">{locationLabel}</span>
                ) : property.displayId ? (
                  <span className="otd-split-card__meta">{property.displayId}</span>
                ) : null}
              </span>
              <span className="otd-split-card__trail">
                <span className="otd-split-card__count" aria-label={t('ownerTestDriveSplitRequestsCount', { count })}>
                  {count}
                </span>
                <ChevronRight size={18} strokeWidth={2} className="otd-split-card__chevron" aria-hidden />
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )

  const renderCalendar = () => (
    <div className="owner-td-calendar-wrap otd-split__calendar">
      <div className="owner-td-calendar__head">
        <button
          type="button"
          className="owner-td-calendar__nav"
          onClick={() => shiftCal(-1)}
          aria-label={t('ownerTestDriveCalendarPrev')}
        >
          <ChevronLeft size={22} />
        </button>
        <h3 className="owner-td-calendar__title">{calLabel}</h3>
        <button
          type="button"
          className="owner-td-calendar__nav"
          onClick={() => shiftCal(1)}
          aria-label={t('ownerTestDriveCalendarNext')}
        >
          <ChevronRight size={22} />
        </button>
      </div>
      <div className="owner-td-calendar__weekdays">
        {weekdayLabels.map((w, i) => (
          <span key={i} className="owner-td-calendar__wd">
            {w}
          </span>
        ))}
      </div>
      <div className="owner-td-calendar__grid">
        {calendarCells.map((cell) => {
          if (cell.type === 'pad') {
            return <div key={cell.key} className="owner-td-cal-cell owner-td-cal-cell--pad" />
          }
          const isToday =
            cell.date.getDate() === now.getDate() &&
            cell.date.getMonth() === now.getMonth() &&
            cell.date.getFullYear() === now.getFullYear()
          const dayBookings = bookingsForCalendarDay(cell.date)
          const hasBook = dayBookings.length > 0
          const hasCancelled = dayBookings.some(
            (b) => String(b.rawStatus || '').toLowerCase() === 'cancelled'
          )
          const hasActive = dayBookings.some(
            (b) => String(b.rawStatus || '').toLowerCase() !== 'cancelled'
          )
          let tone = ''
          if (hasActive && hasCancelled) tone = 'owner-td-cal-cell--mixed'
          else if (hasCancelled && !hasActive) tone = 'owner-td-cal-cell--cancelled'
          else if (hasActive) tone = 'owner-td-cal-cell--booked'
          return (
            <div
              key={cell.key}
              className={`owner-td-cal-cell ${hasBook ? tone : ''} ${isToday ? 'owner-td-cal-cell--today' : ''}`}
            >
              <span className="owner-td-cal-cell__num">{cell.date.getDate()}</span>
              {hasBook ? (
                <span className="owner-td-cal-cell__dots" aria-hidden>
                  {dayBookings.slice(0, 3).map((b) => (
                    <i
                      key={b.id}
                      className={
                        String(b.rawStatus || '').toLowerCase() === 'cancelled'
                          ? 'owner-td-cal-cell__dot owner-td-cal-cell__dot--off'
                          : 'owner-td-cal-cell__dot'
                      }
                    />
                  ))}
                </span>
              ) : null}
            </div>
          )
        })}
      </div>
    </div>
  )

  const renderBookings = () => (
    <div className="otd-split__bookings">
      <div className="otd-split__bookings-head">
        <h3 className="otd-split__bookings-title">{t('ownerTestDriveBookingsAsideTitle')}</h3>
        <div className="otd-split__tabs" role="tablist" aria-label={t('ownerTest_chartFilterTestDrives')}>
          {filterTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              className={`otd-split__tab${activeTab === tab.id ? ' otd-split__tab--active' : ''}`}
              onClick={() => setActiveTab(tab.id)}
            >
              <span className="otd-split__tab-label">{tab.label}</span>
              <span className="otd-split__tab-count">{tab.count}</span>
            </button>
          ))}
        </div>
      </div>

      {filteredRows.length === 0 ? (
        <div className="otd-split__bookings-empty">
          {propertyBookings.length === 0 ? (
            <>
              <OwnerEmptyBookingsIllustration className="otd-split__bookings-empty-art" />
              <p>{t('ownerTestDriveBookingsAsideEmpty')}</p>
            </>
          ) : (
            <p>{t('ownerTest_propertiesEmptyFilter')}</p>
          )}
        </div>
      ) : (
        <ul className="otd-split__requests">
          {filteredRows.map((row) => (
            <li key={row.id}>
              <button
                type="button"
                className={`otd-split-request otd-split-request--${row.statusKey}`}
                onClick={() => setSelectedRow(row)}
              >
                <span className="otd-split-request__main">
                  <span className="otd-split-request__buyer">
                    {row.buyer || t(row.buyerFallbackKey || 'ownerTdBuyerFallback')}
                  </span>
                  <span className="otd-split-request__dates">{row.datesShort || row.dates}</span>
                </span>
                <span className="otd-split-request__aside">
                  <span className={`otd-split-request__status otd-split-request__status--${row.statusKey}`}>
                    {t(row.statusLabelKey || row.status || 'ownerTdStatusPending')}
                  </span>
                  <span className="otd-split-request__amount">{row.amount}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )

  const renderDetailPanel = () => {
    if (!selectedKey) return renderSelectHint()
    return (
      <div className="otd-split__panel">
        {renderCalendar()}
        {renderBookings()}
      </div>
    )
  }

  const renderMobileBookings = () => (
    <section className="otd-property-drawer__bookings" aria-label={t('ownerTestDriveBookingsAsideTitle')}>
      <header className="otd-property-drawer__bookings-head">
        <span>
          <small>{t('ownerTestDriveSplitViewingRequests')}</small>
          <strong>{t('ownerTestDriveSplitPropertyBookings')}</strong>
        </span>
        <em>{propertyBookings.length}</em>
      </header>

      {propertyBookings.length === 0 ? (
        <div className="otd-property-drawer__bookings-empty">
          <OwnerEmptyBookingsIllustration className="otd-property-drawer__bookings-empty-art" />
          <span>{t('ownerTestDriveBookingsAsideEmpty')}</span>
        </div>
      ) : (
        <ul className="otd-property-drawer__booking-list">
          {propertyBookings.map((row) => (
            <li key={row.id}>
              <button
                type="button"
                className="otd-property-drawer__booking-card"
                onClick={() => setSelectedRow(row)}
              >
                <span className="otd-property-drawer__booking-date" aria-hidden>
                  <CalendarDays size={17} strokeWidth={2.1} />
                </span>
                <span className="otd-property-drawer__booking-main">
                  <strong>{row.buyer || t(row.buyerFallbackKey || 'ownerTdBuyerFallback')}</strong>
                  <small>{row.datesShort || row.dates}</small>
                </span>
                <span className="otd-property-drawer__booking-side">
                  <em className={`is-${row.statusKey}`}>{t(row.statusLabelKey || row.status || 'ownerTdStatusPending')}</em>
                  <strong>{row.amount}</strong>
                </span>
                <ChevronRight size={17} strokeWidth={2.2} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  )

  const renderMobileDrawerBody = () => (
    <div className="otd-property-drawer__panel otd-property-drawer__panel--bookings">
      <div className="otd-property-drawer__summary" aria-label={t('ownerTestDriveSplitSummaryAria')}>
        <span>
          <small>{t('ownerTestDriveSplitTotal')}</small>
          <strong>{tabCounts.all}</strong>
        </span>
        <span>
          <small>{t('ownerTestDriveSplitPending')}</small>
          <strong>{tabCounts.pending}</strong>
        </span>
        <span>
          <small>{t('ownerTestDriveSplitConfirmed')}</small>
          <strong>{tabCounts.confirmed}</strong>
        </span>
      </div>

      <div className="otd-property-drawer__scope">
        <span className="otd-property-drawer__scope-icon" aria-hidden>
          <CalendarDays size={18} strokeWidth={2.2} />
        </span>
        <span className="otd-property-drawer__scope-copy">
          <strong>{t('ownerTestDriveSplitOnlyThis')}</strong>
          <small>{t('ownerTestDriveSplitFilterCalendar')}</small>
        </span>
        <button
          type="button"
          role="switch"
          aria-checked={selectedPropertyCalendarOnly}
          aria-label={t('ownerTestDriveSplitOnlyThis')}
          className={`otd-property-drawer__scope-switch${selectedPropertyCalendarOnly ? ' is-on' : ''}`}
          onClick={() => setSelectedPropertyCalendarOnly((current) => !current)}
        >
          <span />
        </button>
      </div>
      {renderMobileBookings()}
    </div>
  )

  const renderMobilePropertyDrawer = () => {
    if (!drawerVisible || !selectedProperty || typeof document === 'undefined') return null

    const closingBackdrop = drawerClosing ? ' drawer-dismiss-backdrop--closing' : ''
    const closingSheet = drawerClosing ? ' drawer-dismiss-from-bottom--closing' : ''
    const openBackdrop = drawerClosing ? '' : ' otd-property-drawer__backdrop--open'
    const openSheet = drawerClosing ? '' : ' otd-property-drawer__sheet--open'

    return createPortal(
      <div
        className="otd-property-drawer otd-property-drawer--visible"
        style={mobileDrawerTop == null ? undefined : { '--otd-property-drawer-top': `${mobileDrawerTop}px` }}
      >
        <button
          type="button"
          className={`otd-property-drawer__backdrop${openBackdrop}${closingBackdrop}`}
          aria-label={t('ownerTestDriveDetailClose')}
          onClick={() => requestDrawerClose()}
        />
        <aside
          ref={sheetDrag.panelRef}
          className={`otd-property-drawer__sheet${openSheet}${closingSheet}`}
          style={sheetDrag.panelDragStyle}
          role="dialog"
          aria-modal="true"
          aria-label={selectedProperty.title}
        >
          <div className="otd-property-drawer__handle" aria-hidden {...sheetHandleDragProps(sheetDrag)}>
            <span />
          </div>
          <header className="otd-property-drawer__head">
            <img
              src={selectedProperty.image || FALLBACK_PROPERTY_IMAGE}
              alt=""
              className="otd-property-drawer__thumb"
              loading="lazy"
              onError={(e) => {
                e.currentTarget.src = FALLBACK_PROPERTY_IMAGE
              }}
            />
            <div className="otd-property-drawer__head-copy">
              <span className="otd-property-drawer__eyebrow">
                {t('ownerTestDriveSplitPropertyLabel')}
              </span>
              <h2 className="otd-property-drawer__title">
                {selectedProperty.title || t('ownerPropertyFallback')}
              </h2>
              {(() => {
                const rawLocation = String(selectedProperty.location || '').trim()
                const locationLabel =
                  rawLocation &&
                  rawLocation !== t('buyerData_notSpecified') &&
                  rawLocation !== t('admin_notSpecified') &&
                  rawLocation !== t('ownerTest_locationFallback') &&
                  rawLocation !== t('ownerSales_locationUnknown') &&
                  rawLocation !== t('ownerTdLocationUnknown')
                    ? rawLocation
                    : null
                return locationLabel ? (
                  <p className="otd-property-drawer__meta">{locationLabel}</p>
                ) : selectedProperty.displayId ? (
                  <p className="otd-property-drawer__meta">{selectedProperty.displayId}</p>
                ) : null
              })()}
            </div>
            <button
              type="button"
              className="otd-property-drawer__close"
              aria-label={t('ownerTestDriveDetailClose')}
              onClick={() => requestDrawerClose()}
            >
              <X size={20} strokeWidth={2.2} aria-hidden />
            </button>
          </header>
          <div className="otd-property-drawer__body">
            {renderMobileDrawerBody()}
          </div>
        </aside>
      </div>,
      document.body
    )
  }

  if (loading) {
    return (
      <>
        {isMobile ? renderMobileHero() : null}
        <OwnerTestDriveSplitSkeleton />
      </>
    )
  }

  if (propertyOptions.length === 0) {
    return (
      <>
        {isMobile ? renderMobileHero() : null}
        {renderEmptyProperties()}
      </>
    )
  }

  return (
    <>
      {isMobile ? renderMobileHero() : null}
      <div className={`otd-split${isMobile ? ' otd-split--mobile' : ''}`}>
        {showPropertyList ? (
          <section className="otd-split__left" aria-label={t('ownerTestDriveSplitPropertiesTitle')}>
            <header className="otd-split__left-head otd-desktop-only">
              <h2 className="otd-split__left-title">{t('ownerTestDriveSplitPropertiesTitle')}</h2>
              <span className="otd-split__left-count">{propertyOptions.length}</span>
            </header>
            {renderPropertyCards()}
            <TestDrivePropertiesPagination
              currentPage={safeCurrentPage}
              totalPages={totalPropertyPages}
              totalItems={propertyOptions.length}
              onPageChange={handlePageChange}
            />
          </section>
        ) : null}

        {showDetailPanel ? (
          <section className="otd-split__right" aria-label={t('ownerTest_navTestDrive')}>
            {renderDetailPanel()}
          </section>
        ) : null}
      </div>

      <OwnerTestDriveDetailModal
        row={selectedRow}
        userId={userId}
        onClose={() => setSelectedRow(null)}
        onUpdated={loadData}
      />
      {renderMobilePropertyDrawer()}
    </>
  )
}
