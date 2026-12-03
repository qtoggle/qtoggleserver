import {shallowRef} from 'vue'

export interface ConfirmOptions {
    /** The question's title. `%(name)s` marks where `name` goes; it is shown in italics. */
    title: string
    name?: string
    /** One or two plain lines about what happens. */
    description?: string
    /** The red button's label, such as "Remove port". */
    action: string
    /** Red button and warning icon. Without it the dialog is a plain question. */
    danger?: boolean
    /** The user must type this, exactly, before the button works. */
    typeName?: string
}

export interface PendingConfirm {
    options: ConfirmOptions
    resolve: (yes: boolean) => void
}

// One dialog for the whole app: `ConfirmDialog` shows whatever is pending.
export const pendingConfirm = shallowRef<PendingConfirm | null>(null)

/** Ask the user and resolve with the answer. A question that is still open counts as declined. */
export function confirm(options: ConfirmOptions): Promise<boolean> {
    pendingConfirm.value?.resolve(false)
    return new Promise((resolve) => {
        pendingConfirm.value = {options, resolve}
    })
}

export function answerConfirm(yes: boolean): void {
    const pending = pendingConfirm.value
    pendingConfirm.value = null
    pending?.resolve(yes)
}

export function useConfirm(): {confirm: typeof confirm} {
    return {confirm}
}
