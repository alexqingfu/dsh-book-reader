import { posix } from 'node:path'
import { XMLParser } from 'fast-xml-parser'
import { decodeHTML } from 'entities'
import { unzipSync } from 'fflate'
import { parse as parseHtml } from 'node-html-parser'

const CJK = '\\u2e80-\\u9fff\\uf900-\\ufaff'

function cleanTitle(value, fallback) {
  const title = String(value ?? '').replace(/\s+/g, ' ').trim()
  return title || fallback
}

function baseTitle(filename) {
  const name = String(filename || '未命名').split(/[\\/]/).pop() || '未命名'
  return cleanTitle(name.replace(/\.[^.]+$/, ''), '未命名')
}

function normalizeText(text) {
  return String(text)
    .replace(/^\ufeff/, '')
    .replace(/\r\n?/g, '\n')
    .replace(/\u0000/g, '')
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** 尽量恢复纸书上常见的断段与断行。 */
function tidyExtractedText(text) {
  let value = normalizeText(text)
  value = value.replace(new RegExp(`([${CJK}]) +(?=[${CJK}])`, 'g'), '$1')
  value = value.replace(/ +([，。！？：；、”’）》】])/g, '$1')
  value = value.replace(/([（“‘《【]) +/g, '$1')
  return value
}

function countCharacters(chapters) {
  return chapters.reduce((total, chapter) => total + Array.from(chapter.text.replace(/\s/g, '')).length, 0)
}

function splitAtLines(text, titleForFile, isHeading) {
  const lines = text.split('\n')
  const starts = []
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trim()
    if (line && isHeading(line)) starts.push({ line: index, title: line })
  }
  if (starts.length < 2) return [{ title: titleForFile, text }]

  const chapters = []
  const first = starts[0].line
  const frontMatter = text.split('\n').slice(0, first).join('\n').trim()
  if (frontMatter) chapters.push({ title: '卷首', text: frontMatter })
  for (let index = 0; index < starts.length; index += 1) {
    const start = starts[index].line
    const end = index + 1 < starts.length ? starts[index + 1].line : lines.length
    const body = lines.slice(start + 1, end).join('\n').trim()
    if (body) chapters.push({ title: cleanTitle(starts[index].title, titleForFile), text: body })
  }
  return chapters.length ? chapters : [{ title: titleForFile, text }]
}

function splitMarkdown(text, filename) {
  const titleForFile = baseTitle(filename)
  const lines = text.split('\n')
  const starts = []
  for (let index = 0; index < lines.length; index += 1) {
    const match = /^ {0,3}(#{1,2})\s+(.+?)\s*#*\s*$/.exec(lines[index])
    if (match) starts.push({ line: index, title: match[2].trim() })
  }
  if (!starts.length) return [{ title: titleForFile, text: stripMarkdown(text) }]

  const chapters = []
  const first = starts[0].line
  const frontMatter = lines.slice(0, first).join('\n').trim()
  if (frontMatter) chapters.push({ title: '卷首', text: stripMarkdown(frontMatter) })
  for (let index = 0; index < starts.length; index += 1) {
    const start = starts[index].line
    const end = index + 1 < starts.length ? starts[index + 1].line : lines.length
    const body = lines.slice(start + 1, end).join('\n').trim()
    if (body) chapters.push({ title: cleanTitle(starts[index].title, titleForFile), text: stripMarkdown(body) })
  }
  return chapters.length ? chapters : [{ title: titleForFile, text: stripMarkdown(text) }]
}

function stripMarkdown(markdown) {
  return normalizeText(String(markdown)
    .replace(/```[^\n]*\n?/g, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1（$2）')
    .replace(/<[^>]+>/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/\*(?=\S)(.+?)(?<=\S)\*/g, '$1')
    .replace(/(?<![0-9A-Za-z_])_(?=\S)(.+?)(?<=\S)_(?![0-9A-Za-z_])/g, '$1')
    .replace(/^ {0,3}#{1,6}\s+/gm, '')
    .replace(/^ {0,3}>\s?/gm, '')
    .replace(/^ {0,3}[-*+]\s+/gm, '• ')
    .replace(/^ {0,3}(\d+)[.)]\s+/gm, '$1. '))
}

function normalizeLines(text) {
  return normalizeText(text).replace(/\n{2,}/g, '\n').split('\n').map((line) => line.trimEnd()).join('\n')
}

function chapterHeading(line) {
  return /^(?:第[零〇一二三四五六七八九十百千万两0-9]+[章节回部卷篇](?:\s|$|[:：、.．])?.*|(?:Chapter|CHAPTER)\s+(?:\d+|[IVXLC]+)(?:\s|[:：.．-]).*|(?:序言|序章|前言|后记|尾声|结语|附录\s*[0-9A-Za-z一二三四五六七八九十]*))$/.test(line)
    && line.length <= 60
}

function decodeText(buffer) {
  const bytes = new Uint8Array(buffer)
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(bytes.subarray(3))
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2))
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2))
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    return new TextDecoder('gb18030').decode(bytes)
  }
}

function makeXmlParser() {
  return new XMLParser({
    ignoreAttributes: false,
    attributeNamePrefix: '@_',
    removeNSPrefix: true,
    parseTagValue: false,
    trimValues: true,
  })
}

function asArray(value) {
  if (value === undefined || value === null) return []
  return Array.isArray(value) ? value : [value]
}

function xmlText(value) {
  if (value === undefined || value === null) return ''
  if (typeof value === 'string' || typeof value === 'number') return String(value).trim()
  if (Array.isArray(value)) return xmlText(value[0])
  if (typeof value === 'object') return String(value['#text'] ?? value.text ?? '').trim()
  return ''
}

function decodeZipPath(path) {
  try {
    return decodeURIComponent(path)
  } catch {
    return path
  }
}

function resolveZipPath(dir, href) {
  const normalized = posix.normalize(posix.join(dir || '.', decodeZipPath(String(href))))
  return normalized.replace(/^\.\//, '').replace(/^\/+/, '')
}

function htmlChapterTitle(html) {
  try {
    const root = parseHtml(html)
    const node = root.querySelector('h1') || root.querySelector('h2') || root.querySelector('h3') || root.querySelector('title')
    return cleanTitle(node?.textContent?.replace(/\s+/g, ' '), '')
  } catch {
    return ''
  }
}

function htmlToText(html) {
  let value = String(html)
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<(script|style|svg|nav|noscript|head|title)\b[^>]*>[\s\S]*?<\/\1>/gi, '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|section|article|main|header|footer|aside|h[1-6]|li|blockquote|pre|tr|table|ul|ol|dl|dt|dd)>/gi, '\n\n')
    .replace(/<img\b[^>]*\balt\s*=\s*"([^"]*)"[^>]*>/gi, ' $1 ')
    .replace(/<[^>]+>/g, ' ')
  value = decodeHTML(value)
  value = value.replace(/[ \t\u00a0]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n')
  return tidyExtractedText(value)
}

function parseEpub(buffer, filename) {
  const files = unzipSync(new Uint8Array(buffer))
  const names = Object.keys(files)
  const lookup = new Map(names.map((name) => [name.replace(/\\/g, '/').toLowerCase(), name]))
  const readText = (path) => {
    const key = lookup.get(path.replace(/\\/g, '/').toLowerCase())
    if (!key) return null
    return new TextDecoder('utf-8').decode(files[key])
  }

  const containerXml = readText('META-INF/container.xml')
  if (!containerXml) throw new Error('EPUB 缺少 META-INF/container.xml，无法识别')
  const parser = makeXmlParser()
  const container = parser.parse(containerXml)
  const rootfiles = asArray(container?.container?.rootfiles?.rootfile)
  const opfPath = String(rootfiles.find((item) => item?.['@_full-path'])?.['@_full-path'] || '')
  if (!opfPath) throw new Error('EPUB 没有内容清单文件')
  const opfXml = readText(opfPath)
  if (!opfXml) throw new Error('EPUB 的内容清单文件不存在')
  const opf = parser.parse(opfXml)
  const pkg = opf?.package || opf?.opf || (Object.values(opf || {})[0] || {})
  const metadata = pkg?.metadata || {}
  const title = cleanTitle(xmlText(metadata.title), baseTitle(filename))
  const author = xmlText(metadata.creator).replace(/\s+/g, ' ').trim()
  const items = asArray(pkg?.manifest?.item)
  const manifest = new Map(items.map((item) => [String(item?.['@_id'] || ''), item]))
  const spine = asArray(pkg?.spine?.itemref)
  const opfDir = posix.dirname(opfPath) === '.' ? '' : posix.dirname(opfPath)
  const chapters = []

  for (const ref of spine) {
    const item = manifest.get(String(ref?.['@_idref'] || ''))
    if (!item) continue
    const href = String(item?.['@_href'] || '')
    const media = String(item?.['@_media-type'] || '')
    if (!href || (media && !/html|xml/i.test(media))) continue
    const chapterPath = resolveZipPath(opfDir, href)
    const raw = readText(chapterPath)
    if (raw === null) continue
    const text = htmlToText(raw)
    if (!text) continue
    const chapterTitle = htmlChapterTitle(raw) || `第 ${chapters.length + 1} 章`
    chapters.push({ title: chapterTitle, text })
  }
  if (!chapters.length) throw new Error('EPUB 里没有可读的章节')
  return { title, author, chapters }
}

async function parsePdf(buffer, filename) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs')
  const task = pdfjs.getDocument({
    data: new Uint8Array(buffer),
    useWorkerFetch: false,
    isEvalSupported: false,
    disableFontFace: true,
    verbosity: 0,
  })
  const doc = await task.promise
  try {
    const metadata = await doc.getMetadata().catch(() => null)
    const info = metadata?.info || {}
    const title = cleanTitle(info.Title, baseTitle(filename))
    const author = String(info.Author || '').replace(/\s+/g, ' ').trim()
    const chapters = []
    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
      const page = await doc.getPage(pageNumber)
      const content = await page.getTextContent({ normalizeWhitespace: true })
      let text = ''
      for (const item of content.items) {
        if (!item || typeof item.str !== 'string') continue
        text += item.str
        text += item.hasEOL ? '\n' : ' '
      }
      text = tidyExtractedText(text)
      if (text) chapters.push({ title: `第 ${pageNumber} 页`, text })
    }
    if (!chapters.length) {
      throw new Error('这个 PDF 没有可提取的文字，可能是扫描件。请先做 OCR，再导入 PDF。')
    }
    return { title, author, chapters }
  } finally {
    await doc.destroy()
  }
}

/**
 * 把上传的一本书变成统一的章节结构。格式由文件扩展名决定。
 * @param {Uint8Array|ArrayBuffer} input
 * @param {string} filename
 */
export async function parseBook(input, filename) {
  const buffer = input instanceof Uint8Array ? input : new Uint8Array(input)
  if (!buffer.byteLength) throw new Error('这个文件是空的。')
  const extension = String(filename).split('.').pop()?.toLowerCase() || ''
  let sourceFormat
  let parsed
  if (extension === 'txt' || extension === 'text') {
    sourceFormat = 'txt'
    const text = normalizeLines(decodeText(buffer))
    if (!text) throw new Error('这个文本文件里没有可读的文字。')
    parsed = {
      title: baseTitle(filename),
      author: '',
      chapters: splitAtLines(text, baseTitle(filename), chapterHeading),
    }
  } else if (extension === 'md' || extension === 'markdown') {
    sourceFormat = 'markdown'
    const text = normalizeText(decodeText(buffer))
    if (!text) throw new Error('这个 Markdown 文件里没有可读的文字。')
    parsed = { title: baseTitle(filename), author: '', chapters: splitMarkdown(text, filename) }
  } else if (extension === 'epub') {
    sourceFormat = 'epub'
    parsed = parseEpub(buffer, filename)
  } else if (extension === 'pdf') {
    sourceFormat = 'pdf'
    parsed = await parsePdf(buffer, filename)
  } else {
    throw new Error('目前支持 TXT、Markdown、EPUB 和文字版 PDF。')
  }

  const chapters = parsed.chapters
    .map((chapter, index) => ({
      id: `c${index + 1}`,
      title: cleanTitle(chapter.title, `第 ${index + 1} 章`),
      text: normalizeText(chapter.text),
    }))
    .filter((chapter) => chapter.text)
  if (!chapters.length) throw new Error('这本书没有可读的文字。')
  return {
    title: cleanTitle(parsed.title, baseTitle(filename)),
    author: cleanTitle(parsed.author, ''),
    sourceFormat,
    chapters,
    charCount: countCharacters(chapters),
  }
}

export const parserInternals = { decodeText, splitAtLines, chapterHeading, htmlToText, stripMarkdown }
