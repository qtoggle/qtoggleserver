import {clearCookie, getCookie, setCookie} from '@/utils/cookies'

import {sha256Hex} from './crypto'

// Same cookies as the old UI, so one login works for both.
const USERNAME_COOKIE = 'qToggleServerUsername'
const PASSWORD_HASH_COOKIE = 'qToggleServerPasswordHash'
const COOKIE_VALID_DAYS = 3650

export interface Credentials {
    username: string
    passwordHash: string
}

let current: Credentials | null = null

export function getCredentials(): Credentials | null {
    return current
}

export function setCredentials(username: string, password: string): void {
    current = {username, passwordHash: sha256Hex(password)}
}

/**
 * Follow a change of the admin password made by the admin who is logged in, so the session goes on. A remembered
 * login is updated too, or the next visit would fail.
 */
export function updateAdminPassword(password: string): void {
    if (current?.username !== 'admin') {
        return
    }

    const remembered = getCookie(PASSWORD_HASH_COOKIE) != null
    current = {...current, passwordHash: sha256Hex(password)}
    if (remembered) {
        storeCredentials()
    }
}

/** Use the credentials stored in cookies, if any. */
export function loadStoredCredentials(): Credentials | null {
    const username = getCookie(USERNAME_COOKIE)
    const passwordHash = getCookie(PASSWORD_HASH_COOKIE)
    current = username && passwordHash ? {username, passwordHash} : null

    return current
}

/** Remember the current credentials in cookies ("Remember me"). */
export function storeCredentials(): void {
    if (current) {
        setCookie(USERNAME_COOKIE, current.username, COOKIE_VALID_DAYS)
        setCookie(PASSWORD_HASH_COOKIE, current.passwordHash, COOKIE_VALID_DAYS)
    }
}

export function clearCredentials(): void {
    current = null
    clearCookie(USERNAME_COOKIE)
    clearCookie(PASSWORD_HASH_COOKIE)
}
