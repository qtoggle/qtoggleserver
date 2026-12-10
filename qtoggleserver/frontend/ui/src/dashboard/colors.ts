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

/** What round widgets show while idle or unusable, instead of their own color: the old `@disabled-color` fill. */
export const DISABLED_COLOR = 'var(--qt-disabled)'

/** The accent color, for widgets whose config has no color of their own. The old UI used `@blue-color`. */
export const DEFAULT_COLOR = '@cyan-color'

const NAME_RE = /^@([a-z]+)-color$/

/** The color names a form offers, in the old UI's order: standard ones first, then theme ones. */
export const COLOR_NAMES = [...Object.keys(STANDARD), ...Object.keys(THEME)]

/** A CSS color for a stored color; unknown values give `fallback`. */
export function resolveColor(value: unknown, fallback = STANDARD.cyan!): string {
    if (typeof value !== 'string') {
        return fallback
    }

    const name = NAME_RE.exec(value)?.[1]
    if (name) {
        return STANDARD[name] ?? THEME[name] ?? fallback
    }

    return /^(#[0-9a-f]{3,8}|rgba?\(.*\))$/i.test(value) ? value : fallback
}
