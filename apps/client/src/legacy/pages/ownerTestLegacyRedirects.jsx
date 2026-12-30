import { Navigate, useLocation, useParams } from 'react-router-dom'
import { OWNER_VIEWS, ownerTestHref } from '../utils/ownerTestNav'

export function OwnerTestLegacyRedirect({ view = OWNER_VIEWS.HOME, propertyId, tab, highlight }) {
  const {search}=useLocation()
  const params=new URLSearchParams(search)
  const path=ownerTestHref(view,{propertyId}).split('?')[0]
  if(tab)params.set('tab',tab)
  if(highlight)params.set('highlight',highlight)
  if(view===OWNER_VIEWS.SALES)params.set('tab','payments')
  const query=params.toString()
  return <Navigate to={query?path+'?'+query:path} replace />
}

export function OwnerTestLegacyRedirectWrapper() {
  const { propertyId } = useParams()
  return (
    <OwnerTestLegacyRedirect
      view={OWNER_VIEWS.PROPERTY_ANALYTICS}
      propertyId={propertyId}
    />
  )
}

export function OwnerTestLegacyProfileRedirect() {
  const { search } = useLocation()
  const params = new URLSearchParams(search)
  return (
    <OwnerTestLegacyRedirect
      view={OWNER_VIEWS.PROFILE}
      tab={params.get('tab') || undefined}
      highlight={params.get('highlight') || undefined}
    />
  )
}
