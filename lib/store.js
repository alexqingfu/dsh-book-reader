import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { PARSE_VERSION, parseBook } from './parsers.js'
import { parseReadingRecordBundle } from './reading-record.js'

export const RECORD_FORMAT = 'dsh-book-reading-record'
export const RECORD_VERSION = 1
export const PLUGIN_ID = '@local/dsh-book-reader'
export const PLUGIN_VERSION = '0.1.0'

export class BookStoreError extends Error {
  constructor(message, code = 'book-store-error', status = 400) {
    super(message)
    this.name = 'BookStoreError'
    this.code = code
    this.status = status
  }
}

export function defaultDataDir(env = process.env) {
  const home = env.DSH_HOME || join(homedir(), '.dsh')
  return join(home, 'dsh-book-reader')
}

export function defaultExportDir(env = process.env) {
  return join(defaultDataDir(env), 'exports')
}

export function resolveConfiguredDir(value, fallback) {
  const raw = String(value || '').trim()
  if (!raw) return fallback
  return raw.replace(/^~(?=$|[\\/])/, homedir())
}

function assertBookId(id) {
  if (!/^b_[a-z0-9]+$/.test(String(id || ''))) {
    throw new BookStoreError('无效的图书编号。', 'invalid-book-id', 400)
  }
}

function assertChapterId(id) {
  if (!/^c\d+$/.test(String(id || ''))) {
    throw new BookStoreError('无效的章节编号。', 'invalid-chapter-id', 400)
  }
}

function bookDir(dataDir, id) {
  assertBookId(id)
  return join(dataDir, 'books', id)
}

async function readJson(file, what = '文件') {
  try {
    return JSON.parse(await readFile(file, 'utf8'))
  } catch (error) {
    if (error?.code === 'ENOENT') {
      throw new BookStoreError(`${what}不存在。`, 'not-found', 404)
    }
    throw error
  }
}

async function writeJson(file, value) {
  await mkdir(dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.${randomUUID()}.tmp`
  await writeFile(temp, JSON.stringify(value, null, 2), 'utf8')
  await rename(temp, file)
}

function publicBook(book) {
  return {
    id: book.id,
    title: book.title,
    author: book.author,
    sourceFormat: book.sourceFormat,
    sourceName: book.sourceName,
    sourceBytes: book.sourceBytes,
    addedAt: book.addedAt,
    parseVersion: Number(book.parseVersion) || 1,
    chapterCount: book.chapterCount,
    charCount: book.charCount,
    chapters: book.chapters,
    importedRecord: book.importedRecord || null,
  }
}

function progressPercent(book, record) {
  if (record.status === 'finished') return 100
  if (!book.chapterCount) return 0
  const index = Math.max(0, Math.min(book.chapterCount - 1, Number(record.progress?.chapterIndex) || 0))
  return Math.round(((index + 1) / book.chapterCount) * 100)
}

function shelfEntry(book, record) {
  return {
    id: book.id,
    title: book.title,
    author: book.author,
    sourceFormat: book.sourceFormat,
    sourceName: book.sourceName,
    sourceBytes: book.sourceBytes,
    addedAt: book.addedAt,
    chapterCount: book.chapterCount,
    charCount: book.charCount,
    status: record.status,
    finishedAt: record.finishedAt || null,
    lastReadAt: record.progress?.updatedAt || null,
    progressChapterId: record.progress?.chapterId || null,
    progressChapterIndex: Number(record.progress?.chapterIndex) || 0,
    progressPercent: progressPercent(book, record),
    parseVersion: Number(book.parseVersion) || 1,
    noteCount: record.notes?.length || 0,
    questionCount: record.questions?.length || 0,
    importedFromRecord: Boolean(book.importedRecord),
  }
}

async function readBookFiles(dataDir, id) {
  assertBookId(id)
  const folder = bookDir(dataDir, id)
  const book = await readJson(join(folder, 'book.json'), '这本书')
  const record = await readJson(join(folder, 'record.json'), '这本书的阅读记录')
  return { book, record, folder }
}

export async function listShelf(dataDir) {
  const root = join(dataDir, 'books')
  let entries = []
  try {
    entries = await readdir(root, { withFileTypes: true })
  } catch (error) {
    if (error?.code === 'ENOENT') return []
    throw error
  }
  const books = []
  for (const entry of entries) {
    if (!entry.isDirectory() || !/^b_[a-z0-9]+$/.test(entry.name)) continue
    const bookFile = join(root, entry.name, 'book.json')
    try {
      const book = JSON.parse(await readFile(bookFile, 'utf8'))
      const record = JSON.parse(await readFile(join(root, entry.name, 'record.json'), 'utf8'))
      books.push(shelfEntry(book, record))
    } catch (error) {
      if (error?.code === 'ENOENT') continue
      throw error
    }
  }
  books.sort((a, b) => String(b.lastReadAt || b.addedAt).localeCompare(String(a.lastReadAt || a.addedAt)))
  return books
}

const ASSET_MIME = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  avif: 'image/avif',
}
const ASSET_NAME_PATTERN = /^fig-\d{3,}\.(?:jpg|jpeg|png|gif|webp|svg|bmp|avif)$/

function chapterSummary(chapter) {
  return {
    id: chapter.id,
    title: chapter.title,
    charCount: Array.from(String(chapter.text || '').replace(/\s/g, '')).length,
  }
}

function contentChapter(chapter) {
  const item = { id: chapter.id, title: chapter.title, text: chapter.text }
  if (Array.isArray(chapter.blocks) && chapter.blocks.length) item.blocks = chapter.blocks
  return item
}

async function writeBookAssets(folder, assets) {
  const entries = Object.entries(assets || {}).filter(([name, bytes]) => ASSET_NAME_PATTERN.test(name) && bytes?.byteLength)
  if (!entries.length) return
  const assetDir = join(folder, 'assets')
  await mkdir(assetDir, { recursive: true })
  for (const [name, bytes] of entries) await writeFile(join(assetDir, name), bytes)
}

function compactMatchText(value) {
  return String(value ?? '').replace(/\s+/g, '')
}

/** 在文本里找摘录位置；先精确找，再忽略空白差异找，返回原文里的起止偏移。 */
function locateQuote(text, quote) {
  const source = String(text || '')
  const needle = String(quote || '').trim()
  if (!needle) return null
  const direct = source.indexOf(needle)
  if (direct >= 0) return { start: direct, end: direct + needle.length }
  const compactNeedle = compactMatchText(needle)
  if (!compactNeedle) return null
  let compactSource = ''
  const indexMap = []
  for (let index = 0; index < source.length; index += 1) {
    const ch = source[index]
    if (!/\s/.test(ch)) {
      compactSource += ch
      indexMap.push(index)
    }
  }
  const at = compactSource.indexOf(compactNeedle)
  if (at < 0) return null
  return { start: indexMap[at], end: indexMap[at + compactNeedle.length - 1] + 1 }
}

const GENERIC_OLD_TITLES = /^(?:未知|无标题|无|untitled|unknown|none|null|目录|封面|contents|cover)$/i

function locateLegacyChapter(oldBook, oldContent, oldChapterId, newContent) {
  if (!oldChapterId) return null
  const oldChapter = Array.isArray(oldBook.chapters) ? oldBook.chapters.find((item) => item.id === oldChapterId) : null
  if (!oldChapter) return null
  const oldTitle = String(oldChapter.title || '').trim()
  if (oldTitle && !GENERIC_OLD_TITLES.test(oldTitle)) {
    const exact = newContent.chapters.find((item) => item.title === oldTitle)
    if (exact) return exact
  }
  const oldText = oldContent?.chapters?.find((item) => item.id === oldChapterId)?.text || ''
  const fingerprint = compactMatchText(oldText).slice(0, 48)
  if (fingerprint.length >= 6) {
    const byContent = newContent.chapters.find((item) => compactMatchText(item.text).includes(fingerprint))
    if (byContent) return byContent
  }
  if (oldTitle.length >= 2 && !GENERIC_OLD_TITLES.test(oldTitle)) {
    const fuzzy = newContent.chapters.find((item) => item.title.includes(oldTitle) || (item.title.length >= 3 && oldTitle.includes(item.title)))
    if (fuzzy) return fuzzy
  }
  return null
}

function remapLegacyEntry(entry, oldBook, oldContent, newContent) {
  const next = { ...entry }
  const quote = String(entry.quote || '').trim()
  const fallback = locateLegacyChapter(oldBook, oldContent, entry.chapterId, newContent)
  if (quote) {
    // 先在旧章节内容对应的新章节里找摘录，避免短句在多章重复时被挂到最前面那一章。
    const candidates = fallback ? [fallback] : []
    for (const chapter of newContent.chapters) {
      if (!candidates.includes(chapter)) candidates.push(chapter)
    }
    for (const chapter of candidates) {
      const position = locateQuote(chapter.text, quote)
      if (position) {
        next.chapterId = chapter.id
        next.chapterTitle = chapter.title
        next.start = position.start
        next.end = position.end
        return next
      }
    }
  }
  if (fallback) {
    next.chapterId = fallback.id
    next.chapterTitle = fallback.title
  } else {
    next.chapterId = null
  }
  // 摘录已对不上新正文时，旧偏移不能再用，定位只按摘录文字重新找。
  if (quote) {
    next.start = null
    next.end = null
  }
  return next
}

function remapLegacyRecord(oldBook, oldContent, newBook, newContent, oldRecord) {
  const oldProgress = oldRecord.progress || {}
  const matched = locateLegacyChapter(oldBook, oldContent, oldProgress.chapterId, newContent)
  let chapterIndex = matched ? newContent.chapters.findIndex((chapter) => chapter.id === matched.id) : -1
  if (chapterIndex < 0) {
    const oldIndex = Array.isArray(oldBook.chapters) ? oldBook.chapters.findIndex((chapter) => chapter.id === oldProgress.chapterId) : -1
    if (oldIndex >= 0 && newContent.chapters.length) {
      const oldCount = Math.max(1, oldBook.chapters.length)
      chapterIndex = Math.round((oldIndex / Math.max(1, oldCount - 1)) * (newContent.chapters.length - 1))
    } else {
      chapterIndex = 0
    }
  }
  chapterIndex = Math.max(0, Math.min(newContent.chapters.length - 1, chapterIndex))
  const progressChapter = newContent.chapters[chapterIndex] || null
  return {
    ...oldRecord,
    progress: progressChapter
      ? { chapterId: progressChapter.id, chapterIndex, updatedAt: oldProgress.updatedAt || oldRecord.updatedAt || null }
      : oldProgress,
    notes: Array.isArray(oldRecord.notes)
      ? oldRecord.notes.map((entry) => remapLegacyEntry(entry, oldBook, oldContent, newContent))
      : [],
    questions: Array.isArray(oldRecord.questions)
      ? oldRecord.questions.map((entry) => remapLegacyEntry(entry, oldBook, oldContent, newContent))
      : [],
  }
}

export async function importBook(dataDir, filename, bytes) {
  const buffer = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  const sourceHash = createHash('sha256').update(buffer).digest('hex')
  const existing = await listShelf(dataDir)
  for (const item of existing) {
    const { book } = await readBookFiles(dataDir, item.id)
    if (book.sourceHash && book.sourceHash === sourceHash) {
      // 旧版解析的书重新导入同一文件时，直接按新版重排章节并保留笔记、答疑和进度。
      if ((Number(book.parseVersion) || 1) < PARSE_VERSION && !book.importedRecord && book.sourceFormat !== 'record') {
        const upgraded = await reparseBook(dataDir, book.id, filename, buffer)
        return { book: upgraded.book, record: upgraded.record, shelf: upgraded.shelf, upgraded: true }
      }
      throw new BookStoreError('这本书已经在书架里了，没有重复导入。', 'already-imported', 409)
    }
  }

  const parsed = await parseBook(buffer, filename)
  const now = new Date().toISOString()
  const id = `b_${randomUUID().replaceAll('-', '')}`
  const book = {
    schemaVersion: 1,
    id,
    title: parsed.title,
    author: parsed.author,
    sourceFormat: parsed.sourceFormat,
    sourceName: String(filename || 'book'),
    sourceBytes: buffer.byteLength,
    sourceHash,
    parseVersion: PARSE_VERSION,
    addedAt: now,
    chapterCount: parsed.chapters.length,
    charCount: parsed.charCount,
    chapters: parsed.chapters.map(chapterSummary),
  }
  const content = {
    schemaVersion: 1,
    parseVersion: PARSE_VERSION,
    chapters: parsed.chapters.map(contentChapter),
  }
  const record = {
    schemaVersion: 1,
    status: 'reading',
    finishedAt: null,
    progress: { chapterId: parsed.chapters[0].id, chapterIndex: 0, updatedAt: now },
    notes: [],
    questions: [],
    updatedAt: now,
  }
  const folder = bookDir(dataDir, id)
  await writeBookAssets(folder, parsed.assets)
  await writeJson(join(folder, 'book.json'), book)
  await writeJson(join(folder, 'content.json'), content)
  await writeJson(join(folder, 'record.json'), record)
  return { book: publicBook(book), record: sanitizeRecordForClient(record), shelf: shelfEntry(book, record) }
}

/**
 * 把书架里的旧版图书按原始文件重新解析：更新章节与插图，进度、笔记和答疑按原文重新定位。
 * 原书、旧正文和旧记录先备份到这本书目录下的 backups/。
 */
export async function reparseBook(dataDir, id, filename, bytes) {
  const buffer = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  const sourceHash = createHash('sha256').update(buffer).digest('hex')
  const { book: oldBook, record: oldRecord, folder } = await readBookFiles(dataDir, id)
  if (oldBook.importedRecord || oldBook.sourceFormat === 'record') {
    throw new BookStoreError('读书记录包不需要重新排版。', 'not-reparseable', 400)
  }
  if (!oldBook.sourceHash || oldBook.sourceHash !== sourceHash) {
    throw new BookStoreError('所选文件和书架上这本书的原始文件不一致，排版没有改动。', 'source-mismatch', 400)
  }
  const oldVersion = Number(oldBook.parseVersion) || 1
  if (oldVersion >= PARSE_VERSION) {
    throw new BookStoreError('这本书已经是新版排版了，不需要更新。', 'already-current', 409)
  }
  const oldContent = await readJson(join(folder, 'content.json'), '这本书的正文')
  const parsed = await parseBook(buffer, filename || oldBook.sourceName || 'book')
  const now = new Date().toISOString()
  const newBook = {
    ...oldBook,
    title: parsed.title || oldBook.title,
    author: parsed.author || oldBook.author || '',
    sourceBytes: buffer.byteLength,
    sourceHash,
    parseVersion: PARSE_VERSION,
    chapterCount: parsed.chapters.length,
    charCount: parsed.charCount,
    chapters: parsed.chapters.map(chapterSummary),
  }
  const newContent = {
    schemaVersion: 1,
    parseVersion: PARSE_VERSION,
    chapters: parsed.chapters.map(contentChapter),
  }
  const newRecord = remapLegacyRecord(oldBook, oldContent, newBook, newContent, oldRecord)
  const backupDir = join(folder, 'backups')
  await mkdir(backupDir, { recursive: true })
  const stamp = now.replace(/[:.]/g, '-')
  await writeFile(join(backupDir, `before-parse-v${oldVersion}-${stamp}.json`), JSON.stringify({
    createdAt: now,
    parseVersion: oldVersion,
    book: oldBook,
    record: oldRecord,
    content: oldContent,
  }, null, 2), 'utf8')
  try {
    await writeBookAssets(folder, parsed.assets)
    await writeJson(join(folder, 'content.json'), newContent)
    await writeJson(join(folder, 'record.json'), newRecord)
    await writeJson(join(folder, 'book.json'), newBook)
  } catch (error) {
    // 每个文件本身是临时文件改名；任一步失败时把旧书、旧正文和旧记录写回去，避免新旧混用。
    await writeJson(join(folder, 'content.json'), oldContent).catch(() => {})
    await writeJson(join(folder, 'record.json'), oldRecord).catch(() => {})
    await writeJson(join(folder, 'book.json'), oldBook).catch(() => {})
    throw error
  }
  return {
    book: publicBook(newBook),
    record: sanitizeRecordForClient(newRecord),
    shelf: shelfEntry(newBook, newRecord),
    upgraded: true,
    backupSaved: true,
  }
}

/** 读取书内插图（仅限解析时生成的资源文件名，杜绝任意路径访问）。 */
export async function getBookAsset(dataDir, bookId, assetName) {
  assertBookId(bookId)
  const name = String(assetName || '')
  if (!ASSET_NAME_PATTERN.test(name)) throw new BookStoreError('找不到这张图片。', 'asset-not-found', 404)
  const ext = name.split('.').pop().toLowerCase()
  const mime = ASSET_MIME[ext]
  if (!mime) throw new BookStoreError('找不到这张图片。', 'asset-not-found', 404)
  let bytes
  try {
    bytes = await readFile(join(bookDir(dataDir, bookId), 'assets', name))
  } catch (error) {
    if (error?.code === 'ENOENT') throw new BookStoreError('找不到这张图片。', 'asset-not-found', 404)
    throw error
  }
  return { bytes, mime, isSvg: ext === 'svg' }
}

/** 从本地路径读取文件并导入书库（供 Agent 工具调用）。 */
export async function importBookFromPath(dataDir, filePath) {
  const rawPath = String(filePath || '').trim()
  if (!rawPath) throw new BookStoreError('请提供要导入的图书文件路径。', 'missing-file-path', 400)
  const fullPath = resolve(rawPath.replace(/^~(?=$|[\\/])/, homedir()))
  let bytes
  try {
    bytes = await readFile(fullPath)
  } catch (error) {
    if (error?.code === 'ENOENT') {
      throw new BookStoreError(`找不到图书文件：${fullPath}`, 'file-not-found', 404)
    }
    throw error
  }
  const name = basename(fullPath)
  if (name.toLowerCase().endsWith('.json')) return importReadingRecord(dataDir, name, bytes)
  return importBook(dataDir, name, bytes)
}

/**
 * 把别人导出的 dsh-book-reading-record v1 记录包当成一本书导入书架：
 * 章节正文、对方的笔记和 AI 答疑都会带进来，之后可以在这基础上继续读、继续记。
 */
export async function importReadingRecord(dataDir, filename, input) {
  const text = typeof input === 'string' ? input : Buffer.from(input).toString('utf8')
  const buffer = Buffer.from(text, 'utf8')
  const sourceHash = createHash('sha256').update(buffer).digest('hex')
  const existing = await listShelf(dataDir)
  for (const item of existing) {
    const { book } = await readBookFiles(dataDir, item.id)
    if (book.sourceHash && book.sourceHash === sourceHash) {
      throw new BookStoreError('这份读书记录包已经导入过了，书架上已有这本带笔记的书。', 'already-imported', 409)
    }
  }

  const bundle = parseReadingRecordBundle(text)
  // 统一重编章节号 c1..cN，并把对方笔记 / 答疑里引用的章节号一起映射过来
  const chapterIdMap = new Map()
  const chapters = bundle.chapters.map((chapter, index) => {
    const id = `c${index + 1}`
    chapterIdMap.set(chapter.id, id)
    return { id, title: chapter.title, text: chapter.text }
  })
  const chapterTitleOf = (chapterId) => chapters.find((chapter) => chapter.id === chapterId)?.title || ''
  const mapChapterId = (oldId) => (oldId && chapterIdMap.has(oldId) ? chapterIdMap.get(oldId) : null)
  const now = new Date().toISOString()
  const id = `b_${randomUUID().replaceAll('-', '')}`
  const notes = bundle.notes.map((note) => {
    const chapterId = mapChapterId(note.chapterId)
    return {
      id: `n_${randomUUID().replaceAll('-', '')}`,
      chapterId,
      chapterTitle: chapterId ? chapterTitleOf(chapterId) : note.chapterTitle,
      quote: note.quote,
      start: note.start,
      end: note.end,
      content: note.content,
      createdAt: note.createdAt || now,
      fromRecord: true,
    }
  })
  const questions = bundle.questions.map((item) => {
    const chapterId = mapChapterId(item.chapterId)
    return {
      id: `q_${randomUUID().replaceAll('-', '')}`,
      chapterId,
      chapterTitle: chapterId ? chapterTitleOf(chapterId) : item.chapterTitle,
      quote: item.quote,
      start: item.start,
      end: item.end,
      question: item.question,
      answer: item.answer,
      createdAt: item.createdAt || now,
      model: item.model || '',
      fromRecord: true,
    }
  })
  const charCount = chapters.reduce((sum, chapter) => sum + Array.from(chapter.text.replace(/\s/g, '')).length, 0)
  const book = {
    schemaVersion: 1,
    id,
    title: bundle.book.title,
    author: bundle.book.author,
    sourceFormat: bundle.book.sourceFormat || 'record',
    sourceName: String(filename || bundle.book.sourceName || 'reading-record.json'),
    sourceBytes: buffer.byteLength,
    sourceHash,
    parseVersion: PARSE_VERSION,
    addedAt: now,
    chapterCount: chapters.length,
    charCount,
    chapters: chapters.map((chapter) => ({
      id: chapter.id,
      title: chapter.title,
      charCount: Array.from(chapter.text.replace(/\s/g, '')).length,
    })),
    importedRecord: {
      originalBookId: bundle.book.id,
      exportedAt: bundle.exportedAt,
      sourcePlugin: bundle.source.plugin,
      sourceVersion: bundle.source.version,
      originalFinishedAt: bundle.book.finishedAt || null,
    },
  }
  const content = { schemaVersion: 1, parseVersion: PARSE_VERSION, chapters }
  const record = {
    schemaVersion: 1,
    status: 'reading',
    finishedAt: null,
    progress: { chapterId: chapters[0].id, chapterIndex: 0, updatedAt: now },
    notes,
    questions,
    updatedAt: now,
  }
  const folder = bookDir(dataDir, id)
  await writeJson(join(folder, 'book.json'), book)
  await writeJson(join(folder, 'content.json'), content)
  await writeJson(join(folder, 'record.json'), record)
  return { book: publicBook(book), record: sanitizeRecordForClient(record), shelf: shelfEntry(book, record) }
}

/** 从书架移除整本书及其本地阅读记录。 */
export async function deleteBook(dataDir, id) {
  const { book, folder } = await readBookFiles(dataDir, id)
  await rm(folder, { recursive: true, force: false })
  return { deletedId: id, title: book.title }
}

export async function getBook(dataDir, id) {
  const { book, record } = await readBookFiles(dataDir, id)
  return { book: publicBook(book), record: sanitizeRecordForClient(record) }
}

function sanitizeRecordForClient(record) {
  return {
    status: record.status,
    finishedAt: record.finishedAt || null,
    progress: record.progress || null,
    notes: Array.isArray(record.notes) ? record.notes : [],
    questions: Array.isArray(record.questions) ? record.questions : [],
    updatedAt: record.updatedAt || null,
  }
}

export async function getChapter(dataDir, id, chapterId) {
  assertBookId(id)
  assertChapterId(chapterId)
  const content = await readJson(join(bookDir(dataDir, id), 'content.json'), '这本书的正文')
  const chapter = Array.isArray(content.chapters) ? content.chapters.find((item) => item.id === chapterId) : null
  if (!chapter) throw new BookStoreError('找不到这一章。', 'chapter-not-found', 404)
  const result = { id: chapter.id, title: chapter.title, text: chapter.text }
  if (Array.isArray(chapter.blocks) && chapter.blocks.length) {
    result.blocks = chapter.blocks.map((block) => block?.type === 'figure'
      ? { type: 'figure', asset: String(block.asset || ''), alt: String(block.alt || '') }
      : { type: 'text', text: String(block?.text || '') }).filter((block) => block.type === 'text' || ASSET_NAME_PATTERN.test(block.asset))
  }
  return result
}

export async function setProgress(dataDir, id, chapterId) {
  assertChapterId(chapterId)
  const { book, record, folder } = await readBookFiles(dataDir, id)
  const index = book.chapters.findIndex((chapter) => chapter.id === chapterId)
  if (index < 0) throw new BookStoreError('找不到这一章。', 'chapter-not-found', 404)
  const now = new Date().toISOString()
  record.progress = { chapterId, chapterIndex: index, updatedAt: now }
  record.updatedAt = now
  await writeJson(join(folder, 'record.json'), record)
  return { shelf: shelfEntry(book, record), record: sanitizeRecordForClient(record) }
}

export async function markFinished(dataDir, id) {
  const { book, record, folder } = await readBookFiles(dataDir, id)
  const now = new Date().toISOString()
  record.status = 'finished'
  record.finishedAt = record.finishedAt || now
  const last = book.chapters[book.chapters.length - 1]
  if (last) record.progress = { chapterId: last.id, chapterIndex: book.chapters.length - 1, updatedAt: now }
  record.updatedAt = now
  await writeJson(join(folder, 'record.json'), record)
  return { shelf: shelfEntry(book, record), record: sanitizeRecordForClient(record) }
}

/** 将已读完状态改回在读状态，方便继续补充阅读和笔记。 */
export async function reopenBook(dataDir, id) {
  const { book, record, folder } = await readBookFiles(dataDir, id)
  const now = new Date().toISOString()
  record.status = 'reading'
  record.finishedAt = null
  record.updatedAt = now
  await writeJson(join(folder, 'record.json'), record)
  return { shelf: shelfEntry(book, record), record: sanitizeRecordForClient(record) }
}

function optionalSpan(value, max = 5000000) {
  if (value === null || value === undefined || value === '') return null
  const number = Number(value)
  if (!Number.isFinite(number) || number < 0 || number > max) return null
  return Math.round(number)
}

export async function addNote(dataDir, id, input) {
  const { book, record, folder } = await readBookFiles(dataDir, id)
  const quote = String(input?.quote || '').trim()
  const content = String(input?.content || '').trim()
  if (!quote && !content) throw new BookStoreError('写点笔记，或者先划选一段原文。', 'empty-note', 400)
  const chapter = book.chapters.find((item) => item.id === input?.chapterId)
  if (input?.chapterId && !chapter) throw new BookStoreError('找不到这条笔记所在的章节。', 'chapter-not-found', 404)
  const now = new Date().toISOString()
  const note = {
    id: `n_${randomUUID().replaceAll('-', '')}`,
    chapterId: chapter?.id || null,
    chapterTitle: chapter?.title || '',
    quote,
    start: optionalSpan(input?.start),
    end: optionalSpan(input?.end),
    content,
    createdAt: now,
  }
  record.notes = Array.isArray(record.notes) ? record.notes : []
  record.notes.push(note)
  record.updatedAt = now
  await writeJson(join(folder, 'record.json'), record)
  return { note, shelf: shelfEntry(book, record), record: sanitizeRecordForClient(record) }
}

export async function deleteNote(dataDir, id, noteId) {
  const { book, record, folder } = await readBookFiles(dataDir, id)
  const index = (record.notes || []).findIndex((note) => note.id === noteId)
  if (index < 0) throw new BookStoreError('找不到这条笔记。', 'note-not-found', 404)
  record.notes.splice(index, 1)
  record.updatedAt = new Date().toISOString()
  await writeJson(join(folder, 'record.json'), record)
  return { shelf: shelfEntry(book, record), record: sanitizeRecordForClient(record) }
}

/** 修改一条笔记的正文（自己和导入的笔记都可以改）。 */
export async function updateNote(dataDir, id, noteId, input) {
  const { book, record, folder } = await readBookFiles(dataDir, id)
  const note = (record.notes || []).find((item) => item.id === noteId)
  if (!note) throw new BookStoreError('找不到这条笔记。', 'note-not-found', 404)
  const content = String(input?.content ?? '').trim()
  if (!content && !String(note.quote || '').trim()) {
    throw new BookStoreError('笔记内容不能为空。', 'empty-note', 400)
  }
  note.content = content
  note.updatedAt = new Date().toISOString()
  record.updatedAt = note.updatedAt
  await writeJson(join(folder, 'record.json'), record)
  return { note, shelf: shelfEntry(book, record), record: sanitizeRecordForClient(record) }
}

export function addQuestionRecord(record, question) {
  const now = new Date().toISOString()
  const entry = {
    id: `q_${randomUUID().replaceAll('-', '')}`,
    chapterId: question.chapterId || null,
    chapterTitle: question.chapterTitle || '',
    quote: String(question.quote || '').trim(),
    start: optionalSpan(question.start),
    end: optionalSpan(question.end),
    question: String(question.question || '').trim(),
    answer: String(question.answer || '').trim(),
    createdAt: now,
    model: question.model || '',
  }
  record.questions = Array.isArray(record.questions) ? record.questions : []
  record.questions.push(entry)
  record.updatedAt = now
  return entry
}

export async function appendQuestion(dataDir, id, question) {
  const { book, record, folder } = await readBookFiles(dataDir, id)
  if (!String(question?.question || '').trim()) throw new BookStoreError('问题不能为空。', 'empty-question', 400)
  if (!String(question?.answer || '').trim()) throw new BookStoreError('AI 没有返回可保存的回答。', 'empty-answer', 400)
  const chapter = book.chapters.find((item) => item.id === question?.chapterId)
  const entry = addQuestionRecord(record, {
    ...question,
    chapterId: chapter?.id || null,
    chapterTitle: chapter?.title || '',
  })
  await writeJson(join(folder, 'record.json'), record)
  return { question: entry, shelf: shelfEntry(book, record), record: sanitizeRecordForClient(record) }
}

export async function deleteQuestion(dataDir, id, questionId) {
  const { book, record, folder } = await readBookFiles(dataDir, id)
  const index = (record.questions || []).findIndex((item) => item.id === questionId)
  if (index < 0) throw new BookStoreError('找不到这条问答。', 'question-not-found', 404)
  record.questions.splice(index, 1)
  record.updatedAt = new Date().toISOString()
  await writeJson(join(folder, 'record.json'), record)
  return { shelf: shelfEntry(book, record), record: sanitizeRecordForClient(record) }
}

function safeFilenamePart(value) {
  return String(value || 'book')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 60) || 'book'
}

export function buildRecordBundle(book, record, content = null, exportedAt = new Date().toISOString()) {
  const chaptersById = new Map((book.chapters || []).map((chapter) => [chapter.id, chapter]))
  const textById = new Map((content?.chapters || []).map((chapter) => [chapter.id, String(chapter.text || '')]))
  const chapterTitle = (chapterId, fallback) => chaptersById.get(chapterId)?.title || fallback || ''
  return {
    format: RECORD_FORMAT,
    version: RECORD_VERSION,
    exportedAt,
    source: { plugin: PLUGIN_ID, version: PLUGIN_VERSION },
    book: {
      id: book.id,
      title: book.title,
      author: book.author || '',
      sourceFormat: book.sourceFormat,
      sourceName: book.sourceName || '',
      chapterCount: book.chapterCount,
      charCount: book.charCount,
      addedAt: book.addedAt,
      finishedAt: record.finishedAt,
    },
    chapters: (book.chapters || []).map((chapter) => ({
      id: chapter.id,
      title: chapter.title,
      charCount: chapter.charCount,
      text: textById.get(chapter.id) ?? '',
    })),
    notes: (record.notes || []).map((note) => ({
      id: note.id,
      chapterId: note.chapterId,
      chapterTitle: note.chapterTitle || chapterTitle(note.chapterId),
      quote: note.quote || '',
      start: note.start ?? null,
      end: note.end ?? null,
      content: note.content || '',
      createdAt: note.createdAt,
    })),
    questions: (record.questions || []).map((item) => ({
      id: item.id,
      chapterId: item.chapterId,
      chapterTitle: item.chapterTitle || chapterTitle(item.chapterId),
      quote: item.quote || '',
      start: item.start ?? null,
      end: item.end ?? null,
      question: item.question,
      answer: item.answer,
      createdAt: item.createdAt,
      model: item.model || '',
    })),
  }
}

export async function exportBook(dataDir, exportDir, id) {
  const { book, record, folder } = await readBookFiles(dataDir, id)
  if (record.status !== 'finished') {
    throw new BookStoreError('先点“标记读完”，再导出这本书的读书记录。', 'not-finished', 409)
  }
  const content = await readJson(join(folder, 'content.json'), '这本书的正文')
  const filename = `${safeFilenamePart(book.title)}--${id.slice(2, 10)}.reading-record.json`
  const filePath = join(exportDir, filename)
  const bundle = buildRecordBundle(book, record, content)
  await writeJson(filePath, bundle)
  return { path: filePath, exportDir, filename, bundle }
}

export async function exportFinished(dataDir, exportDir) {
  const shelf = await listShelf(dataDir)
  const finished = shelf.filter((book) => book.status === 'finished')
  const exported = []
  for (const book of finished) exported.push(await exportBook(dataDir, exportDir, book.id))
  return { count: exported.length, exportDir, exported }
}

export async function bookForQuestion(dataDir, id) {
  const { book } = await readBookFiles(dataDir, id)
  return book
}
