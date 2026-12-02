import '@/assets/main.css'

import ui from '@nuxt/ui/vue-plugin'
import {createPinia} from 'pinia'
import {createApp} from 'vue'

import {getAccess} from '@/api/access'
import {loadStoredCredentials} from '@/api/credentials'
import App from '@/App.vue'
import {router} from '@/router'
import {useConnectionStore} from '@/stores/connection'
import {flushSnapshot, startSync} from '@/sync'

const app = createApp(App)
app.use(createPinia())
app.use(router)
app.use(ui)
app.mount('#app')

addEventListener('pagehide', flushSnapshot)

// Temporary start-up until the login page exists: use stored credentials, or none.
loadStoredCredentials()
getAccess().then(startSync).catch(error => useConnectionStore().setStatus('disconnected', error))
