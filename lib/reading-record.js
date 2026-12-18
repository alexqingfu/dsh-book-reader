// 解析 dsh-book-reading-record v1 读书记录包：别人读完并带笔记、答疑的书，可以当一本书导进读书台。

export const EXPECTED_FORMAT = 'dsh-book-reading-record'
export const SUPPORTED_VERSION = 1

export class RecordFormatError extends Error {
  constructor(message, code = 'record-format-error', status = 400) {
    super(message)
    this.name = 'RecordFormatError'
    this.code = code
    this.status = status
  }
}

/**
 * 严格校验并标准化 dsh-book-reading-record v1 记录包。
 * 不符合协议格式或缺少核心字段时直接抛错，不做静默兜底。
 */
export function parseReadingRecordBundle(input) {
  let raw = input
  if (typeof input === 'string') {
    try {
      raw = JSON.parse(input)
    } catch {
      throw new RecordFormatError('文件内容不是合法的 JSON。', 'invalid-json', 400)
    }
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new RecordFormatError('记录包根节点必须是 JSON 对象。', 'invalid-root', 400)
  }
  if (raw.format !== EXPECTED_FORMAT) {
    throw new RecordFormatError(
      `无法识别该记录包格式（收到 "${String(raw.format || '')}"，期望 "${EXPECTED_FORMAT}"）。`,
      'invalid-format',
      400,
    )
  }
  if (raw.version !== SUPPORTED_VERSION) {
    throw new RecordFormatError(
      `不支持的记录包协议版本（收到 v${String(raw.version ?? '')}，当前支持 v${SUPPORTED_VERSION}）。`,
      'unsupported-version',
      400,
    )
  }
  const book = raw.book
  if (!book || typeof book !== 'object' || !String(book.id || '').trim() || !String(book.title || '').trim()) {
    throw new RecordFormatError('记录包缺少有效的图书元数据（book.id 与 book.title 必填）。', 'invalid-book', 400)
  }
  if (!Array.isArray(raw.chapters) || !Array.isArray(raw.notes) || !Array.isArray(raw.questions)) {
    throw new RecordFormatError('记录包缺少 chapters、notes 或 questions 数组字段。', 'invalid-collections', 400)
  }
  if (raw.chapters.length === 0) {
    throw new RecordFormatError('记录包里没有章节，不能作为图书导入。', 'empty-chapters', 400)
  }

  const chapters = raw.chapters.map((ch, idx) => {
    if (!ch || typeof ch !== 'object' || !String(ch.id || '').trim()) {
      throw new RecordFormatError(`第 ${idx + 1} 个章节缺少有效的 id。`, 'invalid-chapter', 400)
    }
    const text = typeof ch.text === 'string' ? ch.text : ''
    return {
      id: String(ch.id),
      title: String(ch.title || `第 ${idx + 1} 章`),
      charCount: Number.isFinite(Number(ch.charCount))
        ? Number(ch.charCount)
        : Array.from(text.replace(/\s/g, '')).length,
      text,
    }
  })

  const notes = raw.notes.map((n, idx) => {
    if (!n || typeof n !== 'object') {
      throw new RecordFormatError(`第 ${idx + 1} 条笔记结构无效。`, 'invalid-note', 400)
    }
    return {
      id: String(n.id || `note_${idx + 1}`),
      chapterId: n.chapterId ? String(n.chapterId) : null,
      chapterTitle: String(n.chapterTitle || ''),
      quote: String(n.quote || ''),
      start: Number.isFinite(Number(n.start)) && n.start !== null ? Number(n.start) : null,
      end: Number.isFinite(Number(n.end)) && n.end !== null ? Number(n.end) : null,
      content: String(n.content || ''),
      createdAt: String(n.createdAt || ''),
    }
  })

  const questions = raw.questions.map((q, idx) => {
    if (!q || typeof q !== 'object' || !String(q.question || '').trim()) {
      throw new RecordFormatError(`第 ${idx + 1} 条答疑缺少问题文本。`, 'invalid-question', 400)
    }
    return {
      id: String(q.id || `qa_${idx + 1}`),
      chapterId: q.chapterId ? String(q.chapterId) : null,
      chapterTitle: String(q.chapterTitle || ''),
      quote: String(q.quote || ''),
      start: Number.isFinite(Number(q.start)) && q.start !== null ? Number(q.start) : null,
      end: Number.isFinite(Number(q.end)) && q.end !== null ? Number(q.end) : null,
      question: String(q.question),
      answer: String(q.answer || ''),
      createdAt: String(q.createdAt || ''),
      model: String(q.model || ''),
    }
  })

  return {
    format: EXPECTED_FORMAT,
    version: SUPPORTED_VERSION,
    exportedAt: String(raw.exportedAt || ''),
    source: {
      plugin: String(raw.source?.plugin || 'unknown'),
      version: String(raw.source?.version || ''),
    },
    book: {
      id: String(book.id),
      title: String(book.title),
      author: String(book.author || ''),
      sourceFormat: String(book.sourceFormat || ''),
      sourceName: String(book.sourceName || ''),
      chapterCount: Number.isFinite(Number(book.chapterCount)) ? Number(book.chapterCount) : chapters.length,
      charCount: Number.isFinite(Number(book.charCount))
        ? Number(book.charCount)
        : chapters.reduce((sum, ch) => sum + ch.charCount, 0),
      addedAt: String(book.addedAt || ''),
      finishedAt: String(book.finishedAt || ''),
    },
    chapters,
    notes,
    questions,
  }
}
