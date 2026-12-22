// 读书台前端模块：注册侧边栏入口与主阅读面板，支持导入图书、分章阅读、划词 AI 提问、记笔记与导出记录包。
window.__ModuleLoader__.load({
  id: '@local/dsh-book-reader',
  factory(require) {
    const React = require('react')
    const h = React.createElement

    const PANEL_ID = 'book-reader'
    const NS = 'dshBookReader'
    const API_PREFIX = '/api/dsh-book-reader'
    const IMPORTABLE_EXTENSIONS = ['.txt', '.text', '.md', '.markdown', '.epub', '.pdf', '.json']
    // 后端请求体上限 120 MB，图书要转成 Base64 传输，原始文件留出余量后限制在 85 MB。
    const MAX_IMPORT_FILE_BYTES = 85 * 1024 * 1024
    const MAX_IMPORT_FILE_MB = Math.floor(MAX_IMPORT_FILE_BYTES / (1024 * 1024))
    const CURRENT_PARSE_VERSION = 2

    const ZH_DICT = {
      panelTitle: '读书台',
      headerSubtitle: '把桌面文件拖进窗口，或点「导入图书 / 记录包」添加图书；阅读时划选段落问 AI、记笔记，也能导入别人带笔记和答疑的记录包继续改',
      importBtn: '导入图书 / 记录包',
      importingBtn: '正在导入…',
      exportAllBtn: '导出全部已读完',
      sidePanelShow: '答疑与笔记 ({count})',
      sidePanelHide: '收起答疑与笔记',
      sidePanelHint: '展开或收起右侧的答疑与笔记，正文会自动变宽',
      statBooks: '藏书 {count} 本',
      statFinished: '已读完 {count} 本',
      statNotes: '笔记 {count} 条',
      statQuestions: '答疑 {count} 条',
      emptyTitle: '书架还是空的',
      emptyDesc: '支持导入 TXT、Markdown、EPUB 与文字版 PDF，也能导入别人导出的 .reading-record.json 读书记录包——它会带着对方的笔记和 AI 答疑一起成为书架上的一本书。',
      emptyStep1: '1. 把图书文件拖进窗口，或点「导入图书 / 记录包」',
      emptyStep2: '2. 阅读时划选任意段落，一键问 AI 或记笔记',
      emptyStep3: '3. 标记读完后导出记录包，别人也能导入你的想法继续读',
      statusFinished: '已读完',
      statusReading: '阅读中',
      metaChaptersChars: '{chapters} 章 · 约 {chars} 字',
      metaProgress: '进度 {percent}%',
      metaNotesQuestions: '{notes} 条笔记 · {questions} 条答疑',
      readStartBtn: '开始阅读',
      readContinueBtn: '继续阅读',
      readReviewBtn: '翻阅原书',
      exportRecordBtn: '导出记录包',
      downloadJsonBtn: '下载 JSON',
      removeBtn: '移除',
      confirmRemoveBtn: '确认移除',
      cancelBtn: '取消',
      backToShelf: '← 返回书架',
      tocToggleShow: '展开目录',
      tocToggleHide: '收起目录',
      tocTitle: '章节目录',
      markFinishedBtn: '标记读完',
      reopenBookBtn: '改回在读',
      prevChapter: '← 上一章',
      nextChapter: '下一章 →',
      chapterProgress: '第 {current} / {total} 章',
      selectionLabel: '已划选原文（{count} 字）',
      askSelectionBtn: '问 AI 这段话',
      noteSelectionBtn: '摘录并记笔记',
      clearSelectionBtn: '清除选段',
      selectionHint: '提示：用鼠标在正文中划选任意不懂的句子，可直接针对选段提问或摘录批注。',
      tabAi: 'AI 答疑 ({count})',
      tabNotes: '读书笔记 ({count})',
      filterCurrentChapter: '仅看本章',
      filterAllChapters: '看全书',
      activeQuoteTitle: '关联原文片段',
      modelLabel: '当前模型：{model}',
      modelUnset: '未检测到默认模型（请在 DSH 设置中选择）',
      questionPlaceholder: '输入你对这段文字（或本章内容）的疑问，按 Cmd/Ctrl + Enter 发送…',
      askSubmitBtn: '向 AI 提问',
      askingSubmitBtn: 'AI 正在思考…',
      notePlaceholder: '写下你的理解、批注或读书体会（已划选原文时也可留空仅作摘录）…',
      noteSearchPlaceholder: '搜索读书笔记…',
      noteSearchClear: '清空搜索',
      noteSearchCount: '找到 {count} 条笔记',
      noteSearchEmpty: '没有找到匹配的笔记。',
      noteDetailBack: '← 返回笔记',
      saveNoteBtn: '保存笔记',
      savingNoteBtn: '保存中…',
      noQuestionsYet: '还没有提问记录。划选正文里不懂的地方，让 AI 结合上下文帮你拆解。',
      noNotesYet: '还没有读书笔记。划选正文句子或直接在上方输入即可记录。',
      locateInBook: '定位原文',
      saveQaAsNote: '转为笔记',
      deleteItem: '删除',
      importRecordBadge: '带他人笔记',
      fromRecordBadge: '来自记录包',
      editNoteBtn: '编辑',
      saveEditBtn: '保存修改',
      cancelEditBtn: '取消',
      exportedBannerSingle: '已导出《{title}》记录包：{path}',
      exportedBannerMulti: '已导出 {count} 本已读完图书至：{dir}',
      importedBanner: '已添加 {count} 本书到书架。',
      upgradedBanner: '已按新版重新排版《{title}》，插图和章节已更新，阅读进度和笔记已保留。',
      upgradedBannerMany: '已按新版重新排版 {count} 本书，插图和章节已更新，进度和笔记已保留。',
      updateLayoutBtn: '更新图文排版',
      upgradeBtnHint: '选择这本书的原始文件重新排版：恢复书内插图、按目录整理章节，阅读进度和笔记会保留。',
      legacyLayoutHint: '这本书是旧版解析的：书内插图没有显示，章节也可能零碎。点「更新图文排版」选择原书文件即可修复，进度和笔记会保留。',
      busyUpgrading: '正在重新排版，整理章节和插图…',
      figureAlt: '书内插图',
      unsupportedFile: '不支持的格式，请选择 TXT、Markdown、EPUB、文字版 PDF 或读书记录包。',
      emptyFile: '这个文件是空的，没有内容可导入。',
      oversizeFile: '文件超过 {limit} MB，太大了，暂时无法导入。',
      dropOverlayTitle: '松开鼠标，添加图书',
      dropOverlayHint: '支持 TXT / Markdown / EPUB / 文字版 PDF，也能添加读书记录包',
      dismissBtn: '关闭',
      busyImporting: '正在解析并导入图书…',
      busyAsking: '正在结合章节上下文向 AI 请教…',
      busyExporting: '正在生成标准读书记录包…',
      qaConvertedNote: '【AI 答疑整理】问：{q}\n答：{a}',
    }

    const EN_DICT = {
      panelTitle: 'Book reader',
      headerSubtitle: 'Drop files from your desktop into this window, or use the button, to add books and reading-record bundles; select passages to ask AI and take notes',
      importBtn: 'Import book / bundle',
      importingBtn: 'Importing…',
      exportAllBtn: 'Export all finished',
      sidePanelShow: 'Q&A and notes ({count})',
      sidePanelHide: 'Hide Q&A and notes',
      sidePanelHint: 'Show or hide the Q&A and notes panel so the text can use more space',
      statBooks: '{count} books',
      statFinished: '{count} finished',
      statNotes: '{count} notes',
      statQuestions: '{count} Q&As',
      emptyTitle: 'Your bookshelf is empty',
      emptyDesc: 'Import TXT, Markdown, EPUB, or text-layer PDF books — or someone\'s .reading-record.json bundle, which joins your shelf as a book with their notes and AI Q&As.',
      emptyStep1: '1. Drag book files into this window, or click Import',
      emptyStep2: '2. Select any passage to ask AI or save a note',
      emptyStep3: '3. Mark finished and export so others can import your notes and keep going',
      statusFinished: 'Finished',
      statusReading: 'Reading',
      metaChaptersChars: '{chapters} ch · {chars} chars',
      metaProgress: '{percent}% read',
      metaNotesQuestions: '{notes} notes · {questions} Q&As',
      readStartBtn: 'Start reading',
      readContinueBtn: 'Continue',
      readReviewBtn: 'Open book',
      exportRecordBtn: 'Export bundle',
      downloadJsonBtn: 'Download JSON',
      removeBtn: 'Remove',
      confirmRemoveBtn: 'Confirm remove',
      cancelBtn: 'Cancel',
      backToShelf: '← Bookshelf',
      tocToggleShow: 'Show contents',
      tocToggleHide: 'Hide contents',
      tocTitle: 'Contents',
      markFinishedBtn: 'Mark finished',
      reopenBookBtn: 'Mark reading',
      prevChapter: '← Previous',
      nextChapter: 'Next →',
      chapterProgress: 'Chapter {current} of {total}',
      selectionLabel: 'Selected excerpt ({count} chars)',
      askSelectionBtn: 'Ask AI about selection',
      noteSelectionBtn: 'Save note with quote',
      clearSelectionBtn: 'Clear',
      selectionHint: 'Tip: Highlight any sentence in the chapter to ask AI or attach an exact quote to your note.',
      tabAi: 'AI Q&A ({count})',
      tabNotes: 'Notes ({count})',
      filterCurrentChapter: 'This chapter',
      filterAllChapters: 'Whole book',
      activeQuoteTitle: 'Linked passage',
      modelLabel: 'Model: {model}',
      modelUnset: 'No default model selected in DSH settings',
      questionPlaceholder: 'Ask a question about the selected passage or chapter (Cmd/Ctrl + Enter to send)…',
      askSubmitBtn: 'Ask AI',
      askingSubmitBtn: 'Thinking…',
      notePlaceholder: 'Write your thoughts or annotation (optional when an excerpt is selected)…',
      noteSearchPlaceholder: 'Search notes…',
      noteSearchClear: 'Clear search',
      noteSearchCount: '{count} matching notes',
      noteSearchEmpty: 'No notes match that search.',
      noteDetailBack: '← Back to notes',
      saveNoteBtn: 'Save note',
      savingNoteBtn: 'Saving…',
      noQuestionsYet: 'No questions yet. Highlight a confusing passage and ask AI to explain it in context.',
      noNotesYet: 'No notes yet. Highlight text or write a note above.',
      locateInBook: 'Locate',
      saveQaAsNote: 'Save as note',
      deleteItem: 'Delete',
      importRecordBadge: 'With shared notes',
      fromRecordBadge: 'From shared bundle',
      editNoteBtn: 'Edit',
      saveEditBtn: 'Save changes',
      cancelEditBtn: 'Cancel',
      exportedBannerSingle: 'Exported "{title}" bundle: {path}',
      exportedBannerMulti: 'Exported {count} finished books to: {dir}',
      importedBanner: 'Added {count} books to your shelf.',
      upgradedBanner: 'Re-typeset "{title}" with the new layout. Illustrations and chapters are updated; your progress and notes are kept.',
      upgradedBannerMany: 'Re-typeset {count} books with the new layout. Illustrations and chapters are updated; progress and notes are kept.',
      updateLayoutBtn: 'Refresh layout',
      upgradeBtnHint: 'Choose the original file for this book to restore illustrations and organize chapters by its contents. Progress and notes are kept.',
      legacyLayoutHint: 'This book was parsed by the old version: illustrations are missing and chapters may be fragmented. Click "Refresh layout" and choose the original file; progress and notes are kept.',
      busyUpgrading: 'Re-typesetting chapters and illustrations…',
      figureAlt: 'Illustration',
      unsupportedFile: 'Unsupported format. Choose TXT, Markdown, EPUB, a text-layer PDF, or a reading-record bundle.',
      emptyFile: 'This file is empty, so there is nothing to import.',
      oversizeFile: 'This file is larger than {limit} MB and cannot be imported right now.',
      dropOverlayTitle: 'Drop to add books',
      dropOverlayHint: 'TXT / Markdown / EPUB / text-layer PDF, or a reading-record bundle',
      dismissBtn: 'Dismiss',
      busyImporting: 'Parsing and importing book…',
      busyAsking: 'Asking AI with chapter context…',
      busyExporting: 'Generating reading record bundle…',
      qaConvertedNote: '[AI Q&A] Q: {q}\nA: {a}',
    }

    /** 分块把字节数组编码成 Base64，避免大文件展开参数时栈溢出。 */
    function bytesToBase64(bytes) {
      const chunkSize = 0x8000
      const parts = []
      for (let i = 0; i < bytes.length; i += chunkSize) {
        const sub = bytes.subarray(i, i + chunkSize)
        parts.push(String.fromCharCode.apply(null, sub))
      }
      return btoa(parts.join(''))
    }

    /** 触发浏览器下载导出的 JSON 记录包，不向 document.body 挂载残留节点。 */
    function downloadBundleJson(filename, bundle) {
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      try {
        const link = document.createElement('a')
        link.href = url
        link.download = filename || 'reading-record.json'
        link.click()
      } finally {
        setTimeout(() => URL.revokeObjectURL(url), 1000)
      }
    }

    /** 书内插图的同源地址，由读书台后端按书号和资源名读取。 */
    function assetUrl(bookId, asset) {
      return new URL(`${API_PREFIX}/asset/${encodeURIComponent(bookId)}/${encodeURIComponent(asset)}`, document.baseURI).toString()
    }

    /** 调用宿主读书台接口，失败时直接抛出清晰错误。 */
    async function callApi(action, payload = {}) {
      const endpoint = new URL(`${API_PREFIX}/${action}`, document.baseURI).toString()
      const res = await fetch(endpoint, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      })
      let data = null
      try {
        data = await res.json()
      } catch {
        throw new Error(`服务返回异常（HTTP ${res.status}）`)
      }
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || `操作失败（HTTP ${res.status}）`)
      }
      return data
    }

    /** 将章节文本切分为带精确字符起止偏移的段落，用于原文定位与划词偏移计算。 */
    function splitChapterParagraphs(text) {
      const raw = String(text || '')
      const lines = raw.split('\n')
      const list = []
      let offset = 0
      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i]
        const start = offset
        const end = offset + line.length
        offset = end + 1
        if (line.trim().length > 0) {
          list.push({ index: list.length, text: line, start, end })
        }
      }
      return list
    }

    /** 计算 DOM Range 端点在某个带 data-start 段落内的字符偏移。 */
    function resolveBoundaryOffset(container, nodeOffset, articleEl) {
      let node = container
      while (node && node !== articleEl) {
        if (node.nodeType === 1 && node.dataset && node.dataset.start !== undefined) {
          const paraStart = Number(node.dataset.start) || 0
          const preRange = document.createRange()
          preRange.selectNodeContents(node)
          try {
            preRange.setEnd(container, nodeOffset)
            return paraStart + preRange.toString().length
          } catch {
            return paraStart
          }
        }
        node = node.parentNode
      }
      return null
    }

    function formatShortTime(iso) {
      if (!iso) return ''
      const d = new Date(iso)
      if (Number.isNaN(d.getTime())) return ''
      const pad = (n) => String(n).padStart(2, '0')
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
    }

    function formatFormatBadge(fmt) {
      const map = { txt: 'TXT', markdown: 'MD', epub: 'EPUB', pdf: 'PDF', record: '记录包' }
      return map[fmt] || String(fmt || '').toUpperCase()
    }

    /** 笔记搜索结果缩略文本：围绕命中词取前后一小段，找不到就取开头。 */
    function noteSnippet(note, query) {
      const lower = String(query || '').toLowerCase()
      for (const text of [note.content, note.quote, note.chapterTitle].map((value) => String(value || ''))) {
        const idx = text.toLowerCase().indexOf(lower)
        if (idx < 0) continue
        const start = Math.max(0, idx - 18)
        const end = Math.min(text.length, idx + lower.length + 46)
        return `${start > 0 ? '…' : ''}${text.slice(start, end)}${end < text.length ? '…' : ''}`
      }
      return String(note.content || note.quote || '').slice(0, 64)
    }

    const STYLES = `
.dbr-root {
  position: relative;
  display: flex;
  flex-direction: column;
  height: 100%;
  width: 100%;
  box-sizing: border-box;
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  overflow: hidden;
}
.dbr-drop-overlay {
  position: absolute;
  inset: 0;
  z-index: 30;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 24px;
  background: color-mix(in srgb, var(--dsw-alias-bg-base) 78%, transparent);
  pointer-events: none;
}
.dbr-drop-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  width: min(440px, 100%);
  box-sizing: border-box;
  padding: 36px 28px;
  border-radius: 16px;
  border: 2px dashed var(--dsw-alias-brand-primary);
  background: var(--dsw-alias-bg-layer-1);
  text-align: center;
}
.dbr-drop-title {
  font-size: 17px;
  font-weight: 600;
  line-height: 1.4;
  color: var(--dsw-alias-label-primary);
}
.dbr-drop-hint {
  font-size: 13px;
  line-height: 1.5;
  color: var(--dsw-alias-label-secondary);
}
.dbr-progress-track {
  position: relative;
  height: 3px;
  width: 100%;
  background: transparent;
  overflow: hidden;
  flex: none;
}
.dbr-progress-track.is-active {
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 16%, transparent);
}
.dbr-progress-bar {
  position: absolute;
  top: 0;
  bottom: 0;
  width: 36%;
  background: var(--dsw-alias-brand-primary);
  border-radius: 999px;
  animation: dbr-indeterminate 1.25s ease-in-out infinite;
}
@keyframes dbr-indeterminate {
  0% { left: -36%; }
  100% { left: 100%; }
}
.dbr-head {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 28px clamp(20px, 3.5vw, 40px) 16px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-base);
}
.dbr-head-main {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.dbr-title-row {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.dbr-title {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
  line-height: 1.3;
  color: var(--dsw-alias-label-primary);
}
.dbr-subtitle {
  margin: 0;
  font-size: 13px;
  line-height: 1.45;
  color: var(--dsw-alias-label-secondary);
}
.dbr-head-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.dbr-btn {
  appearance: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 32px;
  padding: 0 12px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: background 120ms ease, border-color 120ms ease;
  white-space: nowrap;
}
.dbr-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
.dbr-btn-primary {
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 18%, var(--dsw-alias-bg-layer-1));
  border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 55%, var(--dsw-alias-border-l2));
}
.dbr-btn-success {
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 16%, var(--dsw-alias-bg-layer-1));
  border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 50%, var(--dsw-alias-border-l2));
}
.dbr-btn-danger {
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 15%, var(--dsw-alias-bg-layer-1));
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 50%, var(--dsw-alias-border-l2));
}
.dbr-btn-sm {
  height: 26px;
  padding: 0 9px;
  font-size: 12px;
  border-radius: 6px;
}
@media (hover: hover) {
  .dbr-btn:not(:disabled):hover {
    background: var(--dsw-alias-bg-layer-2);
  }
  .dbr-btn-primary:not(:disabled):hover {
    background: color-mix(in srgb, var(--dsw-alias-brand-primary) 26%, var(--dsw-alias-bg-layer-2));
  }
  .dbr-book-card:hover {
    border-color: var(--dsw-alias-border-l2);
  }
  .dbr-toc-item:hover {
    background: var(--dsw-alias-bg-layer-2);
  }
}
.dbr-banner {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 12px clamp(20px, 3.5vw, 40px) 0;
  padding: 10px 14px;
  border-radius: 10px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-layer-1);
  font-size: 13px;
}
.dbr-banner-error {
  border-color: color-mix(in srgb, var(--dsw-alias-state-error-primary) 55%, var(--dsw-alias-border-l2));
  background: color-mix(in srgb, var(--dsw-alias-state-error-primary) 10%, var(--dsw-alias-bg-layer-1));
}
.dbr-banner-success {
  border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 55%, var(--dsw-alias-border-l2));
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 10%, var(--dsw-alias-bg-layer-1));
}
.dbr-banner-info {
  border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 45%, var(--dsw-alias-border-l2));
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 8%, var(--dsw-alias-bg-layer-1));
}
.dbr-banner-text {
  min-width: 0;
  word-break: break-all;
}
.dbr-banner-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
}
.dbr-shelf-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 20px clamp(20px, 3.5vw, 40px) 40px;
}
.dbr-shelf-inner {
  max-width: 1040px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 18px;
}
.dbr-stats-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.dbr-pill {
  display: inline-flex;
  align-items: center;
  height: 24px;
  padding: 0 10px;
  border-radius: 999px;
  font-size: 12px;
  background: var(--dsw-alias-bg-layer-1);
  border: 1px solid var(--dsw-alias-border-l1);
  color: var(--dsw-alias-label-secondary);
}
.dbr-pill-finished {
  color: var(--dsw-alias-label-primary);
  border-color: color-mix(in srgb, var(--dsw-alias-state-success-primary) 55%, var(--dsw-alias-border-l1));
  background: color-mix(in srgb, var(--dsw-alias-state-success-primary) 14%, var(--dsw-alias-bg-layer-1));
}
.dbr-pill-reading {
  color: var(--dsw-alias-label-primary);
  border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 45%, var(--dsw-alias-border-l1));
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 12%, var(--dsw-alias-bg-layer-1));
}
.dbr-empty {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 12px;
  padding: 28px;
  border-radius: 14px;
  border: 1px dashed var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-layer-1);
}
.dbr-empty h3 {
  margin: 0;
  font-size: 17px;
  font-weight: 600;
}
.dbr-empty p {
  margin: 0;
  font-size: 13px;
  line-height: 1.6;
  color: var(--dsw-alias-label-secondary);
  max-width: 640px;
}
.dbr-empty-steps {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  margin-top: 4px;
}
.dbr-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: 14px;
}
.dbr-book-card {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 14px;
  padding: 16px;
  border-radius: 12px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
  transition: border-color 120ms ease;
}
.dbr-card-top {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.dbr-card-badges {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.dbr-book-title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  line-height: 1.4;
  word-break: break-word;
}
.dbr-book-author {
  margin: 0;
  font-size: 12px;
  color: var(--dsw-alias-label-secondary);
}
.dbr-card-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 12px;
  font-size: 12px;
  color: var(--dsw-alias-label-secondary);
}
.dbr-meter {
  height: 5px;
  width: 100%;
  border-radius: 999px;
  background: var(--dsw-alias-bg-layer-2);
  overflow: hidden;
}
.dbr-meter-fill {
  height: 100%;
  border-radius: 999px;
  background: var(--dsw-alias-brand-primary);
}
.dbr-meter-fill.is-finished {
  background: var(--dsw-alias-state-success-primary);
}
.dbr-card-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.dbr-reader-head {
  padding: 14px clamp(16px, 2.5vw, 28px) 12px;
}
.dbr-reader-shell {
  flex: 1;
  min-height: 0;
  display: grid;
  grid-template-columns: 200px minmax(0, 1fr) minmax(280px, 310px);
  overflow: hidden;
}
.dbr-reader-shell.is-toc-hidden {
  grid-template-columns: minmax(0, 1fr) minmax(280px, 310px);
}
.dbr-reader-shell.is-side-hidden {
  grid-template-columns: 200px minmax(0, 1fr);
}
.dbr-reader-shell.is-toc-hidden.is-side-hidden {
  grid-template-columns: minmax(0, 1fr);
}
@media (max-width: 1024px) {
  .dbr-reader-shell,
  .dbr-reader-shell.is-toc-hidden {
    grid-template-columns: minmax(0, 1fr) minmax(260px, 300px);
  }
  .dbr-reader-shell.is-side-hidden,
  .dbr-reader-shell.is-toc-hidden.is-side-hidden {
    grid-template-columns: minmax(0, 1fr);
  }
  .dbr-toc-col {
    display: none;
  }
}
@media (max-width: 760px) {
  .dbr-reader-shell,
  .dbr-reader-shell.is-toc-hidden,
  .dbr-reader-shell.is-side-hidden,
  .dbr-reader-shell.is-toc-hidden.is-side-hidden {
    display: flex;
    flex-direction: column;
    overflow-y: auto;
  }
}
.dbr-toc-col {
  display: flex;
  flex-direction: column;
  min-height: 0;
  border-right: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-specific-sidebar-fill);
}
.dbr-col-header {
  flex: none;
  padding: 12px 14px;
  font-size: 12px;
  font-weight: 600;
  color: var(--dsw-alias-label-secondary);
  border-bottom: 1px solid var(--dsw-alias-border-l1);
}
.dbr-toc-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 8px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.dbr-toc-item {
  appearance: none;
  width: 100%;
  text-align: left;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 13px;
  line-height: 1.4;
  cursor: pointer;
}
.dbr-toc-item.is-active {
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 14%, var(--dsw-alias-bg-layer-1));
  border-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 45%, var(--dsw-alias-border-l1));
  font-weight: 600;
}
.dbr-main-col {
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
  background: var(--dsw-alias-bg-base);
}
.dbr-selection-bar {
  flex: none;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 8px 16px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
  font-size: 12px;
  color: var(--dsw-alias-label-secondary);
}
.dbr-selection-bar.has-selection {
  background: color-mix(in srgb, var(--dsw-alias-brand-primary) 11%, var(--dsw-alias-bg-layer-1));
  border-bottom-color: color-mix(in srgb, var(--dsw-alias-brand-primary) 40%, var(--dsw-alias-border-l1));
  color: var(--dsw-alias-label-primary);
}
.dbr-article-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 24px clamp(20px, 3vw, 48px) 56px;
}
.dbr-article-wrap {
  width: 100%;
  max-width: 820px;
  margin: 0 auto;
}
.dbr-chapter-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 22px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
}
.dbr-chapter-title {
  margin: 0;
  font-size: 24px;
  font-weight: 600;
  line-height: 1.4;
}
.dbr-chapter-step {
  font-size: 12px;
  color: var(--dsw-alias-label-secondary);
  white-space: nowrap;
}
.dbr-article {
  font-size: 18px;
  line-height: 1.9;
  color: var(--dsw-alias-label-primary);
  user-select: text;
}
.dbr-para {
  margin: 0 0 16px;
  padding: 2px 4px;
  border-radius: 6px;
  white-space: pre-wrap;
  word-break: break-word;
}
.dbr-para.is-located {
  background: color-mix(in srgb, var(--dsw-alias-state-warn-primary) 18%, transparent);
  outline: 1px solid color-mix(in srgb, var(--dsw-alias-state-warn-primary) 50%, transparent);
}
.dbr-figure {
  margin: 18px 0;
  padding: 0;
  text-align: center;
}
.dbr-figure-img {
  display: block;
  max-width: 100%;
  height: auto;
  margin: 0 auto;
  border-radius: 6px;
  background: var(--dsw-alias-bg-layer-1);
  user-select: none;
}
.dbr-chapter-nav {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-top: 28px;
  padding-top: 16px;
  border-top: 1px solid var(--dsw-alias-border-l1);
}
.dbr-side-col {
  display: flex;
  flex-direction: column;
  min-height: 0;
  border-left: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
}
.dbr-tabs {
  flex: none;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--dsw-alias-border-l1);
}
.dbr-tab {
  flex: 1;
  height: 30px;
  border-radius: 7px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--dsw-alias-label-secondary);
  font-family: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.dbr-tab.is-active {
  background: var(--dsw-alias-bg-layer-2);
  border-color: var(--dsw-alias-border-l2);
  color: var(--dsw-alias-label-primary);
}
.dbr-side-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.dbr-composer {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  border-radius: 10px;
  border: 1px solid var(--dsw-alias-border-l2);
  background: var(--dsw-alias-bg-base);
}
.dbr-quote-box {
  padding: 8px 10px;
  border-radius: 7px;
  border-left: 3px solid var(--dsw-alias-brand-primary);
  background: var(--dsw-alias-bg-layer-1);
  font-size: 12px;
  line-height: 1.5;
  color: var(--dsw-alias-label-secondary);
  max-height: 88px;
  overflow-y: auto;
  white-space: pre-wrap;
}
.dbr-textarea {
  width: 100%;
  min-height: 74px;
  box-sizing: border-box;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-layer-1);
  color: var(--dsw-alias-label-primary);
  font-family: inherit;
  font-size: 13px;
  line-height: 1.5;
  resize: vertical;
}
@media (pointer: coarse) {
  .dbr-textarea {
    font-size: 16px;
  }
}
.dbr-textarea:focus {
  outline: none;
  border-color: var(--dsw-alias-brand-primary);
}
.dbr-composer-foot {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
}
.dbr-model-hint {
  font-size: 11px;
  color: var(--dsw-alias-label-secondary);
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.dbr-filter-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}
.dbr-entry-card {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 11px;
  border-radius: 10px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-base);
}
.dbr-entry-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
  color: var(--dsw-alias-label-secondary);
}
.dbr-entry-tags {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  min-width: 0;
}
.dbr-entry-q {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.45;
}
.dbr-entry-a {
  margin: 0;
  font-size: 13px;
  line-height: 1.65;
  white-space: pre-wrap;
  word-break: break-word;
  color: var(--dsw-alias-label-primary);
}
.dbr-entry-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.dbr-muted-note {
  font-size: 12px;
  line-height: 1.55;
  color: var(--dsw-alias-label-secondary);
  padding: 12px 6px;
}
.dbr-note-search {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 4px 8px;
}
.dbr-note-search-input {
  flex: 1;
  min-width: 0;
  box-sizing: border-box;
  padding: 6px 8px;
  border-radius: 8px;
  border: 1px solid var(--dsw-alias-border-l1);
  background: var(--dsw-alias-bg-base);
  color: var(--dsw-alias-label-primary);
  font-size: 12px;
}
.dbr-note-search-meta {
  font-size: 11px;
  color: var(--dsw-alias-label-secondary);
  padding: 0 4px 6px;
}
.dbr-note-hit {
  display: block;
  width: 100%;
  box-sizing: border-box;
  text-align: left;
  font: inherit;
  color: inherit;
  cursor: pointer;
  background: var(--dsw-alias-bg-base);
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 10px;
  padding: 10px;
  margin-bottom: 8px;
}
.dbr-note-hit:hover {
  border-color: var(--dsw-alias-border-l2);
}
.dbr-note-hit-head {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 11px;
  color: var(--dsw-alias-label-secondary);
  margin-bottom: 4px;
}
.dbr-note-hit-snippet {
  font-size: 12px;
  line-height: 1.5;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  word-break: break-word;
}
.dbr-note-detail {
  border: 1px solid var(--dsw-alias-border-l1);
  border-radius: 10px;
  padding: 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.dbr-note-detail-top {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.dbr-note-detail-time {
  font-size: 11px;
  color: var(--dsw-alias-label-secondary);
}
`

    function SidebarIcon(props) {
      const size = Number(props?.size) || 18
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 20 20',
        fill: 'none',
        'aria-hidden': 'true',
      },
      h('path', {
        d: 'M3.2 5.2C3.2 4.54 3.74 4 4.4 4H8.2C9.1 4 9.7 4.42 10 5.1C10.3 4.42 10.9 4 11.8 4H15.6C16.26 4 16.8 4.54 16.8 5.2V14.4C16.8 15.06 16.26 15.6 15.6 15.6H11.7C10.9 15.6 10.3 15.95 10 16.5C9.7 15.95 9.1 15.6 8.3 15.6H4.4C3.74 15.6 3.2 15.06 3.2 14.4V5.2Z',
        stroke: 'currentColor',
        strokeWidth: '1.5',
        strokeLinejoin: 'round',
      }),
      h('path', {
        d: 'M10 5.2V16.1',
        stroke: 'currentColor',
        strokeWidth: '1.4',
        strokeLinecap: 'round',
      }))
    }

    return {
      inject: ['slots', 'locale', 'layout'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh: ZH_DICT, en: EN_DICT }), 'dsh-book-reader: locale')
        const t = ctx.locale.bind(NS)

        function tr(key, vars) {
          let text = String(t(key) || ZH_DICT[key] || key)
          if (vars) {
            for (const [k, v] of Object.entries(vars)) {
              text = text.replaceAll(`{${k}}`, String(v ?? ''))
            }
          }
          return text
        }

        function BookReaderPanel() {
          React.useSyncExternalStore(
            (listener) => ctx.locale.subscribe(listener),
            () => ctx.locale.getSnapshot(),
          )

          const fileInputRef = React.useRef(null)
          const upgradeInputRef = React.useRef(null)
          const upgradeTargetRef = React.useRef('')
          const articleRef = React.useRef(null)
          const articleScrollRef = React.useRef(null)
          const dragDepthRef = React.useRef(0)

          const [shelf, setShelf] = React.useState([])
          const [modelInfo, setModelInfo] = React.useState({ active: null, providers: [] })
          const [busyKind, setBusyKind] = React.useState('')
          const [errorMsg, setErrorMsg] = React.useState('')
          const [exportNotice, setExportNotice] = React.useState(null)
          const [importNotice, setImportNotice] = React.useState(null)
          const [upgradeNotice, setUpgradeNotice] = React.useState(null)
          const [dragActive, setDragActive] = React.useState(false)
          const [confirmDeleteId, setConfirmDeleteId] = React.useState('')

          // 阅读器状态
          const [activeBook, setActiveBook] = React.useState(null)
          const [activeRecord, setActiveRecord] = React.useState(null)
          const [activeChapter, setActiveChapter] = React.useState(null)
          const [tocVisible, setTocVisible] = React.useState(true)
          // 阅读优先：答疑与笔记栏默认收起，把宽度留给正文；选中段落后点问 AI / 记笔记会自动展开。
          const [sidePanelVisible, setSidePanelVisible] = React.useState(false)
          const [sideTab, setSideTab] = React.useState('ai')
          const [scopeFilter, setScopeFilter] = React.useState('chapter')
          const [selection, setSelection] = React.useState(null)
          const [locatedSpan, setLocatedSpan] = React.useState(null)
          const [questionInput, setQuestionInput] = React.useState('')
          const [noteInput, setNoteInput] = React.useState('')
          const [editingNoteId, setEditingNoteId] = React.useState('')
          const [editingNoteText, setEditingNoteText] = React.useState('')
          const [noteQuery, setNoteQuery] = React.useState('')
          const [noteDetailId, setNoteDetailId] = React.useState('')

          const refreshShelf = React.useCallback(async () => {
            try {
              const data = await callApi('shelf')
              setShelf(Array.isArray(data.shelf) ? data.shelf : [])
              if (data.modelInfo) setModelInfo(data.modelInfo)
              return true
            } catch (err) {
              setErrorMsg(String(err?.message || err))
              return false
            }
          }, [])

          React.useEffect(() => {
            void refreshShelf()
          }, [refreshShelf])

          const syncShelfItem = React.useCallback((updatedItem) => {
            if (!updatedItem?.id) return
            setShelf((prev) => {
              const exists = prev.some((item) => item.id === updatedItem.id)
              const next = exists
                ? prev.map((item) => (item.id === updatedItem.id ? updatedItem : item))
                : [updatedItem, ...prev]
              return next
            })
          }, [])

          const loadChapter = React.useCallback(async (bookId, chapterId, updateProgress = true, targetSpan = null) => {
            setErrorMsg('')
            try {
              const { chapter } = await callApi('chapter', { id: bookId, chapterId })
              setActiveChapter(chapter)
              setSelection(null)
              setLocatedSpan(targetSpan)
              if (updateProgress) {
                const prog = await callApi('progress', { id: bookId, chapterId })
                if (prog.record) setActiveRecord(prog.record)
                if (prog.shelf) syncShelfItem(prog.shelf)
              }
              if (!targetSpan && articleScrollRef.current) {
                articleScrollRef.current.scrollTop = 0
              }
              return true
            } catch (err) {
              setErrorMsg(String(err?.message || err))
              return false
            }
          }, [syncShelfItem])

          React.useEffect(() => {
            if (!locatedSpan || !articleRef.current) return
            const timer = setTimeout(() => {
              const targetEl = articleRef.current?.querySelector('.dbr-para.is-located')
              if (targetEl && typeof targetEl.scrollIntoView === 'function') {
                targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' })
              }
            }, 60)
            return () => clearTimeout(timer)
          }, [locatedSpan, activeChapter?.id])

          const openBook = React.useCallback(async (bookId) => {
            setErrorMsg('')
            setExportNotice(null)
            setImportNotice(null)
            setUpgradeNotice(null)
            setSidePanelVisible(false)
            try {
              const { book, record } = await callApi('book', { id: bookId })
              setActiveBook(book)
              setActiveRecord(record)
              const resumeChapterId = record?.progress?.chapterId || book.chapters?.[0]?.id
              if (resumeChapterId) {
                return await loadChapter(book.id, resumeChapterId, record?.status !== 'finished')
              }
              return true
            } catch (err) {
              setErrorMsg(String(err?.message || err))
              return false
            }
          }, [loadChapter])

          // 每次切回读书台面板时刷新书架
          React.useEffect(() => {
            if (!ctx.layout?.panelInfo?.subscribe) return undefined
            return ctx.layout.panelInfo.subscribe(() => {
              if (ctx.layout.panelInfo.getSnapshot()?.activePanelId !== PANEL_ID) return
              void refreshShelf()
            })
          }, [refreshShelf])

          const fileProblem = (file) => {
            const name = String(file?.name || '')
            if (!IMPORTABLE_EXTENSIONS.some((ext) => name.toLowerCase().endsWith(ext))) {
              return tr('unsupportedFile')
            }
            if (!file.size) return tr('emptyFile')
            if (file.size > MAX_IMPORT_FILE_BYTES) return tr('oversizeFile', { limit: MAX_IMPORT_FILE_MB })
            return ''
          }

          const importFiles = async (fileList) => {
            const files = Array.from(fileList || [])
            if (!files.length || busyKind) return
            setErrorMsg('')
            setImportNotice(null)
            setUpgradeNotice(null)
            setBusyKind('import')
            let addedCount = 0
            const upgradedBooks = []
            let lastImported = null
            const failures = []
            const describeFailure = (file, message) => (files.length > 1 ? `${file.name}：${message}` : `《${file.name}》：${message}`)
            try {
              for (const file of files) {
                const problem = fileProblem(file)
                if (problem) {
                  failures.push(describeFailure(file, problem))
                  continue
                }
                try {
                  const bytes = new Uint8Array(await file.arrayBuffer())
                  const dataBase64 = bytesToBase64(bytes)
                  const res = await callApi('import', { filename: file.name, dataBase64 })
                  lastImported = res
                  if (res.upgraded) upgradedBooks.push({ id: String(res.book?.id || ''), title: String(res.book?.title || '') })
                  else addedCount += 1
                } catch (err) {
                  failures.push(describeFailure(file, String(err?.message || err)))
                }
              }
              await refreshShelf()
              if (failures.length) {
                setErrorMsg(failures.join('；'))
              }
              // 阅读中拖入只加入书架并保留当前进度；整批里若有当前正在读的旧书被升级，无论它排第几个都刷新它。
              const activeUpgrade = activeBook ? upgradedBooks.find((item) => item.id === activeBook.id) || null : null
              const openedFromShelf = !activeBook && !failures.length && files.length === 1 && Boolean(lastImported?.book?.id)
              if (activeUpgrade) {
                const opened = await openBook(activeUpgrade.id)
                if (addedCount > 0) setImportNotice({ count: addedCount })
                if (opened) setUpgradeNotice({ title: activeUpgrade.title, count: upgradedBooks.length })
              } else if (openedFromShelf) {
                const opened = await openBook(lastImported.book.id)
                if (opened && lastImported.upgraded) setUpgradeNotice({ title: String(lastImported.book?.title || ''), count: 1 })
              } else {
                if (addedCount > 0) setImportNotice({ count: addedCount })
                if (upgradedBooks.length > 0) {
                  setUpgradeNotice({
                    title: upgradedBooks.length === 1 ? upgradedBooks[0].title : '',
                    count: upgradedBooks.length,
                  })
                }
              }
            } finally {
              setBusyKind('')
            }
          }

          const handleFilesSelected = (event) => {
            const files = Array.from(event.target.files || [])
            event.target.value = ''
            void importFiles(files)
          }

          const handleUpgradeSelected = async (event) => {
            const file = event.target.files?.[0]
            const targetId = upgradeTargetRef.current
            event.target.value = ''
            upgradeTargetRef.current = ''
            if (!file || !targetId || busyKind) return
            setErrorMsg('')
            setImportNotice(null)
            setUpgradeNotice(null)
            setBusyKind('upgrade')
            try {
              const bytes = new Uint8Array(await file.arrayBuffer())
              const res = await callApi('reparse', { id: targetId, filename: file.name, dataBase64: bytesToBase64(bytes) })
              await refreshShelf()
              const targetIsActive = activeBook?.id === targetId
              const opened = targetIsActive ? await openBook(targetId) : true
              if (opened) setUpgradeNotice({ title: res.book?.title || activeBook?.title || '', count: 1 })
            } catch (err) {
              setErrorMsg(String(err?.message || err))
            } finally {
              setBusyKind('')
            }
          }

          const requestUpgrade = (bookId) => {
            if (!bookId || busyKind) return
            setErrorMsg('')
            upgradeTargetRef.current = bookId
            upgradeInputRef.current?.click()
          }

          const renderUpgradeInput = () => h('input', {
            ref: upgradeInputRef,
            type: 'file',
            accept: '.txt,.text,.md,.markdown,.epub,.pdf',
            style: { display: 'none' },
            onChange: handleUpgradeSelected,
          })

          const hasDraggedFiles = (event) => Array.from(event.dataTransfer?.types || []).includes('Files')

          const handleDragEnter = (event) => {
            if (!hasDraggedFiles(event)) return
            event.preventDefault()
            event.stopPropagation()
            if (busyKind) return
            dragDepthRef.current += 1
            setDragActive(true)
          }

          const handleDragOver = (event) => {
            if (!hasDraggedFiles(event)) return
            event.preventDefault()
            event.stopPropagation()
            if (event.dataTransfer) event.dataTransfer.dropEffect = busyKind ? 'none' : 'copy'
          }

          const handleDragLeave = (event) => {
            if (dragDepthRef.current === 0 && !hasDraggedFiles(event)) return
            event.preventDefault()
            event.stopPropagation()
            dragDepthRef.current = Math.max(0, dragDepthRef.current - 1)
            if (dragDepthRef.current === 0) setDragActive(false)
          }

          const handleDrop = (event) => {
            if (!hasDraggedFiles(event)) return
            event.preventDefault()
            event.stopPropagation()
            dragDepthRef.current = 0
            setDragActive(false)
            if (busyKind) return
            void importFiles(event.dataTransfer?.files)
          }

          React.useEffect(() => {
            if (!dragActive) return undefined
            const resetDrag = () => {
              dragDepthRef.current = 0
              setDragActive(false)
            }
            window.addEventListener('drop', resetDrag)
            window.addEventListener('dragend', resetDrag)
            window.addEventListener('blur', resetDrag)
            return () => {
              window.removeEventListener('drop', resetDrag)
              window.removeEventListener('dragend', resetDrag)
              window.removeEventListener('blur', resetDrag)
            }
          }, [dragActive])

          const dropHandlers = {
            onDragEnter: handleDragEnter,
            onDragOver: handleDragOver,
            onDragLeave: handleDragLeave,
            onDrop: handleDrop,
          }

          const renderDropOverlay = () => dragActive
            ? h('div', { className: 'dbr-drop-overlay', 'aria-hidden': 'true' },
                h('div', { className: 'dbr-drop-card' },
                  h('div', { className: 'dbr-drop-title' }, tr('dropOverlayTitle')),
                  h('div', { className: 'dbr-drop-hint' }, tr('dropOverlayHint')),
                ),
              )
            : null

          const handleDeleteBook = async (bookId) => {
            setErrorMsg('')
            try {
              await callApi('delete', { id: bookId })
              setConfirmDeleteId('')
              if (activeBook?.id === bookId) {
                setActiveBook(null)
                setActiveRecord(null)
                setActiveChapter(null)
              }
              await refreshShelf()
            } catch (err) {
              setErrorMsg(String(err?.message || err))
            }
          }

          const handleToggleFinish = async () => {
            if (!activeBook) return
            setErrorMsg('')
            try {
              const action = activeRecord?.status === 'finished' ? 'reopen' : 'finish'
              const res = await callApi(action, { id: activeBook.id })
              setActiveRecord(res.record)
              syncShelfItem(res.shelf)
            } catch (err) {
              setErrorMsg(String(err?.message || err))
            }
          }

          const handleExportSingle = async (bookId, alsoDownload = false) => {
            setErrorMsg('')
            setBusyKind('export')
            try {
              const res = await callApi('export', { id: bookId })
              setExportNotice({
                kind: 'single',
                title: res.bundle?.book?.title || '',
                path: res.path,
                filename: res.filename,
                bundle: res.bundle,
              })
              if (alsoDownload && res.bundle) {
                downloadBundleJson(res.filename, res.bundle)
              }
            } catch (err) {
              setErrorMsg(String(err?.message || err))
            } finally {
              setBusyKind('')
            }
          }

          const handleExportAllFinished = async () => {
            setErrorMsg('')
            setBusyKind('export')
            try {
              const res = await callApi('export-all')
              setExportNotice({
                kind: 'multi',
                count: res.count,
                dir: res.exportDir,
              })
            } catch (err) {
              setErrorMsg(String(err?.message || err))
            } finally {
              setBusyKind('')
            }
          }

          const captureArticleSelection = () => {
            const sel = window.getSelection()
            const articleEl = articleRef.current
            if (!sel || sel.isCollapsed || !articleEl || !activeChapter) return
            const quote = sel.toString().replace(/\s+\n/g, '\n').trim()
            if (!quote) return
            try {
              const range = sel.getRangeAt(0)
              if (!articleEl.contains(range.commonAncestorContainer)) return
              let start = resolveBoundaryOffset(range.startContainer, range.startOffset, articleEl)
              let end = resolveBoundaryOffset(range.endContainer, range.endOffset, articleEl)
              if (start === null || end === null || end < start) {
                const idx = activeChapter.text.indexOf(quote)
                start = idx >= 0 ? idx : null
                end = idx >= 0 ? idx + quote.length : null
              }
              setSelection({
                chapterId: activeChapter.id,
                quote: quote.slice(0, 4000),
                start,
                end,
              })
            } catch {
              setSelection({ chapterId: activeChapter.id, quote: quote.slice(0, 4000), start: null, end: null })
            }
          }

          const handleAskSubmit = async () => {
            if (!activeBook || !activeChapter) return
            const question = questionInput.trim()
            if (!question || busyKind) return
            setErrorMsg('')
            setBusyKind('ask')
            try {
              const res = await callApi('ask', {
                bookId: activeBook.id,
                chapterId: activeChapter.id,
                question,
                quote: selection?.quote || '',
                start: selection?.start ?? null,
                end: selection?.end ?? null,
              })
              setActiveRecord(res.record)
              syncShelfItem(res.shelf)
              setQuestionInput('')
            } catch (err) {
              setErrorMsg(String(err?.message || err))
            } finally {
              setBusyKind('')
            }
          }

          const handleSaveNote = async () => {
            if (!activeBook || !activeChapter || busyKind) return
            const content = noteInput.trim()
            const quote = selection?.quote || ''
            if (!content && !quote) return
            setErrorMsg('')
            setBusyKind('note')
            try {
              const res = await callApi('note/add', {
                id: activeBook.id,
                chapterId: activeChapter.id,
                quote,
                start: selection?.start ?? null,
                end: selection?.end ?? null,
                content,
              })
              setActiveRecord(res.record)
              syncShelfItem(res.shelf)
              setNoteInput('')
            } catch (err) {
              setErrorMsg(String(err?.message || err))
            } finally {
              setBusyKind('')
            }
          }

          const handleConvertQaToNote = async (qaItem) => {
            if (!activeBook || busyKind) return
            setErrorMsg('')
            try {
              const res = await callApi('note/add', {
                id: activeBook.id,
                chapterId: qaItem.chapterId || activeChapter?.id || null,
                quote: qaItem.quote || '',
                start: qaItem.start ?? null,
                end: qaItem.end ?? null,
                content: tr('qaConvertedNote', { q: qaItem.question, a: qaItem.answer }),
              })
              setActiveRecord(res.record)
              syncShelfItem(res.shelf)
              setSideTab('notes')
            } catch (err) {
              setErrorMsg(String(err?.message || err))
            }
          }

          const handleDeleteNote = async (noteId) => {
            if (!activeBook) return
            try {
              const res = await callApi('note/delete', { id: activeBook.id, noteId })
              setActiveRecord(res.record)
              syncShelfItem(res.shelf)
            } catch (err) {
              setErrorMsg(String(err?.message || err))
            }
          }

          const handleStartEditNote = (note) => {
            setEditingNoteId(note.id)
            setEditingNoteText(note.content || '')
          }

          const handleSaveEditNote = async (noteId) => {
            if (!activeBook || busyKind) return
            setErrorMsg('')
            setBusyKind('note')
            try {
              const res = await callApi('note/update', { id: activeBook.id, noteId, content: editingNoteText })
              setActiveRecord(res.record)
              syncShelfItem(res.shelf)
              setEditingNoteId('')
              setEditingNoteText('')
            } catch (err) {
              setErrorMsg(String(err?.message || err))
            } finally {
              setBusyKind('')
            }
          }

          const handleDeleteQuestion = async (questionId) => {
            if (!activeBook) return
            try {
              const res = await callApi('question/delete', { id: activeBook.id, questionId })
              setActiveRecord(res.record)
              syncShelfItem(res.shelf)
            } catch (err) {
              setErrorMsg(String(err?.message || err))
            }
          }

          const handleLocateEntry = async (entry) => {
            if (!activeBook || !entry?.chapterId) return
            const span = { start: entry.start, end: entry.end, quote: entry.quote || '' }
            if (activeChapter?.id !== entry.chapterId) {
              await loadChapter(activeBook.id, entry.chapterId, false, span)
            } else {
              setLocatedSpan(span)
            }
          }

          const paragraphs = React.useMemo(
            () => splitChapterParagraphs(activeChapter?.text || ''),
            [activeChapter?.id, activeChapter?.text],
          )

          // 新版章节按 blocks 还原图文顺序；旧书没有 blocks 时仍按纯文本段落显示。
          // 段落偏移与章节 text（各文本块以换行相连）保持一致，划词与笔记定位不受图片影响。
          const renderItems = React.useMemo(() => {
            const blocks = activeChapter?.blocks
            if (!Array.isArray(blocks) || !blocks.length) {
              return paragraphs.map((para) => ({ kind: 'para', text: para.text, start: para.start, end: para.end }))
            }
            const items = []
            let offset = 0
            for (const block of blocks) {
              if (block?.type === 'figure' && block.asset) {
                items.push({ kind: 'figure', asset: String(block.asset), alt: String(block.alt || '') })
                continue
              }
              if (block?.type !== 'text') continue
              const lines = String(block.text || '').split('\n')
              for (const line of lines) {
                const start = offset
                const end = offset + line.length
                if (line.trim()) items.push({ kind: 'para', text: line, start, end })
                offset = end + 1
              }
            }
            return items
          }, [activeChapter?.id, activeChapter?.text, activeChapter?.blocks, paragraphs])

          const isParaLocated = (para) => {
            if (!locatedSpan) return false
            if (Number.isFinite(locatedSpan.start) && Number.isFinite(locatedSpan.end) && locatedSpan.end >= locatedSpan.start) {
              return para.end >= locatedSpan.start && para.start <= locatedSpan.end
            }
            if (locatedSpan.quote) {
              const snippet = locatedSpan.quote.split('\n')[0].trim().slice(0, 32)
              return Boolean(snippet && para.text.includes(snippet))
            }
            return false
          }

          const finishedBooksCount = shelf.filter((b) => b.status === 'finished').length
          const totalNotesCount = shelf.reduce((sum, b) => sum + (Number(b.noteCount) || 0), 0)
          const totalQuestionsCount = shelf.reduce((sum, b) => sum + (Number(b.questionCount) || 0), 0)

          // 只有服务端明确报告旧版解析版本时才提示更新；老后端不返回 parseVersion，不误报。
          const isLegacyBook = (book) => Boolean(book) && !book.importedFromRecord
            && Number.isFinite(Number(book.parseVersion)) && Number(book.parseVersion) < CURRENT_PARSE_VERSION

          const busyLabel = busyKind === 'import'
            ? tr('busyImporting')
            : busyKind === 'upgrade'
              ? tr('busyUpgrading')
              : busyKind === 'ask'
              ? tr('busyAsking')
              : busyKind === 'export'
                ? tr('busyExporting')
                : ''

          // 渲染顶部通知条
          const renderBanners = () => h(React.Fragment, null,
            busyLabel ? h('div', { className: 'dbr-banner', role: 'status' },
              h('span', { className: 'dbr-banner-text' }, busyLabel),
            ) : null,
            errorMsg ? h('div', { className: 'dbr-banner dbr-banner-error', role: 'alert' },
              h('span', { className: 'dbr-banner-text' }, errorMsg),
              h('button', {
                type: 'button',
                className: 'dbr-btn dbr-btn-sm',
                onClick: () => setErrorMsg(''),
              }, tr('dismissBtn')),
            ) : null,
            exportNotice ? h('div', { className: 'dbr-banner dbr-banner-success', role: 'status' },
              h('span', { className: 'dbr-banner-text' },
                exportNotice.kind === 'single'
                  ? tr('exportedBannerSingle', { title: exportNotice.title, path: exportNotice.path })
                  : tr('exportedBannerMulti', { count: exportNotice.count, dir: exportNotice.dir }),
              ),
              h('div', { className: 'dbr-banner-actions' },
                exportNotice.bundle ? h('button', {
                  type: 'button',
                  className: 'dbr-btn dbr-btn-sm',
                  onClick: () => downloadBundleJson(exportNotice.filename, exportNotice.bundle),
                }, tr('downloadJsonBtn')) : null,
                h('button', {
                  type: 'button',
                  className: 'dbr-btn dbr-btn-sm',
                  onClick: () => setExportNotice(null),
                }, tr('dismissBtn')),
              ),
            ) : null,
            importNotice ? h('div', { className: 'dbr-banner dbr-banner-success', role: 'status' },
              h('span', { className: 'dbr-banner-text' }, tr('importedBanner', { count: importNotice.count })),
              h('button', {
                type: 'button',
                className: 'dbr-btn dbr-btn-sm',
                onClick: () => setImportNotice(null),
              }, tr('dismissBtn')),
            ) : null,
            upgradeNotice ? h('div', { className: 'dbr-banner dbr-banner-success', role: 'status' },
              h('span', { className: 'dbr-banner-text' },
                upgradeNotice.count > 1
                  ? tr('upgradedBannerMany', { count: upgradeNotice.count })
                  : tr('upgradedBanner', { title: upgradeNotice.title }),
              ),
              h('button', {
                type: 'button',
                className: 'dbr-btn dbr-btn-sm',
                onClick: () => setUpgradeNotice(null),
              }, tr('dismissBtn')),
            ) : null,
            activeBook && isLegacyBook(activeBook) ? h('div', { className: 'dbr-banner dbr-banner-info', role: 'status' },
              h('span', { className: 'dbr-banner-text' }, tr('legacyLayoutHint')),
              h('button', {
                type: 'button',
                className: 'dbr-btn dbr-btn-sm',
                disabled: Boolean(busyKind),
                title: tr('upgradeBtnHint'),
                onClick: () => requestUpgrade(activeBook.id),
              }, tr('updateLayoutBtn')),
            ) : null,
          )

          // 书架视图
          if (!activeBook) {
            return h('div', { className: 'dbr-root', 'data-panel': 'dsh-book-reader-shelf', ...dropHandlers },
              h('style', null, STYLES),
              renderUpgradeInput(),
              h('input', {
                ref: fileInputRef,
                type: 'file',
                accept: '.txt,.text,.md,.markdown,.epub,.pdf,.json',
                multiple: true,
                style: { display: 'none' },
                onChange: handleFilesSelected,
              }),
              h('div', { className: `dbr-progress-track${busyKind ? ' is-active' : ''}`, 'aria-hidden': 'true' },
                busyKind ? h('div', { className: 'dbr-progress-bar' }) : null,
              ),
              h('header', { className: 'dbr-head' },
                h('div', { className: 'dbr-head-main' },
                  h('div', { className: 'dbr-title-row' },
                    h('h1', { className: 'dbr-title' }, tr('panelTitle')),
                  ),
                  h('p', { className: 'dbr-subtitle' }, tr('headerSubtitle')),
                ),
                h('div', { className: 'dbr-head-actions' },
                  finishedBooksCount > 0 ? h('button', {
                    type: 'button',
                    className: 'dbr-btn',
                    disabled: Boolean(busyKind),
                    onClick: handleExportAllFinished,
                  }, tr('exportAllBtn')) : null,
                  h('button', {
                    type: 'button',
                    className: 'dbr-btn dbr-btn-primary',
                    disabled: Boolean(busyKind),
                    onClick: () => fileInputRef.current?.click(),
                  }, busyKind === 'import' ? tr('importingBtn') : tr('importBtn')),
                ),
              ),
              renderBanners(),
              h('div', { className: 'dbr-shelf-scroll' },
                h('div', { className: 'dbr-shelf-inner' },
                  h('div', { className: 'dbr-stats-row' },
                    h('span', { className: 'dbr-pill' }, tr('statBooks', { count: shelf.length })),
                    h('span', { className: 'dbr-pill' }, tr('statFinished', { count: finishedBooksCount })),
                    h('span', { className: 'dbr-pill' }, tr('statNotes', { count: totalNotesCount })),
                    h('span', { className: 'dbr-pill' }, tr('statQuestions', { count: totalQuestionsCount })),
                  ),
                  shelf.length === 0
                    ? h('section', { className: 'dbr-empty' },
                        h('h3', null, tr('emptyTitle')),
                        h('p', null, tr('emptyDesc')),
                        h('div', { className: 'dbr-empty-steps' },
                          h('span', { className: 'dbr-pill' }, tr('emptyStep1')),
                          h('span', { className: 'dbr-pill' }, tr('emptyStep2')),
                          h('span', { className: 'dbr-pill' }, tr('emptyStep3')),
                        ),
                        h('button', {
                          type: 'button',
                          className: 'dbr-btn dbr-btn-primary',
                          disabled: Boolean(busyKind),
                          onClick: () => fileInputRef.current?.click(),
                        }, tr('importBtn')),
                      )
                    : h('div', { className: 'dbr-grid' },
                        shelf.map((book) => {
                          const isFinished = book.status === 'finished'
                          const isConfirming = confirmDeleteId === book.id
                          const openLabel = isFinished
                            ? tr('readReviewBtn')
                            : book.lastReadAt
                              ? tr('readContinueBtn')
                              : tr('readStartBtn')
                          return h('article', { key: book.id, className: 'dbr-book-card' },
                            h('div', { className: 'dbr-card-top' },
                              h('div', { className: 'dbr-card-badges' },
                                h('span', { className: 'dbr-pill' }, formatFormatBadge(book.sourceFormat)),
                                book.importedFromRecord
                                  ? h('span', { className: 'dbr-pill' }, tr('importRecordBadge'))
                                  : null,
                                h('span', {
                                  className: `dbr-pill ${isFinished ? 'dbr-pill-finished' : 'dbr-pill-reading'}`,
                                }, isFinished ? tr('statusFinished') : tr('statusReading')),
                              ),
                              h('h3', { className: 'dbr-book-title' }, book.title),
                              book.author ? h('p', { className: 'dbr-book-author' }, book.author) : null,
                              h('div', { className: 'dbr-card-meta' },
                                h('span', null, tr('metaChaptersChars', { chapters: book.chapterCount, chars: book.charCount })),
                                h('span', null, tr('metaProgress', { percent: book.progressPercent })),
                                h('span', null, tr('metaNotesQuestions', { notes: book.noteCount, questions: book.questionCount })),
                              ),
                              h('div', { className: 'dbr-meter' },
                                h('div', {
                                  className: `dbr-meter-fill${isFinished ? ' is-finished' : ''}`,
                                  style: { width: `${Math.max(4, Math.min(100, Number(book.progressPercent) || 0))}%` },
                                }),
                              ),
                            ),
                            h('div', { className: 'dbr-card-actions' },
                              h('button', {
                                type: 'button',
                                className: 'dbr-btn dbr-btn-primary dbr-btn-sm',
                                onClick: () => openBook(book.id),
                              }, openLabel),
                              isFinished ? h('button', {
                                type: 'button',
                                className: 'dbr-btn dbr-btn-success dbr-btn-sm',
                                disabled: Boolean(busyKind),
                                onClick: () => handleExportSingle(book.id, false),
                              }, tr('exportRecordBtn')) : null,
                              isLegacyBook(book) ? h('button', {
                                type: 'button',
                                className: 'dbr-btn dbr-btn-sm',
                                disabled: Boolean(busyKind),
                                title: tr('upgradeBtnHint'),
                                onClick: () => requestUpgrade(book.id),
                              }, tr('updateLayoutBtn')) : null,
                              isConfirming
                                ? h(React.Fragment, null,
                                    h('button', {
                                      type: 'button',
                                      className: 'dbr-btn dbr-btn-danger dbr-btn-sm',
                                      onClick: () => handleDeleteBook(book.id),
                                    }, tr('confirmRemoveBtn')),
                                    h('button', {
                                      type: 'button',
                                      className: 'dbr-btn dbr-btn-sm',
                                      onClick: () => setConfirmDeleteId(''),
                                    }, tr('cancelBtn')),
                                  )
                                : h('button', {
                                    type: 'button',
                                    className: 'dbr-btn dbr-btn-sm',
                                    onClick: () => setConfirmDeleteId(book.id),
                                  }, tr('removeBtn')),
                            ),
                          )
                        }),
                      ),
                ),
              ),
              renderDropOverlay(),
            )
          }

          // 阅读视图
          const chapters = activeBook.chapters || []
          const currentIdx = chapters.findIndex((c) => c.id === activeChapter?.id)
          const prevChapterObj = currentIdx > 0 ? chapters[currentIdx - 1] : null
          const nextChapterObj = currentIdx >= 0 && currentIdx + 1 < chapters.length ? chapters[currentIdx + 1] : null
          const isFinished = activeRecord?.status === 'finished'
          const allNotes = Array.isArray(activeRecord?.notes) ? [...activeRecord.notes].reverse() : []
          const allQuestions = Array.isArray(activeRecord?.questions) ? [...activeRecord.questions].reverse() : []
          const visibleNotes = scopeFilter === 'chapter' && activeChapter
            ? allNotes.filter((n) => n.chapterId === activeChapter.id)
            : allNotes
          const visibleQuestions = scopeFilter === 'chapter' && activeChapter
            ? allQuestions.filter((q) => q.chapterId === activeChapter.id)
            : allQuestions
          const noteQueryText = noteQuery.trim().toLowerCase()
          const searchedNotes = noteQueryText
            ? allNotes.filter((n) => `${n.chapterTitle || ''}\n${n.quote || ''}\n${n.content || ''}`.toLowerCase().includes(noteQueryText))
            : []
          const noteDetail = noteDetailId ? allNotes.find((n) => n.id === noteDetailId) || null : null

          const renderNoteCard = (note) => h('div', { key: note.id, className: 'dbr-entry-card' },
            h('div', { className: 'dbr-entry-head' },
              h('span', { className: 'dbr-entry-tags' },
                note.fromRecord ? h('span', { className: 'dbr-pill' }, tr('fromRecordBadge')) : null,
                h('span', null, note.chapterTitle || ''),
              ),
              h('span', null, formatShortTime(note.createdAt)),
            ),
            note.quote ? h('div', { className: 'dbr-quote-box' }, note.quote) : null,
            editingNoteId === note.id
              ? h('div', null,
                  h('textarea', {
                    className: 'dbr-textarea',
                    value: editingNoteText,
                    'aria-label': tr('editNoteBtn'),
                    onChange: (e) => setEditingNoteText(e.target.value),
                  }),
                  h('div', { className: 'dbr-entry-actions' },
                    h('button', {
                      type: 'button',
                      className: 'dbr-btn dbr-btn-primary dbr-btn-sm',
                      disabled: Boolean(busyKind) || (!editingNoteText.trim() && !note.quote),
                      onClick: () => handleSaveEditNote(note.id),
                    }, busyKind === 'note' ? tr('savingNoteBtn') : tr('saveEditBtn')),
                    h('button', {
                      type: 'button',
                      className: 'dbr-btn dbr-btn-sm',
                      onClick: () => {
                        setEditingNoteId('')
                        setEditingNoteText('')
                      },
                    }, tr('cancelEditBtn')),
                  ),
                )
              : note.content ? h('p', { className: 'dbr-entry-a' }, note.content) : null,
            h('div', { className: 'dbr-entry-actions' },
              note.chapterId ? h('button', {
                type: 'button',
                className: 'dbr-btn dbr-btn-sm',
                onClick: () => handleLocateEntry(note),
              }, tr('locateInBook')) : null,
              editingNoteId === note.id ? null : h('button', {
                type: 'button',
                className: 'dbr-btn dbr-btn-sm',
                onClick: () => handleStartEditNote(note),
              }, tr('editNoteBtn')),
              h('button', {
                type: 'button',
                className: 'dbr-btn dbr-btn-sm',
                onClick: () => handleDeleteNote(note.id),
              }, tr('deleteItem')),
            ),
          )

          return h('div', { className: 'dbr-root', 'data-panel': 'dsh-book-reader-view', ...dropHandlers },
            h('style', null, STYLES),
            renderUpgradeInput(),
            h('div', { className: `dbr-progress-track${busyKind ? ' is-active' : ''}`, 'aria-hidden': 'true' },
              busyKind ? h('div', { className: 'dbr-progress-bar' }) : null,
            ),
            h('header', { className: 'dbr-head dbr-reader-head' },
              h('div', { className: 'dbr-head-main' },
                h('div', { className: 'dbr-title-row' },
                  h('button', {
                    type: 'button',
                    className: 'dbr-btn dbr-btn-sm',
                    onClick: () => {
                      setActiveBook(null)
                      setActiveRecord(null)
                      setActiveChapter(null)
                      setSelection(null)
                      void refreshShelf()
                    },
                  }, tr('backToShelf')),
                  h('button', {
                    type: 'button',
                    className: 'dbr-btn dbr-btn-sm',
                    onClick: () => setTocVisible((v) => !v),
                  }, tocVisible ? tr('tocToggleHide') : tr('tocToggleShow')),
                  h('h1', { className: 'dbr-title' }, activeBook.title),
                  h('span', {
                    className: `dbr-pill ${isFinished ? 'dbr-pill-finished' : 'dbr-pill-reading'}`,
                  }, isFinished ? tr('statusFinished') : tr('statusReading')),
                ),
                activeBook.author ? h('p', { className: 'dbr-subtitle' }, activeBook.author) : null,
              ),
              h('div', { className: 'dbr-head-actions' },
                isLegacyBook(activeBook) ? h('button', {
                  type: 'button',
                  className: 'dbr-btn',
                  disabled: Boolean(busyKind),
                  title: tr('upgradeBtnHint'),
                  onClick: () => requestUpgrade(activeBook.id),
                }, tr('updateLayoutBtn')) : null,
                h('button', {
                  type: 'button',
                  className: `dbr-btn${sidePanelVisible ? ' dbr-btn-primary' : ''}`,
                  title: tr('sidePanelHint'),
                  'aria-expanded': sidePanelVisible,
                  'aria-controls': 'dbr-side-panel',
                  onClick: () => setSidePanelVisible((visible) => !visible),
                }, sidePanelVisible ? tr('sidePanelHide') : tr('sidePanelShow', { count: allNotes.length + allQuestions.length })),
                h('button', {
                  type: 'button',
                  className: `dbr-btn ${isFinished ? '' : 'dbr-btn-success'}`,
                  disabled: Boolean(busyKind),
                  onClick: handleToggleFinish,
                }, isFinished ? tr('reopenBookBtn') : tr('markFinishedBtn')),
                isFinished ? h('button', {
                  type: 'button',
                  className: 'dbr-btn dbr-btn-primary',
                  disabled: Boolean(busyKind),
                  onClick: () => handleExportSingle(activeBook.id, false),
                }, tr('exportRecordBtn')) : null,
                isFinished ? h('button', {
                  type: 'button',
                  className: 'dbr-btn',
                  disabled: Boolean(busyKind),
                  onClick: () => handleExportSingle(activeBook.id, true),
                }, tr('downloadJsonBtn')) : null,
              ),
            ),
            renderBanners(),
            h('div', { className: `dbr-reader-shell${tocVisible ? '' : ' is-toc-hidden'}${sidePanelVisible ? '' : ' is-side-hidden'}` },
              // 左侧目录栏
              tocVisible ? h('aside', { className: 'dbr-toc-col' },
                h('div', { className: 'dbr-col-header' }, `${tr('tocTitle')} (${chapters.length})`),
                h('div', { className: 'dbr-toc-list' },
                  chapters.map((ch) => h('button', {
                    key: ch.id,
                    type: 'button',
                    className: `dbr-toc-item${ch.id === activeChapter?.id ? ' is-active' : ''}`,
                    onClick: () => loadChapter(activeBook.id, ch.id),
                  }, ch.title)),
                ),
              ) : null,

              // 中间阅读正文区
              h('main', { className: 'dbr-main-col' },
                selection
                  ? h('div', { className: 'dbr-selection-bar has-selection' },
                      h('span', null, `${tr('selectionLabel', { count: selection.quote.length })}：“${selection.quote.slice(0, 48)}${selection.quote.length > 48 ? '…' : ''}”`),
                      h('div', { className: 'dbr-entry-actions' },
                        h('button', {
                          type: 'button',
                          className: 'dbr-btn dbr-btn-sm dbr-btn-primary',
                          onClick: () => {
                            setSideTab('ai')
                            setSidePanelVisible(true)
                          },
                        }, tr('askSelectionBtn')),
                        h('button', {
                          type: 'button',
                          className: 'dbr-btn dbr-btn-sm',
                          onClick: () => {
                            setSideTab('notes')
                            setSidePanelVisible(true)
                          },
                        }, tr('noteSelectionBtn')),
                        h('button', {
                          type: 'button',
                          className: 'dbr-btn dbr-btn-sm',
                          onClick: () => setSelection(null),
                        }, tr('clearSelectionBtn')),
                      ),
                    )
                  : h('div', { className: 'dbr-selection-bar' },
                      h('span', null, tr('selectionHint')),
                    ),
                h('div', {
                  ref: articleScrollRef,
                  className: 'dbr-article-scroll',
                  onMouseUp: captureArticleSelection,
                  onKeyUp: captureArticleSelection,
                },
                  activeChapter ? h('div', { className: 'dbr-article-wrap' },
                    h('div', { className: 'dbr-chapter-head' },
                      h('h2', { className: 'dbr-chapter-title' }, activeChapter.title),
                      h('span', { className: 'dbr-chapter-step' },
                        tr('chapterProgress', { current: currentIdx + 1, total: chapters.length }),
                      ),
                    ),
                    h('article', { ref: articleRef, className: 'dbr-article' },
                      renderItems.map((item, index) => item.kind === 'figure'
                        ? h('figure', { key: `figure-${index}-${item.asset}`, className: 'dbr-figure' },
                            h('img', {
                              className: 'dbr-figure-img',
                              src: assetUrl(activeBook.id, item.asset),
                              alt: item.alt || tr('figureAlt'),
                              loading: 'lazy',
                              draggable: false,
                            }),
                          )
                        : h('p', {
                            key: `para-${item.start}-${index}`,
                            'data-start': item.start,
                            'data-end': item.end,
                            className: `dbr-para${isParaLocated(item) ? ' is-located' : ''}`,
                          }, item.text)),
                    ),
                    h('nav', { className: 'dbr-chapter-nav' },
                      h('button', {
                        type: 'button',
                        className: 'dbr-btn',
                        disabled: !prevChapterObj,
                        onClick: () => prevChapterObj && loadChapter(activeBook.id, prevChapterObj.id),
                      }, tr('prevChapter')),
                      !nextChapterObj && !isFinished
                        ? h('button', {
                            type: 'button',
                            className: 'dbr-btn dbr-btn-success',
                            onClick: handleToggleFinish,
                          }, tr('markFinishedBtn'))
                        : h('button', {
                            type: 'button',
                            className: 'dbr-btn',
                            disabled: !nextChapterObj,
                            onClick: () => nextChapterObj && loadChapter(activeBook.id, nextChapterObj.id),
                          }, tr('nextChapter')),
                    ),
                  ) : null,
                ),
              ),

              // 右侧 AI 答疑与读书笔记栏：默认收起，按需展开
              sidePanelVisible ? h('aside', { id: 'dbr-side-panel', className: 'dbr-side-col' },
                h('div', { className: 'dbr-tabs', role: 'tablist' },
                  h('button', {
                    type: 'button',
                    role: 'tab',
                    'aria-selected': sideTab === 'ai',
                    className: `dbr-tab${sideTab === 'ai' ? ' is-active' : ''}`,
                    onClick: () => setSideTab('ai'),
                  }, tr('tabAi', { count: allQuestions.length })),
                  h('button', {
                    type: 'button',
                    role: 'tab',
                    'aria-selected': sideTab === 'notes',
                    className: `dbr-tab${sideTab === 'notes' ? ' is-active' : ''}`,
                    onClick: () => setSideTab('notes'),
                  }, tr('tabNotes', { count: allNotes.length })),
                ),
                h('div', { className: 'dbr-side-body' },
                  sideTab === 'ai'
                    ? h(React.Fragment, null,
                        h('div', { className: 'dbr-composer' },
                          selection ? h('div', { className: 'dbr-quote-box' },
                            `${tr('activeQuoteTitle')}：\n${selection.quote}`,
                          ) : null,
                          h('textarea', {
                            className: 'dbr-textarea',
                            value: questionInput,
                            placeholder: tr('questionPlaceholder'),
                            onChange: (e) => setQuestionInput(e.target.value),
                            onKeyDown: (e) => {
                              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                                e.preventDefault()
                                void handleAskSubmit()
                              }
                            },
                          }),
                          h('div', { className: 'dbr-composer-foot' },
                            h('span', { className: 'dbr-model-hint', title: modelInfo.active || '' },
                              modelInfo.active ? tr('modelLabel', { model: modelInfo.active }) : tr('modelUnset'),
                            ),
                            h('button', {
                              type: 'button',
                              className: 'dbr-btn dbr-btn-primary dbr-btn-sm',
                              disabled: Boolean(busyKind) || !questionInput.trim(),
                              onClick: handleAskSubmit,
                            }, busyKind === 'ask' ? tr('askingSubmitBtn') : tr('askSubmitBtn')),
                          ),
                        ),
                        h('div', { className: 'dbr-filter-row' },
                          h('button', {
                            type: 'button',
                            className: `dbr-btn dbr-btn-sm${scopeFilter === 'chapter' ? ' dbr-btn-primary' : ''}`,
                            onClick: () => setScopeFilter('chapter'),
                          }, tr('filterCurrentChapter')),
                          h('button', {
                            type: 'button',
                            className: `dbr-btn dbr-btn-sm${scopeFilter === 'all' ? ' dbr-btn-primary' : ''}`,
                            onClick: () => setScopeFilter('all'),
                          }, tr('filterAllChapters')),
                        ),
                        visibleQuestions.length === 0
                          ? h('p', { className: 'dbr-muted-note' }, tr('noQuestionsYet'))
                          : visibleQuestions.map((item) => h('div', { key: item.id, className: 'dbr-entry-card' },
                              h('div', { className: 'dbr-entry-head' },
                                h('span', { className: 'dbr-entry-tags' },
                                  item.fromRecord ? h('span', { className: 'dbr-pill' }, tr('fromRecordBadge')) : null,
                                  h('span', null, item.chapterTitle || ''),
                                ),
                                h('span', null, formatShortTime(item.createdAt)),
                              ),
                              item.quote ? h('div', { className: 'dbr-quote-box' }, item.quote) : null,
                              h('p', { className: 'dbr-entry-q' }, `Q: ${item.question}`),
                              h('p', { className: 'dbr-entry-a' }, item.answer),
                              h('div', { className: 'dbr-entry-actions' },
                                item.chapterId ? h('button', {
                                  type: 'button',
                                  className: 'dbr-btn dbr-btn-sm',
                                  onClick: () => handleLocateEntry(item),
                                }, tr('locateInBook')) : null,
                                h('button', {
                                  type: 'button',
                                  className: 'dbr-btn dbr-btn-sm',
                                  onClick: () => handleConvertQaToNote(item),
                                }, tr('saveQaAsNote')),
                                h('button', {
                                  type: 'button',
                                  className: 'dbr-btn dbr-btn-sm',
                                  onClick: () => handleDeleteQuestion(item.id),
                                }, tr('deleteItem')),
                              ),
                            )),
                      )
                    : h(React.Fragment, null,
                        h('div', { className: 'dbr-composer' },
                          selection ? h('div', { className: 'dbr-quote-box' },
                            `${tr('activeQuoteTitle')}：\n${selection.quote}`,
                          ) : null,
                          h('textarea', {
                            className: 'dbr-textarea',
                            value: noteInput,
                            placeholder: tr('notePlaceholder'),
                            onChange: (e) => setNoteInput(e.target.value),
                            onKeyDown: (e) => {
                              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                                e.preventDefault()
                                void handleSaveNote()
                              }
                            },
                          }),
                          h('div', { className: 'dbr-composer-foot' },
                            h('span', { className: 'dbr-model-hint' }, activeChapter?.title || ''),
                            h('button', {
                              type: 'button',
                              className: 'dbr-btn dbr-btn-primary dbr-btn-sm',
                              disabled: Boolean(busyKind) || (!noteInput.trim() && !selection?.quote),
                              onClick: handleSaveNote,
                            }, busyKind === 'note' ? tr('savingNoteBtn') : tr('saveNoteBtn')),
                          ),
                        ),
                        h('div', { className: 'dbr-filter-row' },
                          h('button', {
                            type: 'button',
                            className: `dbr-btn dbr-btn-sm${scopeFilter === 'chapter' ? ' dbr-btn-primary' : ''}`,
                            onClick: () => setScopeFilter('chapter'),
                          }, tr('filterCurrentChapter')),
                          h('button', {
                            type: 'button',
                            className: `dbr-btn dbr-btn-sm${scopeFilter === 'all' ? ' dbr-btn-primary' : ''}`,
                            onClick: () => setScopeFilter('all'),
                          }, tr('filterAllChapters')),
                        ),
                        h('div', { className: 'dbr-note-search' },
                          h('input', {
                            type: 'search',
                            className: 'dbr-note-search-input',
                            value: noteQuery,
                            placeholder: tr('noteSearchPlaceholder'),
                            'aria-label': tr('noteSearchPlaceholder'),
                            onChange: (e) => {
                              setNoteQuery(e.target.value)
                              setNoteDetailId('')
                            },
                          }),
                          noteQuery ? h('button', {
                            type: 'button',
                            className: 'dbr-btn dbr-btn-sm',
                            onClick: () => {
                              setNoteQuery('')
                              setNoteDetailId('')
                            },
                          }, tr('noteSearchClear')) : null,
                        ),
                        noteDetail
                          ? h('div', { className: 'dbr-note-detail' },
                              h('div', { className: 'dbr-note-detail-top' },
                                h('button', {
                                  type: 'button',
                                  className: 'dbr-btn dbr-btn-sm',
                                  onClick: () => setNoteDetailId(''),
                                }, tr('noteDetailBack')),
                                noteDetail.fromRecord ? h('span', { className: 'dbr-pill' }, tr('fromRecordBadge')) : null,
                                h('span', { className: 'dbr-pill' }, noteDetail.chapterTitle || ''),
                              ),
                              h('span', { className: 'dbr-note-detail-time' }, formatShortTime(noteDetail.createdAt)),
                              noteDetail.quote ? h('div', { className: 'dbr-quote-box' }, noteDetail.quote) : null,
                              editingNoteId === noteDetail.id
                                ? h('div', null,
                                    h('textarea', {
                                      className: 'dbr-textarea',
                                      value: editingNoteText,
                                      'aria-label': tr('editNoteBtn'),
                                      onChange: (e) => setEditingNoteText(e.target.value),
                                    }),
                                    h('div', { className: 'dbr-entry-actions' },
                                      h('button', {
                                        type: 'button',
                                        className: 'dbr-btn dbr-btn-primary dbr-btn-sm',
                                        disabled: Boolean(busyKind) || (!editingNoteText.trim() && !noteDetail.quote),
                                        onClick: () => handleSaveEditNote(noteDetail.id),
                                      }, busyKind === 'note' ? tr('savingNoteBtn') : tr('saveEditBtn')),
                                      h('button', {
                                        type: 'button',
                                        className: 'dbr-btn dbr-btn-sm',
                                        onClick: () => {
                                          setEditingNoteId('')
                                          setEditingNoteText('')
                                        },
                                      }, tr('cancelEditBtn')),
                                    ),
                                  )
                                : noteDetail.content ? h('p', { className: 'dbr-entry-a' }, noteDetail.content) : null,
                              h('div', { className: 'dbr-entry-actions' },
                                noteDetail.chapterId ? h('button', {
                                  type: 'button',
                                  className: 'dbr-btn dbr-btn-sm',
                                  onClick: () => handleLocateEntry(noteDetail),
                                }, tr('locateInBook')) : null,
                                editingNoteId === noteDetail.id ? null : h('button', {
                                  type: 'button',
                                  className: 'dbr-btn dbr-btn-sm',
                                  onClick: () => handleStartEditNote(noteDetail),
                                }, tr('editNoteBtn')),
                                h('button', {
                                  type: 'button',
                                  className: 'dbr-btn dbr-btn-sm',
                                  onClick: () => handleDeleteNote(noteDetail.id),
                                }, tr('deleteItem')),
                              ),
                            )
                          : noteQueryText
                            ? h(React.Fragment, null,
                                h('div', { className: 'dbr-note-search-meta' }, tr('noteSearchCount', { count: searchedNotes.length })),
                                searchedNotes.length === 0
                                  ? h('p', { className: 'dbr-muted-note' }, tr('noteSearchEmpty'))
                                  : searchedNotes.map((note) => h('button', {
                                      key: note.id,
                                      type: 'button',
                                      className: 'dbr-note-hit',
                                      onClick: () => setNoteDetailId(note.id),
                                    },
                                      h('div', { className: 'dbr-note-hit-head' },
                                        note.fromRecord ? h('span', { className: 'dbr-pill' }, tr('fromRecordBadge')) : null,
                                        h('span', null, note.chapterTitle || ''),
                                        h('span', null, formatShortTime(note.createdAt)),
                                      ),
                                      h('div', { className: 'dbr-note-hit-snippet' }, noteSnippet(note, noteQueryText)),
                                    )),
                              )
                            : visibleNotes.length === 0
                              ? h('p', { className: 'dbr-muted-note' }, tr('noNotesYet'))
                              : visibleNotes.map((note) => renderNoteCard(note)),
                      ),
                ),
              ) : null,
            ),
            renderDropOverlay(),
          )
        }

        ctx.slots.inject('main', () => ctx.slots.register({
          name: 'main',
          key: PANEL_ID,
          locale: NS,
        }, BookReaderPanel))

        ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
          name: 'sidebar.panellist',
          id: PANEL_ID,
          order: 40,
          label: () => t('panelTitle'),
          locale: NS,
        }, SidebarIcon))
      },
    }
  },
})
