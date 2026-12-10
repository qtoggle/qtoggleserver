// Computed theme colors. The browser and system bars (`theme-color`) take the top bar color and follow the theme.
import type {Ref} from 'vue'
import {ref} from 'vue'

/** The red, green and blue channels (0 to 255) of a computed CSS color, or null if it is not an sRGB color. */
export function cssColorChannels(color: string): number[] | null {
    // Computed colors are `rgb()` for plain values and `color(srgb …)` for mixes, with channels from 0 to 1.
    const srgb = /^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)/.exec(color)
    const rgb = /^rgba?\(([\d.]+),? ([\d.]+),? ([\d.]+)/.exec(color)
    const channels = srgb ? srgb.slice(1).map(v => Number(v) * 255) : rgb?.slice(1).map(Number)
    return channels?.map(v => Math.min(255, Math.max(0, v))) ?? null
}

/** A computed CSS color as `#rrggbb`, or null if it is not an sRGB color. */
export function cssColorToHex(color: string): string | null {
    const channels = cssColorChannels(color)
    if (!channels) {
        return null
    }

    return '#' + channels.map(v => Math.round(v).toString(16).padStart(2, '0')).join('')
}

function luminance(rgb: number[]): number {
    const [r, g, b] = rgb.map((v) => {
        v /= 255
        return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4)
    })
    return r! * 0.2126 + g! * 0.7152 + b! * 0.0722
}

/** The WCAG contrast ratio of two colors given as channels, from 1 to 21. */
export function contrastRatio(rgb1: number[], rgb2: number[]): number {
    const [l1, l2] = [luminance(rgb1), luminance(rgb2)]
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
}

let themeCounter: Ref<number> | null = null

/** A counter that goes up whenever the theme class changes, so computed colors can depend on the theme. */
export function themeChanges(): Ref<number> {
    if (!themeCounter) {
        const counter = ref(0)
        onClassChange(() => counter.value++)
        themeCounter = counter
    }
    return themeCounter
}

/** Call `listener` when the root element's class changes. Writes that leave it the same don't count. */
function onClassChange(listener: () => void): void {
    const root = document.documentElement
    let last = root.className
    new MutationObserver(() => {
        if (root.className !== last) {
            last = root.className
            listener()
        }
    }).observe(root, {attributes: true, attributeFilter: ['class']})
}

/** Keep the `theme-color` meta tag at the color of `--app-chrome`, updating it whenever the theme class changes. */
export function syncThemeColor(): void {
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]')
    if (!meta) {
        return
    }
    const probe = document.createElement('div')
    probe.hidden = true
    probe.style.color = 'var(--app-chrome)'
    document.body.append(probe)

    const update = (): void => {
        const hex = cssColorToHex(getComputedStyle(probe).color)
        if (hex) {
            meta.content = hex
        }
    }
    update()
    onClassChange(update)
}
