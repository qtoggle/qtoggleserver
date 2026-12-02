// Canvas can't read CSS variables, so chart colors are resolved through a hidden element at draw time.
let probe: HTMLElement | null = null

/** The computed color for any CSS color, including `var()` and `color-mix()`. */
export function cssColor(value: string): string {
    if (!probe) {
        probe = document.createElement('span')
        probe.style.display = 'none'
        document.body.append(probe)
    }
    probe.style.color = ''
    probe.style.color = value
    return getComputedStyle(probe).color
}

/** The same color at the given opacity. */
export function cssColorAlpha(value: string, alpha: number): string {
    return cssColor(`color-mix(in srgb, ${value} ${Math.round(alpha * 100)}%, transparent)`)
}
