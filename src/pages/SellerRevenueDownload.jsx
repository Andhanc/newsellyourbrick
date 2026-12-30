import { useState } from 'react'
import { Download } from 'lucide-react'
import { downloadXlsxBuffer } from '../utils/ownerAnalyticsExcelExport'
import { revenueWorkbook } from '../utils/sellerRevenue'

export default function SellerRevenueDownload({ studio, report, className }) {
  const { t, lang, property } = studio
  const [download, setDownload] = useState('')
  const busy = download === 'busy'

  async function exportReport() {
    setDownload('busy')
    try {
      const file = await revenueWorkbook(report, property?.title || t('ownerTest_dashAll'), t, lang)
      downloadXlsxBuffer(file, 'SellYourBrick-' + t('sellerStudio.revenue.summary') + '-' + report.currency + '.xlsx')
      setDownload('')
    } catch {
      setDownload('error')
    }
  }

  return (
    <>
      <button type="button" className={className} disabled={busy} aria-busy={busy} onClick={exportReport}>
        <Download size={19} aria-hidden="true" />
        {busy ? t('sellerStudio.loading') : t('sellerStudio.revenue.download')}
      </button>
      {download === 'error' && <p role="alert">{t('ownerTest_profileExportError')}</p>}
    </>
  )
}
