import { ArrowRight, ChevronDown, MapPin, X } from 'lucide-react'
import BookingConversation from '../components/BookingConversation'
import { useBottomSheetDrag } from '../hooks/useBottomSheetDrag'
import { getLocalizedCountryName, resolveCountryIso } from '../utils/localizeCountryName'
import { localDate } from '../utils/sellerStudio'
import { driveCharges, driveDuration } from '../utils/sellerDriveCalendar'
import './SellerDriveDrawer.css'

export default function SellerDriveDrawer({ ctx, booking, listing, extra, status, close, children }) {
  const { Dialog, Photo, CountryFlag, money, lang, t } = ctx
  const drag = useBottomSheetDrag({ isOpen: true, visible: true, requestClose: close, dismissOnly: true })
  const iso = resolveCountryIso(booking.buyerCountry)
  const days = driveDuration(booking.date, booking.endDate)
  const { amount, currency, deposit, depositCurrency } = driveCharges(booking.stay, extra)
  const dateLabel = (value) => localDate(value).toLocaleDateString(lang, {
    day: 'numeric', month: 'short', year: 'numeric',
  })
  const location = listing?.location || extra?.property_location
  const title = listing?.title || booking.title
  return (
    <Dialog drag={drag} label={title} close={close}>
      <div className="sd-drawer">
        <div className="sd-hero">
          {listing && <Photo p={listing} />}
          <div className="sd-hero-top">
            <span>{status}</span>
            <button type="button" className="sy-round" onClick={close} aria-label={t('ownerCrm.actions.close')}>
              <X size={20} />
            </button>
          </div>
          <div className="sd-caption">
            <h2>{title}</h2>
            {location && <span><MapPin size={15} />{location}</span>}
          </div>
        </div>
        <div className="sd-body">
          <div className="sd-guest">
            <span className="sy-buyer-avatar" aria-hidden="true"><CountryFlag code={iso} /></span>
            <div className="sy-buyer-name">
              <strong>{t('ownerCrm.labels.unnamedBuyer')}{booking.buyerId && ' #' + booking.buyerId}</strong>
              <small>{iso ? getLocalizedCountryName(iso, lang) : t('ownerCrm.labels.countryUnknown')}</small>
            </div>
            <span className="sd-reference">{t('sellerStudio.driveReference', { id: booking.id })}</span>
          </div>
          <div className="sd-dates">
            <div>
              <small>{t('testDriveLanding_checkIn')}</small>
              <strong>{dateLabel(booking.date)}</strong>
            </div>
            <ArrowRight size={19} aria-hidden="true" />
            <div>
              <small>{t('testDriveLanding_checkOut')}</small>
              <strong>{dateLabel(booking.endDate)}</strong>
            </div>
          </div>
          <dl className="sd-facts">
            {booking.createdAt && (
              <div>
                <dt>{t('sellerStudio.driveCreated')}</dt>
                <dd>{localDate(booking.createdAt).toLocaleString(lang, { dateStyle: 'medium', timeStyle: 'short' })}</dd>
              </div>
            )}
            {days && (
              <div>
                <dt>{t('testDriveLanding_durationTitle')}</dt>
                <dd>{new Intl.NumberFormat(lang, { style: 'unit', unit: 'day', unitDisplay: 'long' }).format(days)}</dd>
              </div>
            )}
            {deposit > 0 && depositCurrency && (
              <div>
                <dt>{t('sellerStudio.driveDeposit')}</dt>
                <dd>{money(deposit, depositCurrency, lang)}</dd>
              </div>
            )}
            <div className="sd-cost">
              <dt>{t('sellerStudio.drivePrice')}</dt>
              <dd aria-live="polite">
                {amount != null && currency
                  ? money(amount, currency, lang)
                  : extra === undefined ? '…' : t('sellerStudio.driveUnknown')}
              </dd>
            </div>
          </dl>
          <div className="sy-buyer-chat">
            <BookingConversation
              bookingId={booking.id}
              scrollOnOpen
              toggleLabels={{ open: t('sellerStudio.driveOpenChat'), close: t('sellerStudio.driveCloseChat') }}
            />
          </div>
          <details className="sd-manage">
            <summary>{t('sellerStudio.driveManage')}<ChevronDown size={16} /></summary>
            {extra?.owner_comment && <p>{extra.owner_comment}</p>}
            {children}
          </details>
        </div>
      </div>
    </Dialog>
  )
}
