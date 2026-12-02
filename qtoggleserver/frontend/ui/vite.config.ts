import {fileURLToPath, URL} from 'node:url'

import ui from '@nuxt/ui/vite'
import vue from '@vitejs/plugin-vue'
import {VitePWA} from 'vite-plugin-pwa'
import {configDefaults, defineConfig} from 'vitest/config'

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
                    // The default scan skips `.ts` files, where icons such as the menu's are named.
                    scan: {globInclude: ['src/**/*.{vue,ts}']}
                }
            }
        }),
        VitePWA({
            registerType: 'prompt',
            // Registered in `src/pwa.ts`, only where service workers are allowed (HTTPS or localhost).
            injectRegister: false,
            manifest: {
                name: 'qToggleServer',
                short_name: 'qToggleServer',
                description: 'An application to control qToggleServer',
                start_url: './',
                scope: './',
                display: 'standalone',
                theme_color: '#62abea',
                background_color: '#444444',
                icons: [
                    {src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png'},
                    {src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png'},
                    {src: 'icons/icon.svg', sizes: 'any', type: 'image/svg+xml'}
                ]
            },
            workbox: {
                // Only hashed assets; the plugin adds the manifest icons. `index.html` carries config the server writes
                // per request, so a cached copy would go stale. API calls are never cached.
                globPatterns: ['assets/**/*.{js,css,woff2}'],
                navigateFallback: null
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
        environment: 'happy-dom',
        // Playwright runs these.
        exclude: [...configDefaults.exclude, 'e2e/**']
    }
}))
