import {onUnmounted, ref} from 'vue'

import {strings} from '@/strings'

import {COME_ONLINE_TIMEOUT, GO_OFFLINE_TIMEOUT} from './form'
import {waitUntil, WaitCancelledError, WaitTimeoutError} from './wait'
import type {trackOccurrence, Waiting} from './wait'

const f = strings.devices.form

export type WaitResult = 'done' | 'timeout' | 'stopped'

/** A yes/no question for the user; `confirm()` resolves with the answer given through `answer()`. */
export function useConfirmation() {
    const pending = ref<{question: string, answer: (yes: boolean) => void} | null>(null)

    function confirm(question: string): Promise<boolean> {
        return new Promise((resolve) => {
            pending.value = {question, answer: resolve}
        })
    }

    function answer(yes: boolean): void {
        pending.value?.answer(yes)
        pending.value = null
    }

    return {pending, confirm, answer}
}

/** The waiting that device forms do after a change: a progress text the user can stop, and a final error. */
export function useDeviceWaiting() {
    const progress = ref<string | null>(null)
    const errorMessage = ref<string | null>(null)
    let waiting: Waiting | null = null

    /** Wait for a condition, showing `text` meanwhile. */
    async function waitFor(text: string, condition: () => boolean, seconds: number): Promise<WaitResult> {
        progress.value = text
        waiting = waitUntil(condition, seconds * 1000)
        try {
            await waiting.promise
            return 'done'
        }
        catch (e) {
            if (e instanceof WaitTimeoutError) {
                return 'timeout'
            }
            if (e instanceof WaitCancelledError) {
                return 'stopped'
            }
            throw e
        }
        finally {
            waiting = null
            progress.value = null
        }
    }

    /** Wait for the device to go offline and come back, as it does after changes such as the Wi-Fi network. */
    async function waitReconnect(offline: ReturnType<typeof trackOccurrence>, isOnline: () => boolean): Promise<void> {
        try {
            let result = await waitFor(f.waitingReconnect, () => offline.seen.value, GO_OFFLINE_TIMEOUT)
            if (result === 'done') {
                result = await waitFor(f.waitingReconnect, isOnline, COME_ONLINE_TIMEOUT)
            }
            if (result === 'timeout') {
                errorMessage.value = f.reconnectTimeout
            }
        }
        finally {
            offline.stop()
        }
    }

    function stop(): void {
        waiting?.cancel()
    }

    onUnmounted(stop)

    return {progress, errorMessage, waitFor, waitReconnect, stop}
}
