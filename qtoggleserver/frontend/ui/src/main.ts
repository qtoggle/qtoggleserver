import '@/assets/main.css'

import ui from '@nuxt/ui/vue-plugin'
import {createPinia} from 'pinia'
import {createApp} from 'vue'

import App from '@/App.vue'
import {router} from '@/router'
import {useSessionStore} from '@/stores/session'
import {flushSnapshot} from '@/sync'

const app = createApp(App)
app.use(createPinia())
app.use(router)
app.use(ui)

void useSessionStore().start()
app.mount('#app')

addEventListener('pagehide', flushSnapshot)
