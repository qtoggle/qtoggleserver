// The browser and system bars (`theme-color`) take the top bar color, and follow the theme as it changes.

/** A computed CSS color as `#rrggbb`, or null if it is not an sRGB color. */
export function cssColorToHex(color: string): string | null {
    // Computed colors are `rgb()` for plain values and `color(srgb …)` for mixes, with channels from 0 to 1.
    const srgb = /^color\(srgb ([\d.]+) ([\d.]+) ([\d.]+)/.exec(color)
    const rgb = /^rgba?\(([\d.]+),? ([\d.]+),? ([\d.]+)/.exec(color)
    const channels = srgb ? srgb.slice(1).map(v => Number(v) * 255) : rgb?.slice(1).map(Number)
    if (!channels) {
        return null
    }

    return '#' + channels.map(v => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')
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
    new MutationObserver(update).observe(document.documentElement, {attributes: true, attributeFilter: ['class']})
}
