import { join } from 'node:path'
import { askBookQuestion, getModelInfo } from './lib/ai.js'
import {
  BookStoreError,
  addNote,
  defaultDataDir,
  deleteBook,
  deleteNote,
  deleteQuestion,
  exportBook,
  exportFinished,
  getBook,
  getBookAsset,
  getChapter,
  importBook,
  importBookFromPath,
  importReadingRecord,
  listShelf,
  markFinished,
  reopenBook,
  reparseBook,
  resolveConfiguredDir,
  setProgress,
  updateNote,
} from './lib/store.js'

export const name = 'dsh-book-reader'
export const inject = ['webServer']

const ROUTE_PREFIX = '/api/dsh-book-reader'
const MAX_BODY_BYTES = 120 * 1024 * 1024

/** 生成同时满足 Cordis Standard Schema v1 与 Schemastery 序列化协议的零依赖配置定义。 */
function createStringConfigSchema(vendor, definitions) {
  const entries = Object.entries(definitions)
  const fields = {}
  const dictIds = {}
  const refs = {}
  entries.forEach(([key, info], idx) => {
    const id = idx + 1
    const node = {
      type: 'string',
      meta: { default: info.default ?? '', description: info.description ?? '' },
    }
    fields[key] = node
    dictIds[key] = id
    refs[id] = node
  })
  const rootId = entries.length + 1
  refs[rootId] = { type: 'object', meta: { default: {} }, dict: dictIds }
  return {
    uid: rootId,
    refs,
    type: 'object',
    dict: fields,
    meta: { default: {} },
    toJSON() {
      return { uid: rootId, refs }
    },
    '~standard': {
      version: 1,
      vendor,
      validate(value) {
        if (value !== undefined && (value === null || typeof value !== 'object' || Array.isArray(value))) {
          return { issues: [{ message: '插件配置必须是对象。' }] }
        }
        const src = value || {}
        const resolved = { ...src }
        for (const [key, info] of entries) {
          if (src[key] !== undefined && typeof src[key] !== 'string') {
            return { issues: [{ path: [key], message: `${key} 必须是字符串。` }] }
          }
          resolved[key] = typeof src[key] === 'string' ? src[key] : (info.default ?? '')
        }
        return { value: resolved }
      },
    },
  }
}

export const Config = createStringConfigSchema('dsh-book-reader', {
  dataDir: {
    default: '',
    description: '书库和阅读记录保存的位置。留空使用 DSH_HOME/dsh-book-reader。',
  },
  exportDir: {
    default: '',
    description: '读书记录包的导出位置。留空使用书库下的 exports 目录。',
  },
  provider: {
    default: '',
    description: '选填。读书问答使用的 DSH 模型路由；留空使用 DSH 当前默认模型。',
  },
  model: {
    default: '',
    description: '选填。读书问答使用的模型 id；留空使用 DSH 当前默认模型。',
  },
  reasoningEffort: {
    default: '',
    description: '选填。读书问答的推理档位；留空跟随默认模型选择。',
  },
})

function sendJson(res, status, value) {
  if (res.headersSent) return
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': Buffer.byteLength(body),
  })
  res.end(body)
}

async function readJsonBody(req) {
  const declared = Number(req.headers?.['content-length'] || 0)
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    const error = new Error('这个文件太大了，第一版请导入 120 MB 以内的书。')
    error.status = 413
    throw error
  }
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) {
      const error = new Error('这个文件太大了，第一版请导入 120 MB 以内的书。')
      error.status = 413
      throw error
    }
    chunks.push(chunk)
  }
  if (!size) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    const error = new Error('请求内容不是有效的 JSON。')
    error.status = 400
    throw error
  }
}

function actionFromRequest(req) {
  const pathname = new URL(req.url || '/', 'http://localhost').pathname
  return pathname.startsWith(`${ROUTE_PREFIX}/`) ? pathname.slice(ROUTE_PREFIX.length + 1).replace(/\/+$/, '') : ''
}

class BookRouter {
  constructor(ctx, config) {
    this.ctx = ctx
    this.config = config || {}
    this.dataDir = resolveConfiguredDir(this.config.dataDir, defaultDataDir())
    this.exportDir = resolveConfiguredDir(this.config.exportDir, join(this.dataDir, 'exports'))
  }

  async handle(req, res) {
    const action = actionFromRequest(req)
    if (req.method === 'GET') {
      // 书内插图只按「书号 + 解析时生成的资源名」读取，不接受任意路径。
      try {
        if (!action.startsWith('asset/')) throw new BookStoreError('不支持这个请求。', 'unknown-action', 404)
        const parts = action.split('/')
        if (parts.length !== 3) throw new BookStoreError('找不到这张图片。', 'asset-not-found', 404)
        let bookId
        let assetName
        try {
          bookId = decodeURIComponent(parts[1])
          assetName = decodeURIComponent(parts[2])
        } catch {
          throw new BookStoreError('找不到这张图片。', 'asset-not-found', 404)
        }
        const asset = await getBookAsset(this.dataDir, bookId, assetName)
        res.writeHead(200, {
          'content-type': asset.mime,
          'content-length': asset.bytes.byteLength,
          'cache-control': 'no-store',
          'x-content-type-options': 'nosniff',
          ...(asset.isSvg ? { 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:" } : {}),
        })
        res.end(asset.bytes)
      } catch (error) {
        sendJson(res, Number(error?.status) || 404, { ok: false, error: String(error?.message || error), code: error?.code || 'book-reader-error' })
      }
      return
    }
    if (req.method !== 'POST') {
      sendJson(res, 405, { ok: false, error: '只支持 POST 请求。' })
      return
    }
    try {
      const payload = await readJsonBody(req)
      const result = await this.dispatch(action, payload || {})
      sendJson(res, 200, { ok: true, ...result })
    } catch (error) {
      const status = Number(error?.status) || (action === 'ask' ? 502 : 400)
      if (action === 'ask' && !(error instanceof BookStoreError)) {
        console.warn('[dsh-book-reader] ask failed:', error?.message || error)
      }
      sendJson(res, status, { ok: false, error: String(error?.message || error), code: error?.code || 'book-reader-error' })
    }
  }

  async dispatch(action, payload) {
    switch (action) {
      case 'shelf':
        return {
          shelf: await listShelf(this.dataDir),
          exportDir: this.exportDir,
          modelInfo: getModelInfo(this.ctx, this.config),
        }
      case 'book':
        return getBook(this.dataDir, payload.id)
      case 'chapter':
        return { chapter: await getChapter(this.dataDir, payload.id, payload.chapterId) }
      case 'import': {
        const dataBase64 = String(payload.dataBase64 || '')
        if (!dataBase64) throw new BookStoreError('没有收到图书文件。', 'missing-book-data', 400)
        const buffer = Buffer.from(dataBase64, 'base64')
        if (!buffer.byteLength) throw new BookStoreError('图书文件是空的。', 'empty-book-data', 400)
        const filename = String(payload.filename || '未命名')
        const result = filename.toLowerCase().endsWith('.json')
          ? await importReadingRecord(this.dataDir, filename, buffer)
          : await importBook(this.dataDir, filename, buffer)
        return { ...result, book: result.book }
      }
      case 'reparse': {
        const dataBase64 = String(payload.dataBase64 || '')
        if (!dataBase64) throw new BookStoreError('没有收到原始图书文件。', 'missing-book-data', 400)
        const buffer = Buffer.from(dataBase64, 'base64')
        if (!buffer.byteLength) throw new BookStoreError('图书文件是空的。', 'empty-book-data', 400)
        return reparseBook(this.dataDir, payload.id, String(payload.filename || 'book'), buffer)
      }
      case 'delete':
        return deleteBook(this.dataDir, payload.id)
      case 'progress':
        return setProgress(this.dataDir, payload.id, payload.chapterId)
      case 'finish':
        return markFinished(this.dataDir, payload.id)
      case 'reopen':
        return reopenBook(this.dataDir, payload.id)
      case 'note/add':
        return addNote(this.dataDir, payload.id, payload.note || payload)
      case 'note/delete':
        return deleteNote(this.dataDir, payload.id, payload.noteId)
      case 'note/update':
        return updateNote(this.dataDir, payload.id, payload.noteId, { content: payload.content })
      case 'question/delete':
        return deleteQuestion(this.dataDir, payload.id, payload.questionId)
      case 'ask':
        return askBookQuestion(this.ctx, this.config, this.dataDir, payload)
      case 'export':
        return exportBook(this.dataDir, this.exportDir, payload.id)
      case 'export-all':
        return exportFinished(this.dataDir, this.exportDir)
      default:
        throw new BookStoreError('不认识这个操作。', 'unknown-action', 404)
    }
  }
}

/** 构造供 DSH 会话 Agent 调用的读书台工具，与前端界面共享同一套存储与问答操作。 */
function createBookReaderTool(router) {
  return {
    name: 'book_reader',
    description: '操作读书台书库：列出书架、按文件路径导入本地图书（TXT/Markdown/EPUB/文字版 PDF）或别人的读书记录包（.reading-record.json，带笔记和答疑）、读取章节、记录/修改/删除笔记、针对书本内容向 AI 提问、更新阅读进度、标记读完并导出标准读书记录包。',
    parameters: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [
            'list_shelf',
            'import_file',
            'get_book',
            'get_chapter',
            'set_progress',
            'add_note',
            'update_note',
            'delete_note',
            'ask_question',
            'delete_question',
            'mark_finished',
            'reopen_book',
            'export_book',
            'export_finished',
            'delete_book',
          ],
          description: '要执行的书库操作。',
        },
        book_id: {
          type: 'string',
          description: '图书编号（例如 b_xxx）；除 list_shelf、import_file、export_finished 外必填。',
        },
        file_path: {
          type: 'string',
          description: 'import_file 时必填：本地 TXT、Markdown、EPUB 或文字版 PDF 文件路径。',
        },
        chapter_id: {
          type: 'string',
          description: '章节编号（例如 c1）；get_chapter、set_progress、ask_question 必填，add_note 选填。',
        },
        quote: {
          type: 'string',
          description: '选中的原文摘录片段；add_note 与 ask_question 选填。',
        },
        content: {
          type: 'string',
          description: 'add_note 时的笔记正文（若已提供 quote 可选填）；update_note 时是要改成的笔记正文。',
        },
        question: {
          type: 'string',
          description: 'ask_question 时针对该章节或摘录提出的问题。',
        },
        note_id: {
          type: 'string',
          description: 'delete_note 时的笔记编号。',
        },
        question_id: {
          type: 'string',
          description: 'delete_question 时的问答编号。',
        },
      },
      required: ['action'],
      additionalProperties: false,
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          ok: { type: 'boolean' },
          action: { type: 'string' },
          summary: { type: 'string' },
          dataJson: { type: 'string' },
        },
        required: ['ok', 'action', 'summary', 'dataJson'],
        additionalProperties: false,
      },
      render: (_args, value) => [{
        type: 'text',
        text: `${value.summary}\n${value.dataJson}`,
      }],
    },
    execute: async (args) => {
      const action = String(args?.action || '')
      let result
      let summary
      switch (action) {
        case 'list_shelf':
          result = await router.dispatch('shelf', {})
          summary = `书架共有 ${result.shelf.length} 本书。`
          break
        case 'import_file':
          result = await importBookFromPath(router.dataDir, args?.file_path)
          summary = result.upgraded
            ? `已按新版重新排版《${result.book.title}》（${result.book.chapterCount} 章，${result.book.charCount} 字），笔记和进度已保留。`
            : `已导入《${result.book.title}》（${result.book.chapterCount} 章，${result.book.charCount} 字）。`
          break
        case 'get_book':
          result = await router.dispatch('book', { id: args?.book_id })
          summary = `《${result.book.title}》共 ${result.book.chapterCount} 章，状态：${result.record.status}。`
          break
        case 'get_chapter':
          result = await router.dispatch('chapter', { id: args?.book_id, chapterId: args?.chapter_id })
          summary = `已读取章节《${result.chapter.title}》。`
          break
        case 'set_progress':
          result = await router.dispatch('progress', { id: args?.book_id, chapterId: args?.chapter_id })
          summary = `已更新《${result.shelf.title}》阅读进度至 ${result.shelf.progressPercent}%。`
          break
        case 'add_note':
          result = await router.dispatch('note/add', {
            id: args?.book_id,
            chapterId: args?.chapter_id,
            quote: args?.quote,
            content: args?.content,
          })
          summary = `已保存笔记 ${result.note.id}。`
          break
        case 'delete_note':
          result = await router.dispatch('note/delete', { id: args?.book_id, noteId: args?.note_id })
          summary = `已删除笔记 ${args?.note_id}。`
          break
        case 'update_note':
          result = await router.dispatch('note/update', {
            id: args?.book_id,
            noteId: args?.note_id,
            content: args?.content,
          })
          summary = `已修改笔记 ${args?.note_id}。`
          break
        case 'ask_question':
          result = await router.dispatch('ask', {
            bookId: args?.book_id,
            chapterId: args?.chapter_id,
            quote: args?.quote,
            question: args?.question,
          })
          summary = `AI 已回答并记入问答档案（${result.question.id}）。`
          break
        case 'delete_question':
          result = await router.dispatch('question/delete', { id: args?.book_id, questionId: args?.question_id })
          summary = `已删除问答 ${args?.question_id}。`
          break
        case 'mark_finished':
          result = await router.dispatch('finish', { id: args?.book_id })
          summary = `已将《${result.shelf.title}》标记为读完。`
          break
        case 'reopen_book':
          result = await router.dispatch('reopen', { id: args?.book_id })
          summary = `已将《${result.shelf.title}》重新设为在读。`
          break
        case 'export_book': {
          const exported = await router.dispatch('export', { id: args?.book_id })
          result = {
            path: exported.path,
            filename: exported.filename,
            book: exported.bundle.book,
            noteCount: exported.bundle.notes.length,
            questionCount: exported.bundle.questions.length,
          }
          summary = `已导出读书记录包：${exported.path}`
          break
        }
        case 'export_finished': {
          const exportedAll = await router.dispatch('export-all', {})
          result = {
            count: exportedAll.count,
            exportDir: exportedAll.exportDir,
            files: exportedAll.exported.map((item) => ({ path: item.path, filename: item.filename, title: item.bundle.book.title })),
          }
          summary = `共导出 ${exportedAll.count} 本已读完图书的读书记录包。`
          break
        }
        case 'delete_book':
          result = await router.dispatch('delete', { id: args?.book_id })
          summary = `已从书架移除《${result.title}》。`
          break
        default:
          throw new BookStoreError(`不支持的操作：${action}`, 'unknown-action', 400)
      }
      return {
        ok: true,
        action,
        summary,
        dataJson: JSON.stringify(result, null, 2),
      }
    },
  }
}

export function apply(ctx, config) {
  const router = new BookRouter(ctx, config)
  ctx.effect(
    () => ctx.webServer.register({ kind: 'prefix', path: ROUTE_PREFIX, handler: (req, res) => router.handle(req, res) }),
    'dsh-book-reader: routes',
  )
  const tools = ctx.get('tools')
  if (tools && typeof tools.register === 'function') {
    ctx.effect(() => tools.register(createBookReaderTool(router)), 'dsh-book-reader: tool')
  }
}
