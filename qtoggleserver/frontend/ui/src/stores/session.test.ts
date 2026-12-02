import {createPinia, setActivePinia} from 'pinia'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'

import {AccessLevel, getAccess} from '@/api/access'
import {clearCredentials, getCredentials, setCredentials, storeCredentials} from '@/api/credentials'
import {APIError} from '@/api/errors'
import {startSync, stopSyncAndForget} from '@/sync'

import {useSessionStore} from './session'

vi.mock('@/api/access', async importOriginal => ({
    ...await importOriginal<typeof import('@/api/access')>(),
    getAccess: vi.fn()
}))
vi.mock('@/sync', () => ({startSync: vi.fn(), stopSyncAndForget: vi.fn(async () => {})}))

describe('session store', () => {
    beforeEach(() => {
        setActivePinia(createPinia())
        clearCredentials()
    })

    afterEach(() => {
        vi.clearAllMocks()
        clearCredentials()
    })

    it('starts logged out without stored credentials', async () => {
        const session = useSessionStore()
        await session.start()
        expect(getAccess).not.toHaveBeenCalled()
        expect(session.ready).toBe(true)
        expect(session.accessLevel).toBe(AccessLevel.None)
        expect(startSync).toHaveBeenCalledWith(AccessLevel.None)
    })

    it('logs in with stored credentials', async () => {
        setCredentials('admin', 'x')
        storeCredentials()
        vi.mocked(getAccess).mockResolvedValueOnce(AccessLevel.Admin)
        const session = useSessionStore()
        await session.start()
        expect(session.accessLevel).toBe(AccessLevel.Admin)
        expect(session.username).toBe('admin')
        expect(startSync).toHaveBeenCalledWith(AccessLevel.Admin)
    })

    it('forgets stored credentials the server rejects', async () => {
        setCredentials('admin', 'outdated')
        storeCredentials()
        vi.mocked(getAccess).mockResolvedValueOnce(AccessLevel.None)
        const session = useSessionStore()
        await session.start()
        expect(session.accessLevel).toBe(AccessLevel.None)
        expect(getCredentials()).toBeNull()
        expect(document.cookie).not.toContain('qToggleServerUsername=admin')
    })

    it('starts logged out and reports the error when checking stored credentials fails', async () => {
        setCredentials('admin', 'x')
        storeCredentials()
        vi.mocked(getAccess).mockRejectedValueOnce(new APIError('disconnected', 0, 'lost'))
        const session = useSessionStore()
        await session.start()
        expect(session.accessLevel).toBe(AccessLevel.None)
        expect(session.startError?.code).toBe('disconnected')
        expect(session.ready).toBe(true)
        // The server may just be down; the credentials can still be right.
        expect(getCredentials()).not.toBeNull()
    })

    it('logs in, remembering the credentials only when asked', async () => {
        const session = useSessionStore()
        vi.mocked(getAccess).mockResolvedValueOnce(AccessLevel.Normal)
        expect(await session.login('normal', 'pw', false)).toBe(true)
        expect(session.accessLevel).toBe(AccessLevel.Normal)
        expect(document.cookie).not.toContain('qToggleServerUsername=normal')

        vi.mocked(getAccess).mockResolvedValueOnce(AccessLevel.Normal)
        await session.login('normal', 'pw', true)
        expect(document.cookie).toContain('qToggleServerUsername=normal')
    })

    it('forgets wrong credentials', async () => {
        const session = useSessionStore()
        vi.mocked(getAccess).mockResolvedValueOnce(AccessLevel.None)
        expect(await session.login('admin', 'wrong', true)).toBe(false)
        expect(getCredentials()).toBeNull()
        expect(document.cookie).not.toContain('qToggleServerUsername=admin')
        expect(startSync).not.toHaveBeenCalled()
    })

    it('forgets credentials when the login request fails', async () => {
        const session = useSessionStore()
        vi.mocked(getAccess).mockRejectedValueOnce(new APIError('disconnected', 0, 'lost'))
        await expect(session.login('admin', 'pw', false)).rejects.toBeInstanceOf(APIError)
        expect(getCredentials()).toBeNull()
    })

    it('logs out, forgetting credentials and saved data', async () => {
        const session = useSessionStore()
        vi.mocked(getAccess).mockResolvedValueOnce(AccessLevel.Admin)
        await session.login('admin', 'pw', true)
        await session.logout()
        expect(stopSyncAndForget).toHaveBeenCalledOnce()
        expect(getCredentials()).toBeNull()
        expect(document.cookie).not.toContain('qToggleServerUsername=admin')
        expect(session.accessLevel).toBe(AccessLevel.None)
    })
})
