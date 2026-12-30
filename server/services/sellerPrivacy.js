export function sellerIdentity(id, country) {
  return [id && '#' + id, country?.trim()].filter(Boolean).join(' · ') || null
}

// Explicit allowlist: never spread raw rows containing survey tokens or buyer contacts.
export function sellerBooking(row, country) {
  const {
    id,
    user_id,
    property_id,
    property_table,
    property_title,
    property_cover_url,
    property_location,
    start_date,
    end_date,
    status,
    created_at,
    owner_comment,
    check_in_status,
    cancelled_by,
    owner_notification_id,
  } = row
  return {
    id,
    user_id,
    property_id,
    property_table,
    property_title,
    property_cover_url,
    property_location,
    start_date,
    end_date,
    status,
    created_at,
    owner_comment,
    check_in_status,
    cancelled_by,
    owner_notification_id,
    cancellation_reason: cancelled_by === 'owner' ? row.cancellation_reason : null,
    buyer_display: sellerIdentity(user_id, country),
  }
}

export function sellerSafeNotification(row) {
  if (!['test_drive_request', 'test_drive_buyer_cancelled'].includes(row.type)) return row
  let data
  try {
    data = typeof row.data === 'string' ? JSON.parse(row.data) : row.data
  } catch {
    data = null
  }
  const { booking_id, property_id, property_table, buyer_id, start_date, end_date, paid } = data || {}
  const message = [sellerIdentity(buyer_id), start_date, end_date].filter(Boolean).join(' · ')
  return {
    ...row,
    message,
    data: JSON.stringify({ booking_id, property_id, property_table, buyer_id, start_date, end_date, paid }),
  }
}

export function sellerAccess(resolveSession, getId, side = 'seller') {
  return async (req, res, next) => {
    res.set('Cache-Control', 'no-store')
    try {
      const session = await resolveSession(req, side)
      if (!session?.user) return res.sendStatus(401)
      const { id, role, is_blocked } = session.user
      if (
        !(side === 'seller' ? ['owner', 'seller'] : ['buyer', 'client']).includes(role) ||
        Number(is_blocked) === 1 ||
        !Number.isSafeInteger(Number(id)) ||
        Number(id) <= 0 ||
        String(getId(req)) !== String(id)
      )
        return res.sendStatus(403)
      return next()
    } catch (error) {
      return next(error)
    }
  }
}
