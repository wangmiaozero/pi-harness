import { createApp } from 'vue'
import { i18n } from '../i18n'
import Panel from './Panel.vue'
import '../styles/main.css'
createApp(Panel).use(i18n).mount('#app')
