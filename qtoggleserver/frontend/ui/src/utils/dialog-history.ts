import {onBeforeUnmount, watch} from 'vue'

/** How long to wait for the browser to go back before moving on. */
const BACK_TIMEOUT = 1000
const MARKER = 'qtDialog'

interface Entry {
    onBack(): void
    pushed: boolean
}

// Open dialogs, oldest first. Each one has a history entry on top of the page's own.
const stack: Entry[] = []
const waiters: (() => void)[] = []
let chain: Promise<void> = Promise.resolve()

/** History changes run one after the other, so a quick close and open never mix up the entries. */
function enqueue(op: () => void | Promise<void>): Promise<void> {
    chain = chain.then(op).catch(() => undefined)
    return chain
}

function goBack(): Promise<void> {
    return new Promise((resolve) => {
        const done = (): void => {
            clearTimeout(timer)
            resolve()
        }
        const timer = setTimeout(() => {
            waiters.splice(waiters.indexOf(done), 1)
            resolve()
        }, BACK_TIMEOUT)
        waiters.push(done)
        history.back()
    })
}

/** Must run before the router's own listener, so our entries never look like navigation to it. */
function onPopState(event: PopStateEvent): void {
    const waiter = waiters.shift()
    if (waiter) {
        event.stopImmediatePropagation()
        waiter()
        return
    }

    const entry = [...stack].reverse().find(e => e.pushed)
    if (entry) {
        event.stopImmediatePropagation()
        stack.splice(stack.indexOf(entry), 1)
        entry.onBack()
    }
    else if (event.state?.[MARKER]) {
        // Forward into an entry of a dialog that is gone.
        event.stopImmediatePropagation()
        void enqueue(goBack)
    }
}

// Added when the module loads, which is before the router is made and adds its listener.
window.addEventListener('popstate', onPopState)

function open(onBack: () => void): Entry {
    const entry: Entry = {onBack, pushed: false}
    stack.push(entry)
    void enqueue(() => {
        // It may have been closed already.
        if (stack.includes(entry)) {
            history.pushState({...history.state, [MARKER]: true}, '')
            entry.pushed = true
        }
    })

    return entry
}

function close(entry: Entry): void {
    const index = stack.indexOf(entry)
    if (index < 0) {
        return
    }
    stack.splice(index, 1)
    void enqueue(() => entry.pushed ? goBack() : undefined)
}

/** Close all open dialogs and drop their history entries. The router calls this before it navigates. */
export async function closeAllDialogs(): Promise<void> {
    const entries = stack.splice(0)
    for (const entry of entries) {
        entry.onBack()
        void enqueue(() => entry.pushed ? goBack() : undefined)
    }
    await chain
}

/**
 * Give the dialog a history entry while it is open, so the Back button closes it instead of leaving the page. `hide`
 * must hide the dialog.
 */
export function useDialogHistory(isOpen: () => boolean, hide: () => void): void {
    let entry: Entry | null = null

    function release(): void {
        if (entry) {
            close(entry)
            entry = null
        }
    }

    watch(isOpen, (value) => {
        if (value && !entry) {
            entry = open(() => {
                entry = null
                hide()
            })
        }
        else if (!value) {
            release()
        }
    }, {immediate: true, flush: 'sync'})
    onBeforeUnmount(release)
}
