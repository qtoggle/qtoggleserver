import '@/assets/main.css'

import ui from '@nuxt/ui/vue-plugin'
import {createPinia} from 'pinia'
import {createApp} from 'vue'

import {setRequestObserver} from '@/api/client'
import App from '@/App.vue'
import {applyClientSettings} from '@/client-settings'
import {config} from '@/config'
import {registerSharpIcons} from '@/icons'
import {router} from '@/router'
import {useConnectionStore} from '@/stores/connection'
import {useSessionStore} from '@/stores/session'
import {flushSnapshot, pauseWhileHidden} from '@/sync'
import {initPWA} from '@/pwa'
import {syncThemeColor} from '@/utils/theme-color'

applyClientSettings()
syncThemeColor()
initPWA()

const app = createApp(App)
app.use(createPinia())
app.use(router)
app.use(ui)
registerSharpIcons()

const connection = useConnectionStore()
setRequestObserver({begin: connection.requestBegin, end: connection.requestEnd})

const session = useSessionStore()
void session.start()
// Kept running in debug mode, as in the old UI, so breakpoints don't stop the listen loop.
if (!config.debug) {
    pauseWhileHidden(() => session.ready ? session.accessLevel : null)
}
app.mount('#app')

addEventListener('pagehide', flushSnapshot)
// Safari tabs ignore user-scalable=no, but stop pinch zoom when its gesture events are canceled.
document.addEventListener('gesturestart', event => event.preventDefault())
