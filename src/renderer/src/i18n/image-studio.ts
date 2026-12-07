import type { AppLanguage } from '@shared/constants/language'

const en = {
  quality: 'Generation quality',
  qualities: { auto: 'Auto', low: 'Low', medium: 'Medium', high: 'High' },
  title: 'Images',
  create: 'Create',
  model: 'Select model',
  noModels: 'No configured image models',
  empty: 'Generated images will appear here.',
  running: 'Creating your image…',
  stop: 'Stop',
  useAsReference: 'Use as reference',
  removeConfirm: 'Delete this image from your library?',
  libraryError: 'Could not access your local image library.'
}

const zh: typeof en = {
  quality: '生成强度',
  qualities: { auto: '自动', low: '低', medium: '中', high: '高' },
  title: '图像',
  create: '创作',
  model: '选择模型',
  noModels: '暂无已配置的图像模型',
  empty: '生成的图像会保存在这里。',
  running: '正在生成图像…',
  stop: '终止',
  useAsReference: '用作参考图',
  removeConfirm: '从「我的图像」删除这张图像？',
  libraryError: '无法访问本地图像库。'
}

export const imageStudioMessages = {
  'en-US': en,
  'zh-CN': zh,
  'zh-TW': {
    ...zh,
    quality: '生成強度',
    qualities: { auto: '自動', low: '低', medium: '中', high: '高' },
    title: '圖像',
    create: '創作',
    model: '選擇模型',
    noModels: '目前沒有已設定的圖像模型',
    empty: '生成的圖像會儲存在這裡。',
    running: '正在生成圖像…',
    stop: '終止',
    useAsReference: '用作參考圖',
    removeConfirm: '從「我的圖像」刪除這張圖像？',
    libraryError: '無法存取本機圖像庫。'
  },
  'ja-JP': {
    ...en,
    quality: '生成品質',
    qualities: { auto: '自動', low: '低', medium: '中', high: '高' },
    title: '画像',
    create: '作成',
    model: 'モデルを選択',
    noModels: '設定済みの画像モデルがありません',
    empty: '生成した画像がここに表示されます。',
    running: '画像を生成しています…',
    stop: '停止',
    useAsReference: '参照画像として使う',
    removeConfirm: 'この画像をライブラリから削除しますか？',
    libraryError: 'ローカルの画像ライブラリにアクセスできません。'
  },
  'ko-KR': {
    ...en,
    quality: '생성 품질',
    qualities: { auto: '자동', low: '낮음', medium: '중간', high: '높음' },
    title: '이미지',
    create: '만들기',
    model: '모델 선택',
    noModels: '설정된 이미지 모델이 없습니다',
    empty: '생성된 이미지가 여기에 표시됩니다.',
    running: '이미지를 생성하는 중…',
    stop: '중지',
    useAsReference: '참조 이미지로 사용',
    removeConfirm: '라이브러리에서 이 이미지를 삭제할까요?',
    libraryError: '로컬 이미지 라이브러리에 접근할 수 없습니다.'
  },
  'ru-RU': {
    ...en,
    quality: 'Качество изображения',
    qualities: { auto: 'Авто', low: 'Низкое', medium: 'Среднее', high: 'Высокое' },
    title: 'Изображения',
    create: 'Создание',
    model: 'Выберите модель',
    noModels: 'Модели для изображений не настроены',
    empty: 'Здесь появятся созданные изображения.',
    running: 'Создаём изображение…',
    stop: 'Остановить',
    useAsReference: 'Использовать как образец',
    removeConfirm: 'Удалить это изображение из библиотеки?',
    libraryError: 'Не удалось открыть локальную библиотеку изображений.'
  },
  'fr-FR': {
    ...en,
    quality: 'Qualité de génération',
    qualities: { auto: 'Auto', low: 'Basse', medium: 'Moyenne', high: 'Élevée' },
    title: 'Images',
    create: 'Créer',
    model: 'Choisir un modèle',
    noModels: 'Aucun modèle d’image configuré',
    empty: 'Vos images apparaîtront ici.',
    running: 'Création de l’image…',
    stop: 'Arrêter',
    useAsReference: 'Utiliser comme référence',
    removeConfirm: 'Supprimer cette image de la bibliothèque ?',
    libraryError: 'Impossible d’accéder à la galerie locale.'
  },
  'de-DE': {
    ...en,
    quality: 'Bildqualität',
    qualities: { auto: 'Auto', low: 'Niedrig', medium: 'Mittel', high: 'Hoch' },
    title: 'Bilder',
    create: 'Erstellen',
    model: 'Modell auswählen',
    noModels: 'Keine Bildmodelle konfiguriert',
    empty: 'Erstellte Bilder erscheinen hier.',
    running: 'Bild wird erstellt…',
    stop: 'Stopp',
    useAsReference: 'Als Referenz verwenden',
    removeConfirm: 'Dieses Bild aus der Galerie löschen?',
    libraryError: 'Auf die lokale Bildergalerie konnte nicht zugegriffen werden.'
  }
} satisfies Record<Exclude<AppLanguage, 'auto'>, typeof en>
