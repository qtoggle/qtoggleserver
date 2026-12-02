import {fileURLToPath, URL} from 'node:url'

import ui from '@nuxt/ui/vite'
import vue from '@vitejs/plugin-vue'
import {defineConfig} from 'vitest/config'

// The qtoggleserver that the dev server sends API requests to.
const API_SERVER_URL = process.env.QTOGGLESERVER_URL ?? 'http://127.0.0.1:8888'

export default defineConfig(({command}) => ({
    // Builds use relative paths, so they work under any proxy sub-path. The server sets the page's <base>.
    base: command === 'build' ? './' : '/ui/',
    plugins: [
        vue(),
        ui({
            ui: {
                colors: {
                    primary: 'sky',
                    neutral: 'zinc'
                }
            },
            // Bundle every icon we use. Devices often have no internet, so the online icon API is not an option.
            icon: {
                clientBundle: {
                    scan: true,
                    // The scan misses icon names outside templates, such as in `src/sections.ts`.
                    icons: ['lucide:layout-dashboard', 'lucide:plug', 'lucide:server', 'lucide:cpu', 'lucide:settings']
                }
            }
        })
    ],
    resolve: {
        alias: {
            '@': fileURLToPath(new URL('./src', import.meta.url))
        }
    },
    server: {
        proxy: {
            '/api': API_SERVER_URL
        }
    },
    test: {
        environment: 'happy-dom'
    }
}))
