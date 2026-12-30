import { attachmentsFit, listingAttachments, serializePropertyDocuments } from './propertyPresentation.js'
import { dealApi } from '../features/development/api'
import { validateDevelopment } from './developmentFinance'
import { getUserData, getMobileAuthToken } from '../services/authService'
import {
  getMinimumSaleVsBuyNowError,
  getAuctionStartingVsBuyNowError,
  parseMoneyDigits,
} from './oapPricingValidation'

function removeCommas(value) {
  return String(value ?? '').replace(/\s/g, '').replace(/,/g, '')
}

function getTypeProfile(propertyType) {
  if (propertyType === 'apartments') return 'apartments'
  if (propertyType === 'apartment') return 'apartment'
  if (propertyType === 'house') return 'house'
  if (propertyType === 'villa') return 'villa'
  if (propertyType === 'commercial') return 'commercial'
  if (propertyType === 'land') return 'land'
  if (propertyType === 'other') return 'other'
  return 'apartment'
}

/** OAP UI type → property_type for POST /api/properties (same as backendType in AddProperty.jsx). */
function mapPropertyTypeToBackend(propertyType) {
  if (propertyType === 'apartments') return 'apartment'
  if (propertyType === 'land') return 'house'
  if (propertyType === 'other') return 'commercial'
  if (
    propertyType === 'apartment' ||
    propertyType === 'house' ||
    propertyType === 'villa' ||
    propertyType === 'commercial'
  ) {
    return propertyType
  }
  return 'apartment'
}

export function buildOapTzPayload(form, selectedAmenities) {
  const typeProfile = getTypeProfile(form.propertyType)
  const amenities = Array.isArray(selectedAmenities) ? [...new Set(selectedAmenities)] : []

  const params = {}
  if (form.sellerGoal) params.seller_goal = form.sellerGoal
  if (
    typeProfile === 'apartment' ||
    typeProfile === 'apartments' ||
    typeProfile === 'house' ||
    typeProfile === 'villa'
  ) {
    if (form.bathrooms !== '' && form.bathrooms != null) params.bathrooms = Number(form.bathrooms)
    if (form.area !== '' && form.area != null) params.total_area_m2 = Number(form.area)
    if (form.livingArea !== '' && form.livingArea != null) params.living_area_m2 = Number(form.livingArea)
    if (form.landArea !== '' && form.landArea != null) params.plot_area_m2 = Number(form.landArea)
    if (form.floor !== '' && form.floor != null) params.floor = Number(form.floor)
    if (form.totalFloors !== '' && form.totalFloors != null) params.total_floors = Number(form.totalFloors)
    if (form.yearBuilt !== '' && form.yearBuilt != null) params.year_built = Number(form.yearBuilt)
  }

  if (typeProfile === 'commercial') {
    if (form.area !== '' && form.area != null) params.total_area_m2 = Number(form.area)
    if (form.commercialType) params.commercial_subtype = form.commercialType
    if (form.yearBuilt !== '' && form.yearBuilt != null) params.year_built = Number(form.yearBuilt)
  }

  if (typeProfile === 'land') {
    if (form.landArea !== '' && form.landArea != null) params.plot_area = Number(form.landArea)
    if (form.commercialType) params.zoning_permitted_use = form.commercialType
  }

  if (typeProfile === 'other') {
    if (form.area !== '' && form.area != null) params.total_area_m2 = Number(form.area)
    if (form.yearBuilt !== '' && form.yearBuilt != null) params.year_built = Number(form.yearBuilt)
  }

  const sourcePurchasedPropertyId = Number(form.sourcePurchasedPropertyId)
  if (Number.isFinite(sourcePurchasedPropertyId) && sourcePurchasedPropertyId > 0) {
    params.source_purchased_property_id = Math.round(sourcePurchasedPropertyId)
  }

  return { amenities, parameters: params }
}

async function oapDocToFile(doc, fallbackName = 'document.pdf') {
  if (!doc) return null
  if (doc.file instanceof File) return doc.file
  const dataUrl =
    typeof doc.url === 'string' && doc.url.startsWith('data:')
      ? doc.url
      : typeof doc.dataUrl === 'string' && doc.dataUrl.startsWith('data:')
        ? doc.dataUrl
        : null
  if (!dataUrl) return null
  const blob = await (await fetch(dataUrl)).blob()
  return new File([blob], doc.name || fallbackName, {
    type: doc.docMime || blob.type || 'application/pdf',
  })
}

async function uploadOneListingPhoto(photo, apiBaseUrl) {
  const preview = photo?.preview
  if (
    typeof preview === 'string' &&
    (preview.startsWith('http://') || preview.startsWith('https://') || preview.startsWith('/uploads/'))
  ) {
    return preview
  }

  let file = photo?.file
  if (!file && typeof preview === 'string' && preview.startsWith('blob:')) {
    const blob = await (await fetch(preview)).blob()
    file = new File([blob], 'photo.jpg', { type: blob.type || 'image/jpeg' })
  }
  if (!file && typeof photo?.dataUrl === 'string' && photo.dataUrl.startsWith('data:')) {
    const blob = await (await fetch(photo.dataUrl)).blob()
    file = new File([blob], photo.name || 'photo.jpg', { type: photo.type || blob.type || 'image/jpeg' })
  }
  if (!(file instanceof File)) {
    throw new Error('addPropertyErr_photoPrepare')
  }

  const fd = new FormData()
  fd.append('photo', file)
  const response = await fetch(`${apiBaseUrl}/properties/upload-photo`, { method: 'POST', body: fd })
  if (!response.ok) {
    const text = await response.text()
    throw new Error(text || `addPropertyErr_photoUpload:${response.status}`)
  }
  const data = await response.json()
  if (!data.success || !data.data?.url) {
    throw new Error(data.error || 'addPropertyErr_photoNoUrl')
  }
  return data.data.url
}

async function validateUserProfile(userId, apiBaseUrl) {
  let userProfileData = null
  try {
    const userResponse = await fetch(`${apiBaseUrl}/users/${userId}`)
    if (userResponse.ok) {
      const userData = await userResponse.json()
      if (userData.success && userData.data) {
        userProfileData = userData.data
      }
    }
  } catch {
    // fallback to localStorage below
  }

  const missingFields = []
  if (userProfileData) {
    if (!userProfileData.first_name?.trim()) missingFields.push('oap_profileField_firstName')
    if (!userProfileData.last_name?.trim()) missingFields.push('oap_profileField_lastName')
    if (!userProfileData.country?.trim()) missingFields.push('oap_profileField_country')
    if (!userProfileData.email?.trim()) missingFields.push('oap_profileField_email')
    if (!userProfileData.phone_number?.trim()) missingFields.push('oap_profileField_whatsapp')
  } else {
    const userData = getUserData()
    if (userData) {
      if (!userData.firstName?.trim()) missingFields.push('oap_profileField_firstName')
      if (!userData.lastName?.trim()) missingFields.push('oap_profileField_lastName')
      if (!userData.country?.trim()) missingFields.push('oap_profileField_country')
      if (!userData.email?.trim()) missingFields.push('oap_profileField_email')
      if (!userData.phone && !userData.phoneFormatted) missingFields.push('oap_profileField_whatsapp')
    }
  }

  return { userProfileData, missingFields }
}

/**
 * Publishes a listing from the OAP wizard — same POST /properties as AddProperty.jsx.
 * Error codes are i18n keys; callers should show via t(result.error).
 * @returns {Promise<{ ok: boolean, error?: string, missingProfileFields?: string[] }>}
 */
export async function publishOapProperty({
  form,
  photos,
  videos,
  requiredDocuments,
  additionalDocuments,
  selectedAmenities,
  userId,
}) {
  const API_BASE_URL = import.meta.env?.VITE_API_BASE_URL || '/api'
  const listingMode = form.listingMode || 'auction'
  const isDebtProperty = listingMode === 'debt' || listingMode === 'debt_auction'
  const isShare = listingMode === 'shares' || listingMode === 'shares_buy_now'
  const shareBuyNowEnabled = listingMode === 'shares_buy_now'
  const isDebt = isDebtProperty
  const attachments = listingAttachments(additionalDocuments, isDebtProperty)
  if (listingMode !== 'development' && !attachmentsFit(attachments)) {
    return { ok: false, error: 'sellerStudio.docsTotalLimit' }
  }
  const isAuctionMode =
    listingMode === 'auction' || listingMode === 'auction_buy_now' || listingMode === 'debt_auction'

  if (listingMode === 'sale' && !(parseMoneyDigits(form.price) > 0)) {
    return { ok: false, error: 'oap_err_price' }
  }
  if (!form.title?.trim()) {
    return { ok: false, error: 'oap_publishTitleRequired' }
  }
  if (!Array.isArray(photos) || photos.length === 0) {
    return { ok: false, error: 'oap_publishPhotoRequired' }
  }

  if (listingMode === 'development' && Object.keys(validateDevelopment(form.development)).length) return { ok: false, error: 'invalidTerms' }

  if (isShare) {
    const totalSharesNum = parseInt(String(form.totalShares || '').replace(/\D/g, ''), 10)
    if (!form.totalShares || Number.isNaN(totalSharesNum) || totalSharesNum <= 0) {
      return { ok: false, error: 'addPropertyErr_sharesCount' }
    }
  }

  const resolvedOwnershipDoc = await oapDocToFile(requiredDocuments?.ownership, 'ownership.pdf')
  const resolvedNoDebtsDoc = await oapDocToFile(requiredDocuments?.noDebts, 'no-debts.pdf')

  if (!isDebtProperty) {
    if (!resolvedOwnershipDoc || !resolvedNoDebtsDoc) {
      return { ok: false, error: 'addPropertyErr_docsRequired' }
    }
  }

  if (!userId) {
    return { ok: false, error: 'login_required' }
  }

  const numericUserId = typeof userId === 'string' ? parseInt(userId, 10) : Number(userId)
  if (!Number.isFinite(numericUserId) || numericUserId <= 0) {
    return { ok: false, error: 'addPropertyErr_invalidUserId' }
  }

  const { userProfileData, missingFields } = await validateUserProfile(numericUserId, API_BASE_URL)
  if (missingFields.length > 0) {
    return { ok: false, error: 'profile_incomplete', missingProfileFields: missingFields }
  }

  if (!isShare && isAuctionMode) {
    const publishMinErr = getMinimumSaleVsBuyNowError(form.minimumSalePrice, form.price)
    if (publishMinErr) {
      return { ok: false, error: publishMinErr }
    }
    const buyNowNum = parseMoneyDigits(form.price)
    if (listingMode === 'auction_buy_now' && buyNowNum > 0) {
      const publishBuyNowErr = getAuctionStartingVsBuyNowError(form.price, form.auctionStartingPrice)
      if (publishBuyNowErr) {
        return { ok: false, error: publishBuyNowErr }
      }
    }
  }

  let photoUrlsForSubmit
  try {
    photoUrlsForSubmit = await Promise.all(photos.map((p) => uploadOneListingPhoto(p, API_BASE_URL)))
  } catch (uploadErr) {
    return { ok: false, error: uploadErr.message || 'addPropertyErr_photosUpload' }
  }

  if (listingMode === 'development') {
    try {
      const params = new URLSearchParams(window.location.search)
      const data = await dealApi('/projects', { method: 'POST', body: {
        title: form.title, description: form.description,
        location: form.location || [form.country, form.city, form.address].filter(Boolean).join(', '),
        currency: form.listingCurrency || 'EUR', asset_type: getTypeProfile(form.propertyType),
        photos: photoUrlsForSubmit, terms: form.development, sellerGoal: form.sellerGoal,
        source_table: form.sourceAssetTable || params.get('source_table'), source_id: form.sourceAssetId || params.get('source_id'),
      } })
      let documentWarning = false
      const documents = [
        { kind: 'ownership', file: resolvedOwnershipDoc },
        { kind: 'noDebts', file: resolvedNoDebtsDoc },
        ...attachments,
      ]
      for (const doc of documents) {
        try {
          const file = await oapDocToFile(doc, doc.name)
          if (!file) {
            documentWarning = true
            continue
          }
          const upload = new FormData()
          upload.append('document', file)
          upload.append('kind', doc.kind || 'additional')
          const response = await fetch(`${API_BASE_URL}/development/projects/${data.id}/documents`, {
            method: 'POST', headers: { Authorization: `Bearer ${getMobileAuthToken()}` }, body: upload,
          })
          if (!response.ok) documentWarning = true
        } catch { documentWarning = true }
      }
      return { ok: true, data: { ...data, development: true, documentWarning } }
    } catch (error) { return { ok: false, error: error.message } }
  }

  const currency = form.listingCurrency || 'EUR'
  const typeProfile = getTypeProfile(form.propertyType)
  const backendPropertyType = mapPropertyTypeToBackend(form.propertyType)
  const formDataToSend = new FormData()

  formDataToSend.append('user_id', String(numericUserId))
  formDataToSend.append('property_type', backendPropertyType)
  formDataToSend.append('title', form.title)

  if (userProfileData) {
    if (userProfileData.first_name) formDataToSend.append('first_name', userProfileData.first_name)
    if (userProfileData.last_name) formDataToSend.append('last_name', userProfileData.last_name)
    if (userProfileData.email) formDataToSend.append('email', userProfileData.email)
    if (userProfileData.phone_number) formDataToSend.append('phone_number', userProfileData.phone_number)
    if (userProfileData.passport_series) {
      formDataToSend.append('passport_series', userProfileData.passport_series)
    }
    if (userProfileData.passport_number) {
      formDataToSend.append('passport_number', userProfileData.passport_number)
    }
    if (userProfileData.identification_number) {
      formDataToSend.append('identification_number', userProfileData.identification_number)
    }
  }

  formDataToSend.append('description', form.description || '')
  if (form.price) formDataToSend.append('price', removeCommas(String(form.price)))
  formDataToSend.append('currency', currency)
  formDataToSend.append('listing_mode', listingMode)
  formDataToSend.append('is_share', isShare ? '1' : '0')
  formDataToSend.append('is_debt', isDebt ? '1' : '0')
  formDataToSend.append('buy_now_enabled', shareBuyNowEnabled ? '1' : '0')

  if (isShare) {
    formDataToSend.append('is_auction', '0')
    formDataToSend.append('test_drive', '0')
    formDataToSend.append('sale_type', 'share')
    if (form.totalShares) formDataToSend.append('total_shares', String(form.totalShares))
  } else if (isDebt && listingMode === 'debt') {
    formDataToSend.append('is_auction', '0')
    formDataToSend.append('test_drive', '0')
    formDataToSend.append('sale_type', 'debt')
  } else if (isDebt && listingMode === 'debt_auction') {
    formDataToSend.append('is_auction', '1')
    formDataToSend.append('test_drive', '0')
    formDataToSend.append('sale_type', 'debt')
  } else if (listingMode === 'sale') {
    formDataToSend.append('is_auction', '0')
    formDataToSend.append('sale_type', 'sale')
    formDataToSend.append('test_drive', '0')
  } else {
    formDataToSend.append('is_auction', '1')
    formDataToSend.append('sale_type', 'auction')
    const testDriveValue = form.testDrive === 'yes' ? '1' : '0'
    formDataToSend.append('test_drive', testDriveValue)
    if (testDriveValue === '1') {
      formDataToSend.append(
        'test_drive_data',
        JSON.stringify({
          price_per_day: Number(removeCommas(form.testDrivePricePerDay)) || 0,
          insurance_deposit: Number(removeCommas(form.testDriveInsuranceDeposit)) || 0,
        }),
      )
    }
  }

  if (isAuctionMode && form.auctionStartDate) {
    formDataToSend.append('auction_start_date', form.auctionStartDate)
  }
  if (isAuctionMode && form.auctionEndDate) {
    formDataToSend.append('auction_end_date', form.auctionEndDate)
  }
  if (isAuctionMode && form.auctionStartingPrice) {
    formDataToSend.append('auction_starting_price', removeCommas(String(form.auctionStartingPrice)))
  }
  if (isAuctionMode && form.minimumSalePrice) {
    formDataToSend.append('minimum_sale_price', removeCommas(String(form.minimumSalePrice)))
  }

  if (form.area) formDataToSend.append('area', removeCommas(String(form.area)))
  if (form.livingArea) formDataToSend.append('living_area', removeCommas(String(form.livingArea)))

  const buildingTypeToSave = form.constructionType || form.buildingType
  if (buildingTypeToSave) formDataToSend.append('building_type', buildingTypeToSave)

  const isApartmentOrCommercial =
    typeProfile === 'apartment' ||
    typeProfile === 'apartments' ||
    typeProfile === 'commercial' ||
    typeProfile === 'other'
  const isHouseOrVilla =
    typeProfile === 'house' || typeProfile === 'villa' || typeProfile === 'land'

  if (isApartmentOrCommercial) {
    formDataToSend.append(
      'rooms',
      form.rooms !== undefined && form.rooms !== null && form.rooms !== '' ? String(form.rooms) : '',
    )
  }
  if (isHouseOrVilla) {
    const bedroomsValue =
      form.bedrooms !== undefined && form.bedrooms !== null && form.bedrooms !== ''
        ? String(form.bedrooms)
        : ''
    formDataToSend.append('bedrooms', bedroomsValue)
  }

  if (form.bathrooms) formDataToSend.append('bathrooms', removeCommas(String(form.bathrooms)))
  if (form.floor) formDataToSend.append('floor', removeCommas(String(form.floor)))
  if (form.totalFloors) formDataToSend.append('total_floors', removeCommas(String(form.totalFloors)))
  if (form.yearBuilt) formDataToSend.append('year_built', removeCommas(String(form.yearBuilt)))

  if (form.location) {
    formDataToSend.append('location', form.location)
  } else {
    if (form.address) formDataToSend.append('address', form.address)
    if (form.apartment) formDataToSend.append('apartment', form.apartment)
    if (form.country) formDataToSend.append('country', form.country)
    if (form.city) formDataToSend.append('city', form.city)
  }
  if (form.coordinates) {
    formDataToSend.append('coordinates', JSON.stringify(form.coordinates))
  }
  if (form.cadastralNumber) formDataToSend.append('cadastral_number', form.cadastralNumber)
  if (form.landArea) formDataToSend.append('land_area', removeCommas(String(form.landArea)))
  if (form.commercialType) formDataToSend.append('commercial_type', form.commercialType)
  if (form.additionalAmenities) formDataToSend.append('additional_amenities', form.additionalAmenities)

  if (isDebtProperty && form.debtAmount) {
    formDataToSend.append('debt_amount', removeCommas(String(form.debtAmount)))
  }

  const tzPayload = buildOapTzPayload(form, selectedAmenities)
  formDataToSend.append('tz_amenities_json', JSON.stringify(tzPayload.amenities))
  formDataToSend.append('tz_parameters_json', JSON.stringify(tzPayload.parameters))

  formDataToSend.append('photos', JSON.stringify(photoUrlsForSubmit))
  formDataToSend.append('videos', JSON.stringify(videos || []))
  formDataToSend.append(
    'additional_documents',
    JSON.stringify(
      await serializePropertyDocuments(attachments),
    ),
  )

  if (resolvedOwnershipDoc) {
    formDataToSend.append('ownership_document', resolvedOwnershipDoc)
  }
  if (!isDebtProperty && resolvedNoDebtsDoc) {
    formDataToSend.append('no_debts_document', resolvedNoDebtsDoc)
  }

  try {
    const response = await fetch(`${API_BASE_URL}/properties`, {
      method: 'POST',
      body: formDataToSend,
    })

    if (!response.ok) {
      let errorText = 'addPropertyErr_unknown'
      try {
        const raw = await response.text()
        try {
          const parsed = JSON.parse(raw)
          errorText = parsed.error || raw
        } catch {
          errorText = raw || errorText
        }
      } catch {
        // ignore
      }
      throw new Error(errorText)
    }

    const data = await response.json()
    if (!data.success) {
      throw new Error(data.error || 'oap_publishSubmitError')
    }

    return { ok: true, data: data.data, message: data.message }
  } catch (error) {
    const msg = error?.message || 'oap_publishSubmitError'
    if (msg.includes('Field value too long')) {
      return {
        ok: false,
        error: 'addPropertyErr_payloadTooLarge',
      }
    }
    if (msg.includes('ERR_CONNECTION_RESET') || msg.includes('Failed to fetch')) {
      return { ok: false, error: 'addPropertyErr_connection' }
    }
    return { ok: false, error: msg }
  }
}
