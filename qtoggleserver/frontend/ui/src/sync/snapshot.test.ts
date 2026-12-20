import {IDBFactory} from 'fake-indexeddb'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {reactive} from 'vue'

import {AccessLevel} from '@/api/access'
import type {LoadedData} from '@/stores/data'

type SnapshotModule = typeof import('./snapshot')

const DATA: LoadedData = {
    mainDevice: null,
    ports: [{id: 'a', type: 'boolean', display_name: '', writable: true, enabled: true, value: true}],
    slaves: [], peripherals: [],
    prefs: {theme: 'dark'},
    panels: [],
    settings: {}
}

describe('snapshot', () => {
    let snapshot: SnapshotModule

    beforeEach(async () => {
        vi.stubGlobal('indexedDB', new IDBFactory())
        vi.resetModules()
        snapshot = await import('./snapshot')
    })

    afterEach(() => {
        vi.unstubAllGlobals()
        vi.restoreAllMocks()
    })

    it('writes and reads data, kept apart by key', async () => {
        const adminKey = snapshot.snapshotKey('/', 'admin', AccessLevel.Admin)
        const viewerKey = snapshot.snapshotKey('/', 'viewonly', AccessLevel.ViewOnly)
        await snapshot.writeSnapshot(adminKey, DATA)

        expect(await snapshot.readSnapshot(adminKey)).toEqual(DATA)
        expect(await snapshot.readSnapshot(viewerKey)).toBeNull()
        expect(snapshot.snapshotKey('/proxy/dev1/', 'admin', AccessLevel.Admin)).not.toBe(adminKey)
    })

    it('stores reactive store data', async () => {
        await snapshot.writeSnapshot('k', reactive(structuredClone(DATA)))
        expect(await snapshot.readSnapshot('k')).toEqual(DATA)
    })

    it('deletes data', async () => {
        await snapshot.writeSnapshot('k', DATA)
        await snapshot.deleteSnapshot('k')
        expect(await snapshot.readSnapshot('k')).toBeNull()
    })

    it('ignores snapshots in another format', async () => {
        await snapshot.writeSnapshot('k', DATA)
        const db = await new Promise<IDBDatabase>((resolve) => {
            const request = indexedDB.open('qtoggleserver-ui', 1)
            request.onsuccess = () => resolve(request.result)
        })
        await new Promise((resolve) => {
            const request = db.transaction('snapshots', 'readwrite').objectStore('snapshots')
                .put({version: 0, json: '{}'}, 'k')
            request.onsuccess = resolve
        })
        expect(await snapshot.readSnapshot('k')).toBeNull()
    })

    it('fails quietly without IndexedDB', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        vi.stubGlobal('indexedDB', {open: () => {
            throw new Error('blocked')
        }})
        await snapshot.writeSnapshot('k', DATA)
        expect(await snapshot.readSnapshot('k')).toBeNull()
        expect(warn).toHaveBeenCalled()
    })
})
