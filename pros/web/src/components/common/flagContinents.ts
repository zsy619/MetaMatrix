/**
 * 国家 / 地区旗帜与五大洲的完整对照表。
 *
 * 数据格式为 `code|中文名|大洲`，运行时解析成三张表：
 * - FLAG_CONTINENT：国家代码 → 大洲
 * - FLAG_CN_NAME：国家代码 → 中文名
 * - FLAG_ALIAS：旗帜字符 → 别名（供搜索用）
 *
 * 覆盖 emoji 国旗数据源里的全部 251 个条目（含各海外领地与属地），
 * 保证「旗帜与地区」按五大洲分组后不丢任何一个国家或地区。
 */

export type FlagContinent =
  | 'asia'
  | 'europe'
  | 'africa'
  | 'america'
  | 'oceania'
  | 'antarctica'
  | 'other'

/** 大洲小节的展示顺序与名称。 */
export const FLAG_CONTINENT_LABELS: { key: FlagContinent; label: string }[] = [
  { key: 'asia', label: '亚洲' },
  { key: 'europe', label: '欧洲' },
  { key: 'africa', label: '非洲' },
  { key: 'america', label: '美洲' },
  { key: 'oceania', label: '大洋洲' },
  { key: 'antarctica', label: '南极洲与属地' },
  { key: 'other', label: '国际组织与其他旗帜' },
]

const RAW = `ac|阿森松岛|africa
ad|安道尔|europe
ae|阿拉伯联合酋长国|asia
af|阿富汗|asia
ag|安提瓜和巴布达|america
ai|安圭拉|america
al|阿尔巴尼亚|europe
am|亚美尼亚|asia
ao|安哥拉|africa
aq|南极洲|antarctica
ar|阿根廷|america
as|美属萨摩亚|oceania
at|奥地利|europe
au|澳大利亚|oceania
aw|阿鲁巴|america
ax|奥兰群岛|europe
az|阿塞拜疆|asia
ba|波斯尼亚和黑塞哥维那|europe
bb|巴巴多斯|america
bd|孟加拉国|asia
be|比利时|europe
bf|布基纳法索|africa
bg|保加利亚|europe
bh|巴林|asia
bi|布隆迪|africa
bj|贝宁|africa
bl|圣巴泰勒米|america
bm|百慕大|america
bn|文莱|asia
bo|玻利维亚|america
bq|荷兰加勒比区|america
br|巴西|america
bs|巴哈马|america
bt|不丹|asia
bv|布韦岛|antarctica
bw|博茨瓦纳|africa
by|白俄罗斯|europe
bz|伯利兹|america
ca|加拿大|america
cc|科科斯群岛|oceania
cd|刚果（金）|africa
cf|中非|africa
cg|刚果（布）|africa
ch|瑞士|europe
ci|科特迪瓦|africa
ck|库克群岛|oceania
cl|智利|america
cm|喀麦隆|africa
cn|中国|asia
co|哥伦比亚|america
cp|克利伯顿岛|other
cq|萨克|europe
cr|哥斯达黎加|america
cu|古巴|america
cv|佛得角|africa
cw|库拉索|america
cx|圣诞岛|oceania
cy|塞浦路斯|asia
cz|捷克|europe
de|德国|europe
dg|迪戈加西亚|asia
dj|吉布提|africa
dk|丹麦|europe
dm|多米尼克|america
do|多米尼加|america
dz|阿尔及利亚|africa
ea|休达|africa
ec|厄瓜多尔|america
ee|爱沙尼亚|europe
eg|埃及|africa
eh|西撒哈拉|africa
er|厄立特里亚|africa
es|西班牙|europe
et|埃塞俄比亚|africa
eu|欧盟|other
fi|芬兰|europe
fj|斐济|oceania
fk|福克兰群岛|america
fm|密克罗尼西亚|oceania
fo|法罗群岛|europe
fr|法国|europe
ga|加蓬|africa
gb|英国|europe
gd|格林纳达|america
ge|格鲁吉亚|asia
gf|法属圭亚那|america
gg|根西岛|europe
gh|加纳|africa
gi|直布罗陀|europe
gl|格陵兰|america
gm|冈比亚|africa
gn|几内亚|africa
gp|瓜德罗普|america
gq|赤道几内亚|africa
gr|希腊|europe
gs|南乔治亚岛|antarctica
gt|危地马拉|america
gu|关岛|oceania
gw|几内亚比绍|africa
gy|圭亚那|america
hk|中国香港|asia
hm|赫德岛|antarctica
hn|洪都拉斯|america
hr|克罗地亚|europe
ht|海地|america
hu|匈牙利|europe
ic|加那利群岛|africa
id|印度尼西亚|asia
ie|爱尔兰|europe
il|以色列|asia
im|马恩岛|europe
in|印度|asia
io|英属印度洋领地|asia
iq|伊拉克|asia
ir|伊朗|asia
is|冰岛|europe
it|意大利|europe
je|泽西岛|europe
jm|牙买加|america
jo|约旦|asia
jp|日本|asia
ke|肯尼亚|africa
kg|吉尔吉斯斯坦|asia
kh|柬埔寨|asia
ki|基里巴斯|oceania
km|科摩罗|africa
kn|圣基茨和尼维斯|america
kp|朝鲜|asia
kr|韩国|asia
kw|科威特|asia
ky|开曼群岛|america
kz|哈萨克斯坦|asia
la|老挝|asia
lb|黎巴嫩|asia
lc|圣卢西亚|america
li|列支敦士登|europe
lk|斯里兰卡|asia
lr|利比里亚|africa
ls|莱索托|africa
lt|立陶宛|europe
lu|卢森堡|europe
lv|拉脱维亚|europe
ly|利比亚|africa
ma|摩洛哥|africa
mc|摩纳哥|europe
md|摩尔多瓦|europe
me|黑山|europe
mf|法属圣马丁|america
mg|马达加斯加|africa
mh|马绍尔群岛|oceania
mk|北马其顿|europe
ml|马里|africa
mm|缅甸|asia
mn|蒙古|asia
mo|中国澳门|asia
mp|北马里亚纳群岛|oceania
mq|马提尼克|america
mr|毛里塔尼亚|africa
ms|蒙特塞拉特|america
mt|马耳他|europe
mu|毛里求斯|africa
mv|马尔代夫|asia
mw|马拉维|africa
mx|墨西哥|america
my|马来西亚|asia
mz|莫桑比克|africa
na|纳米比亚|africa
nc|新喀里多尼亚|oceania
ne|尼日尔|africa
nf|诺福克岛|oceania
ng|尼日利亚|africa
ni|尼加拉瓜|america
nl|荷兰|europe
no|挪威|europe
np|尼泊尔|asia
nr|瑙鲁|oceania
nu|纽埃|oceania
nz|新西兰|oceania
om|阿曼|asia
pa|巴拿马|america
pe|秘鲁|america
pf|法属波利尼西亚|oceania
pg|巴布亚新几内亚|oceania
ph|菲律宾|asia
pk|巴基斯坦|asia
pl|波兰|europe
pm|圣皮埃尔和密克隆|america
pn|皮特凯恩群岛|oceania
pr|波多黎各|america
ps|巴勒斯坦|asia
pt|葡萄牙|europe
pw|帕劳|oceania
py|巴拉圭|america
qa|卡塔尔|asia
re|留尼汪|africa
ro|罗马尼亚|europe
rs|塞尔维亚|europe
ru|俄罗斯|europe
rw|卢旺达|africa
sa|沙特阿拉伯|asia
sb|所罗门群岛|oceania
sc|塞舌尔|africa
sd|苏丹|africa
se|瑞典|europe
sg|新加坡|asia
sh|圣赫勒拿|africa
si|斯洛文尼亚|europe
sj|斯瓦尔巴群岛|europe
sk|斯洛伐克|europe
sl|塞拉利昂|africa
sm|圣马力诺|europe
sn|塞内加尔|africa
so|索马里|africa
sr|苏里南|america
ss|南苏丹|africa
st|圣多美和普林西比|africa
sv|萨尔瓦多|america
sx|荷属圣马丁|america
sy|叙利亚|asia
sz|斯威士兰|africa
ta|特里斯坦-达库尼亚|other
tc|特克斯和凯科斯群岛|america
td|乍得|africa
tf|法属南部领地|antarctica
tg|多哥|africa
th|泰国|asia
tj|塔吉克斯坦|asia
tk|托克劳|oceania
tl|东帝汶|asia
tm|土库曼斯坦|asia
tn|突尼斯|africa
to|汤加|oceania
tr|土耳其|asia
tt|特立尼达和多巴哥|america
tv|图瓦卢|oceania
tw|中国台湾|asia
tz|坦桑尼亚|africa
ua|乌克兰|europe
ug|乌干达|africa
um|美国本土外小岛屿|oceania
un|联合国|other
us|美国|america
uy|乌拉圭|america
uz|乌兹别克斯坦|asia
va|梵蒂冈|europe
vc|圣文森特和格林纳丁斯|america
ve|委内瑞拉|america
vg|英属维尔京群岛|america
vi|美属维尔京群岛|america
vn|越南|asia
vu|瓦努阿图|oceania
wf|瓦利斯和富图纳|oceania
ws|萨摩亚|oceania
xk|科索沃|europe
ye|也门|asia
yt|马约特|africa
za|南非|africa
zm|赞比亚|africa
zw|津巴布韦|africa
england|英格兰|europe
scotland|苏格兰|europe
wales|威尔士|europe`

/** 代码 → 中文名。 */
export const FLAG_CN_NAME: Record<string, string> = {}
/** 代码 → 大洲。 */
export const FLAG_CONTINENT: Record<string, FlagContinent> = {}

for (const line of RAW.trim().split('\n')) {
  const [code, cn, continent] = line.split('|')
  FLAG_CN_NAME[code] = cn
  FLAG_CONTINENT[code] = continent as FlagContinent
}

/** 英国三地旗（subdivision flag）单独用标签序列表示。 */
const SUBDIVISION_CHARS: Record<string, string> = {
  england: '\u{1F3F4}\u{E0067}\u{E0062}\u{E0065}\u{E006E}\u{E0067}\u{E007F}',
  scotland: '\u{1F3F4}\u{E0067}\u{E0062}\u{E0073}\u{E0063}\u{E0074}\u{E007F}',
  wales: '\u{1F3F4}\u{E0067}\u{E0062}\u{E0077}\u{E006C}\u{E0073}\u{E007F}',
}

/** 区域指示符（Regional Indicator）基址。 */
const RI_BASE = 0x1f1e6

/** 由两位国家代码算出旗帜字符。 */
export function flagChar(code: string): string {
  if (SUBDIVISION_CHARS[code]) return SUBDIVISION_CHARS[code]
  if (code.length !== 2) return ''
  return String.fromCodePoint(
    RI_BASE + (code.charCodeAt(0) - 97),
    RI_BASE + (code.charCodeAt(1) - 97),
  )
}

/** 旗帜字符 → 中文名（供搜索别名用）。 */
export const FLAG_ALIAS: Record<string, string[]> = (() => {
  const table: Record<string, string[]> = {}
  for (const code of Object.keys(FLAG_CN_NAME)) {
    const char = flagChar(code)
    if (!char) continue
    table[char] = [FLAG_CN_NAME[code], code.toUpperCase()]
  }
  return table
})()
