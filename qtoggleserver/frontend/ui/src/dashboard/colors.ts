// Widget configs store colors as the old UI's theme names, such as `@blue-color`.

/** The old standard colors; the same in both themes, except gray. */
const STANDARD: Record<string, string> = {
    darkgray: '#444444',
    gray: '#808080',
    lightgray: '#dedede',
    white: '#ffffff',
    blue: '#62abea',
    magenta: '#cb90de',
    red: '#ff7c7c',
    orange: '#ffab7a',
    yellow: '#f7e66d',
    green: '#1ecd97',
    cyan: '#70cbd4'
}

/** The old theme colors, mapped to Nuxt UI's, so they follow the light and dark themes. */
const THEME: Record<string, string> = {
    background: 'var(--ui-bg)',
    foreground: 'var(--ui-text)',
    border: 'var(--ui-border)',
    disabled: 'var(--ui-text-dimmed)',
    interactive: 'var(--ui-primary)',
    highlight: STANDARD.orange!,
    danger: 'var(--ui-error)',
    warning: 'var(--ui-warning)',
    info: 'var(--ui-info)',
    error: 'var(--ui-error)'
}

const NAME_RE = /^@([a-z]+)-color$/

/** The color names a form offers, in the old UI's order: standard ones first, then theme ones. */
export const COLOR_NAMES = [...Object.keys(STANDARD), ...Object.keys(THEME)]

/** A see-through tint of a color, for idle buttons. */
export function tint(color: string, percent = 18): string {
    return `color-mix(in srgb, ${color} ${percent}%, transparent)`
}

/** A CSS color for a stored color; unknown values give `fallback`. */
export function resolveColor(value: unknown, fallback = STANDARD.blue!): string {
    if (typeof value !== 'string') {
        return fallback
    }

    const name = NAME_RE.exec(value)?.[1]
    if (name) {
        return STANDARD[name] ?? THEME[name] ?? fallback
    }

    return /^(#[0-9a-f]{3,8}|rgba?\(.*\))$/i.test(value) ? value : fallback
}
