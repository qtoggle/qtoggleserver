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

/** The axis style both chart widgets share: theme colors and a font sized like the UI's text. */
export function chartAxis(): {stroke: () => string, grid: object, ticks: object, font: string, fontSize: number} {
    const lines = {stroke: (): string => cssColor('var(--ui-border)'), width: 1}
    const fontSize = parseFloat(getComputedStyle(document.documentElement).fontSize) * 0.75
    return {
        stroke: () => cssColor('var(--ui-text-muted)'),
        grid: lines,
        ticks: lines,
        font: `${fontSize}px ${getComputedStyle(document.body).fontFamily}`,
        fontSize
    }
}
