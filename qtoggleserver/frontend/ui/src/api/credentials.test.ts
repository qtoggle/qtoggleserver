import {afterEach, describe, expect, it} from 'vitest'

import {clearCredentials, getCredentials, loadStoredCredentials, setCredentials, storeCredentials} from './credentials'
import {sha256Hex} from './crypto'

describe('credentials', () => {
    afterEach(() => clearCredentials())

    it('hashes the password', () => {
        setCredentials('admin', 'secret')
        expect(getCredentials()).toEqual({username: 'admin', passwordHash: sha256Hex('secret')})
    })

    it('stores and loads them with the old UI cookies', () => {
        setCredentials('admin', 'secret')
        storeCredentials()
        expect(document.cookie).toContain('qToggleServerUsername=admin')
        expect(document.cookie).toContain(`qToggleServerPasswordHash=${sha256Hex('secret')}`)

        setCredentials('other', 'x')
        expect(loadStoredCredentials()).toEqual({username: 'admin', passwordHash: sha256Hex('secret')})
    })

    it('clears them', () => {
        setCredentials('admin', 'secret')
        storeCredentials()
        clearCredentials()
        expect(getCredentials()).toBeNull()
        expect(loadStoredCredentials()).toBeNull()
    })
})
