import { assembleDeckPdf } from './sellerDeckPdf'

export const templates = {
  pulse: { name: 'Pulse', paper: '#fff', ink: '#121329', accent: '#4b5df5', light: '#efeff8', spot: '#ce91ff' },
  atlas: { name: 'Atlas', paper: '#fff', ink: '#192ba8', accent: '#1f30bd', light: '#edf2ff', spot: '#9abaff' },
  frame: { name: 'Frame', paper: '#f7f4e9', ink: '#141513', accent: '#016aa6', light: '#e9e5d7', spot: '#d8ff46' },
  lime: { name: 'Lime', paper: '#172723', ink: '#f6f7ed', accent: '#ddff62', light: '#34433f', spot: '#e1ff76' },
}
const W = 1600,
  H = 900
const makeCanvas = (width, height) => Object.assign(document.createElement('canvas'), { width, height })
const blobOf = (canvas, quality) =>
  new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('JPEG encoding failed'))),
      'image/jpeg',
      quality,
    )
  })

function loadPhoto(src, signal) {
  return new Promise((resolve, reject) => {
    signal.throwIfAborted()
    const img = new Image()
    const stop = () => {
      clearTimeout(timer)
      img.onload = img.onerror = null
      signal.removeEventListener('abort', abort)
    }
    const fail = () => {
      stop()
      img.src = ''
      reject(new Error('Photo unavailable'))
    }
    const abort = () => {
      stop()
      img.src = ''
      reject(signal.reason)
    }
    const timer = setTimeout(fail, 10000)
    signal.addEventListener('abort', abort, { once: true })
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      stop()
      resolve(img)
    }
    img.onerror = fail
    img.src = src
  })
}

// Keep compressed copies, not twenty full-size decoded images, during the editing step.
export async function preparePhotos(urls, signal) {
  const files = new Map()
  const photos = []
  const cell = 220
  const cols = Math.min(4, urls.length)
  const sheet = makeCanvas(cell * cols, cell * Math.ceil(urls.length / cols))
  const ctx = sheet.getContext('2d')
  for (let i = 0; i < urls.length; i += 3) {
    const group = await Promise.allSettled(
      urls.slice(i, i + 3).map(async (url, j) => {
        const img = await loadPhoto(url, signal)
        const scale = Math.min(1, 1800 / Math.max(img.width, img.height))
        const canvas = makeCanvas(Math.round(img.width * scale), Math.round(img.height * scale))
        canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height)
        const file = await blobOf(canvas, 0.92)
        return { id: i + j, file, canvas }
      }),
    )
    signal.throwIfAborted()
    for (const { value } of group) {
      if (!value) continue
      const { id, file, canvas } = value
      const scale = (cell - 6) / Math.max(canvas.width, canvas.height)
      const w = canvas.width * scale,
        h = canvas.height * scale
      ctx.drawImage(
        canvas,
        cell * (photos.length % cols) + (cell - w) / 2,
        cell * Math.floor(photos.length / cols) + (cell - h) / 2,
        w,
        h,
      )
      canvas.width = 0
      files.set(id, file)
      photos.push(id)
    }
  }
  const data = photos.length ? sheet.toDataURL('image/jpeg', 0.72) : undefined
  sheet.width = 0
  return { files, photoIds: photos, sheet: data }
}

const glyphs = {
  pin: 'M12 22 Q4 14 4 9 A8 8 0 1 1 20 9 Q20 14 12 22 M15 9 A3 3 0 1 1 9 9 A3 3 0 1 1 15 9',
  home: 'M2 11 L12 2 L22 11 M5 9 V21 H10 V14 H14 V21 H19 V9',
  plan: 'M2 2 H22 V22 H2 Z M2 13 H10 M10 2 V17 M16 12 H22',
  price: 'M2 2 H12 L22 12 L12 22 L2 12 Z M9 7 A2 2 0 1 1 5 7 A2 2 0 1 1 9 7',
  trees: 'M12 2 L5 11 H8 L3 18 H21 L16 11 H19 Z M12 18 V22',
  sofa: 'M5 10 V5 H19 V10 M2 11 H6 V14 H18 V11 H22 V19 H2 Z M5 19 V21 M19 19 V21',
  key: 'M13 11 A6 6 0 1 1 15 13 L12 16 H9 V19 H6 V22 H2 V18 Z',
  layers: 'M2 7 L12 2 L22 7 L12 12 Z M2 12 L12 17 L22 12 M2 17 L12 22 L22 17',
  car: 'M2 11 H22 V18 H2 Z M4 11 L7 5 H17 L20 11 M5 15 H7 M17 15 H19 M5 18 V21 M19 18 V21',
  sun: 'M17 12 A5 5 0 1 1 7 12 A5 5 0 1 1 17 12 M12 1 V4 M12 20 V23 M1 12 H4 M20 12 H23 M4 4 L6 6 M18 6 L20 4 M4 20 L6 18 M18 18 L20 20',
}

function artwork(ctx, template) {
  const t = templates[template]
  const frame = template === 'frame',
    lime = template === 'lime',
    pulse = template === 'pulse',
    atlas = template === 'atlas'
  const box = (x, y, w, h, fill, r = 0) => {
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, r)
    ctx.fillStyle = fill
    ctx.fill()
  }
  const image = (img, x, y, w, h, r = 0) => {
    ctx.save()
    ctx.beginPath()
    ctx.roundRect(x, y, w, h, r)
    ctx.clip()
    const scale = Math.max(w / img.width, h / img.height)
    ctx.drawImage(
      img,
      x + (w - img.width * scale) / 2,
      y + (h - img.height * scale) / 2,
      img.width * scale,
      img.height * scale,
    )
    ctx.restore()
  }
  function text(value, x, y, w, h, size, color = t.ink, weight = 600, display = false) {
    if (!value) return
    const condensed = display && frame
    const copy = condensed ? value.toUpperCase() : value
    const squeeze = condensed ? 0.74 : 1
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(squeeze, 1)
    ctx.textBaseline = 'middle'
    ctx.fillStyle = color
    const width = w / squeeze
    for (let fontSize = size; fontSize >= 10; fontSize -= 2) {
      ctx.font = (condensed ? 900 : weight) + ' ' + fontSize + 'px Inter, Arial, sans-serif'
      const rows = []
      for (const word of copy.trim().split(/\s+/)) {
        const last = rows.length - 1
        const line = rows[last] + ' ' + word
        if (last < 0 || ctx.measureText(line).width > width) rows.push(word)
        else rows[last] = line
      }
      const step = fontSize * (display ? 1.07 : 1.22)
      if (fontSize > 11 && (rows.length * step > h || rows.some((s) => ctx.measureText(s).width > width))) continue
      rows.forEach((s, i) => ctx.fillText(s, 0, (h - (rows.length - 1) * step) / 2 + i * step, width))
      break
    }
    ctx.restore()
  }
  function symbol(type, x, y, color) {
    ctx.save()
    ctx.translate(x, y)
    ctx.scale(1.7, 1.7)
    ctx.strokeStyle = color
    ctx.lineWidth = 1.7
    ctx.lineCap = ctx.lineJoin = 'round'
    ctx.stroke(new Path2D(glyphs[type] || glyphs.home))
    ctx.restore()
  }
  function wash(img) {
    if (img) image(img, 0, 0, W, H)
    const shade = ctx.createLinearGradient(0, 0, W, 300)
    shade.addColorStop(0, lime ? '#08140ff7' : '#081726f5')
    shade.addColorStop(0.58, '#071420aa')
    shade.addColorStop(1, '#0b181936')
    box(0, 0, W, H, shade)
  }
  function loop(x, y, scale, color) {
    ctx.save()
    ctx.translate(x, y)
    ctx.rotate(-0.63)
    ctx.scale(scale, scale)
    ctx.strokeStyle = color
    ctx.lineWidth = 28
    ctx.beginPath()
    ctx.moveTo(-50, 0)
    for (let i = 0; i < 3; i++) ctx.bezierCurveTo(i * 98 + 220, -220, i * 98 - 140, 175, i * 98 + 48, 0)
    ctx.stroke()
    ctx.restore()
  }
  const brand = (color) => text('SellYourBrick', 74, 52, 312, 51, 34, color, 800)
  const num = (i) => String(i).padStart(2, '0')
  function cover(deck, img) {
    box(0, 0, W, H, t.paper)
    if (lime || frame) {
      wash(img)
      brand('#fff')
      box(75, 212, 105, 10, t.spot)
      text(deck.heading, 70, 246, 1120, 300, 121, lime ? t.accent : '#fff', 800, true)
      text(deck.subtitle, 77, 562, 925, 112, 40, '#fff', 500)
      if (deck.price) {
        box(75, 728, 550, 110, t.spot, lime ? 25 : 0)
        text(deck.price, 109, 731, 482, 103, 54, '#11191b', 800)
      }
      return
    }
    if (pulse) {
      box(0, 0, W, H, t.accent)
      box(30, 30, 1540, 840, t.paper, 49)
      box(824, 51, 722, 798, t.light, 38)
      if (img) image(img, 824, 51, 722, 798, 38)
      loop(1370, 209, 0.94, '#e1ff79')
      loop(768, 749, 0.81, t.spot)
    } else {
      box(0, 0, W, 17, t.accent)
      box(75, 142, 1450, 2, '#cad4fb')
      box(885, 187, 642, 638, t.light, 22)
      if (img) image(img, 885, 187, 642, 638, 22)
      for (let i = 0; i < 6; i++) box(857 + i * 13, 198, 3, 601, '#ffffffaa')
    }
    brand(t.accent)
    if (!img) {
      symbol('home', 1156, 310, t.accent)
      if (deck.price) text(deck.price, 930, 350, 490, 300, 90, t.accent, 800, true)
      else loop(1150, 600, 1.25, t.spot)
    }
    text(deck.heading, 79, 177, 708, 314, 99, t.ink, 800, true)
    text(deck.subtitle, 81, 504, 664, 152, 38, '#303448', 500)
    if (deck.price && img) {
      box(80, 706, 573, 112, t.accent, atlas ? 22 : 56)
      text(deck.price, 116, 710, 501, 104, 57, '#fff', 800)
    }
  }
  function cards(items, x, y, w, h, columns) {
    if (!items.length) return
    const cols = Math.min(columns, items.length)
    const rows = Math.ceil(items.length / cols)
    const cw = (w - (cols - 1) * 20) / cols,
      ch = (h - (rows - 1) * 20) / rows
    items.forEach(({ label, value }, i) => {
      const left = x + (cw + 20) * (i % cols),
        top = y + (ch + 20) * Math.floor(i / cols)
      const fill = atlas
        ? t.accent
        : lime
          ? i === 0
            ? t.accent
            : '#ffffffed'
          : pulse && i === 0
            ? t.accent
            : t.light
      const ink = atlas || (pulse && !i) ? '#fff' : '#151829'
      if (frame) box(left, top, cw, 4, t.ink)
      else box(left, top, cw, ch, fill, 28)
      if (atlas) {
        box(left + cw - 85, top + ch - 54, 86, 55, t.paper, [24, 0, 0, 0])
        text(num(i + 1), left + cw - 63, top + ch - 49, 54, 46, 26, t.accent)
      }
      const inset = frame ? 1 : 25
      text(value, left + inset, top + 12, cw - 2 * inset, ch * 0.52, Math.min(78, ch * 0.39), ink, 800)
      text(label, left + inset, top + ch * 0.57, cw - 2 * inset - (atlas ? 64 : 0), ch * 0.36, 30, ink, 500)
    })
  }
  function content(s, img, i, total) {
    box(0, 0, W, H, t.paper)
    if (s.icon === 'price' && s.items.length && img) {
      const full = lime || frame
      if (full) wash(img)
      else image(img, 902, 48, 650, 804, 38)
      const ink = full ? '#fff' : t.ink
      symbol('price', 74, 63, full ? t.spot : t.accent)
      text('SellYourBrick', 135, 49, 500, 66, 33, ink, 800)
      text(num(i) + ' / ' + num(total), 725, 49, 120, 66, 27, ink)
      text(s.heading, 73, 165, 760, 175, 82, full ? t.spot : ink, 800, true)
      text(s.body, 74, 346, 770, 169, 35, ink, 450)
      if (frame) box(0, 552, W, 348, t.paper)
      cards(s.items, 74, 585, full ? 1452 : 768, 248, full ? 4 : 2)
      if (pulse) loop(1370, 200, 0.78, '#e1ff79')
      return
    }
    const full = lime || (frame && img && s.layout === 'panorama')
    const split = !full && img && s.layout !== 'tiles'
    const ink = full ? '#fff' : t.ink
    const accent = full ? t.spot : t.accent
    if (full) wash(img)
    if (split) image(img, 932, 42, 626, 816, frame ? 0 : 38)
    const width = split ? 782 : 1452
    symbol(s.icon, 74, 60, accent)
    text(
      s.title.toLowerCase() === s.heading.toLowerCase() ? 'SellYourBrick' : s.title,
      135,
      49,
      width - 252,
      63,
      31,
      accent,
      700,
    )
    text(num(i) + ' / ' + num(total), 74 + width - 111, 51, 111, 59, 27, ink, 600)
    box(74, 135, width, 2, full ? '#ffffff65' : '#17214728')
    if (split) {
      text(s.heading, 72, 158, width, 176, 77, ink, 800, true)
      text(s.body, 74, 348, width, 193, 35, '#272b38', 450)
      cards(s.items, 74, 576, width, 270, 2)
      if (pulse) loop(1385, 176, 0.69, '#e1ff79')
    } else {
      const hasPhoto = img && !full
      if (hasPhoto) image(img, 1080, 171, 445, 355, frame ? 0 : 28)
      const span = hasPhoto ? 947 : full ? 1100 : 1400
      text(s.heading, 70, 160, span, 182, 89, lime ? t.accent : ink, 800, true)
      text(s.body, 74, 349, span, 193, 39, full ? '#fff' : '#292e39', 450)
      if (frame && full) box(0, 558, 1600, 342, t.paper)
      cards(s.items, 74, 593, width, 246, 4)
    }
    if (!s.items.length && !split) {
      box(74, 582, 160, 10, accent)
      if (img) image(img, 74, 628, width, 218, frame ? 0 : 30)
    }
  }
  function gallery(images, page, total) {
    box(0, 0, W, H, t.paper)
    brand(t.ink)
    text(num(page) + ' / ' + num(total), 1410, 49, 121, 59, 28, t.ink)
    const large = images.length === 1 ? 1452 : images.length === 2 ? 715 : 847
    images.forEach(({ img, scene }, i) => {
      const split = i > 0 && images.length === 3
      const x = i ? large + 97 : 74
      const y = split && i === 2 ? 500 : 139
      const w = i ? 1526 - x : large,
        h = split ? 344 : 705
      image(img, x, y, w, h, frame ? 0 : 26)
      if (scene && scene !== '—') {
        box(x + 15, y + h - 88, w - 30, 73, '#10151ad9', frame ? 0 : 17)
        text(scene, x + 33, y + h - 84, w - 66, 65, 26, '#fff')
      }
    })
  }
  return { cover, content, gallery }
}

export function paintSample(canvas, template, title, photo, section, page, total) {
  const ctx = canvas.getContext('2d')
  ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0)
  const art = artwork(ctx, template)
  if (!section) return art.cover({ heading: title }, photo)
  // Use only the selected outline and photos until the final copy has been generated.
  art.content(
    { ...section, heading: title, body: section.hint, items: [], layout: photo ? 'split' : 'tiles' },
    photo,
    page,
    total,
  )
}

export async function renderDeck({ deck, template, files, shots, signal, progress }) {
  const canvas = makeCanvas(W, H)
  const art = artwork(canvas.getContext('2d'), template)
  const cover = shots.find((s) => s.cover) || shots[0]
  const used = new Set([cover?.id])
  const jobs = [{ ids: cover ? [cover.id] : [], draw: ([img]) => art.cover(deck, img) }]
  for (const slide of deck.slides) {
    const id = slide.photo === -1 && slide.icon === 'price' ? cover?.id : slide.photo
    const show =
      files.has(id) &&
      shots.some((s) => s.id === id) &&
      (!used.has(id) || slide.layout !== 'tiles' || slide.icon === 'price')
    if (show) used.add(id)
    jobs.push({ ids: show ? [id] : [], draw: ([img], i) => art.content(slide, img, i, jobs.length) })
  }
  const rest = shots.filter((s) => !used.has(s.id))
  while (rest.length) {
    const group = rest.splice(0, rest.length === 4 ? 2 : 3)
    jobs.push({
      ids: group.map((s) => s.id),
      draw: (images, i) =>
        art.gallery(
          group.map((s, j) => ({ ...s, img: images[j] })),
          i,
          jobs.length,
        ),
    })
  }
  const pages = []
  for (const [i, job] of jobs.entries()) {
    signal.throwIfAborted()
    const urls = job.ids.map((id) => URL.createObjectURL(files.get(id)))
    try {
      const images = await Promise.all(urls.map((url) => loadPhoto(url, signal)))
      job.draw(images, i + 1)
      const blob = await blobOf(canvas, 0.92)
      pages.push({ width: W, height: H, jpeg: new Uint8Array(await blob.arrayBuffer()), blob })
      signal.throwIfAborted()
      progress((i + 1) / jobs.length)
    } finally {
      urls.forEach((url) => URL.revokeObjectURL(url))
    }
  }
  canvas.width = 0
  return { pdf: assembleDeckPdf(pages), pages: pages.map((p) => p.blob) }
}
