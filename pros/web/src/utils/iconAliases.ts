/**
 * 图标中文别名表。
 *
 * 搜「文件」能命中 📄，搜「脑图」能命中 🧠；供 IconPicker 的搜索排序与
 * 富文本表情搜索共用，避免两处各维护一份。
 */
import { CN_REGIONS } from '../components/common/iconData'
import { FLAG_ALIAS } from '../components/common/flagContinents'

/**
 * 文字徽标的中文别名：搜「上线」「金额」能命中 上 / 元 这类单字图标。
 */
const TEXT_MARK_ALIAS: Record<string, string[]> = {
  上: ['向上', '上线', '高层', 'top'],
  下: ['向下', '下线', '底层', 'bottom'],
  中: ['中间', '中心', 'center'],
  左: ['左侧'],
  右: ['右侧'],
  前: ['向前', '前面'],
  后: ['向后', '后面'],
  是: ['yes', '正确', '对'],
  否: ['no', '错误', '不对'],
  新: ['新增', 'new'],
  旧: ['历史', 'old'],
  高: ['较高', '高级'],
  低: ['较低', '低级'],
  优: ['优秀', '优质'],
  良: ['良好'],
  差: ['较差', '差异'],
  甲: ['甲方', '第一'],
  乙: ['乙方', '第二'],
  丙: ['丙方', '第三'],
  一: ['一个', 'first', '第一'],
  二: ['两个', 'second', '第二'],
  三: ['三个', 'third', '第三'],
  日: ['日期', 'day'],
  月: ['月份', 'month'],
  年: ['年度', 'year'],
  时: ['小时', 'time'],
  分: ['分钟', '分钟数'],
  元: ['金额', 'money', '人民币'],
  百: ['百分比', 'hundred'],
  千: ['千位', 'thousand'],
  万: ['万位', 'ten thousand'],
  页: ['页面', 'page'],
  首: ['首页', 'first'],
  末: ['末尾', 'end'],
  共: ['合计', 'total'],
}

const BASE_ALIAS: Record<string, string[]> = {
  ...Object.fromEntries(
    CN_REGIONS.map((item) => [
      item.char,
      [item.city, ...item.aka, item.pinyin, item.en],
    ]),
  ),
  '📁': ['文件夹', '目录', 'folder'],
  '📄': ['文档', '文件', 'doc'],
  '📃': ['文档', '文件', 'doc'],
  '📋': ['剪贴板', '清单', 'clipboard'],
  '📊': ['表格', '数据', '统计', 'chart'],
  '📈': ['增长', '趋势', '图表', 'chart'],
  '🧠': ['脑图', '大脑', '思维', '想法', 'mindmap'],
  '💡': ['想法', '灵感', '灯泡', 'idea'],
  '🎯': ['目标', '靶心', 'target'],
  '🚀': ['启动', '发布', '火箭', 'launch'],
  '🔥': ['火', '热', '紧急', 'hot'],
  '⭐': ['星', '收藏', '重要', 'star'],
  '✅': ['完成', '对勾', '通过', 'done'],
  '❗': ['注意', '重要', 'alert'],
  '⚠️': ['警告', '风险', 'warning'],
  '🔍': ['搜索', '查找', 'search'],
  '🔔': ['提醒', '通知', 'bell'],
  '📅': ['日历', '日程', 'calendar'],
  '⏰': ['时间', '闹钟', 'time'],
  '💬': ['对话', '消息', '评论', 'chat'],
  '👥': ['团队', '成员', '用户', 'team'],
  '🏠': ['首页', '主页', 'home'],
  '🔗': ['链接', 'link'],
  '🧩': ['拼图', '组件', '模块', 'module'],
  '🛠️': ['工具', '设置', 'tool'],
  '📝': ['编辑', '笔记', '文档', 'note'],
  '🧪': ['实验', '测试', 'test'],
  '🌱': ['成长', '种子', '开始', 'growth'],
  '🏔️': ['高峰', '目标', 'peak'],
  '🎨': ['设计', '画布', '美术', 'design'],
  '📌': ['置顶', '重点', 'pin'],
  '🗂️': ['分类', '归档', 'category'],
  '🏁': ['结束', '终点', 'finish'],
  '🌟': ['星光', '亮点', 'star'],
  '💰': ['钱', '收入', '预算', 'money'],
  '🛒': ['购物', '采购', 'shopping'],
  '🔒': ['私密', '锁', 'private'],
  '🔓': ['公开', '解锁', 'public'],
  '📚': ['学习', '书', 'book'],
  '🎧': ['音乐', '音频', 'audio'],
  '📷': ['图片', '拍照', 'photo'],
  '🎮': ['游戏', 'game'],
  '☕': ['咖啡', '休息', 'coffee'],
  '🐱': ['猫', 'cat'],
  '🐶': ['狗', 'dog'],
  '🇨🇳': ['中国', '中文', 'china'],
  '🗓️': ['日历', '计划', 'schedule'],
  '🧭': ['指南针', '方向', 'compass'],
  '🎈': ['气球', '庆祝', 'celebrate'],
  '🏆': ['奖杯', '成就', 'award'],
  '🥇': ['金牌', '第一', 'first'],
  '🧱': ['积木', '构建', 'build'],
  '🛡️': ['安全', '防护', 'security'],
  '🔧': ['维修', '配置', 'config'],
  '🧮': ['计算', '统计', 'calc'],
  '📦': ['包', '交付', '打包', 'package'],
  '🖊️': ['书写', '批注', 'write'],
  '🔖': ['书签', '标记', 'bookmark'],
  '🏷️': ['标签', '分类', 'tag'],
  '📎': ['附件', '链接', 'attach'],
  '🖼️': ['图片', '画板', 'image'],
  '🕒': ['时间', '时钟', 'clock'],
  '🔁': ['循环', '同步', 'sync'],
  '🔀': ['分支', '流程', 'branch'],
  '🧵': ['流程', '串联', 'flow'],
  '📐': ['设计', '原型', 'design'],
  '🗺️': ['地图', '路线', 'map'],
  '🗃️': ['卡片', '文件盒', 'cards'],
  '🧹': ['清理', '维护', 'clean'],
  '🗒️': ['记录', '备忘', 'note'],
}

/** 合并别名表：同一个字符的别名取并集，不覆盖。 */
function mergeAliases(...tables: Record<string, string[]>[]): Record<string, string[]> {
  const merged: Record<string, string[]> = {}
  for (const table of tables) {
    for (const [key, list] of Object.entries(table)) {
      merged[key] = [...new Set([...(merged[key] ?? []), ...list])]
    }
  }
  return merged
}

export const CN_ALIAS: Record<string, string[]> = mergeAliases(
  Object.fromEntries(
    CN_REGIONS.map((item) => [
      item.char,
      [item.city, ...item.aka, item.pinyin, item.en],
    ]),
  ),
  TEXT_MARK_ALIAS,
  BASE_ALIAS,
  FLAG_ALIAS,
)
