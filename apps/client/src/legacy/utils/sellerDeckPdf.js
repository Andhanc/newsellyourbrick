// Image pages preserve browser fonts (including Cyrillic) without sending photos to another service.
export function assembleDeckPdf(pages) {
  if (!pages.length) throw new Error('Empty deck')
  const parts = []
  const offsets = [0]
  const encoder = new TextEncoder()
  let size = 0
  function write(value) {
    const bytes = typeof value === 'string' ? encoder.encode(value) : value
    parts.push(bytes)
    size += bytes.byteLength
  }
  function object(id, body) {
    offsets[id] = size
    write(id + ' 0 obj\n')
    for (const part of body) write(part)
    write('\nendobj\n')
  }
  write('%PDF-1.4\n')
  object(1, ['<< /Type /Catalog /Pages 2 0 R >>'])
  object(2, [
    '<< /Type /Pages /Count ' +
      pages.length +
      ' /Kids [ ' +
      pages.map((_, i) => i * 3 + 3 + ' 0 R').join(' ') +
      ' ] >>',
  ])
  pages.forEach(({ width, height, jpeg }, i) => {
    const id = 3 + i * 3
    const [w, h] = width > height ? [960, 540] : [540, 720]
    object(id, [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Photo ` +
        (id + 1) +
        ' 0 R >> >> /Contents ' +
        (id + 2) +
        ' 0 R >>',
    ])
    object(id + 1, [
      '<< /Type /XObject /Subtype /Image /Width ' +
        width +
        ' /Height ' +
        height +
        ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ' +
        jpeg.byteLength +
        ' >>\nstream\n',
      jpeg,
      '\nendstream',
    ])
    const drawing = `q ${w} 0 0 ${h} 0 0 cm /Photo Do Q\n`
    object(id + 2, ['<< /Length ' + drawing.length + ' >>\nstream\n' + drawing + 'endstream'])
  })
  const start = size
  write('xref\n0 ' + offsets.length + '\n0000000000 65535 f \n')
  for (const n of offsets.slice(1)) write(String(n).padStart(10, '0') + ' 00000 n \n')
  write('trailer\n<< /Size ' + offsets.length + ' /Root 1 0 R >>\nstartxref\n' + start + '\n%%EOF\n')
  return new Blob(parts, { type: 'application/pdf' })
}
function lines(ctx, text, width) {
  const rows = []
  for (const paragraph of text.split('\n')) {
    let row = ''
    for (const word of paragraph.split(/\s+/)) {
      const next = row ? row + ' ' + word : word
      if (ctx.measureText(next).width > width && row) {
        rows.push(row)
        row = ''
      }
      if (row) row += ' '
      for (const char of word) {
        if (ctx.measureText(row + char).width > width) {
          rows.push(row)
          row = ''
        }
        row += char
      }
    }
    rows.push(row)
  }
  return rows
}
export async function exportDeckPdf({ photos, title, subtitle, description, style }) {
  const canvas = document.createElement('canvas')
  const width = (canvas.width = 1080)
  const height = (canvas.height = 1440)
  const ctx = canvas.getContext('2d')
  const pages = []
  const dark = style !== 'light'
  const paper = dark ? '#12252c' : '#f6fbfb'
  const ink = dark ? '#fff' : '#10262d'
  async function capture() {
    ctx.fillStyle = ink
    ctx.font = 'bold 27px Arial'
    ctx.fillText('SellYourBrick     /     ' + String(pages.length + 1).padStart(2, '0'), 66, 84)
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.91))
    if (!blob) throw new Error('JPEG encoding failed')
    pages.push({ width, height, jpeg: new Uint8Array(await blob.arrayBuffer()) })
  }
  for (const src of photos.length ? photos : [null]) {
    ctx.fillStyle = paper
    ctx.fillRect(0, 0, width, height)
    ctx.font = style === 'magazine' ? '88px Georgia' : 'bold 74px Arial'
    const heading = lines(ctx, title, 944)
    const textStart = height - 190 - 90 * (heading.length - 1)
    if (src) {
      const image = new Image()
      image.crossOrigin = 'anonymous'
      image.src = src
      await image.decode()
      ctx.save()
      const h = Math.max(100, textStart - 240)
      const scale = Math.max(952 / image.width, h / image.height)
      ctx.beginPath()
      ctx.rect(64, 134, 952, h)
      ctx.clip()
      ctx.drawImage(
        image,
        (width - image.width * scale) / 2,
        134 + (h - image.height * scale) / 2,
        image.width * scale,
        image.height * scale,
      )
      ctx.restore()
    }
    ctx.fillStyle = ink
    heading.forEach((s, i) => ctx.fillText(s, 64, textStart + i * 90, 952))
    ctx.font = '38px Arial'
    ctx.fillText(subtitle, 64, height - 82, 952)
    await capture()
  }
  if (description.trim()) {
    ctx.font = '41px Arial'
    const rows = lines(ctx, description, 930)
    while (rows.length) {
      ctx.fillStyle = paper
      ctx.fillRect(0, 0, width, height)
      ctx.fillStyle = ink
      ctx.font = '41px Arial'
      rows.splice(0, 19).forEach((line, i) => ctx.fillText(line, 70, 200 + 61 * i))
      await capture()
    }
  }
  return assembleDeckPdf(pages)
}
