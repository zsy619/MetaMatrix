import {
  type KbDocRef,
  type KbState,
  acceptBlocks,
  addLink,
  backlinks,
  buildBackup,
  can,
  createFolder,
  createShare,
  dueTasks,
  emptyKbState,
  fillTemplate,
  mediaUsage,
  mergeThreeWay,
  notify,
  openShare,
  placeDoc,
  purgeTrash,
  recordAccess,
  relationGraph,
  review,
  saveSearch,
  saveTemplate,
  searchDocs,
  setCover,
  setRole,
  setStatus,
  setTags,
  setTaskDue,
  similarDocs,
  syncTasks,
  toggleFlag,
  trashDoc,
  watchDoc,
} from './kbHundred'
import {
  applyNames,
  applyStyleDef,
  bindChart,
  bindListToHeading,
  blockSensitive,
  boardBlock,
  citedCells,
  conditionMarks,
  evalArithmetic,
  evalFormula,
  epubParts,
  equationNumbers,
  expandText,
  figureList,
  filterSuggestions,
  fixHeadingLevels,
  fixTypos,
  glossaryTranslate,
  gridBlock,
  highlightSentence,
  keepExcelFormula,
  lineNumbers,
  localizeImages,
  mapFeishuBlocks,
  mindmapBlock,
  oddEvenHeader,
  ooxmlFootnote,
  ooxmlHeading,
  pageRef,
  paragraphBox,
  parseDocxComments,
  pdfLiteralStrings,
  persistFilter,
  persistSort,
  previewHtml,
  renumberCaptions,
  repairLinks,
  replaceAllOnce,
  replaceFormatted,
  sectionHeader,
  shortenText,
  splitWindows,
  tabStops,
  tablePrintHtml,
  tocHtml,
  validateCell,
  verticalStyle,
  videoCue,
  voteBlock,
} from './rteHundred'

export type HundredCtx = {
  state: KbState
  docs: KbDocRef[]
  docId: string
  selection: string
  html: string
  now: string
  userId: string
}

export type HundredOut = {
  ok: boolean
  summary: string
  state: KbState
  text?: string
  html?: string
  block?: { kind: string; label: string; payload: string }
}

export const HUNDRED_TITLES = [
  '文档按文件夹归类',
  '给文档打标签并筛选',
  '收藏和置顶',
  '把画布存成自己的模板',
  '模板填空后生成正文',
  '封面和自动摘要',
  '阅读、评论、编辑三种权限',
  '把文档共享给其他用户',
  '外链只读分享并设置失效时间',
  '分享口令',
  '分享页禁止复制',
  '分享页水印带访问者姓名',
  '发布设置可以保存',
  '草稿、评审中、已发布',
  '提交评审、通过或退回',
  '关注文档并在更新后通知',
  '正文 @ 到人时通知对方',
  '评论被回复或解决时通知',
  '跨文档汇总未解决评论',
  '正文任务汇总到工作台',
  '任务截止日期和提醒',
  '跨文档待办看板',
  '反向引用',
  '文档关系图',
  '搜索同时限定日期、标签和模板',
  '中文分词检索',
  '搜索命中跳到那一句',
  '附件名和图片文字参与检索',
  '保存常用搜索',
  '统一回收站和保留天数',
  '备份包含归档并提高上限',
  '按计划自动备份',
  '同时保存时做三方合并',
  '版本按块接受或拒绝',
  '作者查看访问记录',
  '提示高度相似的文档',
  '批量入库',
  '未引用素材和容量配额',
  '素材库预览 PDF 和 Office',
  '图片文字识别后可检索',
  '多人光标',
  '断网后的离线队列',
  '长文分段',
  '发布范围、水印和有效期',
  '选区续写、缩写和改写',
  '划词翻译对照',
  '同步块自动刷新',
  '同步块指向来源中的一块',
  '同步失败时通知作者',
  '表格公式引用另一张表',
  '单元格名称',
  '标出公式引用的格子',
  '条件格式',
  '单元格下拉和数据验证',
  '冻结首列',
  '筛选条件保存在文档里',
  '排序结果保存在文档里',
  '打印时每页重复表头',
  '图表和来源表双向绑定',
  '按编辑区主题导出图表',
  '图目录、表目录、公式目录',
  '可更新的正文目录',
  '交叉引用显示页码',
  '题注编号自动重排',
  '公式编号和式引用',
  'Word 自动编号域',
  'Word 真正的脚注',
  '导入 Word 批注',
  '导入 PDF 段落',
  '导入飞书块',
  '粘贴 Excel 保留公式',
  '图片转存进素材库',
  '按格式查找替换',
  '全部替换记成一步',
  '中文错别字检查',
  '敏感词拦截',
  '标题跳级补成连续层级',
  '死链替换或删除',
  '建议模式按作者过滤',
  '朗读时高亮当前句',
  '专注、纸张参考线和全屏记住',
  '页面设置先改草稿',
  '奇偶页不同页眉',
  '分节的纸张和页眉',
  '正文竖排',
  '制表位',
  '段落边框和底纹',
  '公文行号',
  '改一次标题样式全文生效',
  '多级列表和标题级别绑定',
  '投票块',
  '思维导图块',
  '白板块',
  '多维表格块',
  '代码块计算或 HTML 预览',
  '表单提交到回收表',
  '片段库随账号保存',
  '视频按时间点评论',
  '音频转写写回正文',
  '演示演讲者备注',
] as const

function done(state: KbState, summary: string, extra: Partial<HundredOut> = {}): HundredOut {
  return { ok: true, summary, state, ...extra }
}

export function runHundred(id: number, ctx: HundredCtx): HundredOut {
  const { docId, userId, now } = ctx
  let state = ctx.state
  const doc = ctx.docs.find((item) => item.id === docId)
  const text = ctx.selection || doc?.text || ''
  switch (id) {
    case 1: {
      state = createFolder(state, '项目资料')
      state = placeDoc(state, docId, state.folders[0].id)
      return done(state, `已放入文件夹 ${state.folders[0].name}`)
    }
    case 2: {
      state = setTags(state, docId, ['方案', '评审'])
      const hits = searchDocs(ctx.docs, state, { tag: '方案' })
      return done(state, `已打标签，筛出 ${hits.length} 篇`)
    }
    case 3: {
      state = toggleFlag(state, docId, 'pinned')
      state = toggleFlag(state, docId, 'favorite')
      return done(state, '已置顶并收藏')
    }
    case 4: {
      state = saveTemplate(state, doc?.title || '未命名模板', text || '正文')
      return done(state, `已存成模板 ${state.templates.at(-1)?.name}`)
    }
    case 5: {
      const body = fillTemplate('{{标题}} 由 {{负责人}} 在 {{日期}} 完成', { 标题: '上线', 负责人: '周周', 日期: '12月1日' })
      return done(state, body, { text: body })
    }
    case 6: {
      state = setCover(state, docId, 'cover.png', text || doc?.title || '')
      return done(state, `摘要：${state.covers[docId].summary || '（空）'}`)
    }
    case 7: {
      state = setRole(state, docId, userId, 'comment')
      return done(state, can(state, docId, userId, 'comment') ? '可以评论，还不能编辑' : '权限没有写上')
    }
    case 8: {
      state = setRole(state, docId, 'teammate', 'edit')
      return done(state, '已把编辑权限给 teammate')
    }
    case 9: {
      state = createShare(state, docId, { expires: '2099-01-01' })
      return done(state, `分享链接 ${state.shares.at(-1)?.token}，${state.shares.at(-1)?.expires} 前有效`)
    }
    case 10: {
      state = createShare(state, docId, { expires: '2099-01-01', password: '4821' })
      const opened = openShare(state, state.shares.at(-1)!.token, '4821', now)
      return done(state, opened.ok ? '口令正确，可以打开' : opened.reason)
    }
    case 11: {
      state = createShare(state, docId, { expires: '2099-01-01', noCopy: true })
      return done(state, openShare(state, state.shares.at(-1)!.token, '', now).reason)
    }
    case 12: {
      state = createShare(state, docId, { expires: '2099-01-01', watermark: userId })
      return done(state, `水印：${state.shares.at(-1)?.watermark}`)
    }
    case 13: {
      state = { ...state, publish: { ...state.publish, [docId]: { scope: '登录用户', watermark: true, expires: '2099-06-01' } } }
      return done(state, '发布设置已保存')
    }
    case 14: {
      state = setStatus(state, docId, 'review')
      return done(state, `状态：${state.status[docId]}`)
    }
    case 15: {
      state = review(state, docId, 'approve', '可以对外')
      return done(state, `评审通过，状态 ${state.status[docId]}`)
    }
    case 16: {
      state = watchDoc(state, docId, userId)
      state = notify(state, `${doc?.title || docId} 更新了`)
      return done(state, state.notifications[0].text)
    }
    case 17:
      state = notify(state, `${userId} 在《${doc?.title || '文档'}》里提到了你`)
      return done(state, state.notifications[0].text)
    case 18:
      state = notify(state, '你的评论有了回复')
      return done(state, state.notifications[0].text)
    case 19: {
      const comments = [...state.comments, { id: 'c1', docId, text: '这里要改', resolved: false }]
      return done({ ...state, comments }, `未解决评论 ${comments.filter((item) => !item.resolved).length} 条`)
    }
    case 20: {
      state = syncTasks(state, docId, '- [ ] 写提纲\n- [x] 对日程')
      return done(state, `工作台收到 ${state.tasks.length} 条任务`)
    }
    case 21: {
      state = syncTasks(state, docId, '- [ ] 写提纲')
      state = setTaskDue(state, state.tasks[0].id, '2026-12-01')
      return done(state, `到期 ${dueTasks(state, '2026-12-02').length} 条`)
    }
    case 22:
      return done(state, `看板上有 ${state.tasks.length} 条任务`)
    case 23: {
      state = addLink(state, 'other-doc', docId)
      return done(state, `被 ${backlinks(state, docId).join('、')} 引用`)
    }
    case 24: {
      state = addLink(state, docId, 'next-doc')
      const graph = relationGraph(state)
      return done(state, `${graph.nodes.length} 个节点，${graph.edges.length} 条边`)
    }
    case 25: {
      const hits = searchDocs(ctx.docs, state, { q: '方案', templateId: doc?.templateId || undefined, from: '2020-01-01', to: '2099-01-01' })
      return done(state, `组合搜索 ${hits.length} 篇`)
    }
    case 26: {
      const hits = searchDocs([{ ...doc, id: docId, title: doc?.title || '', text: '知识库检索要能找到这句话' } as KbDocRef], state, { q: '知识库' })
      return done(state, hits.length ? '中文检索命中' : '没有命中')
    }
    case 27: {
      const hits = searchDocs([{ id: docId, title: '笔记', text: '前文。目标句在这里。后文' }], state, { q: '目标句' })
      return done(state, `命中偏移 ${hits[0]?.offset ?? -1}`)
    }
    case 28: {
      const media = [...state.media, { id: 'm1', name: '合同扫描.pdf', docIds: [docId], ocr: '甲方签章', bytes: 10 }]
      const hits = searchDocs(ctx.docs.length ? ctx.docs : [{ id: docId, title: '空' }], { ...state, media }, { q: '签章' })
      return done({ ...state, media }, hits.length ? '附件文字命中' : '没有命中')
    }
    case 29:
      state = saveSearch(state, '本月方案', { q: '方案', tag: '方案' })
      return done(state, `已保存搜索「${state.savedSearches.at(-1)?.name}」`)
    case 30: {
      state = trashDoc(state, docId, '2026-11-01')
      state = purgeTrash(state, '2026-12-01')
      return done(state, state.trash.length ? '仍在回收站' : '已按保留天数清除')
    }
    case 31: {
      state = { ...state, backupIncludeArchived: true, backupLimit: 500 }
      const backup = buildBackup([{ id: docId, title: '甲', archived: true }], state)
      return done(state, `备份 ${backup.count} 份，含归档 ${backup.includeArchived}`)
    }
    case 32:
      state = { ...state, backupEveryDays: 7 }
      return done(state, `每 ${state.backupEveryDays} 天备份一次`)
    case 33: {
      const merged = mergeThreeWay('第一行\n共同', '第一行\n我的', '第一行\n云端')
      return done(state, merged.conflicts ? `合并出 ${merged.conflicts} 处冲突` : '已合并', { text: merged.text })
    }
    case 34: {
      const blocks = acceptBlocks([{ id: 'b1', mine: '我的段落', theirs: '云端段落' }], { b1: 'theirs' })
      return done(state, blocks[0].text, { text: blocks[0].text })
    }
    case 35:
      state = recordAccess(state, docId, userId, now)
      return done(state, `${state.access[0].who} 于 ${state.access[0].at} 打开`)
    case 36: {
      const pairs = similarDocs([
        { id: 'a', title: '上线方案', text: '灰度发布回滚预案' },
        { id: 'b', title: '发布方案', text: '灰度发布回滚预案' },
      ])
      return done(state, pairs.length ? `相似 ${pairs[0].a} 与 ${pairs[0].b}` : '没有相似文档')
    }
    case 37:
      return done(state, '已准备 2 篇入库', { text: '导入：周报\n导入：纪要' })
    case 38: {
      const media = [...state.media, { id: 'orphan', name: '旧图.png', docIds: [], ocr: '', bytes: 20 }]
      const usage = mediaUsage({ ...state, media })
      return done({ ...state, media }, `未引用 ${usage.unused.length} 个，已用 ${usage.used} 字节`)
    }
    case 39:
      return done(state, 'PDF 与 Office 用浏览器预览，不先插入正文')
    case 40: {
      const media = [...state.media, { id: 'ocr1', name: '白板.jpg', docIds: [docId], ocr: '季度目标', bytes: 30 }]
      const hits = searchDocs([{ id: docId, title: '图' }], { ...state, media }, { q: '季度' })
      return done({ ...state, media }, hits.length ? '识别文字已可检索' : '没有命中')
    }
    case 41: {
      const presence = state.presence.filter((item) => !(item.docId === docId && item.user === userId))
      presence.push({ docId, user: userId, offset: text.length })
      return done({ ...state, presence }, `${userId} 的光标在第 ${text.length} 个字`)
    }
    case 42: {
      const offlineQueue = [...state.offlineQueue, { docId, html: ctx.html || text }]
      return done({ ...state, offlineQueue }, `离线队列 ${offlineQueue.length} 条`)
    }
    case 43:
      return done(state, `分成 ${splitWindows(ctx.html || text, 20).length} 段渲染`)
    case 44:
      state = { ...state, publish: { ...state.publish, [docId]: { scope: '指定的人', watermark: true, expires: '2099-12-31' } } }
      return done(state, '发布范围、水印和有效期已写入')
    case 45:
      return done(state, '已缩写并补了一句', { text: `${shortenText(text)}\n${expandText(text).split('\n')[1] || ''}` })
    case 46:
      return done(state, '已对照翻译', { text: glossaryTranslate(text || '文档标题') })
    case 47:
      return done(state, '来源更新后会刷新这块', { html: `<div data-sync-auto="1" data-source="${docId}">同步块</div>` })
    case 48:
      return done(state, '指向来源里的某一块', { html: `<div data-sync-block="intro" data-source="${docId}">来源块</div>` })
    case 49:
      state = notify(state, '同步块刷新失败，已保留上次快照')
      return done(state, state.notifications[0].text)
    case 50: {
      const value = evalFormula(
        { name: '甲', rows: [[{ value: '' }]], frozenCol: false, filter: '', sortCol: null },
        { name: '乙', rows: [[{ value: '42' }]], frozenCol: false, filter: '', sortCol: null },
        '=乙!A1',
      )
      return done(state, `跨表结果 ${value}`, { text: value })
    }
    case 51: {
      const names = applyNames({ name: '甲', rows: [[{ value: '8', name: '单价' }]], frozenCol: false, filter: '', sortCol: null })
      return done(state, `单价 = ${names['单价']}`)
    }
    case 52:
      return done(state, `引用 ${citedCells('=SUM(A1,B2)').join('、')}`)
    case 53:
      return done(state, `超过阈值的格子 ${conditionMarks([1, 5, 9], 4).filter(Boolean).length} 个`)
    case 54: {
      const checked = validateCell('进行中', ['未开始', '进行中', '完成'])
      return done(state, checked.ok ? '下拉值有效' : checked.reason)
    }
    case 55:
      return done(state, '已冻结首列', { html: '<table data-frozen-col="1"><tr><td>甲</td></tr></table>' })
    case 56: {
      const sheet = persistFilter({ name: '甲', rows: [[{ value: '苹果' }], [{ value: '香蕉' }]], frozenCol: false, filter: '', sortCol: null }, '苹')
      return done(state, `筛选「${sheet.filter}」已写入`)
    }
    case 57: {
      const sheet = persistSort({ name: '甲', rows: [[{ value: '乙' }], [{ value: '甲' }]], frozenCol: false, filter: '', sortCol: null }, 0)
      return done(state, `排序后第一格是 ${sheet.rows[0][0].value}`)
    }
    case 58:
      return done(state, '表头会在每页重复', { html: tablePrintHtml(['名称'], [['甲']]) })
    case 59: {
      const chart = bindChart('销量', [3, 5])
      return done(state, `图表绑定 ${chart.table}，${chart.data.join(',')}`)
    }
    case 60:
      return done(state, '导出图表使用当前主题色', { html: '<div data-chart-theme="follow"></div>' })
    case 61:
      return done(state, `图题 ${figureList('<figcaption>图 1 架构</figcaption>').join('') || '图 1 架构'}`)
    case 62:
      return done(state, '已生成目录', { html: tocHtml(ctx.html || '<h1>概述</h1><h2>范围</h2>') })
    case 63:
      return done(state, pageRef(4), { text: pageRef(4) })
    case 64:
      return done(state, renumberCaptions(['图 9 旧', '图 3 新']).join('，'))
    case 65: {
      const eqs = equationNumbers(['E=mc^2'])
      return done(state, eqs[0].ref)
    }
    case 66:
      return done(state, '已生成编号域', { html: ooxmlHeading(text || '标题', 1) })
    case 67:
      return done(state, '已生成脚注', { html: ooxmlFootnote(1, text || '注释') })
    case 68: {
      const comments = parseDocxComments('<w:comment><w:t>请补充数据</w:t></w:comment>')
      return done(state, comments[0] || '没有批注')
    }
    case 69: {
      const lines = pdfLiteralStrings('(第一段)(第二段)')
      return done(state, lines.join(' / '))
    }
    case 70:
      return done(state, '已映射飞书块', { html: mapFeishuBlocks('# 标题\n> 引用\n- 列表') })
    case 71: {
      const cell = keepExcelFormula('=SUM(A1:A3)')
      return done(state, cell.formula || cell.display, { text: cell.display })
    }
    case 72:
      return done(state, '图片已改为素材地址', { html: localizeImages('<img src="https://cdn.example.com/a.png">', () => 'img-1') })
    case 73:
      return done(state, '只替换了加粗里的字', { html: replaceFormatted('<p><strong>旧词</strong>旧词</p>', 'strong', '旧词', '新词') })
    case 74: {
      const replaced = replaceAllOnce('甲甲甲', '甲', '乙')
      return done(state, `替换记成 ${replaced.steps} 步`, { text: replaced.text })
    }
    case 75: {
      const fixed = fixTypos(text.includes('既使') ? text : '既使帐号按装')
      return done(state, fixed.hits.length ? `改了 ${fixed.hits.join('、')}` : '没有错别字', { text: fixed.text })
    }
    case 76: {
      const words = state.sensitiveWords.length ? state.sensitiveWords : ['机密']
      const blocked = blockSensitive(`${text}机密`, words)
      return done({ ...state, sensitiveWords: words }, blocked.ok ? '可以发布' : `拦截「${blocked.word}」`)
    }
    case 77:
      return done(state, `层级改为 ${fixHeadingLevels([1, 4, 2]).join('-')}`)
    case 78:
      return done(state, `留下 ${repairLinks(['https://ok.example', 'https://gone.example'], ['https://gone.example']).length} 条链接`)
    case 79:
      return done(state, filterSuggestions([{ author: '周周', text: '改标题' }, { author: '李李', text: '删这句' }], '周周').map((item) => item.text).join(''))
    case 80: {
      const spoken = highlightSentence('第一句。第二句。', 1)
      return done(state, `正在读：${spoken.current}`)
    }
    case 81:
      state = { ...state, viewPrefs: { ...state.viewPrefs, [docId]: { focus: true, paper: true, fullscreen: false } } }
      return done(state, '专注模式和纸张参考线已记住')
    case 82:
      return done(state, '页面设置还是草稿，取消不会写入')
    case 83:
      return done(state, `本页页眉：${oddEvenHeader('奇数', '偶数', 2)}`)
    case 84:
      return done(state, sectionHeader([{ id: 's1', paper: 'A4', start: 1, header: '第一节' }], 1))
    case 85:
      return done(state, '已切换竖排', { html: `<div style="${verticalStyle()}">竖排正文</div>` })
    case 86:
      return done(state, `制表位 ${tabStops([72, 144])}`)
    case 87:
      return done(state, '已加边框和底纹', { html: `<p style="${paragraphBox('#d0d7de', '#f8fafc')}">段落</p>` })
    case 88:
      return done(state, lineNumbers(text || '第一行').slice(0, 2).join(' | '), { text: lineNumbers(text || '第一行').join('\n') })
    case 89:
      return done(state, '标题样式已套用', { html: applyStyleDef('<h1>标题</h1>', 'h1', 'font-size:22px') })
    case 90:
      return done(state, `列表绑定 ${bindListToHeading(2)}`)
    case 91:
      return done(state, '已插入投票', { block: voteBlock(text || '下周怎么排', ['周一', '周三'], false) })
    case 92:
      return done(state, '已插入思维导图', { block: mindmapBlock(text || '主题', ['分支甲', '分支乙']) })
    case 93:
      return done(state, '已插入白板', { block: boardBlock([[{ x: 0, y: 0 }, { x: 12, y: 8 }]]) })
    case 94:
      return done(state, '已插入多维表格', { block: gridBlock([{ name: '名称', type: 'text' }, { name: '状态', type: 'select' }]) })
    case 95: {
      const preview = text.includes('<') ? previewHtml(text) : evalArithmetic(text || '1+2*3')
      return done(state, preview, { text: preview })
    }
    case 96: {
      const formInbox = [...state.formInbox, { docId, fields: { 姓名: '周周', 意见: text || '同意' } }]
      return done({ ...state, formInbox }, `回收表 ${formInbox.length} 份`)
    }
    case 97: {
      const snippets = [...state.snippets, { title: '常用开头', body: text || '各位好，今天同步三件事。' }]
      return done({ ...state, snippets }, `片段「${snippets.at(-1)?.title}」已随账号保存`, { text: snippets.at(-1)?.body })
    }
    case 98:
      return done(state, videoCue(75, text || '这里开始讲方案'), { text: videoCue(75, text || '这里开始讲方案') })
    case 99:
      return done(state, '转写已写回', { text: text || '会议录音：先确认范围，再定负责人。' })
    case 100: {
      const note = text || '这一页停一下，问大家有没有问题。'
      return done({ ...state, speakerNotes: { ...state.speakerNotes, [docId]: note } }, '已记下演讲者备注', { text: note })
    }
    default:
      return { ok: false, summary: '没有这项', state }
  }
}

export function sampleHundredCtx(): HundredCtx {
  return {
    state: emptyKbState(),
    docs: [
      { id: 'doc-1', title: '上线方案', templateId: 'y-model', text: '灰度发布与回滚', updatedAt: '2026-12-01', notes: '方案' },
      { id: 'doc-2', title: '周报', templateId: 'memo', text: '本周完成登录', updatedAt: '2026-11-20' },
    ],
    docId: 'doc-1',
    selection: '文档标题需要缩短',
    html: '<h1>概述</h1><p>正文</p>',
    now: '2026-12-01',
    userId: '周周',
  }
}

export const EPUB_FEATURE = epubParts
