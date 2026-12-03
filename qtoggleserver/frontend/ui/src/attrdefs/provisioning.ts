import {ref} from 'vue'

import type {AttrChoice} from './types'

/** Same address, timeout and cache key as the old UI, so the two share what was fetched. */
export const PROVISIONING_URL = 'https://provisioning.qtoggle.io/config/available.json'
export const PROVISIONING_TIMEOUT = 5
export const CACHE_KEY = 'cache.provisioning-configs'

const VENDOR_PREFIX = 'qtoggle/'

export interface ProvisioningConfig {
    name: string
    display_name?: string | null
}

/** The configs known so far; empty until loaded, and when loading fails. */
export const provisioningConfigs = ref<ProvisioningConfig[]>([])

let loadPromise: Promise<void> | null = null

/** The configs the official firmware of a device family offers; none for other vendors. */
export function configChoices(vendor: unknown, configs: ProvisioningConfig[]): AttrChoice[] {
    if (typeof vendor !== 'string' || !vendor.startsWith(VENDOR_PREFIX)) {
        return []
    }

    const prefix = `${vendor.substring(VENDOR_PREFIX.length)}/`

    return configs
        .filter(config => config.display_name != null && config.name.startsWith(prefix))
        .map(config => ({display_name: config.display_name!, value: config.name.substring(prefix.length)}))
}

/** The service answers with an object keyed by config name. Anything else is ignored. */
export function parseConfigs(body: unknown): ProvisioningConfig[] {
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
        return []
    }

    return Object.entries(body).flatMap(([name, value]) => {
        if (!value || typeof value !== 'object') {
            return []
        }
        const displayName = (value as {display_name?: unknown}).display_name

        return [{name, display_name: typeof displayName === 'string' ? displayName : null}]
    })
}

/** The old UI stored the configs as a list. */
export function parseCached(stored: unknown): ProvisioningConfig[] {
    if (!Array.isArray(stored)) {
        return []
    }

    return stored.filter((config): config is ProvisioningConfig => (
        !!config && typeof config === 'object' && typeof config.name === 'string'
    ))
}

function readCache(): ProvisioningConfig[] | null {
    try {
        const stored = localStorage.getItem(CACHE_KEY)

        return stored ? parseCached(JSON.parse(stored)) : null
    }
    catch {
        return null
    }
}

function writeCache(configs: ProvisioningConfig[]): void {
    try {
        localStorage.setItem(CACHE_KEY, JSON.stringify(configs))
    }
    catch {
        // Storage may be blocked or full; the cache is only a convenience.
    }
}

async function fetchConfigs(): Promise<ProvisioningConfig[]> {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), PROVISIONING_TIMEOUT * 1000)
    try {
        // A plain GET with no credentials and no custom headers: the service learns nothing about the user.
        const response = await fetch(PROVISIONING_URL, {signal: controller.signal, credentials: 'omit'})
        if (!response.ok) {
            throw new Error(`status ${response.status}`)
        }

        return parseConfigs(await response.json())
    }
    finally {
        clearTimeout(timer)
    }
}

/**
 * Load the configs once. Cached ones show at once and are refreshed in the background; a failure leaves what
 * there is, so forms fall back to a plain text field.
 */
export function loadProvisioningConfigs(): Promise<void> {
    loadPromise ??= (async () => {
        const cached = readCache()
        if (cached) {
            provisioningConfigs.value = cached
        }
        try {
            const configs = await fetchConfigs()
            provisioningConfigs.value = configs
            writeCache(configs)
        }
        catch (e) {
            console.warn('loading provisioning configs failed', e)
        }
    })()

    return loadPromise
}

/** Start loading, for a device whose vendor has configs to offer. Never needed, and never sent, for the others. */
export function loadConfigsFor(vendor: unknown): void {
    if (typeof vendor === 'string' && vendor.startsWith(VENDOR_PREFIX)) {
        void loadProvisioningConfigs()
    }
}

/** For tests. */
export function resetProvisioningConfigs(): void {
    loadPromise = null
    provisioningConfigs.value = []
}
