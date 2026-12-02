/** Server settings that the Tornado handler puts into `index.html`. */
export interface ServerConfig {
    version: string
    /** `frontend.display_name` from the server config; starts every page title. */
    display_name: string
    debug: boolean
    /** Sub-path a reverse proxy serves us under, always starting and ending with `/`. */
    base_prefix: string
    slaves_enabled: boolean
    discover_enabled: boolean
    history_enabled: boolean
    setup_mode: boolean
}

/** Used for missing values, such as when the Vite dev server serves the page. */
const DEFAULT_CONFIG: ServerConfig = {
    version: 'unknown',
    display_name: 'qToggleServer',
    debug: true,
    base_prefix: '/',
    slaves_enabled: true,
    discover_enabled: false,
    history_enabled: true,
    setup_mode: false
}

export function parseConfig(text: string | null | undefined): ServerConfig {
    let parsed: Partial<ServerConfig> = {}
    try {
        parsed = JSON.parse(text || '{}')
    }
    catch {
        console.error('invalid server config, using defaults')
    }

    return {...DEFAULT_CONFIG, ...parsed}
}

export const config = parseConfig(document.getElementById('server-config')?.textContent)
export const uiBase = `${config.base_prefix}ui/`
export const apiBase = `${config.base_prefix}api`
