export const PRESENTATION_MAX_BYTES = 10 * 1024 * 1024

export function isPropertyPresentation(doc) {
  return doc?.kind === 'presentation'
}

// The first file in each required group uses its dedicated multipart field.
// Extra pages keep their group in the same kind metadata as the draft stores.
export function isRequiredDocumentPage(doc) {
  return doc?.kind === 'ownership' || doc?.kind === 'noDebts'
}

export function listingAttachments(documents = [], debt = false) {
  return debt ? documents.filter((doc) => doc.kind !== 'noDebts') : documents
}

// Multer accepts up to 50 MiB in the JSON field containing base64 attachments.
export function attachmentsFit(documents) {
  const bytes = documents.reduce((size, doc) => {
    const urlSize = doc.url?.length || doc.dataUrl?.length || 4 * Math.ceil((doc.file?.size || 0) / 3)
    return size + urlSize + 256 + 4 * (doc.name?.length || 0)
  }, 2)
  return bytes <= 50 * 1024 * 1024
}

export function validatePresentation(file) {
  if (file.type !== 'application/pdf' && !(file.type === '' && /\.pdf$/i.test(file.name))) {
    return 'propertyPresentationPdfOnly'
  }
  if (file.size > PRESENTATION_MAX_BYTES) return 'propertyPresentationTooLarge'
  return null
}

export function readDocumentDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result)
    reader.onerror = () => reject(reader.error || new Error('File read failed'))
    reader.readAsDataURL(file)
  })
}

// IndexedDB restores files without a data URL. Recreate it before publishing.
export async function serializePropertyDocuments(documents = []) {
  return Promise.all(documents.map(async (doc) => ({
    name: doc.name,
    url: doc.url || doc.dataUrl || (doc.file ? await readDocumentDataUrl(doc.file) : ''),
    type: doc.type,
    ...(isPropertyPresentation(doc) || isRequiredDocumentPage(doc) ? { kind: doc.kind } : {}),
  })))
}
