import type { AppLocale } from '@shared/constants/language'

const en = {
  search: 'Search sessions and projects',
  sessions: 'Sessions',
  sessionClearAction: 'Clear',
  sessionClear: 'Clear all temporary sessions',
  projects: 'Projects',
  noSessions: 'No media sessions yet',
  noProjects: 'No projects yet',
  sessionName: 'Session {n}',
  kind: { image: 'image', video: 'video' },
  hint: {
    session: 'Results go to the default {kind} folder.',
    project: 'Results go to the selected project folder.'
  },
  saved: 'Saved to {path}',
  history: 'Generated prompts',
  noHistory: 'No generated prompts yet',
  historyHint: 'Click a prompt to restore the request, the reference images and the result.',
  historyUntitled: 'Untitled prompt',
  historyRemove: 'Delete this prompt from history',
  historyClearAction: 'Clear',
  historyClear: 'Clear all generated prompts'
}

const zh: typeof en = {
  search: '搜索会话和项目',
  sessions: '会话',
  sessionClearAction: '清空',
  sessionClear: '清空全部临时会话',
  projects: '项目',
  noSessions: '暂无媒体会话',
  noProjects: '暂无项目',
  sessionName: '会话 {n}',
  kind: { image: '图片', video: '视频' },
  hint: {
    session: '结果保存到默认{kind}目录。',
    project: '结果保存到所选项目文件夹。'
  },
  saved: '已保存到 {path}',
  history: '生成的提示词',
  noHistory: '暂无生成历史',
  historyHint: '点击一条提示词，恢复输入、参考图和生成结果。',
  historyUntitled: '未命名提示词',
  historyRemove: '从历史中删除这条提示词',
  historyClearAction: '清空',
  historyClear: '清空全部历史提示词'
}

export const mediaSidebarMessages: Record<AppLocale, typeof en> = {
  'en-US': en,
  'zh-CN': zh,
  'zh-TW': {
    search: '搜尋工作階段和專案',
    sessions: '工作階段',
    sessionClearAction: '清空',
    sessionClear: '清空全部臨時工作階段',
    projects: '專案',
    noSessions: '尚無媒體工作階段',
    noProjects: '尚無專案',
    sessionName: '工作階段 {n}',
    kind: { image: '圖片', video: '影片' },
    hint: {
      session: '結果儲存到預設{kind}目錄。',
      project: '結果儲存到所選專案資料夾。'
    },
    saved: '已儲存到 {path}',
    history: '生成的提示詞',
    noHistory: '尚無生成歷史',
    historyHint: '點擊一條提示詞，還原輸入、參考圖和生成結果。',
    historyUntitled: '未命名提示詞',
    historyRemove: '從歷史中刪除這條提示詞',
    historyClearAction: '清空',
    historyClear: '清空全部歷史提示詞'
  },
  'ja-JP': {
    search: 'セッションとプロジェクトを検索',
    sessions: 'セッション',
    sessionClearAction: 'クリア',
    sessionClear: '一時セッションをすべて消去',
    projects: 'プロジェクト',
    noSessions: 'メディアセッションはまだありません',
    noProjects: 'プロジェクトがありません',
    sessionName: 'セッション {n}',
    kind: { image: '画像', video: '動画' },
    hint: {
      session: '結果は既定の{kind}フォルダに保存されます。',
      project: '結果は選択したプロジェクトフォルダに保存されます。'
    },
    saved: '{path} に保存しました',
    history: '生成したプロンプト',
    noHistory: '生成履歴はまだありません',
    historyHint: 'プロンプトを選ぶと、入力・参照画像・生成結果を復元します。',
    historyUntitled: '無題のプロンプト',
    historyRemove: 'このプロンプトを履歴から削除',
    historyClearAction: 'クリア',
    historyClear: '生成したプロンプトをすべて消去'
  },
  'ko-KR': {
    search: '세션 및 프로젝트 검색',
    sessions: '세션',
    sessionClearAction: '비우기',
    sessionClear: '임시 세션 모두 지우기',
    projects: '프로젝트',
    noSessions: '아직 미디어 세션이 없습니다',
    noProjects: '프로젝트가 없습니다',
    sessionName: '세션 {n}',
    kind: { image: '이미지', video: '비디오' },
    hint: {
      session: '결과는 기본 {kind} 폴더에 저장됩니다.',
      project: '결과는 선택한 프로젝트 폴더에 저장됩니다.'
    },
    saved: '{path}에 저장했습니다',
    history: '생성한 프롬프트',
    noHistory: '아직 생성 기록이 없습니다',
    historyHint: '프롬프트를 선택하면 입력, 참조 이미지, 생성 결과를 복원합니다.',
    historyUntitled: '제목 없는 프롬프트',
    historyRemove: '이 프롬프트를 기록에서 삭제',
    historyClearAction: '비우기',
    historyClear: '생성한 프롬프트 기록 모두 지우기'
  },
  'de-DE': {
    search: 'Sitzungen und Projekte durchsuchen',
    sessions: 'Sitzungen',
    sessionClearAction: 'Leeren',
    sessionClear: 'Alle temporären Sitzungen leeren',
    projects: 'Projekte',
    noSessions: 'Noch keine Mediensitzungen',
    noProjects: 'Noch keine Projekte',
    sessionName: 'Sitzung {n}',
    kind: { image: 'Bild', video: 'Video' },
    hint: {
      session: 'Ergebnisse landen im Standard-{kind}ordner.',
      project: 'Ergebnisse landen im gewählten Projektordner.'
    },
    saved: 'Gespeichert unter {path}',
    history: 'Erzeugte Prompts',
    noHistory: 'Noch keine erzeugten Prompts',
    historyHint: 'Ein Prompt stellt Anfrage, Referenzbilder und Ergebnis wieder her.',
    historyUntitled: 'Unbenannter Prompt',
    historyRemove: 'Diesen Prompt aus dem Verlauf löschen',
    historyClearAction: 'Leeren',
    historyClear: 'Alle erzeugten Prompts löschen'
  },
  'fr-FR': {
    search: 'Rechercher des sessions et projets',
    sessions: 'Sessions',
    sessionClearAction: 'Vider',
    sessionClear: 'Effacer toutes les sessions temporaires',
    projects: 'Projets',
    noSessions: 'Aucune session média',
    noProjects: 'Aucun projet',
    sessionName: 'Session {n}',
    kind: { image: 'image', video: 'vidéo' },
    hint: {
      session: 'Les résultats vont dans le dossier {kind} par défaut.',
      project: 'Les résultats vont dans le dossier de projet choisi.'
    },
    saved: 'Enregistré dans {path}',
    history: 'Prompts générés',
    noHistory: 'Aucun prompt généré',
    historyHint: 'Cliquez sur un prompt pour restaurer la demande, les images et le résultat.',
    historyUntitled: 'Prompt sans titre',
    historyRemove: "Supprimer ce prompt de l'historique",
    historyClearAction: 'Vider',
    historyClear: 'Effacer tous les prompts générés'
  },
  'ru-RU': {
    search: 'Поиск сессий и проектов',
    sessions: 'Сессии',
    sessionClearAction: 'Очистить',
    sessionClear: 'Удалить все временные сессии',
    projects: 'Проекты',
    noSessions: 'Медиасессий пока нет',
    noProjects: 'Проектов пока нет',
    sessionName: 'Сессия {n}',
    kind: { image: 'изображений', video: 'видео' },
    hint: {
      session: 'Результаты сохраняются в папку {kind} по умолчанию.',
      project: 'Результаты сохраняются в выбранную папку проекта.'
    },
    saved: 'Сохранено в {path}',
    history: 'Созданные промпты',
    noHistory: 'Пока нет созданных промптов',
    historyHint: 'Нажмите на промпт, чтобы восстановить запрос, изображения и результат.',
    historyUntitled: 'Промпт без названия',
    historyRemove: 'Удалить этот промпт из истории',
    historyClearAction: 'Очистить',
    historyClear: 'Удалить все сохранённые промпты'
  }
}
