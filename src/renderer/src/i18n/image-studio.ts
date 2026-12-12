import type { AppLanguage } from '@shared/constants/language'

interface ImageExample {
  name: string
  prompt: string
}

const en = {
  quality: 'Generation quality',
  qualities: { auto: 'Auto', low: 'Low', medium: 'Medium', high: 'High' },
  title: 'Images',
  featured: 'Featured',
  templates: 'Templates',
  library: 'My images',
  create: 'Create',
  useTemplate: 'Use template',
  showMore: 'Show more',
  showLess: 'Show less',
  referenceHint: 'Choose 1 photo',
  model: 'Select model',
  noModels: 'No configured image models',
  empty: 'Generated images will appear here.',
  running: 'Creating your image…',
  stop: 'Stop',
  useAsReference: 'Use as reference',
  removeConfirm: 'Delete this image from your library?',
  libraryError: 'Could not access your local image library.',
  editor: 'Image editor',
  backToImages: 'Back to Images',
  newImage: 'New image',
  versions: 'Versions',
  version: 'Version {n}',
  newPrompt: 'Describe the image you want to create.',
  editPlaceholder: 'Describe how to change this image…',
  missing: 'This image is no longer in My images.',
  markHint: 'Click to mark what to change',
  markup: 'Mark changes',
  markupHint: 'Paint over areas or drop notes so the model knows exactly what to change.',
  brush: 'Brush',
  note: 'Note',
  brushSize: 'Size',
  undo: 'Undo',
  clearMarks: 'Clear marks',
  markCanvas: 'Image to mark',
  markNotes: 'Marked areas',
  markPlaceholder: 'What should change here?',
  markEmpty: 'Paint over an area or add a note on the image. Each mark gets a number.',
  markCount: '{count} marked area | {count} marked areas',
  markLabel: 'Mark {n}',
  removeMark: 'Remove mark {n}',
  done: 'Done',
  maskUnsupported: 'This model redraws the whole image. Marks are sent as written directions.',
  fromChat: 'Chat',
  openEditor: 'Open in editor',
  showModel: 'Show in Images',
  rectangle: 'Rectangle',
  ellipse: 'Ellipse',
  redo: 'Redo',
  featuredData: {
    cinematic: {
      name: 'Desert expedition',
      prompt:
        'Cinematic sci-fi film still, photorealistic. A lone astronaut in a weathered sand-colored suit walks across vast desert dunes toward a colossal ring-shaped alien ruin half-buried in sand. Golden-hour backlight with sun flare, drifting dust, long shadows. Wide anamorphic 2.39:1 framing, 35mm lens, low camera angle, teal-and-orange color grade, fine film grain. No text, no watermark.'
    },
    fashion: {
      name: 'Couture portrait',
      prompt:
        'High-fashion editorial studio portrait, photorealistic. An adult model in a sculptural crimson satin one-shoulder gown with an oversized ruffle, one hand on the hip, confident gaze into the lens. Seamless charcoal backdrop, large softbox key light at 45° with a subtle rim light, glossy fabric highlights. Three-quarter framing, 85mm lens at f/4, magazine-cover retouching with natural skin texture. No text, no logos.'
    },
    isometric: {
      name: 'Isometric art studio',
      prompt:
        "3D isometric miniature diorama of a cozy artist's studio, shown as a cutaway room on a floating base. Wooden bookshelves, an easel with a landscape painting, a leather armchair, potted plants, string lights, and a large sunny window. Soft global illumination, warm pastel palette, clean blush-pink background, tilt-shift miniature feel, highly detailed render in the style of Blender Cycles. No text, no watermark."
    },
    neon: {
      name: 'Rainy night market',
      prompt:
        'Night street photograph, photorealistic. A bustling Asian night-market alley in the rain: red paper lanterns and neon signs, a vendor grilling skewers in rising steam, pedestrians with umbrellas walking away. Reflections on wet pavement, shallow depth of field, 35mm lens at f/1.8, cinematic red-and-cyan neon palette, natural motion blur. No legible text, no watermark.'
    },
    macro: {
      name: 'Morning dew macro',
      prompt:
        'Macro nature photograph, photorealistic. A red ladybug resting on a green fern frond covered in crystal-clear dew drops, each drop refracting the scene around it. Soft early-morning backlight, creamy green-and-gold bokeh. 100mm macro lens, 1:1 magnification, focus-stacked so the subject is sharp from end to end. No text, no watermark.'
    },
    anime: {
      name: 'Seaside town in summer',
      prompt:
        'Hand-painted Japanese anime background art of a sloping seaside town street in midsummer. Wooden houses, blooming hydrangeas and sunflowers, utility poles and power lines, a red post box, and a bright turquoise sea under towering cumulus clouds. Crisp afternoon light, saturated blue sky, detailed painterly textures at the level of feature-film anime backgrounds. No characters, no text.'
    },
    interior: {
      name: 'Japandi living room',
      prompt:
        'Architectural interior photograph, photorealistic. A minimalist Japandi living room with a cream bouclé sofa, travertine coffee table, oak lounge chair, paper pendant lamp, linen curtains, and a large picture window framing a birch forest. Soft diffused daylight, warm neutral palette, two-point perspective, 24mm tilt-shift lens with straight verticals, interior-magazine styling. No people, no text.'
    },
    inkWash: {
      name: 'Ink-wash mountains',
      prompt:
        'Traditional Chinese ink-wash landscape painting (shan shui) on aged rice paper. Layered misty mountains, a cascading waterfall, gnarled pines clinging to cliffs, and a small fishing boat on a calm river. Expressive brushwork with dry-brush texture and graded ink washes, generous negative space, subtle pale indigo and ochre accents, vertical hanging-scroll composition. No seal, no calligraphy, no watermark.'
    }
  } satisfies Record<string, ImageExample>,
  templatesData: {
    landscape: {
      name: 'Alpine blue hour',
      prompt:
        'Landscape photograph shot on medium-format film. A white wooden house on the shore of a still alpine lake at blue hour, dense pine forest behind it, low mist drifting across the water. Cool indigo and slate tones, soft ambient light with a few warmly lit windows, mirror-like reflections. 40mm wide framing, tripod long exposure, subtle Portra-style grain. No people, no text.'
    },
    product: {
      name: 'Studio product shot',
      prompt:
        'Commercial product photograph, photorealistic. A pale sage-green glass perfume bottle with a minimal unbranded label stands on a sculpted travertine block beside a single olive branch. Hard directional sunlight casting crisp leaf shadows, warm beige seamless backdrop. Eye-level 100mm lens at f/8 for full product sharpness, clean luxury-campaign styling. No brand names, no text.'
    },
    illustration: {
      name: 'Painterly koi pond',
      prompt:
        'Gouache and watercolor illustration of a pond seen from above. Two coral-orange koi glide among round lily pads and a few pale blossoms in deep ink-blue water. Loose, expressive brushstrokes, visible cold-press paper grain, gentle ripples, a harmonious complementary orange-and-blue palette. Square composition with balanced negative space. No text, no signature.'
    },
    sculpture: {
      name: 'Glass sculpture',
      prompt:
        'Surreal 3D still-life render. A translucent lavender glass ribbon twisted into a soft knot rests on a dusty-rose cylindrical plinth against a muted mauve backdrop. Physically accurate refraction and caustics, soft studio key light with gentle shadow falloff, subtle surface reflections. Centered composition, 85mm product-shot perspective, minimal premium aesthetic. No text.'
    },
    portrait: {
      name: 'Rainy city portrait',
      prompt:
        'Editorial street portrait, photorealistic. An adult in a cobalt-blue rain jacket holds a clear umbrella on a city street at blue hour while rain falls and neon and street lights reflect on the wet pavement. Waist-up framing, 85mm lens at f/1.8, sharp subject against creamy bokeh, cool blue palette with warm accent lights, candid documentary feel. No text, no logos.'
    },
    storybook: {
      name: 'Floating village',
      prompt:
        "Vintage gouache storybook illustration. A tiny village of red-roofed cottages and a little church sits on a floating island of grass and rock, surrounded by soft clouds and colorful hot-air balloons in a pale sky. Matte opaque paint texture, gentle hand-drawn linework, muted mid-century children's-book palette, whimsical and calm mood. No text."
    },
    food: {
      name: 'Citrus in motion',
      prompt:
        'High-speed commercial food photograph, photorealistic. A wedge of pink grapefruit and sprigs of fresh mint suspended in sparkling water, surrounded by streams of fine bubbles and small splashes. Bright high-key studio lighting with strobe-frozen motion, pale blush-pink background, crisp detail in the juice vesicles. 100mm macro lens, clean beverage-advertising style. No text.'
    },
    architecture: {
      name: 'Museum light and shadow',
      prompt:
        'Architectural photograph, photorealistic. Monolithic stone stairs rise through a sand-colored minimalist museum atrium as hard Mediterranean sunlight slices through a skylight and casts deep geometric shadows. Warm ochre and sand palette, strong graphic contrast, verticals corrected with a 24mm tilt-shift lens, quiet contemplative mood of fine-art architecture photography. No people, no text.'
    }
  } satisfies Record<string, ImageExample>
}

type ExampleNames<T> = { [K in keyof T]: string }

/** Localized example names over the English prompts, which image models follow most reliably. */
function withNames<T extends Record<string, ImageExample>>(examples: T, names: ExampleNames<T>): T {
  return Object.fromEntries(
    Object.entries(examples).map(([id, example]) => [
      id,
      { ...example, name: names[id as keyof T] }
    ])
  ) as T
}

const zh: typeof en = {
  quality: '生成强度',
  qualities: { auto: '自动', low: '低', medium: '中', high: '高' },
  title: '图像',
  featured: '热门',
  templates: '模板',
  library: '我的图像',
  create: '创作',
  useTemplate: '使用模板',
  showMore: '展开更多',
  showLess: '收起',
  referenceHint: '请选择 1 张照片',
  model: '选择模型',
  noModels: '暂无已配置的图像模型',
  empty: '生成的图像会保存在这里。',
  running: '正在生成图像…',
  stop: '终止',
  useAsReference: '用作参考图',
  removeConfirm: '从「我的图像」删除这张图像？',
  libraryError: '无法访问本地图像库。',
  editor: '图像编辑',
  backToImages: '返回图像',
  newImage: '新建图像',
  versions: '版本',
  version: '版本 {n}',
  newPrompt: '描述你想生成的图像。',
  editPlaceholder: '描述要如何修改这张图像…',
  missing: '这张图像已不在「我的图像」中。',
  markHint: '点击图片，标出要修改的地方',
  markup: '标注修改',
  markupHint: '用画笔涂抹区域或添加标注，让模型准确知道要改哪里。',
  brush: '画笔',
  note: '标注',
  brushSize: '大小',
  undo: '撤销',
  clearMarks: '清除标注',
  markCanvas: '待标注图像',
  markNotes: '标注列表',
  markPlaceholder: '这里要怎么改？',
  markEmpty: '在图片上涂抹区域或添加标注，每处标注都会自动编号。',
  markCount: '{count} 处标注',
  markLabel: '标注 {n}',
  removeMark: '删除标注 {n}',
  done: '完成',
  maskUnsupported: '该模型会重绘整张图像，标注将以文字说明发送。',
  fromChat: '对话',
  openEditor: '在编辑器中打开',
  showModel: '在图像中显示',
  rectangle: '矩形选区',
  ellipse: '椭圆选区',
  redo: '重做',
  featuredData: {
    cinematic: {
      name: '沙丘远征',
      prompt:
        '科幻电影剧照，照片级写实。一名身穿风化沙色宇航服的宇航员独自穿越广袤沙丘，走向半埋在沙中的巨型环状外星遗迹。黄金时刻逆光与镜头光晕，扬尘飘散，长投影。2.39:1 变形宽银幕画幅，35mm 镜头低机位仰拍，青橙色调调色，细腻胶片颗粒。无文字、无水印。'
    },
    fashion: {
      name: '高定时装人像',
      prompt:
        '高级时装杂志棚拍人像，照片级写实。成年模特身穿雕塑感酒红色缎面单肩礼服，配夸张荷叶褶皱，一手叉腰，自信直视镜头。无缝炭灰背景，45° 大型柔光箱主光配细微轮廓光，突出缎面光泽。七分身构图，85mm 镜头 f/4，杂志封面级修图并保留自然肤质。无文字、无标志。'
    },
    isometric: {
      name: '等距画室',
      prompt:
        '3D 等距微缩模型场景，展示一间温馨画室的剖面，房间置于悬浮底座上。木质书架、画着风景的画架、皮质扶手椅、绿植、串灯和洒满阳光的大窗户。柔和全局光照，温暖的粉彩配色，干净的浅粉背景，带移轴微缩质感，以类似 Blender Cycles 的高细节渲染。无文字、无水印。'
    },
    neon: {
      name: '雨夜霓虹夜市',
      prompt:
        '夜间街头摄影，照片级写实。雨中热闹的亚洲夜市小巷：红灯笼与霓虹招牌，摊主在升腾的蒸汽中烤串，撑伞行人渐行渐远。湿润路面映出灯光倒影，浅景深，35mm 镜头 f/1.8，电影感红青霓虹配色，自然的动态模糊。不出现可辨认文字，无水印。'
    },
    macro: {
      name: '晨露微距',
      prompt:
        '微距自然摄影，照片级写实。一只红色瓢虫停在挂满晶莹露珠的蕨叶上，每颗露珠都折射出周围景物。清晨柔和逆光，背景是奶油般的绿金色焦外虚化。100mm 微距镜头，1:1 放大倍率，景深合成确保主体从头到尾清晰锐利。无文字、无水印。'
    },
    anime: {
      name: '盛夏海边小镇',
      prompt:
        '日本动画电影风格的手绘背景美术：盛夏时节的海边坡道小镇街景。木造房屋、盛开的绣球花和向日葵、电线杆与电线、红色邮筒，远处是青绿色大海和高耸的积云。清透的午后阳光，饱和的蓝天，细腻的绘画质感，达到动画电影级背景美术水准。不出现人物和文字。'
    },
    interior: {
      name: '日式北欧客厅',
      prompt:
        '建筑室内摄影，照片级写实。极简日式北欧风客厅：奶油色羊羔绒沙发、洞石茶几、橡木休闲椅、纸质吊灯、亚麻窗帘，大幅落地窗外是一片白桦林。柔和漫射的自然光，温暖的中性色调，两点透视，24mm 移轴镜头保持垂直线笔直，呈现室内设计杂志级陈设。无人物、无文字。'
    },
    inkWash: {
      name: '水墨山水',
      prompt:
        '传统中国水墨山水画，绘于泛黄宣纸上。层叠的云雾山峦、飞流直下的瀑布、扎根崖壁的虬松，平静江面上一叶小渔舟。笔墨富有表现力，兼具枯笔皴擦与层层晕染，大面积留白，点缀淡花青与赭石。立轴构图。不加印章、题字和水印。'
    }
  },
  templatesData: {
    landscape: {
      name: '高山蓝调时刻',
      prompt:
        '中画幅胶片风光摄影。蓝调时刻，静谧高山湖畔的一座白色木屋，身后是茂密松林，湖面飘着低垂薄雾。冷靛蓝与石板灰色调，柔和环境光，几扇窗透出暖光，湖面如镜倒影。40mm 广角构图，三脚架长曝光，细腻的 Portra 风格胶片颗粒。无人物、无文字。'
    },
    product: {
      name: '棚拍产品照',
      prompt:
        '商业产品摄影，照片级写实。一只鼠尾草绿玻璃香水瓶（极简无品牌标签）立在雕塑感洞石台上，旁边放一枝橄榄枝。硬朗的定向日光投下清晰的叶影，暖米色无缝背景。平视角度 100mm 镜头，f/8 保证产品整体清晰，呈现高端品牌广告质感。不出现品牌名和文字。'
    },
    illustration: {
      name: '手绘锦鲤池',
      prompt:
        '水粉与水彩插画，俯视池塘。两尾珊瑚橙锦鲤在墨蓝色深水中穿过圆形荷叶与几朵淡色花朵。笔触松弛而富有表现力，保留冷压水彩纸纹理，水面轻泛涟漪，橙蓝互补色调和谐统一。方形构图，留白平衡。无文字、无签名。'
    },
    sculpture: {
      name: '玻璃雕塑',
      prompt:
        '超现实 3D 静物渲染。一条半透明薰衣草紫玻璃带扭转成柔和的结，置于灰粉色圆柱底座上，背景为低饱和藕紫色。物理准确的折射与焦散，柔和的棚拍主光与自然阴影过渡，表面带细微反射。居中构图，85mm 产品摄影视角，极简高级美学。无文字。'
    },
    portrait: {
      name: '雨夜人像',
      prompt:
        '街头人像大片，照片级写实。蓝调时刻的城市街道上，一位身穿钴蓝色雨衣的成年人撑着透明雨伞，细雨落下，霓虹与路灯在湿润路面上映出倒影。半身构图，85mm 镜头 f/1.8，主体清晰、背景奶油般虚化，冷蓝主调配暖色点缀光，带有纪实抓拍感。无文字、无标志。'
    },
    storybook: {
      name: '漂浮村落',
      prompt:
        '复古水粉童书插画。一座漂浮在空中的草地岩石小岛上，坐落着红顶小屋和小教堂组成的迷你村落，四周环绕柔软云朵和五彩热气球，天空淡雅。哑光不透明的颜料质感，温和的手绘线条，低饱和的上世纪中叶童书配色，氛围奇幻而宁静。无文字。'
    },
    food: {
      name: '气泡柚子',
      prompt:
        '高速商业美食摄影，照片级写实。一块粉红西柚和几枝新鲜薄荷悬浮在气泡水中，周围是细密的气泡流与水花。明亮的高调棚拍布光，频闪凝固动态，浅粉色背景，果肉汁胞细节清晰锐利。100mm 微距镜头，干净的饮品广告风格。无文字。'
    },
    architecture: {
      name: '建筑光影',
      prompt:
        '建筑摄影，照片级写实。整块石材砌成的阶梯在暖沙色极简博物馆中庭中拾级而上，地中海强烈日光从天窗斜射而入，投下深邃的几何阴影。暖赭与沙色调，强烈的图形化明暗对比，24mm 移轴镜头校正垂直线，呈现艺术建筑摄影的静谧沉思氛围。无人物、无文字。'
    }
  }
}

export const imageStudioMessages = {
  'en-US': en,
  'zh-CN': zh,
  'zh-TW': {
    ...zh,
    quality: '生成強度',
    qualities: { auto: '自動', low: '低', medium: '中', high: '高' },
    title: '圖像',
    featured: '熱門',
    templates: '範本',
    library: '我的圖像',
    create: '創作',
    useTemplate: '使用範本',
    showMore: '展開更多',
    showLess: '收起',
    referenceHint: '請選擇 1 張照片',
    model: '選擇模型',
    noModels: '目前沒有已設定的圖像模型',
    empty: '生成的圖像會儲存在這裡。',
    running: '正在生成圖像…',
    stop: '終止',
    useAsReference: '用作參考圖',
    removeConfirm: '從「我的圖像」刪除這張圖像？',
    libraryError: '無法存取本機圖像庫。',
    editor: '圖像編輯',
    backToImages: '返回圖像',
    newImage: '新增圖像',
    versions: '版本',
    version: '版本 {n}',
    newPrompt: '描述你想生成的圖像。',
    editPlaceholder: '描述要如何修改這張圖像…',
    missing: '這張圖像已不在「我的圖像」中。',
    markHint: '點擊圖片，標出要修改的地方',
    markup: '標註修改',
    markupHint: '用畫筆塗抹區域或新增標註，讓模型準確知道要改哪裡。',
    brush: '畫筆',
    note: '標註',
    brushSize: '大小',
    undo: '復原',
    clearMarks: '清除標註',
    markCanvas: '待標註圖像',
    markNotes: '標註清單',
    markPlaceholder: '這裡要怎麼改？',
    markEmpty: '在圖片上塗抹區域或新增標註，每處標註都會自動編號。',
    markCount: '{count} 處標註',
    markLabel: '標註 {n}',
    removeMark: '刪除標註 {n}',
    done: '完成',
    maskUnsupported: '此模型會重繪整張圖像，標註將以文字說明送出。',
    fromChat: '對話',
    openEditor: '在編輯器中開啟',
  showModel: '在圖像中顯示',
  rectangle: '矩形選取範圍',
  ellipse: '橢圓選取範圍',
  redo: '重做',
    featuredData: {
      cinematic: {
        name: '沙丘遠征',
        prompt:
          '科幻電影劇照，照片級寫實。一名身穿風化沙色太空衣的太空人獨自穿越廣袤沙丘，走向半埋在沙中的巨型環狀外星遺跡。黃金時刻逆光與鏡頭耀光，揚塵飄散，長投影。2.39:1 變形寬銀幕畫幅，35mm 鏡頭低機位仰拍，青橙色調調色，細膩底片顆粒。無文字、無浮水印。'
      },
      fashion: {
        name: '高訂時裝人像',
        prompt:
          '高級時裝雜誌棚拍人像，照片級寫實。成年模特兒身穿雕塑感酒紅色緞面單肩禮服，配誇張荷葉皺褶，一手叉腰，自信直視鏡頭。無縫炭灰背景，45° 大型柔光箱主光搭配細微輪廓光，突顯緞面光澤。七分身構圖，85mm 鏡頭 f/4，雜誌封面級修圖並保留自然膚質。無文字、無標誌。'
      },
      isometric: {
        name: '等距畫室',
        prompt:
          '3D 等距微縮模型場景，展示一間溫馨畫室的剖面，房間置於懸浮底座上。木質書架、畫著風景的畫架、皮革扶手椅、綠植、串燈和灑滿陽光的大窗戶。柔和全域光照，溫暖的粉彩配色，乾淨的淺粉背景，帶移軸微縮質感，以類似 Blender Cycles 的高細節算繪。無文字、無浮水印。'
      },
      neon: {
        name: '雨夜霓虹夜市',
        prompt:
          '夜間街頭攝影，照片級寫實。雨中熱鬧的亞洲夜市小巷：紅燈籠與霓虹招牌，攤販在升騰的蒸氣中烤串，撐傘行人漸行漸遠。濕潤路面映出燈光倒影，淺景深，35mm 鏡頭 f/1.8，電影感紅青霓虹配色，自然的動態模糊。不出現可辨識文字，無浮水印。'
      },
      macro: {
        name: '晨露微距',
        prompt:
          '微距自然攝影，照片級寫實。一隻紅色瓢蟲停在掛滿晶瑩露珠的蕨葉上，每顆露珠都折射出周圍景物。清晨柔和逆光，背景是奶油般的綠金色散景。100mm 微距鏡頭，1:1 放大倍率，景深合成確保主體從頭到尾清晰銳利。無文字、無浮水印。'
      },
      anime: {
        name: '盛夏海邊小鎮',
        prompt:
          '日本動畫電影風格的手繪背景美術：盛夏時節的海邊坡道小鎮街景。木造房屋、盛開的繡球花和向日葵、電線桿與電線、紅色郵筒，遠處是青綠色大海和高聳的積雲。清透的午後陽光，飽和的藍天，細膩的繪畫質感，達到動畫電影級背景美術水準。不出現人物和文字。'
      },
      interior: {
        name: '日式北歐客廳',
        prompt:
          '建築室內攝影，照片級寫實。極簡日式北歐風客廳：奶油色羊羔絨沙發、洞石茶几、橡木休閒椅、紙質吊燈、亞麻窗簾，大片落地窗外是一片白樺林。柔和漫射的自然光，溫暖的中性色調，兩點透視，24mm 移軸鏡頭保持垂直線筆直，呈現室內設計雜誌級陳設。無人物、無文字。'
      },
      inkWash: {
        name: '水墨山水',
        prompt:
          '傳統中國水墨山水畫，繪於泛黃宣紙上。層疊的雲霧山巒、飛流直下的瀑布、扎根崖壁的虯松，平靜江面上一葉小漁舟。筆墨富有表現力，兼具枯筆皴擦與層層暈染，大面積留白，點綴淡花青與赭石。立軸構圖。不加印章、題字和浮水印。'
      }
    },
    templatesData: {
      landscape: {
        name: '高山藍調時刻',
        prompt:
          '中片幅底片風光攝影。藍調時刻，靜謐高山湖畔的一座白色木屋，身後是茂密松林，湖面飄著低垂薄霧。冷靛藍與石板灰色調，柔和環境光，幾扇窗透出暖光，湖面如鏡倒影。40mm 廣角構圖，三腳架長曝光，細膩的 Portra 風格底片顆粒。無人物、無文字。'
      },
      product: {
        name: '棚拍產品照',
        prompt:
          '商業產品攝影，照片級寫實。一只鼠尾草綠玻璃香水瓶（極簡無品牌標籤）立在雕塑感洞石台上，旁邊放一枝橄欖枝。硬朗的定向日光投下清晰的葉影，暖米色無縫背景。平視角度 100mm 鏡頭，f/8 確保產品整體清晰，呈現高端品牌廣告質感。不出現品牌名稱和文字。'
      },
      illustration: {
        name: '手繪錦鯉池',
        prompt:
          '水粉與水彩插畫，俯視池塘。兩尾珊瑚橙錦鯉在墨藍色深水中穿過圓形荷葉與幾朵淡色花朵。筆觸鬆弛而富有表現力，保留冷壓水彩紙紋理，水面輕泛漣漪，橙藍互補色調和諧統一。方形構圖，留白平衡。無文字、無簽名。'
      },
      sculpture: {
        name: '玻璃雕塑',
        prompt:
          '超現實 3D 靜物算繪。一條半透明薰衣草紫玻璃帶扭轉成柔和的結，置於灰粉色圓柱底座上，背景為低彩度藕紫色。物理準確的折射與焦散，柔和的棚拍主光與自然陰影過渡，表面帶細微反射。置中構圖，85mm 產品攝影視角，極簡高級美學。無文字。'
      },
      portrait: {
        name: '雨夜人像',
        prompt:
          '街頭人像大片，照片級寫實。藍調時刻的城市街道上，一位身穿鈷藍色雨衣的成年人撐著透明雨傘，細雨落下，霓虹與路燈在濕潤路面上映出倒影。半身構圖，85mm 鏡頭 f/1.8，主體清晰、背景奶油般散景，冷藍主調搭配暖色點綴光，帶有紀實抓拍感。無文字、無標誌。'
      },
      storybook: {
        name: '漂浮村落',
        prompt:
          '復古水粉童書插畫。一座漂浮在空中的草地岩石小島上，坐落著紅頂小屋和小教堂組成的迷你村落，四周環繞柔軟雲朵和五彩熱氣球，天空淡雅。霧面不透明的顏料質感，溫和的手繪線條，低彩度的上世紀中葉童書配色，氛圍奇幻而寧靜。無文字。'
      },
      food: {
        name: '氣泡柚子',
        prompt:
          '高速商業美食攝影，照片級寫實。一塊粉紅葡萄柚和幾枝新鮮薄荷懸浮在氣泡水中，周圍是細密的氣泡流與水花。明亮的高調棚拍布光，閃燈凝結動態，淺粉色背景，果肉汁胞細節清晰銳利。100mm 微距鏡頭，乾淨的飲品廣告風格。無文字。'
      },
      architecture: {
        name: '建築光影',
        prompt:
          '建築攝影，照片級寫實。整塊石材砌成的階梯在暖沙色極簡博物館中庭中拾級而上，地中海強烈日光從天窗斜射而入，投下深邃的幾何陰影。暖赭與沙色調，強烈的圖形化明暗對比，24mm 移軸鏡頭校正垂直線，呈現藝術建築攝影的靜謐沉思氛圍。無人物、無文字。'
      }
    }
  },
  'ja-JP': {
    ...en,
    quality: '生成品質',
    qualities: { auto: '自動', low: '低', medium: '中', high: '高' },
    title: '画像',
    featured: 'おすすめ',
    templates: 'テンプレート',
    library: 'マイ画像',
    create: '作成',
    useTemplate: 'テンプレートを使う',
    showMore: 'もっと見る',
    showLess: '閉じる',
    referenceHint: '写真を 1 枚選択',
    model: 'モデルを選択',
    noModels: '設定済みの画像モデルがありません',
    empty: '生成した画像がここに表示されます。',
    running: '画像を生成しています…',
    stop: '停止',
    useAsReference: '参照画像として使う',
    removeConfirm: 'この画像をライブラリから削除しますか？',
    libraryError: 'ローカルの画像ライブラリにアクセスできません。',
    editor: '画像エディター',
    backToImages: '画像に戻る',
    newImage: '新しい画像',
    versions: 'バージョン',
    version: 'バージョン {n}',
    newPrompt: '作成したい画像を説明してください。',
    editPlaceholder: 'この画像をどう変えるか説明してください…',
    missing: 'この画像はマイ画像にありません。',
    markHint: 'クリックして変更箇所をマーク',
    markup: '変更箇所をマーク',
    markupHint: 'ブラシで塗るかメモを置いて、変更したい場所をモデルに正確に伝えます。',
    brush: 'ブラシ',
    note: 'メモ',
    brushSize: 'サイズ',
    undo: '元に戻す',
    clearMarks: 'マークを消去',
    markCanvas: 'マークする画像',
    markNotes: 'マーク一覧',
    markPlaceholder: 'ここをどう変えますか？',
    markEmpty: '画像の一部を塗るか、メモを追加してください。マークには番号が付きます。',
    markCount: '{count} か所をマーク',
    markLabel: 'マーク {n}',
    removeMark: 'マーク {n} を削除',
    done: '完了',
    maskUnsupported: 'このモデルは画像全体を描き直します。マークは文章の指示として送信されます。',
    fromChat: 'チャット',
    openEditor: 'エディターで開く',
    showModel: '画像に表示',
    rectangle: '長方形の選択範囲',
    ellipse: '楕円の選択範囲',
    redo: 'やり直す',
    featuredData: withNames(en.featuredData, {
      cinematic: '砂丘の遠征',
      fashion: 'オートクチュール・ポートレート',
      isometric: 'アイソメトリックのアトリエ',
      neon: '雨の夜市',
      macro: '朝露のマクロ',
      anime: '夏の海辺の町',
      interior: 'ジャパンディのリビング',
      inkWash: '水墨山水'
    }),
    templatesData: withNames(en.templatesData, {
      landscape: '高山のブルーアワー',
      product: 'スタジオ商品撮影',
      illustration: '絵画風の鯉の池',
      sculpture: 'ガラスの彫刻',
      portrait: '雨の街のポートレート',
      storybook: '浮かぶ村',
      food: '弾けるシトラス',
      architecture: '美術館の光と影'
    })
  },
  'ko-KR': {
    ...en,
    quality: '생성 품질',
    qualities: { auto: '자동', low: '낮음', medium: '중간', high: '높음' },
    title: '이미지',
    featured: '추천',
    templates: '템플릿',
    library: '내 이미지',
    create: '만들기',
    useTemplate: '템플릿 사용',
    showMore: '더 보기',
    showLess: '접기',
    referenceHint: '사진 1장 선택',
    model: '모델 선택',
    noModels: '설정된 이미지 모델이 없습니다',
    empty: '생성된 이미지가 여기에 표시됩니다.',
    running: '이미지를 생성하는 중…',
    stop: '중지',
    useAsReference: '참조 이미지로 사용',
    removeConfirm: '라이브러리에서 이 이미지를 삭제할까요?',
    libraryError: '로컬 이미지 라이브러리에 접근할 수 없습니다.',
    editor: '이미지 편집기',
    backToImages: '이미지로 돌아가기',
    newImage: '새 이미지',
    versions: '버전',
    version: '버전 {n}',
    newPrompt: '만들고 싶은 이미지를 설명하세요.',
    editPlaceholder: '이 이미지를 어떻게 바꿀지 설명하세요…',
    missing: '이 이미지는 더 이상 내 이미지에 없습니다.',
    markHint: '클릭해서 바꿀 부분 표시',
    markup: '바꿀 부분 표시',
    markupHint: '브러시로 칠하거나 메모를 남겨 모델이 바꿀 곳을 정확히 알 수 있게 하세요.',
    brush: '브러시',
    note: '메모',
    brushSize: '크기',
    undo: '실행 취소',
    clearMarks: '표시 지우기',
    markCanvas: '표시할 이미지',
    markNotes: '표시 목록',
    markPlaceholder: '여기를 어떻게 바꿀까요?',
    markEmpty: '이미지 일부를 칠하거나 메모를 추가하세요. 표시마다 번호가 붙습니다.',
    markCount: '표시 {count}개',
    markLabel: '표시 {n}',
    removeMark: '표시 {n} 삭제',
    done: '완료',
    maskUnsupported: '이 모델은 이미지 전체를 다시 그립니다. 표시는 글로 된 지시로 전송됩니다.',
    fromChat: '채팅',
    openEditor: '편집기에서 열기',
    showModel: '이미지에 표시',
    rectangle: '사각형 선택 영역',
    ellipse: '타원 선택 영역',
    redo: '다시 실행',
    featuredData: withNames(en.featuredData, {
      cinematic: '사막 원정',
      fashion: '오트쿠튀르 인물 사진',
      isometric: '아이소메트릭 작업실',
      neon: '비 오는 야시장',
      macro: '아침 이슬 접사',
      anime: '한여름 바닷가 마을',
      interior: '재팬디 거실',
      inkWash: '수묵 산수화'
    }),
    templatesData: withNames(en.templatesData, {
      landscape: '고산의 블루 아워',
      product: '스튜디오 제품 사진',
      illustration: '회화풍 잉어 연못',
      sculpture: '유리 조각',
      portrait: '비 오는 도시 인물 사진',
      storybook: '떠 있는 마을',
      food: '톡 쏘는 시트러스',
      architecture: '미술관의 빛과 그림자'
    })
  },
  'ru-RU': {
    ...en,
    quality: 'Качество изображения',
    qualities: { auto: 'Авто', low: 'Низкое', medium: 'Среднее', high: 'Высокое' },
    title: 'Изображения',
    featured: 'Избранное',
    templates: 'Шаблоны',
    library: 'Мои изображения',
    create: 'Создание',
    useTemplate: 'Использовать шаблон',
    showMore: 'Ещё',
    showLess: 'Свернуть',
    referenceHint: 'Выберите 1 фото',
    model: 'Выберите модель',
    noModels: 'Модели для изображений не настроены',
    empty: 'Здесь появятся созданные изображения.',
    running: 'Создаём изображение…',
    stop: 'Остановить',
    useAsReference: 'Использовать как образец',
    removeConfirm: 'Удалить это изображение из библиотеки?',
    libraryError: 'Не удалось открыть локальную библиотеку изображений.',
    editor: 'Редактор изображений',
    backToImages: 'Назад к изображениям',
    newImage: 'Новое изображение',
    versions: 'Версии',
    version: 'Версия {n}',
    newPrompt: 'Опишите изображение, которое хотите создать.',
    editPlaceholder: 'Опишите, как изменить это изображение…',
    missing: 'Этого изображения больше нет в разделе «Мои изображения».',
    markHint: 'Нажмите, чтобы отметить, что изменить',
    markup: 'Отметить изменения',
    markupHint: 'Закрасьте области или добавьте заметки, чтобы модель точно знала, что менять.',
    brush: 'Кисть',
    note: 'Заметка',
    brushSize: 'Размер',
    undo: 'Отменить',
    clearMarks: 'Удалить отметки',
    markCanvas: 'Изображение для отметок',
    markNotes: 'Отмеченные области',
    markPlaceholder: 'Что здесь изменить?',
    markEmpty:
      'Закрасьте область или добавьте заметку на изображении. Каждая отметка получает номер.',
    markCount: 'Отмечено областей: {count}',
    markLabel: 'Отметка {n}',
    removeMark: 'Удалить отметку {n}',
    done: 'Готово',
    maskUnsupported:
      'Эта модель перерисовывает всё изображение. Отметки передаются как текстовые указания.',
    fromChat: 'Чат',
    openEditor: 'Открыть в редакторе',
    showModel: 'Показывать в разделе «Изображения»',
    rectangle: 'Прямоугольная область',
    ellipse: 'Овальная область',
    redo: 'Повторить',
    featuredData: withNames(en.featuredData, {
      cinematic: 'Экспедиция в пустыне',
      fashion: 'Портрет от кутюр',
      isometric: 'Изометрическая мастерская',
      neon: 'Ночной рынок под дождём',
      macro: 'Утренняя роса крупным планом',
      anime: 'Приморский городок летом',
      interior: 'Гостиная в стиле джапанди',
      inkWash: 'Горы тушью'
    }),
    templatesData: withNames(en.templatesData, {
      landscape: 'Альпийский синий час',
      product: 'Студийная предметная съёмка',
      illustration: 'Живописный пруд с карпами',
      sculpture: 'Стеклянная скульптура',
      portrait: 'Портрет в дождливом городе',
      storybook: 'Парящая деревня',
      food: 'Цитрус в движении',
      architecture: 'Свет и тень музея'
    })
  },
  'fr-FR': {
    ...en,
    quality: 'Qualité de génération',
    qualities: { auto: 'Auto', low: 'Basse', medium: 'Moyenne', high: 'Élevée' },
    title: 'Images',
    featured: 'À découvrir',
    templates: 'Exemples',
    library: 'Mes images',
    create: 'Créer',
    useTemplate: 'Utiliser le modèle',
    showMore: 'Voir plus',
    showLess: 'Réduire',
    referenceHint: 'Choisissez 1 photo',
    model: 'Choisir un modèle',
    noModels: 'Aucun modèle d’image configuré',
    empty: 'Vos images apparaîtront ici.',
    running: 'Création de l’image…',
    stop: 'Arrêter',
    useAsReference: 'Utiliser comme référence',
    removeConfirm: 'Supprimer cette image de la bibliothèque ?',
    libraryError: 'Impossible d’accéder à la galerie locale.',
    editor: 'Éditeur d’image',
    backToImages: 'Retour aux images',
    newImage: 'Nouvelle image',
    versions: 'Versions',
    version: 'Version {n}',
    newPrompt: 'Décrivez l’image que vous voulez créer.',
    editPlaceholder: 'Décrivez comment modifier cette image…',
    missing: 'Cette image ne figure plus dans Mes images.',
    markHint: 'Cliquez pour marquer ce qu’il faut modifier',
    markup: 'Marquer les modifications',
    markupHint:
      'Peignez des zones ou ajoutez des notes pour indiquer précisément au modèle quoi modifier.',
    brush: 'Pinceau',
    note: 'Note',
    brushSize: 'Taille',
    undo: 'Annuler',
    clearMarks: 'Effacer les marques',
    markCanvas: 'Image à annoter',
    markNotes: 'Zones marquées',
    markPlaceholder: 'Que faut-il changer ici ?',
    markEmpty:
      'Peignez une zone ou ajoutez une note sur l’image. Chaque marque reçoit un numéro.',
    markCount: '{count} zone marquée | {count} zones marquées',
    markLabel: 'Marque {n}',
    removeMark: 'Supprimer la marque {n}',
    done: 'Terminé',
    maskUnsupported:
      'Ce modèle redessine toute l’image. Les marques sont envoyées comme consignes écrites.',
    fromChat: 'Chat',
    openEditor: 'Ouvrir dans l’éditeur',
    showModel: 'Afficher dans Images',
    rectangle: 'Sélection rectangulaire',
    ellipse: 'Sélection elliptique',
    redo: 'Rétablir',
    featuredData: withNames(en.featuredData, {
      cinematic: 'Expédition dans le désert',
      fashion: 'Portrait haute couture',
      isometric: 'Atelier isométrique',
      neon: 'Marché de nuit sous la pluie',
      macro: 'Rosée du matin en macro',
      anime: 'Village côtier en été',
      interior: 'Salon japandi',
      inkWash: 'Montagnes à l’encre'
    }),
    templatesData: withNames(en.templatesData, {
      landscape: 'Heure bleue alpine',
      product: 'Packshot en studio',
      illustration: 'Bassin de koïs peint',
      sculpture: 'Sculpture de verre',
      portrait: 'Portrait urbain sous la pluie',
      storybook: 'Village flottant',
      food: 'Agrumes en mouvement',
      architecture: 'Ombre et lumière au musée'
    })
  },
  'de-DE': {
    ...en,
    quality: 'Bildqualität',
    qualities: { auto: 'Auto', low: 'Niedrig', medium: 'Mittel', high: 'Hoch' },
    title: 'Bilder',
    featured: 'Entdecken',
    templates: 'Vorlagen',
    library: 'Meine Bilder',
    create: 'Erstellen',
    useTemplate: 'Vorlage verwenden',
    showMore: 'Mehr anzeigen',
    showLess: 'Weniger',
    referenceHint: '1 Foto auswählen',
    model: 'Modell auswählen',
    noModels: 'Keine Bildmodelle konfiguriert',
    empty: 'Erstellte Bilder erscheinen hier.',
    running: 'Bild wird erstellt…',
    stop: 'Stopp',
    useAsReference: 'Als Referenz verwenden',
    removeConfirm: 'Dieses Bild aus der Galerie löschen?',
    libraryError: 'Auf die lokale Bildergalerie konnte nicht zugegriffen werden.',
    editor: 'Bildeditor',
    backToImages: 'Zurück zu Bildern',
    newImage: 'Neues Bild',
    versions: 'Versionen',
    version: 'Version {n}',
    newPrompt: 'Beschreiben Sie das Bild, das Sie erstellen möchten.',
    editPlaceholder: 'Beschreiben Sie, wie dieses Bild geändert werden soll…',
    missing: 'Dieses Bild ist nicht mehr in „Meine Bilder“.',
    markHint: 'Klicken, um Änderungen zu markieren',
    markup: 'Änderungen markieren',
    markupHint:
      'Bemalen Sie Bereiche oder setzen Sie Notizen, damit das Modell genau weiß, was zu ändern ist.',
    brush: 'Pinsel',
    note: 'Notiz',
    brushSize: 'Größe',
    undo: 'Rückgängig',
    clearMarks: 'Markierungen löschen',
    markCanvas: 'Zu markierendes Bild',
    markNotes: 'Markierte Bereiche',
    markPlaceholder: 'Was soll hier geändert werden?',
    markEmpty:
      'Bemalen Sie einen Bereich oder fügen Sie eine Notiz hinzu. Jede Markierung erhält eine Nummer.',
    markCount: '{count} markierter Bereich | {count} markierte Bereiche',
    markLabel: 'Markierung {n}',
    removeMark: 'Markierung {n} entfernen',
    done: 'Fertig',
    maskUnsupported:
      'Dieses Modell zeichnet das ganze Bild neu. Markierungen werden als schriftliche Anweisungen gesendet.',
    fromChat: 'Chat',
    openEditor: 'Im Editor öffnen',
    showModel: 'Unter „Bilder“ anzeigen',
    rectangle: 'Rechteckige Auswahl',
    ellipse: 'Elliptische Auswahl',
    redo: 'Wiederholen',
    featuredData: withNames(en.featuredData, {
      cinematic: 'Wüstenexpedition',
      fashion: 'Haute-Couture-Porträt',
      isometric: 'Isometrisches Atelier',
      neon: 'Nachtmarkt im Regen',
      macro: 'Morgentau in Makro',
      anime: 'Küstenstadt im Sommer',
      interior: 'Japandi-Wohnzimmer',
      inkWash: 'Tuschelandschaft'
    }),
    templatesData: withNames(en.templatesData, {
      landscape: 'Blaue Stunde in den Alpen',
      product: 'Studio-Produktfoto',
      illustration: 'Gemalter Koi-Teich',
      sculpture: 'Glasskulptur',
      portrait: 'Porträt im Stadtregen',
      storybook: 'Schwebendes Dorf',
      food: 'Zitrus in Bewegung',
      architecture: 'Licht und Schatten im Museum'
    })
  }
} satisfies Record<Exclude<AppLanguage, 'auto'>, typeof en>
