/**
 * 图标分组内的小节划分。
 *
 * 一个分组动辄两三百个图标，铺平一屏很难找。这里的规则用「关键词 → 小节」
 * 的方式在构建期给每个图标打上小节标签，IconPicker 再按小节分段渲染，
 * 同一个分组内部也能像飞书那样分层浏览。
 *
 * 规则按顺序匹配，命中第一条即算；都没命中的落到「其它」。
 */

export type SectionRule = {
  /** 小节标题。 */
  label: string
  /** 命中关键词（对图标英文名做小写包含匹配）。 */
  keywords: string[]
}

/** 分组 key → 有序小节规则。 */
export const GROUP_SECTIONS: Record<string, SectionRule[]> = {
  // 旗帜不走关键词规则，按国家代码归属大洲（见下方 FLAG_REGIONS）
  flags: [],
  favorites: [
    { label: '项目与工作', keywords: ['folder', 'dart', 'rocket', 'jigsaw', 'test tube', 'memo', 'clipboard', 'inbox', 'outbox', 'card file'] },
    { label: '图表与数据', keywords: ['chart', 'abacus', 'bar'] },
    { label: '沟通与协作', keywords: ['speech', 'link', 'busts in silhouette', 'house'] },
    { label: '提醒与日程', keywords: ['bell', 'date', 'alarm', 'hourglass', 'calendar'] },
    { label: '设计与创意', keywords: ['bulb', 'brain', 'art', 'paint', 'seedling', 'pushpin', 'magnet'] },
    { label: '状态与风险', keywords: ['check mark', 'exclamation', 'warning', 'fire', 'star'] },
    { label: '导航与方位', keywords: ['compass', 'world map', 'snow capped', 'checkered flag', 'map'] },
    { label: '工具与设置', keywords: ['hammer', 'wrench', 'tool', 'gear', 'slider', 'knob'] },
    { label: '文件与文档', keywords: ['page facing up', 'page with curl', 'card index', 'card index dividers', 'notebook', 'ledger', 'scroll', 'newspaper', 'bookmark', 'e-mail', 'iphone', 'computer', 'desktop computer', 'printer', 'keyboard', 'three button mouse', 'cd', 'dvd', 'floppy disk', 'electric plug', 'battery', 'key', 'lock', 'unlock', 'package', 'triangular ruler', 'straight ruler', 'clapper', 'movie camera', 'film projector', 'film frames', 'studio microphone', 'control knobs', 'mag', 'star2'] },
    { label: '商务与金融', keywords: ['moneybag', 'money with wings', 'shopping trolley', 'shopping bags', 'credit card', 'atm', 'dollar', 'euro', 'pound', 'yen', 'no entry', 'banknote'] },
    { label: '硬件与工具', keywords: ['dna', 'microscope', 'telescope', 'flashlight', 'satellite antenna', 'toolbox', 'pick', 'crossed swords', 'hammer and wrench', 'abacus', 'backpack', 'necktie', 'shirt', 'jeans', 'dress', 'athletic shoe', 'crown', 'paperclip', 'linked paperclips', 'izakaya lantern'] },
  ],
  smileys: [
    { label: '面部表情', keywords: ['grinning', 'grin', 'smile', 'wink', 'smiley', 'laughing', 'blush', 'relieved', 'smirk', 'unamused', 'disappointed', 'pensive', 'confused', 'worried', 'angry', 'cry', 'sob', 'scream', 'flushed', 'zipper', 'sunglasses', 'mask', 'face', 'mouth', 'tongue', 'lips'] },
    { label: '情绪与心情', keywords: ['heart', 'love', 'kiss', 'sparkling', 'fire', 'anger', 'bomb', 'boom', 'zzz', 'sweat', 'dizzy', 'dashing', 'hole', 'hankey', 'scream', 'explosion', 'collision', 'sweat droplets', 'sweat smile', 'two hearts', 'heartpulse', 'heartbeat', 'revolving hearts', 'cupid', 'sparkling heart', 'love letter', 'broken heart', 'blue heart', 'green heart', 'yellow heart', 'purple heart', 'black heart', 'gift heart', 'heart decoration'] },
    { label: '人物与角色', keywords: ['alien', 'ghost', 'ogre', 'goblin', 'imp', 'invader', 'clown', 'baby', 'boy', 'girl', 'man', 'woman', 'older', 'person'] },
    { label: '表情与文字', keywords: ['speech bubble', 'anger bubble', 'thought', 'love letter', 'hole', '100'] },
    { label: '装饰与节日', keywords: ['party', 'christmas', 'birthday', 'firework', 'sparkler', 'balloon', 'confetti', 'ribbon', 'gift', 'tree', 'bell', 'santa'] },
    { label: '常用符号', keywords: ['check', 'cross', 'question', 'exclamation', 'copyright', 'registered', 'tm', 'new', 'free', 'ok', 'sos', 'up', 'cool'] },
    { label: '面部表情', keywords: ['joy', 'innocent', 'yum', 'expressionless', 'confounded', 'kissing', 'rage', 'persevere', 'triumph', 'frowning', 'anguished', 'fearful', 'weary', 'sleepy', 'grimacing', 'hushed', 'astonished', 'sleeping', 'relaxed', 'star-struck', 'exploding head', 'skull and crossbones', 'skull', 'dash', 'see no evil', 'hear no evil', 'speak no evil', 'joy cat', 'kissing cat', 'pouting cat', 'smiling face', 'smiling eyes', 'white smiling face', 'wink'] },
  ],
  people: [
    { label: '面部与五官', keywords: ['eye', 'ear', 'nose', 'lips', 'tongue', 'face', 'bust'] },
    { label: '手势与肢体', keywords: ['hand', 'finger', 'wave', 'clap', 'footprint', 'leg', 'arm', 'raised', 'fist', 'ok hand', 'point', 'muscle', 'victory', 'eyes', 'facepunch', 'open hands', 'footprints', 'pinched fingers', 'horns', 'handshake', 'crossed fingers', 'palms up together', 'selfie', 'shrug', 'bow', 'pray', 'nail care', 'massage', 'haircut', 'couplekiss', 'no good', 'walking', 'rowboat', 'bicyclist', 'mountain bicyclist', 'bath', 'sleeping accommodation', 'breast-feeding', '1', 'v'] },
    { label: '人物形象', keywords: ['boy', 'girl', 'man', 'woman', 'child', 'baby', 'family', 'couple', 'people', 'person', 'silhouette', 'prince', 'princess', 'bride', 'adult', 'older adult', 'two men', 'two women'] },
    { label: '职业与身份', keywords: ['worker', 'doctor', 'teacher', 'officer', 'farmer', 'artist', 'pilot', 'scientist', 'judge', 'nurse', 'police', 'firefighter', 'cook', 'student', 'mechanic', 'singer', 'royalty', 'technologist', 'astronaut', 'cop', 'guard', 'guardsman', 'detective', 'spy', 'sleuth', 'supervisor', 'supervillain', 'ninja'] },
    { label: '运动与表演', keywords: ['running', 'swimming', 'surfing', 'golf', 'lifting', 'snowboard', 'horse racing', 'juggling', 'dancing', 'performing', 'runner', 'surfer', 'swimmer', 'weight lifter', 'golfer', 'snowboarder', 'skier', 'fencer', 'wrestlers', 'water polo', 'handball', 'dancer', 'dancers', 'gymnast', 'juggler'] },
    { label: '服饰与造型', keywords: ['costume', 'hat', 'shoe', 'glasses', 'womans', 'mans', 'kimono', 'helmet', 'scarf'] },
    { label: '角色与幻想', keywords: ['angel', 'santa', 'mermaid', 'vampire', 'elf', 'genie', 'mage', 'superhero', 'zombie', 'troll', 'fairy', 'mrs claus', 'mx claus', 'merman', 'merperson'] },
    { label: '身体与器官', keywords: ['foot', 'tooth', 'bone', 'lungs', 'anatomical heart'] },
  ],
  animals: [
    { label: '树木与花卉', keywords: ['tree', 'tulip', 'blossom', 'rose', 'hibiscus', 'sunflower', 'cactus', 'herb', 'clover', 'leaf', 'leaves', 'maple', 'rosette', 'rice', 'palm', 'evergreen', 'deciduous'] },
    { label: '家养与宠物', keywords: ['cat', 'dog', 'mouse', 'rat', 'rabbit', 'hamster', 'poodle', 'service dog', 'guide dog', 'goat', 'sheep', 'cow', 'pig', 'horse', 'rooster', 'chicken', 'duck'] },
    { label: '野生动物', keywords: ['tiger', 'leopard', 'lion', 'bear', 'wolf', 'fox', 'deer', 'monkey', 'crocodile', 'snake', 'dragon', 'whale', 'dolphin', 'elephant', 'panda', 'koala', 'tiger'] },
    { label: '鸟类与飞行', keywords: ['bird', 'penguin', 'eagle', 'owl', 'duck', 'dove', 'parrot', 'bat'] },
    { label: '海洋与爬行', keywords: ['fish', 'octopus', 'shark', 'crab', 'lobster', 'turtle', 'snail', 'dolphin', 'whale', 'jellyfish'] },
    { label: '昆虫与微物', keywords: ['bug', 'bee', 'butterfly', 'beetle', 'ant', 'spider', 'snail', 'worm', 'fly', 'ladybug', 'cricket', 'mosquito', 'cockroach', 'microbe', 'bug', 'bee', 'butterfly', 'beetle', 'ant', 'spider', 'worm'] },
    { label: '星座与天象', keywords: ['aries', 'taurus', 'gemini', 'cancer', 'leo', 'virgo', 'libra', 'scorpio', 'sagittarius', 'capricorn', 'aquarius', 'pisces', 'ophiuchus', 'unicorn'] },
    { label: '农畜与家禽', keywords: ['ox', 'water buffalo', 'cow2', 'ram', 'pig2', 'boar', 'turkey', 'dromedary camel', 'camel', 'llama', 'chick', 'rooster', 'chicken', 'duck', 'goat', 'sheep', 'horse', 'racehorse', 'mouse2', 'rabbit2', 'cat2', 'dog2', 'tiger2'] },
    { label: '野生动物', keywords: ['gorilla', 'lizard', 'rhinoceros', 'giraffe', 'zebra', 'hedgehog', 'sauropod', 't-rex', 'kangaroo', 'hippopotamus', 'raccoon', 'badger', 'swan', 'mammoth', 'dodo', 'sloth', 'otter', 'orangutan', 'skunk', 'flamingo', 'beaver', 'bison', 'seal', 'leopard', 'crocodile', 'snake', 'dragon', 'elephant', 'panda', 'koala', 'tiger', 'fox', 'bear', 'wolf', 'deer', 'monkey'] },
    { label: '花卉与杂物', keywords: ['bouquet', 'white flower', 'wilted flower', 'potted plant', 'feather', 'shamrock', 'shell', 'four leaf clover', 'herb'] },
    { label: '水生与两栖', keywords: ['blowfish', 'frog', 'fish', 'octopus', 'shark', 'crab', 'lobster', 'turtle', 'snail', 'dolphin', 'whale', 'jellyfish'] },
    { label: '野生动物', keywords: ['whale2', 'chipmunk', 'scorpion', 'peacock'] },
    { label: '身体与痕迹', keywords: ['feet'] },
  ],
  food: [
    { label: '水果', keywords: ['apple', 'banana', 'grapes', 'melon', 'watermelon', 'tangerine', 'lemon', 'pineapple', 'pear', 'peach', 'cherries', 'strawberry', 'kiwi', 'coconut', 'mango', 'avocado', 'kiwifruit', 'blueberries', 'olive', 'leafy green', 'coconut', 'mango', 'avocado'] },
    { label: '蔬菜与植物', keywords: ['tomato', 'eggplant', 'corn', 'mushroom', 'chestnut', 'hot pepper', 'onion', 'garlic', 'carrot', 'broccoli', 'cucumber', 'potato', 'leaf', 'herb', 'salad', 'pepper'] },
    { label: '主食与烘焙', keywords: ['bread', 'rice', 'noodle', 'spaghetti', 'ramen', 'curry', 'pizza', 'hamburger', 'fries', 'sandwich', 'taco', 'burrito', 'hotdog', 'cake', 'croissant', 'bagel', 'pretzel', 'pancake', 'waffle', 'dumpling', 'bun'] },
    { label: '肉蛋与水产', keywords: ['meat', 'poultry', 'bacon', 'cut of meat', 'fish', 'shrimp', 'oyster', 'egg', 'fried', 'stew', 'dango', 'oden', 'sushi'] },
    { label: '甜点与零食', keywords: ['cookie', 'chocolate', 'candy', 'ice cream', 'lollipop', 'custard', 'honey', 'cake', 'pie', 'pudding'] },
    { label: '饮品与酒', keywords: ['coffee', 'tea', 'beer', 'wine', 'cocktail', 'juice', 'milk', 'sake', 'champagne', 'tropical', 'soda', 'mate'] },
    { label: '餐具与调味', keywords: ['fork', 'knife', 'spoon', 'chopsticks', 'plate', 'bowl', 'cup', 'jar', 'pot', 'salt', 'crystal', 'kitchen', 'cooking'] },
    { label: '甜点与零食', keywords: ['icecream', 'shaved ice', 'doughnut', 'cupcake', 'popcorn', 'peanuts', 'ice cube', 'cheese wedge', 'butter', 'fondue', 'birthday', 'cake'] },
    { label: '饮品与酒', keywords: ['beers', 'clinking glasses', 'tumbler glass', 'beverage box', 'teapot', 'baby bottle', 'coffee', 'tea', 'beer', 'wine', 'cocktail', 'juice', 'milk', 'sake', 'champagne', 'tropical drink', 'soda'] },
    { label: '中式与亚洲', keywords: ['bento', 'hocho', 'amphora', 'shallow pan of food', 'stuffed flatbread', 'flatbread', 'tamale', 'falafel', 'rice cracker', 'rice ball', 'rice', 'curry', 'ramen', 'spaghetti', 'oden', 'dango', 'sushi', 'fried shrimp', 'fish cake', 'moon cake', 'fortune cookie', 'takeout box', 'canned food'] },
    { label: '水产与海鲜', keywords: ['crab', 'squid', 'lobster', 'shrimp', 'oyster', 'fish'] },
    { label: '主食与烘焙', keywords: ['pancakes'] },
  ],
  travel: [
    { label: '天象与天气', keywords: ['moon', 'sun', 'star', 'cloud', 'rain', 'snow', 'lightning', 'tornado', 'cyclone', 'fog', 'rainbow', 'thermometer', 'milky way', 'sunrise', 'sunset', 'volcano', 'foggy', 'closed umbrella', 'wind blowing face', 'stars', 'night with stars', 'mostly sunny', 'barely sunny', 'sunny', 'umbrella', 'umbrella on ground', 'snowman', 'comet', 'hotsprings', 'zap', 'partly sunny', 'droplet', 'snowflake', 'ringed planet'] },
    { label: '地理与地球', keywords: ['earth', 'globe', 'continent', 'island', 'mount', 'desert', 'beach', 'ocean', 'sea', 'river', 'lake', 'rock', 'wood'] },
    { label: '交通工具', keywords: ['car', 'bus', 'train', 'tram', 'airplane', 'rocket', 'ship', 'boat', 'ferry', 'bike', 'scooter', 'tractor', 'taxi', 'ambulance', 'truck', 'motorcycle', 'helicopter', 'trolley', 'steam locomotive', 'bullettrain', 'train2', 'metro', 'light rail', 'station', 'trolleybus', 'busstop', 'minibus', 'fire engine', 'oncoming automobile', 'articulated lorry', 'monorail', 'mountain railway', 'suspension railway', 'mountain cableway', 'aerial tramway', 'speedboat', 'traffic light', 'vertical traffic light', 'motorway', 'railway track', 'canoe', 'flying saucer', 'skateboard', 'auto rickshaw', 'roller skate', 'motorized wheelchair', 'manual wheelchair', 'parachute', 'rotating light', 'satellite', 'fuelpump'] },
    { label: '建筑与场所', keywords: ['house', 'office', 'building', 'castle', 'church', 'temple', 'mosque', 'hospital', 'school', 'bank', 'museum', 'factory', 'stadium', 'park', 'tent', 'hut', 'department store', 'convenience', 'carousel horse', 'ferris wheel', 'roller coaster', 'camping', 'cityscape', 'hotel', 'love hotel', 'barber', 'wedding', 'kaaba', 'synagogue', 'tokyo tower', 'statue of liberty', 'japan', 'construction', 'octagonal sign', 'oil drum', 'bricks', 'shinto shrine', 'mountain', 'bridge at night', 'fountain', 'seat'] },
    { label: '旅行与出行', keywords: ['luggage', 'passport', 'ticket', 'visa', 'passport control', 'customs', 'bellhop', 'bed', 'door', 'anchor', 'compass', 'map', 'signpost'] },
    { label: '时间与计时', keywords: ['clock1', 'clock2', 'clock3', 'clock4', 'clock5', 'clock6', 'clock7', 'clock8', 'clock9', 'clock10', 'clock11', 'clock12', 'clock130', 'clock230', 'clock330', 'clock430', 'clock530', 'clock630', 'clock730', 'clock830', 'clock930', 'clock1030', 'clock1130', 'clock1230', 'mantelpiece clock', 'watch', 'hourglass', 'stopwatch', 'timer clock', 'hourglass flowing sand'] },
  ],
  activities: [
    { label: '节庆与活动', keywords: ['christmas', 'halloween', 'new year', 'firework', 'sparkler', 'confetti', 'ribbon', 'balloon', 'tada', 'party', 'gift', 'lantern', 'dolls', 'wind chime', 'tanabata', 'fireworks', 'firecracker', 'red envelope', 'nazar amulet', 'sparkles', 'bamboo', 'rice scene', 'flags', 'pinata', 'mahjong'] },
    { label: '体育与竞赛', keywords: ['ball', 'goal', 'trophy', 'medal', 'football', 'basketball', 'baseball', 'tennis', 'volleyball', 'cricket', 'hockey', 'rugby', 'golf', 'ski', 'snowboard', 'running', 'bowling', 'boxing', 'fencing', 'weight'] },
    { label: '游戏与博彩', keywords: ['game', 'video game', 'slot', 'dice', '8ball', 'joker', 'card', 'poker', 'spade', 'club', 'heart suit', 'diamond suit'] },
    { label: '艺术与表演', keywords: ['performing', 'music', 'drum', 'guitar', 'microphone', 'headphone', 'musical', 'saxophone', 'trumpet', 'violin', 'piano', 'singing', 'dance', 'actor'] },
    { label: '户外与休闲', keywords: ['fishing', 'camping', 'tent', 'beach', 'hiking', 'boat', 'ski', 'swimming', 'running', 'film', 'camera', 'movie', 'tv', 'cinema', 'theatre'] },
    { label: '奖励与徽章', keywords: ['medal', 'trophy', 'award', 'badge', 'reminder ribbon', 'military', 'rank'] },
    { label: '票务与卡片', keywords: ['admission tickets', 'ticket', 'flower playing cards', 'chess pawn', 'spades', 'clubs', 'hearts', 'diamonds', 'frame with picture'] },
    { label: '球类与竞技', keywords: ['badminton racquet and shuttlecock', 'curling stone', 'lacrosse', 'softball', 'soccer', 'ice skate', 'flying disc', 'sled', 'diving mask', 'martial arts uniform', 'joystick'] },
    { label: '手工与玩具', keywords: ['thread', 'yarn', 'teddy bear', 'yo-yo', 'kite', 'magic wand', 'sewing needle', 'knot'] },
  ],
  objects: [
    { label: '乐器与音乐', keywords: ['musical', 'note', 'guitar', 'saxophone', 'trumpet', 'violin', 'keyboard', 'microphone', 'headphones', 'score', 'drum', 'banjo'] },
    { label: '服饰与配件', keywords: ['hat', 'shoe', 'dress', 'shirt', 'jeans', 'kimono', 'bikini', 'glasses', 'scarf', 'belt', 'purse', 'handbag', 'pouch', 'lipstick', 'ring', 'womans', 'mans', 'crown'] },
    { label: '医疗与护理', keywords: ['syringe', 'pill', 'hospital', 'doctor', 'thermometer', 'first aid', 'bandage', 'dna', 'microscope', 'test tube', 'petri', 'stethoscope'] },
    { label: '书籍文具', keywords: ['book', 'notebook', 'ledger', 'scroll', 'page', 'memo', 'paperclip', 'pen', 'pencil', 'marker', 'scissors', 'ruler', 'label', 'calendar', 'paper'] },
    { label: '办公与居家', keywords: ['briefcase', 'file', 'folder', 'card', 'disk', 'floppy', 'cd', 'dvd', 'telephone', 'telephone', 'chair', 'household', 'door', 'smoking', 'toilet', 'shower', 'bathtub', 'couch and lamp', 'bed', 'elevator', 'shield', 'mirror', 'window', 'plunger', 'bucket', 'toothbrush', 'broom', 'basket', 'soap', 'sponge', 'fire extinguisher', 'safety pin', 'safety vest', 'headstone', 'placard', 'candle', 'water closet', 'bathtub', 'household', 'sandal'] },
    { label: '厨具与工具', keywords: ['bottle', 'spoon', 'fork', 'knife', 'chopsticks', 'plate', 'bowl', 'cup', 'pot', 'magnet', 'bomb', 'key', 'lock', 'hammer', 'wrench', 'tool'] },
    { label: '通信与媒体', keywords: ['pager', 'fax', 'loudspeaker', 'mega', 'incoming envelope', 'envelope with arrow', 'mailbox', 'postbox', 'postal horn', 'calling', 'camera', 'video camera', 'tv', 'radio', 'vhs', 'speaker', 'sound', 'loud sound', 'mag right', 'no bell', 'email', 'telephone', 'mute', 'clapper', 'movie camera', 'film projector', 'studio microphone', 'film frames', 'loudspeaker', 'lens', 'satellite'] },
    { label: '服饰与配件', keywords: ['school satchel', 'mortar board', 'tophat', 'eyeglasses', 'high heel', 'sandal', 'boot', 'dark sunglasses', 'sari', 'lab coat', 'goggles', 'hiking boot', 'billed cap', 'gloves', 'coat', 'socks', 'ballet shoes', 'one-piece swimsuit', 'briefs', 'shorts', 'thong sandal', 'military helmet', 'helmet with white cross', 'bikini', 'womans clothes', 'mans shoe', 'necktie', 'shirt', 'jeans', 'dress', 'athletic shoe', 'lipstick', 'purse', 'handbag', 'pouch', 'ring', 'gem', 'crown'] },
    { label: '工具与器械', keywords: ['bow and arrow', 'nut and bolt', 'gun', 'paintbrush', 'crayon', 'trackball', 'wastebasket', 'axe', 'razor', 'screwdriver', 'ladder', 'hook', 'carpentry saw', 'boomerang', 'drop of blood', 'alembic', 'coffin', 'funeral urn', 'phone', 'scales', 'prayer beads', 'squared key', 'ballot box with ballot', 'moyai', 'syringe', 'pill', 'dna', 'microscope', 'test tube', 'notes', 'books', 'bookmark', 'minidisc', 'round pushpin'] },
    { label: '工具与器械', keywords: ['compression', 'rolled up newspaper', 'probing cane', 'diya lamp', 'accordion', 'mouse trap', 'chains', 'pencil2', 'black nib'] },
  ],
  symbols: [
    { label: '键帽与字母', keywords: ['a', 'b', 'o2', 'parking', 'ab', 'cl', 'cool', 'free', 'id', 'new', 'ng', 'ok', 'sos', 'up', 'vs', 'koko', 'sa'] },
    { label: '标识与徽章', keywords: ['keycap', 'copyright', 'registered', 'tm', 'trade mark'] },
    { label: '数字符号', keywords: ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'] },
    { label: '中日韩符号', keywords: ['u7121', 'u6307', 'u7981', 'u7a7a', 'u5408', 'u6e80', 'u6709', 'u6708', 'u7533', 'u6708', 'u5143', 'u53f7', 'u4e2d'] },
    { label: '货币与单位', keywords: ['dollar', 'euro', 'pound', 'yen', 'yuan', 'won', 'rupee', 'cent', 'currency', 'percent'] },
    { label: '箭头与几何', keywords: ['arrow', 'triangle', 'circle', 'square', 'diamond'] },
    { label: '宗教与占卜', keywords: ['om', 'star and crescent', 'khanda', 'yin yang', 'wheel of dharma', 'orthodox', 'latin cross', 'star of david', 'peace', 'menorah', 'six pointed', 'five pointed'] },
    { label: '公共信息标识', keywords: ['hash', 'u5272', 'u55b6', 'ideograph advantage', 'accept', 'cinema', 'name badge', 'vibration mode', 'mobile phone off', 'no mobile phones', 'signal strength', 'radio button', 'back', 'end', 'on', 'soon', 'top', 'underage', 'capital abcd', 'abcd', '1234', 'symbols', 'abc', 'beginner', 'trident', 'no entry sign', 'no smoking', 'put litter in its place', 'do not litter', 'potable water', 'non-potable water', 'no bicycles', 'no pedestrians', 'children crossing', 'mens', 'womens', 'restroom', 'baby symbol', 'wc', 'passport control', 'customs', 'baggage claim', 'left luggage', 'place of worship', 'bangbang', 'interrobang', 'information source', 'eject', 'fast forward', 'rewind', 'double vertical bar', 'ballot box with check', 'radioactive sign', 'biohazard sign', 'female sign', 'male sign', 'recycle', 'infinity', 'wheelchair', 'medical symbol', 'atom symbol', 'fleur de lis', 'transgender symbol', 'heavy check mark', 'heavy multiplication x', 'sparkle', 'x', 'negative squared cross mark', 'question', 'grey question', 'grey exclamation', 'heavy plus sign', 'heavy minus sign', 'heavy division sign', 'curly loop', 'loop', 'wavy dash', 'part alternation mark', 'congratulations', 'secret', 'o', 'm', 'twisted rightwards arrows', 'repeat', 'arrows clockwise', 'arrows counterclockwise', 'low brightness', 'high brightness'] },
    { label: '星座与占星', keywords: ['aries', 'taurus', 'gemini', 'cancer', 'leo', 'virgo', 'libra', 'scorpius', 'sagittarius', 'capricorn', 'aquarius', 'pisces', 'ophiuchus'] },
  ],
  arrows: [
    { label: '基础方向', keywords: ['leftwards arrow', 'rightwards arrow', 'upwards arrow', 'downwards arrow', 'left right arrow', 'up down arrow'] },
    { label: '双向与循环', keywords: ['two headed', 'open circle', 'clockwise', 'anticlockwise', 'loop', 'zigzag', 'harpoon', 'arrow with tail'] },
    { label: '拐角与折线', keywords: ['corner', 'with tip', 'wave arrow', 'with stroke', 'from bar', 'to bar', 'over'] },
    { label: '箭头与字符', keywords: ['arrowhead', 'upwards black arrow', 'white arrow', 'black arrow', 'downwards black arrow'] },
    { label: '成组与多向', keywords: ['paired arrows', 'double arrow', 'triple arrow', 'quadruple arrow', 'three rightwards arrows', 'three leftwards arrows', 'left right double arrow', 'up down double arrow', 'north west double arrow', 'north east double arrow', 'south east double arrow', 'south west double arrow', 'long leftwards double arrow', 'long rightwards double arrow', 'long left right double arrow'] },
    { label: '虚线与波浪', keywords: ['squiggle arrow', 'dashed arrow', 'double dash arrow', 'triple dash arrow', 'long rightwards squiggle arrow'] },
    { label: '斜向与交叉', keywords: ['north west', 'north east', 'south east', 'south west', 'crossing', 'rising diagonal', 'falling diagonal'] },
    { label: '鱼尾与圆头', keywords: ['fish tail', 'circled plus', 'small circle', 'open headed arrow', 'rounded head'] },
    { label: '几何底纹', keywords: ['square with top half black', 'square with bottom half black', 'square with upper right diagonal half black', 'square with lower left diagonal half black', 'diamond with left half black', 'diamond with right half black', 'diamond with top half black', 'diamond with bottom half black', 'dotted square', 'black very small square', 'white very small square', 'black pentagon', 'white pentagon', 'white hexagon', 'black hexagon', 'horizontal black hexagon', 'black large circle', 'black medium diamond', 'white medium diamond', 'black medium lozenge', 'white medium lozenge', 'black small diamond', 'black small lozenge', 'white small lozenge', 'white small lozenge', 'black horizontal ellipse', 'white horizontal ellipse', 'black vertical ellipse', 'white vertical ellipse', 'black small star', 'white small star', 'black right pointing pentagon', 'white right pointing pentagon'] },
    { label: '折返与转向', keywords: ['arrow pointing downwards then curving', 'arrow pointing downwards then curving leftwards', 'arrow pointing downwards then curving rightwards', 'arrow with hook', 'arrow with vertical stroke', 'arrow with tail', 'with hook'] },
    { label: '折返与转向', keywords: ['short slanted north arrow', 'short backslanted south arrow'] },
  ],
  shapes: [
    { label: '方形与矩形', keywords: ['square', 'rectangle'] },
    { label: '三角形', keywords: ['triangle', 'pointer'] },
    { label: '圆形与椭圆', keywords: ['circle', 'dotted circle', 'fisheye', 'lozenge', 'ellipse'] },
    { label: '菱形与多边形', keywords: ['diamond', 'pentagon', 'hexagon', 'octagon', 'rhombus', 'lozenge'] },
    { label: '线段与虚线', keywords: ['horizontal', 'vertical', 'dashed', 'dotted', 'line', 'stroke'] },
    { label: '区块与阴影', keywords: ['with fill', 'hatch', 'cross', 'shadow', 'shadowed'] },
    { label: '括号与底纹', keywords: ['bracket', 'brace', 'parenthesis', 'with lower', 'with upper'] },
    { label: '平行四边形', keywords: ['parallelogram'] },
    { label: '靶心与弹点', keywords: ['bullseye', 'inverse bullet', 'white bullet'] },
    { label: '弧线与象限', keywords: ['quadrant', 'circular arc'] },
    { label: '方块区块', keywords: ['block', 'eighth', 'quarter', 'half', 'shade'] },
    { label: '多边形', keywords: ['pentagon', 'hexagon'] },
  ],
  status: [
    { label: '勾选与叉号', keywords: ['check mark', 'multiplication x', 'ballot x', 'cross'] },
    { label: '十字与信仰', keywords: ['greek cross', 'latin cross', 'maltese cross', 'star and crescent', 'orthodox'] },
    { label: '星形与放射', keywords: ['star', 'asterisk', 'spoked', 'pinwheel', 'rectilinear'] },
    { label: '工具与标记', keywords: ['scissors', 'pencil', 'nib', 'tape drive', 'telephone location', 'position indicator'] },
    { label: '圆环与徽记', keywords: ['circled', 'open centre', 'black centre', 'outlined', 'heavy', 'shadowed'] },
    { label: '花饰与雪花', keywords: ['florette', 'snowflake', 'trifoliate'] },
    { label: '竖线与括号装饰', keywords: ['vertical bar', 'parenthesis ornament', 'curly bracket ornament', 'floral heart', 'paragraph sign ornament', 'tortoise shell bracket'] },
    { label: '箭头头部', keywords: ['arrowhead', 'rightwards arrow', 'shaded white rightwards arrow', 'feathered', 'wedge tailed', 'teardrop barbed', 'drafting point', 'triangle headed'] },
    { label: '菱形与叉号', keywords: ['black diamond minus white x'] },
    { label: '竖线与括号装饰', keywords: ['pointing angle bracket ornament'] },
  ],
  tech: [
    { label: '几何与制图', keywords: ['projective', 'perspective', 'ceiling', 'floor', 'crop', 'arc', 'segment', 'sector', 'angle', 'square lozenge', 'telephone recorder', 'position indicator', 'place of interest sign', 'corner', 'frown', 'cylindricity', 'all around profile', 'symmetry', 'total runout', 'dimension origin', 'conical taper', 'slope', 'counterbore', 'countersink', 'square foot', 'straightness', 'flatness', 'white trapezium', 'observer eye symbol'] },
    { label: '界面与按键', keywords: ['option key', 'erase', 'rectangle box', 'bracket', 'key', 'viewdata', 'diameter', 'electric arrow', 'wavy line'] },
    { label: '箭头与指示', keywords: ['arrowhead', 'not sign', 'arrow'] },
    { label: '电学与符号', keywords: ['benzene', 'integral', 'integral'] },
    { label: 'APL 功能符号', keywords: ['apl functional symbol'] },
    { label: '牙科符号', keywords: ['dentistry symbol'] },
    { label: '节拍与度量', keywords: ['metrical', 'brevity'] },
    { label: '括号与延伸', keywords: ['parenthesis', 'extension', 'summation top', 'summation bottom', 'radical symbol bottom', 'vertical box line', 'scan line'] },
    { label: '电气与电源', keywords: ['ac current', 'electrical intersection', 'power symbol', 'power on', 'power on off symbol', 'power sleep symbol', 'direct current', 'earth ground', 'fuse', 'electrical'] },
    { label: '系统与编辑', keywords: ['insertion symbol', 'continuous underline symbol', 'discontinuous underline symbol', 'emphasis symbol', 'composition symbol', 'enter symbol', 'helm symbol', 'bell symbol', 'undo symbol', 'previous page', 'next page', 'print screen symbol', 'clear screen symbol', 'monostable symbol', 'hysteresis symbol', 'passive pull', 'open circuit output', 'software function symbol', 'shouldered open box', 'monostable'] },
    { label: '系统与编辑', keywords: ['not check mark', 'return symbol', 'decimal exponent symbol', 'vertical line with middle dot', 'white square with centre vertical line', 'circled horizontal bar with notch', 'circled triangle down', 'left pointing triangle', 'right pointing triangle', 'up pointing triangle', 'down pointing triangle'] },
  ],
  math: [
    { label: '集合与逻辑', keywords: ['superset', 'multiset', 'square image', 'square original', 'square cap', 'square cup', 'normal subgroup', 'original of', 'image of', 'multimap', 'hermitian', 'intercalate', 'double superset','for all', 'there exists', 'complement', 'element of', 'contains', 'empty set', 'end of proof', 'logical and', 'logical or', 'implies', 'equivalent', 'not equal', 'subset', 'union', 'intersection', 'nabla', 'increment', 'does not contain', 'does not divide', 'does not precede', 'does not succeed', 'n ary summation', 'there does not exist'] },
    { label: '算术与运算符', keywords: ['plus', 'minus', 'division', 'multiplication', 'equals', 'percent', 'proportional', 'square root', 'cube root', 'fourth root', 'sum', 'product', 'coproduct', 'asterisk operator', 'ring operator', 'bullet operator', 'dot plus', 'plus or minus'] },
    { label: '几何与角度', keywords: ['angle', 'right angle', 'divides', 'parallel', 'perpendicular', 'degree', 'circle', 'sphere'] },
    { label: '希腊字母', keywords: ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'theta', 'lambda', 'mu', 'pi', 'sigma', 'omega', 'phi', 'rho', 'tau', 'psi', 'chi'] },
    { label: '字母与符号', keywords: ['letter', 'mathematical', 'script'] },
    { label: '比较与等式', keywords: ['equal', 'less than', 'greater than', 'precedes', 'succeeds', 'much less', 'much greater', 'asymptotically', 'approximately', 'almost equal', 'identical', 'measured by', 'questioned equal', 'between', 'difference between', 'estimates', 'equiangular', 'corresponds to', 'geometrically equal', 'ring equal', 'ring in equal', 'homothetic', 'geometric proportion', 'excess', 'proportion', 'ratio'] },
    { label: '积分与微积分', keywords: ['integral', 'partial differential', 'therefore', 'because'] },
    { label: '逻辑与布尔', keywords: ['true', 'forces', 'models', 'assertion', 'does not prove', 'does not force', 'not true', 'xor', 'nand', 'nor', 'turnstile', 'not equal', 'implies', 'equivalent', 'negated'] },
    { label: '运算符', keywords: ['circled times', 'circled dot', 'circled dash', 'squared times', 'squared dot', 'dot operator', 'star operator', 'bowtie', 'pitchfork', 'right tack', 'left tack', 'down tack', 'up tack', 'tilde operator', 'reversed tilde', 'not tilde', 'inverted lazy s', 'sine wave', 'double vertical bar', 'vertical ellipsis', 'midline horizontal ellipsis', 'diagonal ellipsis', 'z notation bag membership', 'partial differential'] },
    { label: '字母与常量', keywords: ['double struck capital', 'double struck italic', 'numero sign', 'planck constant', 'euler constant', 'scruple', 'ounce sign', 'ohm sign', 'kelvin sign', 'angstrom sign', 'care of', 'cada una', 'account of', 'addressed to the subject', 'prescription take', 'response', 'service mark', 'telephone sign', 'versicle', 'property line', 'facsimile sign', 'per sign', 'aktieselskab', 'estimated symbol', 'alef symbol', 'bet symbol', 'gimel symbol', 'dalet symbol', 'rotated capital', 'turned capital', 'turned sans serif', 'turned ampersand', 'double struck n ary summation'] },
    { label: '比较与等式', keywords: ['approaches the limit', 'triple tilde', 'right triangle', 'diamond operator', 'centre line symbol', 'l b bar symbol', 'sound recording copyright', 'double struck capital n'] },
    { label: '字母与常量', keywords: ['reversed sans serif', 'turned small', 'samaritan'] },
  ],
  office: [
    { label: '星象与天气', keywords: ['star', 'sun', 'moon', 'thunderstorm', 'cloud', 'rain', 'snow'] },
    { label: '宗教与灵性', keywords: ['ankh', 'chi rho', 'cross of', 'farsi', 'adi shakti', 'hammer and sickle', 'trigram', 'caution sign', 'caduceus', 'om', 'syriac cross', 'monogram for', 'digram for', 'floral heart', 'floral heart bullet', 'reversed rotated floral heart bullet', 'black smiling face', 'white circle with dot', 'black circle with', 'medium small white circle'] },
    { label: '通讯与工具', keywords: ['telephone', 'telephone location', 'magnifying', 'pencil'] },
    { label: '选举与政治', keywords: ['ballot box', 'saltire', 'conjunction', 'opposition', 'ascending node', 'descending node', 'shogi', 'index'] },
    { label: '货币与商务', keywords: ['currency', 'money', 'coin', 'credit', 'bank', 'atm'] },
    { label: '行星与天体', keywords: ['mercury', 'earth', 'jupiter', 'saturn', 'uranus', 'neptune', 'pluto', 'ringed planet'] },
    { label: '棋类与牌面', keywords: ['chess', 'draughts', 'die face', 'white heart suit', 'white diamond suit', 'white spade suit', 'white club suit'] },
    { label: '音乐记号', keywords: ['quarter note', 'eighth note', 'beamed eighth notes', 'beamed sixteenth notes', 'music flat sign', 'music natural sign', 'music sharp sign'] },
    { label: '回收与环保', keywords: ['recycling symbol', 'recycled paper', 'partially recycled paper', 'universal recycling symbol'] },
    { label: '旗帜与标识', keywords: ['white flag', 'black flag', 'white flag with horizontal middle black stripe', 'square four corners', 'cup on black square', 'gear without hub', 'gear with handles', 'map symbol for lighthouse', 'headstone graveyard symbol', 'historic site', 'castle', 'black cross on shield', 'pentagram', 'interlaced pentagram', 'inverted pentagram', 'staff of hermes', 'flower', 'three lines converging'] },
    { label: '性别与关系', keywords: ['doubled female sign', 'doubled male sign', 'interlocked female and male sign', 'male and female sign', 'male with stroke sign', 'vertical male with stroke sign', 'horizontal male with stroke sign', 'marriage symbol', 'divorce symbol', 'unmarried partnership symbol', 'neuter'] },
    { label: '占星与神话', keywords: ['ceres', 'pallas', 'juno', 'vesta', 'chiron', 'sextile', 'semisextile', 'quincunx', 'sesquiquadrate', 'astrological symbol'] },
    { label: '交通与路牌', keywords: ['crossing lanes', 'disabled car', 'car sliding', 'one way', 'lane merge', 'drive slow sign', 'entry', 'restricted left entry', 'black truck', 'heavy white down pointing triangle', 'falling diagonal'] },
    { label: '交通与路牌', keywords: ['two way left way traffic', 'heavy circle with stroke and two dots above'] },
    { label: '棋类与牌面', keywords: ['black snowman', 'white diamond in square', 'white circle with two dots'] },
    { label: '工具与标记', keywords: ['squared key'] },
  ],
  finance: [
    { label: '货币符号', keywords: ['currency sign', 'dollar', 'euro', 'pound', 'yen', 'yuan', 'won', 'rupee', 'franc', 'lira', 'peso', 'cent', 'bitcoin', 'cruzeiro', 'peseta', 'tenge', 'manat', 'ruble'] },
    { label: '全角与标点', keywords: ['fullwidth'] },
    { label: '其它符号', keywords: ['sign'] },
    { label: '分数', keywords: ['vulgar fraction', 'fraction numerator'] },
    { label: '罗马数字', keywords: ['roman numeral'] },
    { label: '字母变体', keywords: ['latin small letter reversed c', 'turned digit', 'turned capital', 'turned sans serif', 'turned ampersand', 'rotated capital', 'double struck capital', 'double struck italic', 'alef symbol', 'bet symbol', 'gimel symbol', 'dalet symbol'] },
    { label: '货币与票据', keywords: ['currency exchange', 'coin', 'receipt', 'estimated symbol', 'property line', 'numero sign', 'per sign', 'aktieselskab', 'facsimile sign', 'service mark', 'telephone sign', 'versicle', 'prescription take', 'response', 'sound recording copyright', 'ounce sign', 'scruple', 'planck constant', 'euler constant', 'ohm sign', 'kelvin sign', 'angstrom sign'] },
  ],
}

/**
 * 归并：同一个分组里出现多次的小节标题合并成一条（关键词取并集），
 * 否则同一小节会被拆成两段，网格里出现两个同名小标题。
 */
for (const [groupKey, rules] of Object.entries(GROUP_SECTIONS)) {
  const merged = new Map<string, string[]>()
  const order: string[] = []
  for (const rule of rules) {
    if (!merged.has(rule.label)) {
      merged.set(rule.label, [])
      order.push(rule.label)
    }
    merged.get(rule.label)!.push(...rule.keywords)
  }
  GROUP_SECTIONS[groupKey] = order.map((label) => ({
    label,
    keywords: [...new Set(merged.get(label)!)],
  }))
}

/**
 * 旗帜分组按地区细分：国家旗帜的名称形如 flag-cn，用两位国家代码归属大洲。
 */
const FLAG_REGIONS: { label: string; codes: string[] }[] = [
  { label: '亚洲旗帜', codes: ['cn', 'jp', 'kr', 'kp', 'mn', 'tw', 'hk', 'mo', 'in', 'id', 'sg', 'my', 'th', 'vn', 'ph', 'kh', 'la', 'mm', 'bd', 'lk', 'np', 'pk', 'af', 'kz', 'kg', 'tj', 'tm', 'uz', 'az', 'ge', 'am', 'il', 'sa', 'qa', 'kw', 'bh', 'om', 'ye', 'jo', 'lb', 'sy', 'iq', 'ir'] },
  { label: '欧洲旗帜', codes: ['gb', 'uk', 'fr', 'de', 'es', 'pt', 'it', 'nl', 'be', 'ch', 'at', 'se', 'no', 'fi', 'dk', 'is', 'ie', 'pl', 'cz', 'sk', 'hu', 'ro', 'bg', 'gr', 'hr', 'si', 'rs', 'ba', 'me', 'mk', 'al', 'lt', 'lv', 'ee', 'by', 'ua', 'md', 'ru', 'tr', 'cy', 'mt', 'lu', 'va', 'sm', 'ad', 'mc', 'li', 'va'] },
  { label: '非洲旗帜', codes: ['za', 'eg', 'ng', 'ke', 'gh', 'ma', 'dz', 'tn', 'ly', 'sd', 'ss', 'et', 'tz', 'ug', 'rw', 'bi', 'cd', 'cg', 'ga', 'cm', 'ci', 'sn', 'ml', 'bf', 'ne', 'td', 'mali', 'gn', 'gw', 'sl', 'lr', 'tg', 'bj', 'mr', 'cv', 'gm', 'gw', 'mg', 'mu', 'km', 'sc', 'za'] },
  { label: '美洲旗帜', codes: ['us', 'ca', 'mx', 'br', 'ar', 'cl', 'co', 'pe', 've', 'ec', 'bo', 'py', 'uy', 'cu', 'do', 'gt', 'hn', 'sv', 'ni', 'cr', 'pa', 'jm', 'ht', 'bs', 'bb', 'bz', 'tt', 'ag', 'kn', 'dm', 'gd', 'vc', 'lc', 'mq', 'gf', 'gy', 'sr'] },
  { label: '大洋洲旗帜', codes: ['au', 'nz', 'fj', 'pg', 'sb', 'vu', 'ws', 'to', 'ki', 'nr', 'tv', 'mh', 'fm', 'pw', 'nc', 'pf'] },
]

/** 名称归一：小写、非字母数字统一成空格，便于关键词匹配。 */
function normalizeName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()
}

/**
 * 判断图标是否命中某条规则。
 *
 * 按「整词」匹配：关键词本身可能被拆成多个词（如 hammer and wrench），
 * 只要在名称的连续词序列里出现就算命中。
 * 这样 'id' 不会误命中 'index'，'man' 也不会误命中 'woman'。
 */
function matchRule(words: string[], rule: SectionRule): boolean {
  return rule.keywords.some((keyword) => {
    const parts = keyword
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
      .split(' ')
      .filter(Boolean)
    if (!parts.length) return false
    for (let i = 0; i + parts.length <= words.length; i += 1) {
      let hit = true
      for (let j = 0; j < parts.length; j += 1) {
        if (words[i + j] !== parts[j]) {
          hit = false
          break
        }
      }
      if (hit) return true
    }
    return false
  })
}

/** 旗帜分组的小节：按国家代码归属大洲（非旗帜条目排到最后）。 */
function flagSection(name: string): { label: string; rank: number } | null {
  // 国旗有两种命名：flag-cn（ISO 前缀式）与 cn（裸代码式）
  const match = /^(?:flag )?([a-z]{2})$/.exec(normalizeName(name))
  if (!match) return null
  const code = match[1]
  for (let i = 0; i < FLAG_REGIONS.length; i += 1) {
    if (FLAG_REGIONS[i].codes.includes(code)) {
      return { label: FLAG_REGIONS[i].label, rank: i }
    }
  }
  return { label: '其它旗帜', rank: FLAG_REGIONS.length }
}

/**
 * 给分组内的条目补小节标签（已有 section 的条目不动）。
 *
 * 返回排序后的条目：同小节的条目排在一起，节与节之间按规则顺序排列。
 */
export function applySections<T extends { name: string; section?: string }>(
  items: T[],
  groupKey: string,
): T[] {
  const rules = GROUP_SECTIONS[groupKey]
  if (!rules) return items

  const scored = items.map((item, index) => {
    if (item.section) return { item, index, rank: -1, label: item.section }
    const name = normalizeName(item.name)
    const words = name.split(' ').filter(Boolean)
    if (groupKey === 'flags') {
      const flag = flagSection(item.name)
      if (flag) return { item, index, rank: flag.rank, label: flag.label }
      const isFlag = normalizeName(item.name).includes('flag')
      return {
        item,
        index,
        rank: FLAG_REGIONS.length + 1,
        label: isFlag ? '旗帜样式' : '标识与旗帜',
      }
    }
    for (let i = 0; i < rules.length; i += 1) {
      if (matchRule(words, rules[i])) return { item, index, rank: i, label: rules[i].label }
    }
    return { item, index, rank: rules.length, label: '其它' }
  })

  // 稳定排序：先按规则顺序，再按原顺序，保证同小节连续且原有次序不乱
  scored.sort((a, b) => (a.rank - b.rank) || (a.index - b.index))
  return scored.map((entry) => ({ ...entry.item, section: entry.label })) as T[]
}

