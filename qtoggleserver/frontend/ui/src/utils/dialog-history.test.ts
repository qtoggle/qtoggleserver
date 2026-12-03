import {afterEach, describe, expect, it, vi} from 'vitest'
import {createApp, nextTick, ref} from 'vue'

import {closeAllDialogs, useDialogHistory} from './dialog-history'

/** Mount a component that uses the dialog history; returns its state and a way to unmount it. */
function mountDialog() {
    const open = ref(false)
    const app = createApp({setup() {
        useDialogHistory(() => open.value, () => {
            open.value = false
        })
        return () => null
    }})
    app.mount(document.createElement('div'))
    return {open, unmount: () => app.unmount()}
}

const settle = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 50))

describe('useDialogHistory', () => {
    const routerListener = vi.fn()

    afterEach(async () => {
        await closeAllDialogs()
        await settle()
        window.removeEventListener('popstate', routerListener)
        routerListener.mockClear()
    })

    it('adds a history entry while open, and removes it when closed', async () => {
        const before = history.length
        const {open} = mountDialog()
        open.value = true
        await settle()
        expect(history.length).toBe(before + 1)
        expect(history.state).toMatchObject({qtDialog: true})

        open.value = false
        await settle()
        expect(history.state?.qtDialog).toBeUndefined()
    })

    it('closes the dialog on Back, without the router seeing it', async () => {
        window.addEventListener('popstate', routerListener)
        const {open} = mountDialog()
        open.value = true
        await settle()

        history.back()
        await settle()
        expect(open.value).toBe(false)
        expect(routerListener).not.toHaveBeenCalled()
        expect(history.state?.qtDialog).toBeUndefined()
    })

    it('keeps the router out of closing a dialog normally', async () => {
        window.addEventListener('popstate', routerListener)
        const {open} = mountDialog()
        open.value = true
        await settle()
        open.value = false
        await settle()
        expect(routerListener).not.toHaveBeenCalled()
    })

    it('drops the entry when the component goes away, and when navigating', async () => {
        const first = mountDialog()
        first.open.value = true
        await settle()
        first.unmount()
        await settle()
        expect(history.state?.qtDialog).toBeUndefined()

        const second = mountDialog()
        second.open.value = true
        await settle()
        await closeAllDialogs()
        expect(second.open.value).toBe(false)
        expect(history.state?.qtDialog).toBeUndefined()
    })

    it('copes with a close and open in a row', async () => {
        const {open} = mountDialog()
        open.value = true
        await nextTick()
        open.value = false
        open.value = true
        await settle()
        expect(history.state).toMatchObject({qtDialog: true})
        open.value = false
        await settle()
        expect(history.state?.qtDialog).toBeUndefined()
    })
})
