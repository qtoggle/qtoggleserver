// Widget configs store colors as the old UI's theme names, such as `@blue-color`.

/** The old standard color names. Their values live in main.css as `--qt-<name>`, so they follow the theme. */
const STANDARD_NAMES = [
    'darkgray', 'gray', 'lightgray', 'white', 'blue', 'magenta', 'red', 'orange', 'yellow', 'green', 'cyan'
]
const STANDARD: Record<string, string> = Object.fromEntries(STANDARD_NAMES.map(name => [name, `var(--qt-${name})`]))

/** The old theme colors. A few follow Nuxt UI's tokens; the rest have their own palette entries. */
const THEME: Record<string, string> = {
    background: 'var(--ui-bg)',
    foreground: 'var(--ui-text)',
    border: 'var(--ui-border)',
    disabled: 'var(--ui-text-dimmed)',
    interactive: 'var(--ui-primary)',
    highlight: 'var(--qt-highlight)',
    danger: 'var(--qt-error)',
    warning: 'var(--qt-warning)',
    info: 'var(--qt-info)',
    error: 'var(--qt-error)'
}

/** What buttons show while they can't be used, instead of their own color: the old `@disabled-color`. */
export const DISABLED_COLOR = THEME.disabled!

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
