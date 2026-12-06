import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'

function response(level: string, date: Date): Response {
    return new Response(JSON.stringify({level}), {status: 200, headers: {Date: date.toUTCString()}})
}

describe('getAccess', () => {
    let fetchMock: ReturnType<typeof vi.fn>

    beforeEach(() => {
        vi.resetModules()
        fetchMock = vi.fn()
        vi.stubGlobal('fetch', fetchMock)
    })

    afterEach(() => {
        vi.unstubAllGlobals()
    })

    async function load(): Promise<typeof import('./access')> {
        const access = await import('./access')
        ;(await import('./credentials')).setCredentials('admin', 'x')
        return access
    }

    it('asks again when the first answer shows a wrong local clock', async () => {
        const {getAccess, AccessLevel} = await load()
        const serverTime = new Date(Date.now() + 3600e3)
        fetchMock.mockResolvedValueOnce(response('none', serverTime))
        fetchMock.mockResolvedValueOnce(response('admin', serverTime))
        expect(await getAccess()).toBe(AccessLevel.Admin)
        expect(fetchMock).toHaveBeenCalledTimes(2)
    })

    it('does not ask again when the clock is fine', async () => {
        const {getAccess, AccessLevel} = await load()
        fetchMock.mockResolvedValueOnce(response('none', new Date()))
        expect(await getAccess()).toBe(AccessLevel.None)
        expect(fetchMock).toHaveBeenCalledOnce()
    })
})
