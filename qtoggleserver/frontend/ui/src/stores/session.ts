import {defineStore} from 'pinia'
import {ref} from 'vue'

import {AccessLevel, getAccess} from '@/api/access'
import {
    clearCredentials, getCredentials, loadStoredCredentials, setCredentials, storeCredentials
} from '@/api/credentials'
import {APIError} from '@/api/errors'
import {startSync, stopSyncAndForget} from '@/sync'

/** Who is logged in, and with what access level. */
export const useSessionStore = defineStore('session', () => {
    /** False until the stored credentials have been checked at start-up. */
    const ready = ref(false)
    const accessLevel = ref(AccessLevel.None)
    const username = ref<string | null>(null)
    /** Why checking the stored credentials failed, for the UI to show. */
    const startError = ref<APIError | null>(null)

    let resolveReady!: () => void
    /** Resolves once `ready` is true. */
    const whenReady = new Promise<void>((resolve) => {
        resolveReady = resolve
    })

    function apply(level: AccessLevel): void {
        accessLevel.value = level
        username.value = level > AccessLevel.None ? getCredentials()?.username ?? null : null
        startSync(level)
    }

    /** Log in with the credentials stored by "Remember me", if any. */
    async function start(): Promise<void> {
        let level = AccessLevel.None
        if (loadStoredCredentials()) {
            try {
                level = await getAccess()
                // Outdated, for example after a password change elsewhere. Unlike a network error, retrying won't help.
                if (level <= AccessLevel.None) {
                    clearCredentials()
                }
            }
            catch (e) {
                startError.value = e instanceof APIError ? e : null
            }
        }

        apply(level)
        ready.value = true
        resolveReady()
    }

    /** Returns false when the credentials are wrong. Other failures throw an `APIError`. */
    async function login(name: string, password: string, remember: boolean): Promise<boolean> {
        setCredentials(name, password)
        let level: AccessLevel
        try {
            level = await getAccess()
        }
        catch (e) {
            clearCredentials()
            throw e
        }

        // The server treats wrong credentials as anonymous, so they show up as no access.
        if (level <= AccessLevel.None) {
            clearCredentials()
            return false
        }

        if (remember) {
            storeCredentials()
        }
        apply(level)

        return true
    }

    /** Forget the credentials and the saved data. The caller reloads the page, so no state is left behind. */
    async function logout(): Promise<void> {
        await stopSyncAndForget()
        clearCredentials()
        accessLevel.value = AccessLevel.None
        username.value = null
    }

    return {ready, whenReady, accessLevel, username, startError, start, login, logout}
})
