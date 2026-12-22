import { posix } from 'node:path'
import { XMLParser } from 'fast-xml-parser'
import { decodeHTML } from 'entities'
import { unzipSync } from 'fflate'
import { parse as parseHtml } from 'node-html-parser'

const CJK = '\\u2e80-\\u9fff\\uf900-\\ufaff'

// 解析结果结构版本：第 2 版起章节可以带图文块（blocks），导入时写入书库。
export const PARSE_VERSION = 2

const IMAGE_MIME_BY_EXT = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  avif: 'image/avif',
}
const MAX_IMAGE_BYTES = 30 * 1024 * 1024
const MAX_ASSET_TOTAL_BYTES = 160 * 1024 * 1024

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
  return chapters.reduce((total, chapter) => total + Array.from(String(chapter.text || '').replace(/\s/g, '')).length, 0)
}

function meaningfulDocTitle(value) {
  const title = cleanTitle(value, '')
  if (!title || title.length > 80) return ''
  if (/^(?:未知|无标题|untitled|unknown|document|page|cover|contents|目录|index|default)$/i.test(title)) return ''
  return title
}

function splitAtLines(text, titleForFile, isHeading) {
  const lines = text.split('\n')
  const starts = []
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index].trim()
    if (line && isHeading(line)) starts.push({ line: index, title: line })
  }
  if (!starts.length) return [{ title: titleForFile, text }]

  const chapters = []
  const first = starts[0].line
  const frontMatter = lines.slice(0, first).join('\n').trim()
  if (frontMatter) chapters.push({ title: '卷首', text: frontMatter })
  for (let index = 0; index < starts.length; index += 1) {
    const start = starts[index].line
    const end = index + 1 < starts.length ? starts[index + 1].line : lines.length
    const body = lines.slice(start + 1, end).join('\n').trim()
    if (body) chapters.push({ title: cleanTitle(starts[index].title, titleForFile), text: body })
  }
  if (chapters.length) return chapters
  if (starts.length === 1) return [{ title: cleanTitle(starts[0].title, titleForFile), text }]
  return [{ title: titleForFile, text }]
}

/** 在所有标题里选出用来分章的层级：优先第一个出现至少两次的层级。 */
function chooseMarkdownChapterLevel(headings) {
  const counts = new Map()
  for (const heading of headings) counts.set(heading.level, (counts.get(heading.level) || 0) + 1)
  const levels = [...counts.keys()].sort((a, b) => a - b)
  if (!levels.length) return null
  for (const level of levels) {
    if (counts.get(level) >= 2) return { level, repeat: true }
  }
  // 只有一个标题或每级都只出现一次时，沿用一级、二级标题都当章节的旧习惯。
  const shallow = levels.filter((level) => level <= 2)
  return { level: shallow.length ? shallow[0] : levels[0], repeat: false, legacyLevels: shallow.length ? shallow : [levels[0]] }
}

function isMarkdownChapterHeading(heading, choice) {
  if (!heading || !choice) return false
  if (choice.repeat) return heading.level === choice.level
  return choice.legacyLevels.includes(heading.level)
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

function scanMarkdownHeadings(lines) {
  const headings = []
  let fence = null
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const fenceMark = /^ {0,3}(`{3,}|~{3,})/.exec(line)
    if (fenceMark) {
      const mark = fenceMark[1]
      if (!fence) fence = { char: mark[0], length: mark.length }
      else if (mark[0] === fence.char && mark.length >= fence.length) fence = null
      continue
    }
    if (fence) continue
    const match = /^ {0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line)
    if (match) headings.push({ line: index, level: match[1].length, title: cleanTitle(match[2], '') })
  }
  return headings
}

function splitMarkdown(text, filename) {
  const titleForFile = baseTitle(filename)
  const lines = String(text).split('\n')
  const headings = scanMarkdownHeadings(lines)
  if (!headings.length) return [{ title: titleForFile, text: stripMarkdown(text) }]
  const choice = chooseMarkdownChapterLevel(headings)
  const starts = headings.filter((heading) => isMarkdownChapterHeading(heading, choice))
  if (!starts.length) return [{ title: titleForFile, text: stripMarkdown(text) }]

  const chapters = []
  const first = starts[0].line
  const front = lines.slice(0, first).join('\n').trim()
  // 分章层级之上的标题（例如整本书的书名）不单独算一章；有真正的卷首内容才保留。
  const frontBody = front.split('\n').filter((line) => line.trim() && !/^ {0,3}#{1,6}\s+/.test(line)).join('\n')
  if (stripMarkdown(frontBody)) chapters.push({ title: '卷首', text: stripMarkdown(front) })
  for (let index = 0; index < starts.length; index += 1) {
    const start = starts[index].line
    const end = index + 1 < starts.length ? starts[index + 1].line : lines.length
    const body = lines.slice(start + 1, end).join('\n').trim()
    const stripped = stripMarkdown(body)
    if (stripped) chapters.push({ title: cleanTitle(starts[index].title, titleForFile), text: stripped })
  }
  return chapters.length ? chapters : [{ title: titleForFile, text: stripMarkdown(text) }]
}

function normalizeLines(text) {
  return normalizeText(text).replace(/\n{2,}/g, '\n').split('\n').map((line) => line.trimEnd()).join('\n')
}

const CN_NUMERALS = '零〇一二三四五六七八九十百千万两0-9０-９'

/** 识别中英文常见章节标题行，供 TXT 分章使用。 */
function chapterHeading(value) {
  const line = String(value || '').trim()
  if (!line || line.length > 80) return false
  if (/^第\s*[零〇一二三四五六七八九十百千万两0-9０-９]+\s*[章节回部卷篇编集幕话讲折](?:$|\s|[:：、.．])/.test(line)) return true
  if (line.length <= 36 && !/[。！？；，,]$/.test(line)
    && /^第\s*[零〇一二三四五六七八九十百千万两0-9０-９]+\s*[章节回部卷篇编集幕话讲折][^\s，。！？；：]/.test(line)) return true
  if (/^卷\s*[零〇一二三四五六七八九十百千万两0-9０-９]+(?:$|\s|[:：、.．])/.test(line)) return true
  if (/^[上中下]\s*[卷部篇册](?:$|\s|[:：、.．])/.test(line) && line.length <= 40) return true
  if (/^(?:chapter|part|book)\s+(?:\d+|[ivxlcdm]+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)\b(?:$|\s*[:：.．-]|\s)/i.test(line)) return true
  if (/^(?:序言|自序|译序|推荐序|前言|引子|引言|楔子|后记|尾声|结语|结束语|跋|致谢|附录(?:\s*[0-9A-Za-z一二三四五六七八九十]+)?)(?:$|\s*[:：、.．—-]\s*.{0,30}$|\s+.{1,30}$)/.test(line)
    && !/[。！？；]$/.test(line)) return true
  return false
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

const EPUB_SKIP_TAGS = new Set([
  'script', 'style', 'head', 'title', 'nav', 'noscript', 'template', 'iframe', 'object', 'embed',
  'audio', 'video', 'canvas', 'button', 'select', 'textarea', 'input', 'option', 'form', 'menu',
  'rt', 'rp', 'meta', 'link', 'base',
])
const EPUB_BLOCK_TAGS = new Set([
  'address', 'article', 'aside', 'blockquote', 'body', 'caption', 'center', 'dd', 'details', 'dialog',
  'dir', 'div', 'dl', 'dt', 'fieldset', 'figcaption', 'figure', 'footer', 'header', 'hgroup', 'hr', 'li',
  'main', 'ol', 'p', 'pre', 'section', 'summary', 'table', 'tbody', 'td', 'tfoot', 'th', 'thead', 'tr', 'ul',
])
const EPUB_HEADING_TAGS = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6'])
const GENERIC_IMAGE_ALT = /^(?:picture|image|img|photo|illustration|figure)$/i

function createAssetCollector(files, lookup) {
  const assets = {}
  const byZipPath = new Map()
  let nextIndex = 1
  let totalBytes = 0

  const addBytes = (bytes, ext) => {
    if (!bytes?.byteLength || !IMAGE_MIME_BY_EXT[ext]) return null
    if (bytes.byteLength > MAX_IMAGE_BYTES || totalBytes + bytes.byteLength > MAX_ASSET_TOTAL_BYTES) return null
    const name = `fig-${String(nextIndex).padStart(3, '0')}.${ext}`
    nextIndex += 1
    totalBytes += bytes.byteLength
    assets[name] = bytes
    return name
  }

  const resolve = (docPath, rawSrc) => {
    const src = String(rawSrc || '').trim()
    if (!src) return null
    if (/^data:/i.test(src)) {
      const match = /^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i.exec(src.replace(/\s+/g, ''))
      if (!match) return null
      const ext = {
        'image/jpeg': 'jpg', 'image/jpg': 'jpg', 'image/png': 'png', 'image/gif': 'gif',
        'image/webp': 'webp', 'image/svg+xml': 'svg', 'image/bmp': 'bmp', 'image/avif': 'avif',
      }[match[1].toLowerCase()]
      if (!ext) return null
      return addBytes(new Uint8Array(Buffer.from(match[2], 'base64')), ext)
    }
    // 只取书内资源，不加载外部图片，避免打开书时偷偷联网。
    if (/^[a-z][a-z0-9+.-]*:/i.test(src) || src.startsWith('//')) return null
    const clean = src.split('#')[0].split('?')[0]
    const docDir = posix.dirname(docPath) === '.' ? '' : posix.dirname(docPath)
    const rawNoLead = clean.replace(/^(?:\.\.?\/)+/, '')
    const candidates = [resolveZipPath(docDir, clean), resolveZipPath('', rawNoLead)]
    let key = null
    for (const candidate of candidates) {
      const found = lookup.get(candidate.replace(/\\/g, '/').toLowerCase())
      if (found) {
        key = found
        break
      }
    }
    if (!key) return null
    if (byZipPath.has(key)) return byZipPath.get(key)
    const ext = String(key).split('.').pop().toLowerCase()
    if (!IMAGE_MIME_BY_EXT[ext]) return null
    const bytes = files[key]
    if (!bytes?.byteLength) return null
    const name = addBytes(bytes, ext)
    if (!name) return null
    byZipPath.set(key, name)
    return name
  }

  return { assets, resolve }
}

/**
 * 把一个 EPUB 章节文档拆成有序的文本块与图片块。
 * 文本块保留换行语义，图片按原书阅读顺序插入；元素 id 位置记入 anchors，供目录锚点切分。
 */
function extractEpubBlocks(html, docPath, assetCollector) {
  const root = parseHtml(String(html || ''), { comment: false })
  const body = root.querySelector('body') || root
  const blocks = []
  const anchors = new Map()
  let buffer = ''

  const flush = (role = '', level = 0) => {
    if (!buffer) return
    if (role === 'heading') {
      // 标题里的空格有意义（如「第一章 起点」），不能按正文的中文断行规则抹掉。
      const heading = normalizeText(buffer.replace(/\n+/g, ' '))
      buffer = ''
      if (!heading) return
      blocks.push({ type: 'text', text: heading, role: 'heading', level })
      return
    }
    const value = tidyExtractedText(buffer)
    buffer = ''
    if (!value) return
    blocks.push({ type: 'text', text: value })
  }

  const appendText = (raw) => {
    buffer += String(raw || '').replace(/[\s\u00a0]+/g, ' ')
  }

  const emitFigure = (node, tag) => {
    flush()
    let src = ''
    if (tag === 'img') src = node.getAttribute('src') || node.getAttribute('data-src') || ''
    if (!src) {
      const attrs = node.attributes || {}
      const key = Object.keys(attrs).find((name) => name === 'href' || name.endsWith(':href'))
      if (key) src = attrs[key]
    }
    const asset = assetCollector.resolve(docPath, src)
    if (!asset) return
    const rawAlt = cleanTitle(node.getAttribute('alt') || '', '')
    const alt = GENERIC_IMAGE_ALT.test(rawAlt) ? '' : rawAlt.slice(0, 200)
    blocks.push({ type: 'figure', asset, alt })
  }

  const walkChildren = (node) => {
    for (const child of node.childNodes || []) walk(child)
  }

  const walk = (node) => {
    if (!node) return
    if (node.nodeType === 3) {
      appendText(node.text)
      return
    }
    if (node.nodeType !== 1) return
    const tag = String(node.rawTagName || '').toLowerCase()
    if (!tag || EPUB_SKIP_TAGS.has(tag)) return
    const id = node.getAttribute('id') || node.attributes?.id
    if (id && !anchors.has(id)) anchors.set(id, blocks.length)
    if (tag === 'br') {
      buffer += '\n'
      return
    }
    if (tag === 'img' || tag === 'image') {
      emitFigure(node, tag)
      return
    }
    if (tag === 'svg') {
      for (const imageNode of node.querySelectorAll('image')) emitFigure(imageNode, 'image')
      return
    }
    if (EPUB_HEADING_TAGS.has(tag)) {
      flush()
      walkChildren(node)
      flush('heading', Number(tag[1]))
      return
    }
    if (EPUB_BLOCK_TAGS.has(tag)) {
      flush()
      walkChildren(node)
      flush()
      return
    }
    walkChildren(node)
  }

  walk(body)
  flush()
  return { blocks, anchors }
}

function parseTocTarget(href, basePath, docIndexByPath) {
  const raw = String(href || '').trim()
  if (!raw) return null
  const hashIndex = raw.indexOf('#')
  const beforeHash = hashIndex >= 0 ? raw.slice(0, hashIndex) : raw
  let fragment = hashIndex >= 0 ? raw.slice(hashIndex + 1) : ''
  try {
    fragment = decodeURIComponent(fragment)
  } catch {
    // 保留原样锚点
  }
  const filePart = beforeHash.split('?')[0]
  const baseDir = posix.dirname(basePath) === '.' ? '' : posix.dirname(basePath)
  const targetPath = filePart ? resolveZipPath(baseDir, filePart) : basePath
  const docIndex = docIndexByPath.get(targetPath.replace(/\\/g, '/').toLowerCase())
  if (docIndex === undefined) return null
  return { docIndex, fragment }
}

function directElementChildren(node, tag) {
  return (node?.childNodes || []).filter((child) => child.nodeType === 1 && String(child.rawTagName || '').toLowerCase() === tag)
}

function parseEpubNav(raw, navPath, docIndexByPath) {
  const root = parseHtml(String(raw || ''), { comment: false })
  const navNodes = root.querySelectorAll('nav')
  let tocNav = navNodes.find((node) => {
    const attrs = node.attributes || {}
    return Object.entries(attrs).some(([name, value]) => /(?:^|:)type$/.test(name) && /(^|\s)toc(\s|$)/.test(String(value)))
  })
  if (!tocNav) tocNav = navNodes[0]
  if (!tocNav) return []

  const entries = []
  const walkList = (list, depth) => {
    for (const item of directElementChildren(list, 'li')) {
      const direct = (item.childNodes || []).filter((child) => child.nodeType === 1)
      const anchor = direct.find((child) => {
        const tag = String(child.rawTagName || '').toLowerCase()
        return tag === 'a' || tag === 'span'
      })
      if (anchor) {
        const tag = String(anchor.rawTagName || '').toLowerCase()
        const link = tag === 'a' ? anchor : anchor.querySelector('a') || anchor
        const label = cleanTitle(link.textContent?.replace(/\s+/g, ' ') || '', '')
        const href = link.getAttribute('href') || anchor.getAttribute('href') || ''
        const target = parseTocTarget(href, navPath, docIndexByPath)
        if (target && label) entries.push({ ...target, label, depth })
      }
      for (const nested of directElementChildren(item, 'ol')) walkList(nested, depth + 1)
    }
  }
  const topList = directElementChildren(tocNav, 'ol')[0] || tocNav.querySelector('ol')
  if (topList) walkList(topList, 0)
  return entries
}

function parseEpubNcx(raw, ncxPath, docIndexByPath) {
  const parsed = makeXmlParser().parse(String(raw || ''))
  const ncx = parsed?.ncx || Object.values(parsed || {})[0] || {}
  const entries = []
  const walk = (points, depth) => {
    for (const point of asArray(points)) {
      const label = cleanTitle(xmlText(asArray(point?.navLabel)[0]?.text), '')
      const src = String(point?.content?.['@_src'] || '')
      const target = parseTocTarget(src, ncxPath, docIndexByPath)
      if (target && label) entries.push({ ...target, label, depth })
      if (point?.navPoint) walk(point.navPoint, depth + 1)
    }
  }
  walk(ncx?.navMap?.navPoint, 0)
  return entries
}

const EPUB_VOLUME_LABEL = /^(?:第\s*[零〇一二三四五六七八九十百千万两0-9]+\s*[部卷编册篇集]|[上中下]\s*[卷册部篇]|卷\s*[零〇一二三四五六七八九十百千万两0-9]+|(?:part|volume|book)\s+(?:\d+|[ivxlcdm]+|one|two|three|four|five|six|seven|eight|nine|ten)\b)(?:$|\s|[:：、.．])/i

/**
 * 目录里可能混着前置页（封面、目录）和「部/卷」容器：
 * 只把带子项的卷名（或只有一个根容器时）展开到下一层；普通章节即使有子节也保留为章。
 */
function selectEpubChapterEntries(entries) {
  if (!entries.length) return []
  const roots = []
  const stack = []
  for (const entry of entries) {
    const node = { ...entry, children: [] }
    while (stack.length && stack[stack.length - 1].depth >= node.depth) stack.pop()
    if (stack.length) stack[stack.length - 1].children.push(node)
    else roots.push(node)
    stack.push(node)
  }
  const flatten = (nodes, isRoot) => {
    const chosen = []
    for (const node of nodes) {
      const hasChildren = node.children.length > 0
      const isVolume = EPUB_VOLUME_LABEL.test(node.label)
      if (hasChildren && (isVolume || (isRoot && nodes.length === 1))) chosen.push(...flatten(node.children, false))
      else chosen.push(node)
    }
    return chosen
  }
  return flatten(roots, true).map(({ children, ...entry }) => entry)
}

function hasUsableBlocks(blocks) {
  return blocks.some((block) => (block.type === 'figure' && block.asset) || (block.type === 'text' && String(block.text || '').trim()))
}

function collectBlocks(docs, startDoc, startIndex, endDoc, endIndex) {
  const result = []
  const lastDoc = endDoc === null || endDoc === undefined ? docs.length - 1 : Math.min(endDoc, docs.length - 1)
  for (let docIndex = startDoc; docIndex <= lastDoc; docIndex += 1) {
    const blocks = docs[docIndex].blocks
    const from = docIndex === startDoc ? Math.max(0, startIndex) : 0
    const to = endDoc !== null && endDoc !== undefined && docIndex === endDoc
      ? Math.min(blocks.length, endIndex)
      : blocks.length
    for (let index = from; index < to; index += 1) result.push(blocks[index])
  }
  return result
}

/** 没有可用目录时：优先按正文标题的重复层级分章，退化为按 spine 文档分章并合并无标题续页。 */
function buildEpubChaptersWithoutToc(docs) {
  const headingCounts = new Map()
  for (const doc of docs) {
    for (const block of doc.blocks) {
      if (block.type === 'text' && block.role === 'heading' && block.level <= 3) {
        headingCounts.set(block.level, (headingCounts.get(block.level) || 0) + 1)
      }
    }
  }
  let splitLevel = null
  for (let level = 1; level <= 3; level += 1) {
    if ((headingCounts.get(level) || 0) >= 2) {
      splitLevel = level
      break
    }
  }
  if (splitLevel !== null) {
    const chapters = []
    let pending = []
    let current = null
    const finishCurrent = () => {
      if (!current) return
      chapters.push({ title: cleanTitle(current.title, `第 ${chapters.length + 1} 章`), blocks: current.blocks })
      current = null
    }
    for (const doc of docs) {
      for (const block of doc.blocks) {
        const isSplit = block.type === 'text' && block.role === 'heading' && block.level === splitLevel
        if (isSplit) {
          if (!current && hasUsableBlocks(pending)) chapters.push({ title: '卷首', blocks: pending })
          pending = []
          finishCurrent()
          current = { title: block.text, blocks: [block] }
        } else if (current) {
          current.blocks.push(block)
        } else {
          pending.push(block)
        }
      }
    }
    if (!current && hasUsableBlocks(pending)) chapters.push({ title: '卷首', blocks: pending })
    finishCurrent()
    if (chapters.length) return chapters
  }

  const chapters = []
  let current = null
  docs.forEach((doc) => {
    if (!doc.blocks.length) return
    const first = doc.blocks[0]
    const leading = first?.type === 'text' && first.role === 'heading' && first.level <= 3 ? first : null
    if (leading) {
      current = {
        title: cleanTitle(leading.text, '') || meaningfulDocTitle(doc.docTitle) || `第 ${chapters.length + 1} 章`,
        blocks: [...doc.blocks],
      }
      chapters.push(current)
    } else if (current) {
      current.blocks.push(...doc.blocks)
    } else {
      current = {
        title: meaningfulDocTitle(doc.docTitle) || (chapters.length === 0 ? '卷首' : `第 ${chapters.length + 1} 章`),
        blocks: [...doc.blocks],
      }
      chapters.push(current)
    }
  })
  return chapters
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
  const assetCollector = createAssetCollector(files, lookup)
  const docs = []

  for (const ref of spine) {
    const item = manifest.get(String(ref?.['@_idref'] || ''))
    if (!item) continue
    const href = String(item?.['@_href'] || '')
    const media = String(item?.['@_media-type'] || '')
    if (!href || (media && !/html|xml/i.test(media))) continue
    const docPath = resolveZipPath(opfDir, href)
    const raw = readText(docPath)
    if (raw === null) continue
    const { blocks, anchors } = extractEpubBlocks(raw, docPath, assetCollector)
    if (!blocks.length) continue
    let docTitle = ''
    try {
      const parsed = parseHtml(raw, { comment: false })
      docTitle = cleanTitle(parsed.querySelector('title')?.textContent?.replace(/\s+/g, ' '), '')
    } catch {
      docTitle = ''
    }
    docs.push({ path: docPath, blocks, anchors, docTitle })
  }
  if (!docs.length) throw new Error('EPUB 里没有可读的章节')

  const docIndexByPath = new Map(docs.map((doc, index) => [doc.path.replace(/\\/g, '/').toLowerCase(), index]))

  // 目录优先用 EPUB3 导航，其次用 EPUB2 的 NCX；两者都不可用时才按正文标题认定章节。
  let tocEntries = []
  const navItem = items.find((item) => /(^|\s)nav(\s|$)/.test(String(item?.['@_properties'] || '')))
  if (navItem?.['@_href']) {
    const navPath = resolveZipPath(opfDir, String(navItem['@_href']))
    const navRaw = readText(navPath)
    if (navRaw) tocEntries = parseEpubNav(navRaw, navPath, docIndexByPath)
  }
  if (!tocEntries.length) {
    const tocId = String(pkg?.spine?.['@_toc'] || '')
    const ncxItem = items.find((item) => String(item?.['@_id'] || '') === tocId)
      || items.find((item) => /dtbncx/i.test(String(item?.['@_media-type'] || '')))
    const ncxPath = ncxItem?.['@_href'] ? resolveZipPath(opfDir, String(ncxItem['@_href'])) : names.find((name) => name.toLowerCase().endsWith('.ncx')) || ''
    const ncxRaw = ncxPath ? readText(ncxPath) : null
    if (ncxRaw) tocEntries = parseEpubNcx(ncxRaw, ncxPath, docIndexByPath)
  }

  let chapters = []
  const selected = selectEpubChapterEntries(tocEntries.filter((entry) => entry.docIndex >= 0 && entry.label))
  if (selected.length) {
    const positioned = selected.map((entry) => {
      const doc = docs[entry.docIndex]
      const start = entry.fragment && doc.anchors.has(entry.fragment) ? doc.anchors.get(entry.fragment) : 0
      return { ...entry, start }
    }).sort((a, b) => a.docIndex - b.docIndex || a.start - b.start)
    let boundaries = []
    const seenPositions = new Set()
    for (const entry of positioned) {
      const positionKey = `${entry.docIndex}:${entry.start}`
      if (seenPositions.has(positionKey)) continue
      seenPositions.add(positionKey)
      boundaries.push(entry)
    }
    // OPF 的 guide 若标明正文起点，就把起点之前的封面、目录页、扉页、插页合并为「卷首」。
    const guideTextRef = asArray(pkg?.guide?.reference).find((ref) => String(ref?.['@_type'] || '').toLowerCase() === 'text')
    if (guideTextRef?.['@_href'] && boundaries.length) {
      const mainTarget = parseTocTarget(String(guideTextRef['@_href']), opfPath, docIndexByPath)
      if (mainTarget) {
        const mainDoc = docs[mainTarget.docIndex]
        const mainStart = mainTarget.fragment && mainDoc.anchors.has(mainTarget.fragment) ? mainDoc.anchors.get(mainTarget.fragment) : 0
        const hitsBoundary = boundaries.some((entry) => entry.docIndex === mainTarget.docIndex && entry.start === mainStart)
        const afterMain = boundaries.filter((entry) => entry.docIndex > mainTarget.docIndex || (entry.docIndex === mainTarget.docIndex && entry.start >= mainStart))
        if (hitsBoundary && afterMain.length) {
          boundaries = afterMain
          const frontBlocks = collectBlocks(docs, 0, 0, mainTarget.docIndex, mainStart)
          if (hasUsableBlocks(frontBlocks)) chapters.push({ title: '卷首', blocks: frontBlocks })
        }
      }
    }
    if (boundaries.length) {
      if (!chapters.length) {
        const first = boundaries[0]
        const frontBlocks = collectBlocks(docs, 0, 0, first.docIndex, first.start)
        if (hasUsableBlocks(frontBlocks)) chapters.push({ title: '卷首', blocks: frontBlocks })
      }
      for (let index = 0; index < boundaries.length; index += 1) {
        const entry = boundaries[index]
        const next = boundaries[index + 1] || null
        const blocks = collectBlocks(
          docs,
          entry.docIndex,
          entry.start,
          next ? next.docIndex : null,
          next ? next.start : null,
        )
        if (!hasUsableBlocks(blocks)) continue
        let chapterTitle = cleanTitle(entry.label, '')
        if (!chapterTitle) {
          const heading = blocks.find((block) => block.type === 'text' && block.role === 'heading')
          chapterTitle = cleanTitle(heading?.text, '') || meaningfulDocTitle(docs[entry.docIndex].docTitle) || `第 ${chapters.length + 1} 章`
        }
        chapters.push({ title: chapterTitle, blocks })
      }
    }
  }
  if (!chapters.length || !chapters.some((chapter) => chapter.blocks.some((block) => block.type === 'text' && block.text))) {
    chapters = buildEpubChaptersWithoutToc(docs)
  }
  return { title, author, chapters, assets: assetCollector.assets }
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
    const pageTexts = []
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
      pageTexts.push(text)
    }
    if (!pageTexts.some(Boolean)) {
      throw new Error('这个 PDF 没有可提取的文字，可能是扫描件。请先做 OCR，再导入 PDF。')
    }
    const chapters = await buildPdfChapters(doc, pageTexts)
    if (!chapters.length) {
      chapters.push(...pageTexts.map((text, index) => ({ title: `第 ${index + 1} 页`, text })).filter((chapter) => chapter.text))
    }
    return { title, author, chapters }
  } finally {
    await doc.destroy()
  }
}

/** PDF 有书签大纲时按大纲分章（同类目录合并子书签），否则按页。 */
async function buildPdfChapters(doc, pageTexts) {
  let outline = null
  try {
    outline = await doc.getOutline()
  } catch {
    outline = null
  }
  if (!Array.isArray(outline) || !outline.length) return []
  const resolvePageIndex = async (dest) => {
    try {
      const target = typeof dest === 'string' ? await doc.getDestination(dest) : dest
      if (!Array.isArray(target) || !target[0]) return null
      const ref = target[0]
      if (typeof ref === 'number') return ref
      return await doc.getPageIndex(ref)
    } catch {
      return null
    }
  }
  const collect = async (nodes, depth, out) => {
    for (const node of asArray(nodes)) {
      if (!node || typeof node !== 'object') continue
      const title = cleanTitle(node.title, '')
      // 只标 [1]、12 这类编号的书签通常是脚注/尾注，不能拿来分章。
      const usableTitle = title && !/^\[?\d+\]?\.?$/.test(title)
      const pageIndex = usableTitle ? await resolvePageIndex(node.dest) : null
      if (usableTitle && Number.isInteger(pageIndex) && pageIndex >= 0 && pageIndex < pageTexts.length) {
        out.push({ title, pageIndex, depth })
      }
      if (Array.isArray(node.items) && node.items.length) await collect(node.items, depth + 1, out)
    }
  }
  const all = []
  await collect(outline, 0, all)
  if (!all.length) return []
  // 与 EPUB 目录同样：跳过前置页，只把「第一卷…」这类卷名容器展开到章级。
  const top = selectEpubChapterEntries(all.map((entry) => ({ ...entry, label: entry.title })))
  if (new Set(top.map((entry) => entry.pageIndex)).size < 2) return []
  top.sort((a, b) => a.pageIndex - b.pageIndex)
  const unique = []
  for (const entry of top) {
    if (unique.length && unique[unique.length - 1].pageIndex === entry.pageIndex) continue
    unique.push(entry)
  }
  const chapters = []
  if (unique[0].pageIndex > 0) {
    const frontText = pageTexts.slice(0, unique[0].pageIndex).filter(Boolean).join('\n\n')
    if (frontText) chapters.push({ title: '卷首', text: frontText })
  }
  for (let index = 0; index < unique.length; index += 1) {
    const start = unique[index].pageIndex
    const end = index + 1 < unique.length ? unique[index + 1].pageIndex : pageTexts.length
    const text = pageTexts.slice(start, end).filter(Boolean).join('\n\n')
    if (text) chapters.push({ title: cleanTitle(unique[index].title, `第 ${index + 1} 章`), text })
  }
  return chapters
}

/**
 * 把上传的一本书变成统一的章节结构。格式由文件扩展名决定。
 * EPUB 章节带 blocks（图文顺序）与 assets（图片字节）；其余格式为纯文本章节。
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

  const chapters = []
  for (const chapter of parsed.chapters) {
    let text = ''
    let blocks = []
    if (Array.isArray(chapter.blocks) && chapter.blocks.length) {
      for (const block of chapter.blocks) {
        if (block?.type === 'figure' && block.asset) {
          blocks.push({ type: 'figure', asset: String(block.asset), alt: cleanTitle(block.alt, '') })
        } else if (block?.type === 'text') {
          const value = normalizeText(block.text)
          if (value) blocks.push({ type: 'text', text: value })
        }
      }
      text = blocks.filter((block) => block.type === 'text').map((block) => block.text).join('\n')
    } else {
      text = normalizeText(chapter.text)
    }
    if (!text && !blocks.some((block) => block.type === 'figure')) continue
    const nextChapter = {
      id: `c${chapters.length + 1}`,
      title: cleanTitle(chapter.title, `第 ${chapters.length + 1} 章`),
      text,
    }
    if (blocks.length) nextChapter.blocks = blocks
    chapters.push(nextChapter)
  }
  if (!chapters.length || countCharacters(chapters) === 0) throw new Error('这本书没有可读的文字。')
  return {
    title: cleanTitle(parsed.title, baseTitle(filename)),
    author: cleanTitle(parsed.author, ''),
    sourceFormat,
    chapters,
    charCount: countCharacters(chapters),
    assets: parsed.assets && typeof parsed.assets === 'object' ? parsed.assets : {},
  }
}

export const parserInternals = {
  decodeText, splitAtLines, splitMarkdown, chapterHeading, htmlToText, stripMarkdown,
  extractEpubBlocks, chooseMarkdownChapterLevel, parseEpubNav, parseEpubNcx, selectEpubChapterEntries,
}
