export type StepStatus = 'pending' | 'running' | 'done' | 'failed' | 'skipped'

export interface StepState {
    status: StepStatus
    message?: string
}

export interface RunHooks {
    onState: (name: string, state: StepState) => void
    isCancelled: () => boolean
    /** Shown for the steps that were not run. */
    skippedMessage: string
}

/** Run steps one after another. After a failure or a cancel, the rest are marked skipped; returns whether all ran. */
export async function runSteps(
    names: string[], perform: (name: string) => Promise<void>, hooks: RunHooks
): Promise<boolean> {
    let ok = true
    for (const name of names) {
        if (!ok || hooks.isCancelled()) {
            ok = false
            hooks.onState(name, {status: 'skipped', message: hooks.skippedMessage})
            continue
        }

        hooks.onState(name, {status: 'running'})
        try {
            await perform(name)
            hooks.onState(name, {status: 'done'})
        }
        catch (e) {
            ok = false
            hooks.onState(name, {status: 'failed', message: e instanceof Error ? e.message : String(e)})
        }
    }

    return ok
}
