import {useIntervalFn} from '@vueuse/core'

import {inBackground} from '@/api/client'

/**
 * Call `poll` every `interval` ms as background work, which the request line leaves out. A call is skipped while the
 * last one runs or `skip` says so, and failures are dropped: the next call tries again.
 */
export function useBackgroundPoll(poll: () => Promise<void>, interval: number, skip = (): boolean => false): void {
    let running = false
    useIntervalFn(async () => {
        if (running || skip()) {
            return
        }
        running = true
        try {
            await inBackground(poll)
        }
        catch {
            // Keep what is shown; the next call tries again.
        }
        finally {
            running = false
        }
    }, interval)
}
