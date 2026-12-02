// The last loaded data, kept in IndexedDB so the UI can show it at once on the next start. Unlike service workers,
// IndexedDB works on plain HTTP. Failures are only logged: the UI then waits for the server, as without a snapshot.
import type {AccessLevel} from '@/api/access'
import type {LoadedData} from '@/stores/data'

const DB_NAME = 'qtoggleserver-ui'
const STORE_NAME = 'snapshots'
/** Bump when `LoadedData` changes shape, so older snapshots are ignored. */
const FORMAT_VERSION = 2

interface StoredSnapshot {
    version: number
    /** JSON, because IndexedDB can't store the store's reactive proxies. */
    json: string
}

let dbPromise: Promise<IDBDatabase> | null = null

function openDB(): Promise<IDBDatabase> {
    dbPromise ??= new Promise((resolve, reject) => {
        const request = indexedDB.open(DB_NAME, 1)
        request.onupgradeneeded = () => request.result.createObjectStore(STORE_NAME)
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
    })
    dbPromise.catch(() => {
        dbPromise = null
    })

    return dbPromise
}

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    const db = await openDB()

    return new Promise((resolve, reject) => {
        const request = action(db.transaction(STORE_NAME, mode).objectStore(STORE_NAME))
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
    })
}

/**
 * Two devices behind one reverse proxy share the browser origin, hence the prefix. The username and access level
 * keep one user from seeing data saved for another.
 */
export function snapshotKey(basePrefix: string, username: string, level: AccessLevel): string {
    return `${basePrefix}|${username}|${level}`
}

export async function readSnapshot(key: string): Promise<LoadedData | null> {
    try {
        const stored = await run<StoredSnapshot | undefined>('readonly', store => store.get(key))
        if (stored?.version !== FORMAT_VERSION) {
            return null
        }

        return JSON.parse(stored.json)
    }
    catch (e) {
        console.warn('reading snapshot failed', e)
        return null
    }
}

export async function writeSnapshot(key: string, data: LoadedData): Promise<void> {
    const stored: StoredSnapshot = {version: FORMAT_VERSION, json: JSON.stringify(data)}
    try {
        await run('readwrite', store => store.put(stored, key))
    }
    catch (e) {
        console.warn('writing snapshot failed', e)
    }
}

export async function deleteSnapshot(key: string): Promise<void> {
    try {
        await run('readwrite', store => store.delete(key))
    }
    catch (e) {
        console.warn('deleting snapshot failed', e)
    }
}
