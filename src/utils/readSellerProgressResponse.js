const streamError = (code) => Object.assign(new Error(code), { code })

export async function readSellerProgressResponse(response, { onProgress, isAnswer, unavailableCode }) {
  if (!response.body) throw streamError(unavailableCode)
  const decoded = typeof TextDecoderStream === 'function' ? response.body.pipeThrough(new TextDecoderStream()) : null
  const reader = (decoded || response.body).getReader()
  const decoder = decoded ? null : new TextDecoder()
  let buffer = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      buffer += decoder ? decoder.decode(value, { stream: !done }) : value || ''
      if (done) buffer += '\n'
      const lines = buffer.split('\n')
      buffer = lines.pop()
      for (const line of lines) {
        if (!line.trim()) continue
        const event = JSON.parse(line)
        if (event.type === 'progress') onProgress?.(event.progress)
        if (event.type === 'error') throw streamError(event.code)
        if (event.type === 'answer' && isAnswer(event.answer)) return event.answer
      }
      if (done) throw streamError(unavailableCode)
    }
  } finally {
    void reader.cancel().catch(() => {})
    reader.releaseLock()
  }
}
