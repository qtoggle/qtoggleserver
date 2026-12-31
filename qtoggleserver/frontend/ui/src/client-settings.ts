// Per-browser settings. Those that the old UI has too, apart from the theme, use its local storage keys and JSON
// format, so both UIs share them while they run side by side.
import {useColorMode, useLocalStorage, useMediaQuery} from '@vueuse/core'
import type {ComputedRef, Ref} from 'vue'
import {computed, effectScope, watchEffect} from 'vue'

export type MobileScreenMode = 'auto' | 'always' | 'never'
export type ListView = 'cards' | 'list'
export type ThemeChoice = 'light' | 'dark' | 'auto'

export const SCALING_FACTORS = [0.5, 0.75, 1, 1.25, 1.5, 2]

const json = {read: (raw: string) => JSON.parse(raw), write: (value: unknown) => JSON.stringify(value)}

export const mobileScreenMode: Ref<MobileScreenMode> = useLocalStorage<MobileScreenMode>(
    'client-settings.mobile-screen-mode', 'auto', {serializer: json}
)

export const scalingFactor: Ref<number> = useLocalStorage<number>('client-settings.scaling-factor', 1, {
    // COMPAT: the old UI may have stored it as a string.
    serializer: {read: raw => Number(JSON.parse(raw)) || 1, write: json.write}
})

export const effectsDisabled: Ref<boolean> = useLocalStorage<boolean>(
    'client-settings.effects-disabled', false, {serializer: json}
)

/** How the list of peripherals shows on wide screens. */
export const peripheralsView: Ref<ListView> = useLocalStorage<ListView>(
    'client-settings.peripherals-view', 'cards', {serializer: json}
)

/** The same for the list of event handlers. */
export const eventHandlersView: Ref<ListView> = useLocalStorage<ListView>(
    'client-settings.event-handlers-view', 'cards', {serializer: json}
)

/** The same for all lists of profiles. */
export const profilesView: Ref<ListView> = useLocalStorage<ListView>(
    'client-settings.profiles-view', 'cards', {serializer: json}
)

let themeStore: Ref<ThemeChoice> | null = null

/**
 * The same store as Nuxt UI's color mode button. One instance for the app: each new one sets the theme class again,
 * which forces a style recalculation and wakes everything that follows the theme.
 */
export function useTheme(): Ref<ThemeChoice> {
    themeStore ??= effectScope(true).run(() => useColorMode().store as Ref<ThemeChoice>)!
    return themeStore
}

/** Below this width the layout switches to its small-screen form: Tailwind's `lg` breakpoint. */
const SMALL_SCREEN_QUERY = '(max-width: 1023.98px)'

/** Whether the small-screen layout is in use, following the mobile screen mode setting, as in the old UI. */
export function isSmallScreen(): boolean {
    return mobileScreenMode.value === 'always' ||
        (mobileScreenMode.value === 'auto' && matchMedia(SMALL_SCREEN_QUERY).matches)
}

/** `isSmallScreen()` as a ref that follows window resizes. */
export function useSmallScreen(): ComputedRef<boolean> {
    const small = useMediaQuery(SMALL_SCREEN_QUERY)
    return computed(() => mobileScreenMode.value === 'always' || (mobileScreenMode.value === 'auto' && small.value))
}

/**
 * Keep the page's scaling and effects in line with the settings. Scaling sets the root font size, since the UI is
 * sized in `rem`; CSS `zoom`, as the old UI used, makes Floating UI place popovers off by the zoom factor.
 */
export function applyClientSettings(): void {
    watchEffect(() => {
        const factor = scalingFactor.value
        document.documentElement.style.fontSize = factor === 1 ? '' : `${factor * 100}%`
        document.documentElement.classList.toggle('effects-disabled', effectsDisabled.value)
    })
}
