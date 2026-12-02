import type {ComputedRef, Ref} from 'vue'
import {computed, onUnmounted, ref, watch} from 'vue'

import {AccessLevel} from '@/api/access'
import {patchPortSequence, patchPortValue} from '@/api/endpoints'
import {APIError} from '@/api/errors'
import type {DashboardWidget, Port, PortValue} from '@/api/types'
import {useConnectionStore} from '@/stores/connection'
import {useDataStore} from '@/stores/data'
import {useSessionStore} from '@/stores/session'
import {expectEvent} from '@/sync/expected'

export type WidgetState = 'normal' | 'progress' | 'error' | 'invalid'

/** As the old UI's default request timeout, in seconds. */
export const DEFAULT_REQUEST_TIMEOUT = 10
/** Numbers are rounded to 6 decimals before writing, as in the old UI. */
const ROUND_FACTOR = 1e6
/** Haptic feedback length, in milliseconds. */
const VIBRATION_MS = 10

export interface WidgetOptions {
    /** Whether the widget's setup can work, such as its port existing, being enabled and online. */
    isValid(): boolean
    /** Ports whose fresh values clear a write error. */
    ports?(): string[]
    /** Block input while invalid; true by default, as in the old UI. */
    noInvalidInteraction?: boolean
    /** Block input while a write is in progress. */
    noProgressInteraction?: boolean
}

export interface WidgetContext {
    state: ComputedRef<WidgetState>
    /** Why the last write failed. */
    errorMessage: Ref<string | null>
    /** Whether controls may be operated. */
    interactive: ComputedRef<boolean>
    port(id: unknown): Port | null
    write(portId: string, value: PortValue): Promise<boolean>
    writeSequence(portId: string, values: PortValue[], delays: number[], repeat: number): Promise<boolean>
    /** Show progress while loading, and the error state (without a toast) if it fails, as charts did. */
    track<T>(loading: Promise<T>): Promise<T | null>
    vibrate(): void
}

export function useWidget(widget: () => DashboardWidget, options: WidgetOptions): WidgetContext {
    const data = useDataStore()
    const session = useSessionStore()
    const connection = useConnectionStore()
    const toast = useToast()

    const pending = ref(0)
    const errorMessage = ref<string | null>(null)

    function port(id: unknown): Port | null {
        return typeof id === 'string' ? data.ports[id] ?? null : null
    }

    const valid = computed(() => options.isValid())
    const state = computed<WidgetState>(() => {
        if (pending.value > 0) {
            return 'progress'
        }
        if (errorMessage.value) {
            return 'error'
        }

        return valid.value ? 'normal' : 'invalid'
    })

    const interactive = computed(() => {
        if (session.accessLevel < AccessLevel.Normal || !connection.canWrite) {
            return false
        }
        if (state.value === 'invalid' && options.noInvalidInteraction !== false) {
            return false
        }

        return !(state.value === 'progress' && options.noProgressInteraction)
    })

    // The old UI kept the error until the next write; a fresh value from the server is news enough.
    watch(() => (options.ports?.() ?? []).map(id => port(id)?.value), () => {
        errorMessage.value = null
    })

    async function run(call: () => Promise<void>, onError?: () => void): Promise<boolean> {
        pending.value++
        errorMessage.value = null
        try {
            await call()
            return true
        }
        catch (e) {
            onError?.()
            const error = e instanceof APIError ? e : null
            errorMessage.value = error?.pretty ?? String(e)
            // While disconnected, the reconnect banner already says what's wrong, as in the old UI.
            if (connection.status !== 'disconnected') {
                toast.add({title: errorMessage.value, color: 'error'})
            }
            return false
        }
        finally {
            pending.value--
        }
    }

    function write(portId: string, value: PortValue): Promise<boolean> {
        const current = port(portId)
        if (current?.type === 'number' && typeof value === 'number') {
            value = Math.round(value * ROUND_FACTOR) / ROUND_FACTOR
        }

        // Our own change must not show up as news.
        const expected = current?.value == null || current.value !== value
            ? expectEvent('value-change', {id: portId, value})
            : null
        const timeout = widget().requestTimeout ?? DEFAULT_REQUEST_TIMEOUT

        return run(() => patchPortValue(portId, value, timeout), () => expected?.cancel())
    }

    function writeSequence(portId: string, values: PortValue[], delays: number[], repeat: number): Promise<boolean> {
        return run(() => patchPortSequence(portId, values, delays, repeat))
    }

    async function track<T>(loading: Promise<T>): Promise<T | null> {
        pending.value++
        errorMessage.value = null
        try {
            return await loading
        }
        catch (e) {
            errorMessage.value = e instanceof Error ? (e instanceof APIError ? e.pretty : e.message) : String(e)
            return null
        }
        finally {
            pending.value--
        }
    }

    function vibrate(): void {
        navigator.vibrate?.(VIBRATION_MS)
    }

    return {state, errorMessage, interactive, port, write, writeSequence, track, vibrate}
}

/** How long a value shown ahead of the server waits for it to agree, in milliseconds. */
const OPTIMISTIC_TIMEOUT = 5000

/**
 * A value shown right away when the user acts, until the server's value agrees or the write fails. Without it,
 * the control would flicker back while waiting for the server's `value-change`.
 */
export function useOptimistic<T>(actual: () => T): {shown: ComputedRef<T>, set(value: T): void, clear(): void} {
    const override = ref<{value: T} | null>(null) as Ref<{value: T} | null>
    let timer: ReturnType<typeof setTimeout> | null = null

    function clear(): void {
        override.value = null
        if (timer != null) {
            clearTimeout(timer)
            timer = null
        }
    }

    watch(actual, (value) => {
        if (override.value && value === override.value.value) {
            clear()
        }
    })
    onUnmounted(clear)

    return {
        shown: computed(() => override.value ? override.value.value : actual()),
        set(value) {
            clear()
            override.value = {value}
            timer = setTimeout(clear, OPTIMISTIC_TIMEOUT)
        },
        clear
    }
}

/** The usual check: the port exists, is enabled and online, and has the right type and writability. */
export function portUsable(port: Port | null, need: {writable?: boolean, type?: Port['type']} = {}): boolean {
    return !!port && port.enabled && port.online !== false &&
        (!need.writable || port.writable) && (!need.type || port.type === need.type)
}
