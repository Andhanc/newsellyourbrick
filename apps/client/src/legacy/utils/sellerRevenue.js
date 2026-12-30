import { localDate } from './sellerStudio.js'

const channels = ['auction', 'buy_now', 'shares', 'debt', 'test_drive']
const priority = { winner: 3, reservation: 2, sale: 1, share: 1, booking: 1 }

export function sellerRevenue(inbound, property) {
  const unique = new Map()
  for (const event of inbound) {
    if (property && event.propertyKey !== property.key) continue
    const { kind, channel, stage, status } = event
    if (!Object.hasOwn(priority, kind) || !channels.includes(channel)) continue
    const booking = kind === 'booking'
    if (booking ? !event.stay || stage === 'lost' : stage !== 'won' || status !== 'completed') continue
    const payment = booking ? event.stay : event
    const cents = Math.round(Number(payment.amount) * 100)
    const currency = String(payment.currency).toUpperCase()
    if (!Number.isSafeInteger(cents) || cents <= 0 || !/^[A-Z]{3}$/.test(currency)) continue

    // A winning bid and its purchase request can both close the same sale.
    // Shares and stays are independent even for the same buyer and property.
    const key = (booking || kind === 'share' ? event.key : event.caseKey) || kind + ':' + event.id
    if (unique.get(key)?.rank >= priority[kind]) continue
    unique.set(key, {
      rank: priority[kind], title: event.title, channel, currency, cents,
      date: payment.paidAt || event.updatedAt || event.createdAt,
    })
  }
  const transactions = [...unique.values()].sort((a, b) => Date.parse(b.date) - Date.parse(a.date))
  const currencies = [...new Set(transactions.map(row => row.currency))]
  if (!currencies.length) currencies.push(property?.currency || 'EUR')
  return currencies.map(currency => {
    const rows = transactions.filter(row => row.currency === currency)
    const sum = list => list.reduce((total, row) => total + row.cents, 0)
    const total = sum(rows)
    const groups = channels.map(channel => {
      const items = rows.filter(row => row.channel === channel)
      const cents = sum(items)
      return { channel, items, amount: cents / 100, fraction: total ? cents / total : 0 }
    })
    return { currency, total: total / 100, groups, rows }
  })
}

export async function revenueWorkbook(report, scope, t, lang) {
  const ExcelJS = (await import('exceljs')).default
  const workbook = new ExcelJS.Workbook()
  const label = key => t('sellerStudio.revenue.' + key)
  const channel = id => t('ownerCrm.channel.' + id)
  function band(row, color) {
    row.height = 24
    row.font = { color: { argb: 'FFFFFFFF' }, bold: true }
    row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: color } }
    row.alignment = { vertical: 'middle' }
  }
  function sheet(title, headings, widths) {
    const page = workbook.addWorksheet(title, { views: [{ state: 'frozen', ySplit: 2 }] })
    page.columns = widths.map(width => ({ width }))
    page.mergeCells('A1:E1')
    page.getCell('A1').value = [label('total'), scope, label('period')].join(' · ')
    band(page.getRow(1), 'FF005460')
    band(page.addRow(headings), 'FF008792')
    page.getColumn(4).numFmt = '#,##0.00'
    return page
  }
  const type = t('ownerExcel_colSaleType')
  const amount = t('ownerExcel_colAmount')
  const currency = t('ownerExcel_colCurrency')
  const summary = sheet(label('summary'), [type, label('transactions'), '%', amount, currency], [30, 22, 14, 24, 16])
  summary.getColumn(3).numFmt = '0.00%'
  for (const group of report.groups) {
    summary.addRow([channel(group.channel), group.items.length, group.fraction, group.amount, report.currency])
  }
  band(summary.addRow([label('total'), report.rows.length, report.total ? 1 : 0, report.total, report.currency]), 'FF005460')
  summary.mergeCells('A10:E10')
  summary.getCell('A10').value = label('note')
  summary.getCell('A10').alignment = { wrapText: true }
  summary.getRow(10).height = 42
  const details = sheet(label('transactions'), [label('date'), t('ownerExcel_colObject'), type, amount, currency], [20, 42, 30, 24, 16])
  for (const row of report.rows) {
    const date = Number.isFinite(Date.parse(row.date)) ? localDate(row.date).toLocaleDateString(lang) : ''
    details.addRow([date, row.title, channel(row.channel), row.cents / 100, report.currency])
  }
  details.autoFilter = 'A2:E2'
  return workbook.xlsx.writeBuffer()
}
