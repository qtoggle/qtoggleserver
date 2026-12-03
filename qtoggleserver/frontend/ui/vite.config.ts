import {fileURLToPath, URL} from 'node:url'

import ui from '@nuxt/ui/vite'
import vue from '@vitejs/plugin-vue'
import {VitePWA} from 'vite-plugin-pwa'
import {configDefaults, defineConfig} from 'vitest/config'

// In dark mode, soft fields use the darker input shade instead of the card shade.
const softVariant = {
    variants: {
        variant: {
            soft: 'dark:bg-(--app-input) dark:ring dark:ring-inset dark:ring-default' +
                ' dark:hover:bg-(--app-chrome) dark:focus:bg-(--app-chrome)'
        }
    }
}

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
                    primary: 'blue',
                    secondary: 'blue',
                    info: 'blue',
                    success: 'green',
                    warning: 'orange',
                    error: 'red',
                    neutral: 'mist'
                },
                // Floating layers get a clear shadow. The ring keeps their edge visible in dark mode, where shadows
                // hardly show.
                modal: {slots: {content: 'shadow-2xl ring ring-default dark:ring-accented dark:bg-(--app-chrome)'}},
                slideover: {slots: {content: 'shadow-2xl ring ring-default dark:ring-accented dark:bg-(--app-chrome)'}},
                popover: {slots: {content: 'shadow-xl ring ring-default dark:ring-accented dark:bg-elevated'}},
                dropdownMenu: {slots: {content: 'shadow-xl ring ring-default dark:ring-accented dark:bg-elevated'}},
                select: {slots: {content: 'dark:bg-elevated'}, ...softVariant, defaultVariants: {variant: 'soft'}},
                selectMenu: {slots: {content: 'dark:bg-elevated'}, ...softVariant, defaultVariants: {variant: 'soft'}},
                inputMenu: {slots: {content: 'dark:bg-elevated'}, ...softVariant, defaultVariants: {variant: 'soft'}},
                dashboardSidebar: {slots: {root: 'dark:bg-(--app-chrome)'}},
                dashboardNavbar: {slots: {root: 'dark:bg-(--app-chrome)'}},
                toast: {slots: {root: 'shadow-xl ring ring-default dark:ring-accented'}},
                icons: {
                    arrowDown: 'i-bi-arrow-down',
                    arrowLeft: 'i-bi-arrow-left',
                    arrowRight: 'i-bi-arrow-right',
                    arrowUp: 'i-bi-arrow-up',
                    caution: 'i-bi-exclamation-circle',
                    check: 'i-bi-check',
                    chevronDoubleLeft: 'i-bi-chevron-double-left',
                    chevronDoubleRight: 'i-bi-chevron-double-right',
                    chevronDown: 'i-bi-chevron-down',
                    chevronLeft: 'i-bi-chevron-left',
                    chevronRight: 'i-bi-chevron-right',
                    chevronUp: 'i-bi-chevron-up',
                    close: 'i-bi-x',
                    copy: 'i-bi-clipboard',
                    copyCheck: 'i-bi-clipboard-check',
                    dark: 'i-bi-moon',
                    drag: 'i-bi-grip-vertical',
                    edit: 'i-bi-pencil',
                    ellipsis: 'i-bi-three-dots',
                    error: 'i-bi-x-circle',
                    external: 'i-bi-box-arrow-up-right',
                    eye: 'i-bi-eye',
                    eyeOff: 'i-bi-eye-slash',
                    file: 'i-bi-file-earmark',
                    folder: 'i-bi-folder',
                    folderOpen: 'i-bi-folder2-open',
                    hash: 'i-bi-hash',
                    info: 'i-bi-info-circle',
                    light: 'i-bi-sun',
                    loading: 'i-bi-arrow-repeat',
                    menu: 'i-bi-list',
                    minus: 'i-bi-dash',
                    panelClose: 'i-bi-arrow-bar-left',
                    panelOpen: 'i-bi-arrow-bar-right',
                    plus: 'i-bi-plus',
                    reload: 'i-bi-arrow-counterclockwise',
                    search: 'i-bi-search',
                    stop: 'i-bi-square',
                    star: 'i-bi-star',
                    success: 'i-bi-check-circle',
                    system: 'i-bi-display',
                    tip: 'i-bi-lightbulb',
                    trash: 'i-bi-trash',
                    upload: 'i-bi-upload',
                    warning: 'i-bi-exclamation-triangle'
                },
                input: {...softVariant, defaultVariants: {variant: 'soft'}},
                textarea: {...softVariant, defaultVariants: {variant: 'soft'}},
                inputNumber: {...softVariant, defaultVariants: {variant: 'soft'}},
                inputTags: {...softVariant, defaultVariants: {variant: 'soft'}},
                inputDate: {...softVariant, defaultVariants: {variant: 'soft'}},
                inputTime: {...softVariant, defaultVariants: {variant: 'soft'}},
                pinInput: {...softVariant, defaultVariants: {variant: 'soft'}}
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
