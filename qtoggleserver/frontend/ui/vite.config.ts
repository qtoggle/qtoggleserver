import {fileURLToPath, URL} from 'node:url'

import ui from '@nuxt/ui/vite'
import vue from '@vitejs/plugin-vue'
import {VitePWA} from 'vite-plugin-pwa'
import {configDefaults, defineConfig} from 'vitest/config'

// A focused soft field gets a solid ring in its color, next to Nuxt UI's soft halo. The class names are written out in
// full, so Tailwind can find them.
const focusRing = (color: string, ring: string) => ({
    color, variant: 'soft', class: `focus-visible:ring focus-visible:ring-inset ${ring}`
})
const softFocusRing = [
    focusRing('primary', 'focus-visible:ring-primary'),
    focusRing('secondary', 'focus-visible:ring-secondary'),
    focusRing('info', 'focus-visible:ring-info'),
    focusRing('success', 'focus-visible:ring-success'),
    focusRing('warning', 'focus-visible:ring-warning'),
    focusRing('error', 'focus-visible:ring-error'),
    focusRing('neutral', 'focus-visible:ring-inverted')
]

// Focus fades in: the halo (outline) grows from 0 and the ring (box-shadow) changes color.
const FOCUS_FADE = 'outline-solid outline-0' +
    ' transition-[color,background-color,border-color,box-shadow,outline-color,outline-width]'

// Fields default to soft, with a ring so they stand out from the page. They use the input shade, between the page and
// the cards, and darken (light) or lighten (dark) on hover and focus.
const fieldTheme = (slots: Record<string, string> = {}) => ({
    slots: {base: FOCUS_FADE, ...slots},
    variants: {
        variant: {
            soft: 'ring ring-inset ring-accented bg-(--app-input) dark:ring-default' +
                ' dark:hover:bg-(--app-chrome) dark:focus:bg-(--app-chrome)'
        }
    },
    compoundVariants: softFocusRing,
    defaultVariants: {variant: 'soft'}
})

// List items: the one under the pointer or keyboard is gray, the selected one has an accent tint, as the old UI
// marked selection in its accent. Nuxt UI's faint elevated tints were hard to see.
const HIGHLIGHT = 'data-highlighted:not-data-disabled:before:bg-accented'
const listItem = `${HIGHLIGHT} data-[state=checked]:before:bg-primary/10 data-[state=checked]:text-primary` +
    ' data-[state=checked]:data-highlighted:before:bg-primary/15 data-[state=checked]:data-highlighted:text-primary'

// Modal glass: the dark canvas color with a blur. Lighter in the light theme.
const overlay = 'bg-(--app-canvas)/45 dark:bg-(--app-canvas)/60 backdrop-blur-sm'

// The palette orange is light, so solid warning fills need dark text.
const solidWarning = {color: 'warning', variant: 'solid', class: 'text-neutral-900'}

// Disabled buttons turn neutral and gray, whatever their color. The `!` beats the per-color classes. The class
// names are written out in full, so Tailwind can find them.
const disabledButton = [
    {
        variant: ['solid', 'soft', 'subtle'],
        class: 'disabled:bg-elevated! disabled:text-dimmed! disabled:opacity-100! disabled:ring-0!' +
            ' aria-disabled:bg-elevated! aria-disabled:text-dimmed! aria-disabled:opacity-100! aria-disabled:ring-0!'
    },
    {
        variant: 'outline',
        class: 'disabled:bg-transparent! disabled:text-dimmed! disabled:opacity-100! disabled:ring-accented!' +
            ' aria-disabled:bg-transparent! aria-disabled:text-dimmed! aria-disabled:opacity-100!' +
            ' aria-disabled:ring-accented!'
    },
    {
        variant: ['ghost', 'link'],
        class: 'disabled:bg-transparent! disabled:text-dimmed! disabled:opacity-100!' +
            ' aria-disabled:bg-transparent! aria-disabled:text-dimmed! aria-disabled:opacity-100!'
    }
]

// Button scheme: solid for the main action, neutral outline for the others, soft red with a red ring for destructive
// ones. Ghost buttons (Nuxt UI's own close buttons) get a soft neutral fill. Icons snap to the 16px grid of Bootstrap
// Icons, and the press darkening (`filter`) and the focus halo fade like the colors do.
const buttonTheme = {
    slots: {
        base: 'outline-solid outline-0' +
            ' transition-[color,background-color,border-color,box-shadow,outline-color,outline-width,opacity,filter]'
    },
    variants: {
        size: {
            md: {leadingIcon: 'size-4', trailingIcon: 'size-4'},
            lg: {leadingIcon: 'size-4', trailingIcon: 'size-4'}
        }
    },
    compoundVariants: [
        solidWarning,
        {color: 'neutral', variant: 'ghost', class: 'bg-elevated hover:bg-accented/75 active:bg-accented/75'},
        // Outline buttons share the fields' shade, so a search box and the button next to it match.
        {color: 'neutral', variant: 'outline', class: 'bg-(--app-input) hover:bg-elevated active:bg-elevated' +
            ' dark:hover:bg-(--app-chrome) dark:active:bg-(--app-chrome)'},
        {color: 'error', variant: 'soft', class: 'ring ring-inset ring-error/50'},
        ...disabledButton
    ]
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
                    primary: 'cyan',
                    secondary: 'cyan',
                    info: 'blue',
                    success: 'green',
                    warning: 'orange',
                    error: 'red',
                    neutral: 'mist'
                },
                // Floating layers get a clear all-around shadow (`shadow-float`, see main.css). The `!` beats Nuxt UI's
                // `sm:shadow-lg`. The ring keeps the edge visible in dark mode. Modal overlays are the dark canvas
                // color, blurred.
                modal: {
                    slots: {content: 'shadow-float! ring ring-default dark:ring-accented dark:bg-(--app-chrome)'},
                    variants: {overlay: {true: {overlay}}},
                    // Centered by margins, not by a -50% translate, which puts odd sizes on half pixels and blurs them.
                    compoundVariants: [{
                        scrollable: false, fullscreen: false,
                        class: {content: 'inset-0 m-auto h-fit translate-x-0 translate-y-0'}
                    }]
                },
                slideover: {
                    slots: {
                        overlay,
                        content: 'shadow-float! ring ring-default dark:ring-accented dark:bg-(--app-chrome)'
                    },
                    // Without `forwards`, a closed one is back in its open place for an instant, where it takes clicks.
                    variants: {side: {right: {
                        content: 'shadow-float-left! data-[state=closed]:[animation-fill-mode:forwards]!'
                    }}}
                },
                popover: {slots: {content: 'shadow-float! ring ring-default dark:ring-accented dark:bg-elevated'}},
                dropdownMenu: {
                    slots: {
                        content: 'shadow-float! ring ring-default dark:ring-accented dark:bg-elevated',
                        item: HIGHLIGHT,
                        // Items align to the top, made for 20px icons. Ours snap to 16px, so they get 2px above.
                        itemLeadingIcon: 'mt-0.5'
                    }
                },
                select: fieldTheme({content: 'dark:bg-elevated', item: listItem}),
                selectMenu: fieldTheme({content: 'dark:bg-elevated', item: listItem}),
                inputMenu: fieldTheme({content: 'dark:bg-elevated', item: listItem}),
                button: buttonTheme,
                badge: {compoundVariants: [solidWarning]},
                // Off is a plain gray, so it doesn't look disabled. Disabled is that gray, see-through, so it never
                // takes the color of what is behind it.
                switch: {
                    slots: {base: 'data-[state=unchecked]:bg-(--qt-gray)'},
                    variants: {disabled: {true: {base: 'data-[state=unchecked]:bg-(--qt-gray)/40'}}}
                },
                // Taller menu links. Folded ones keep their padding, so the icons stay in place.
                navigationMenu: {
                    compoundVariants: [
                        {orientation: 'vertical', class: {link: 'min-h-9 gap-2 py-2'}},
                        {orientation: 'vertical', collapsed: true, class: {link: 'px-2.5'}},
                        {variant: 'pill', active: true, highlight: false, class: {link: 'before:bg-primary/10'}},
                        {variant: 'pill', active: false, disabled: false, class: {link: 'hover:before:bg-accented'}}
                    ]
                },
                slider: {slots: {root: 'cursor-pointer'}},
                // The folded rail: 36px links, 8px gaps and the 1px border. The rem part follows the font size.
                dashboardSidebar: {slots: {root: 'min-w-[calc(--spacing(13)+1px)] bg-(--app-chrome)'}},
                dashboardNavbar: {slots: {root: 'pt-px bg-(--app-chrome)'}},
                // Nuxt UI draws the toast's close button as a link. The fill matches the other close buttons.
                toast: {
                    slots: {
                        root: 'shadow-float! ring ring-default dark:ring-accented',
                        close: 'p-1 bg-elevated hover:bg-accented/75'
                    }
                },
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
                input: fieldTheme(),
                textarea: fieldTheme(),
                inputNumber: fieldTheme(),
                inputTags: fieldTheme(),
                inputDate: fieldTheme(),
                inputTime: fieldTheme(),
                pinInput: fieldTheme()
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
            // A plain file in `public/`, so the server can put the configured names in, and kept out of the cache.
            manifest: false,
            includeAssets: ['icons/*.png', 'icons/favicon.svg'],
            workbox: {
                // Only hashed assets, plus the icons above. `index.html` carries config the server writes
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
