import {afterEach, describe, expect, it} from 'vitest'

import {
    clearCredentials, getCredentials, loadStoredCredentials, setCredentials, storeCredentials, updateAdminPassword
} from './credentials'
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

    describe('updateAdminPassword', () => {
        it('follows a changed admin password', () => {
            setCredentials('admin', 'old')
            updateAdminPassword('new')
            expect(getCredentials()).toEqual({username: 'admin', passwordHash: sha256Hex('new')})
        })

        it('follows an emptied password', () => {
            setCredentials('admin', 'old')
            updateAdminPassword('')
            expect(getCredentials()?.passwordHash).toBe(sha256Hex(''))
        })

        it('updates the remembered login too', () => {
            setCredentials('admin', 'old')
            storeCredentials()
            updateAdminPassword('new')
            expect(document.cookie).toContain(`qToggleServerPasswordHash=${sha256Hex('new')}`)
        })

        it('does not remember a login that was not remembered', () => {
            setCredentials('admin', 'old')
            updateAdminPassword('new')
            expect(document.cookie).not.toContain('qToggleServerPasswordHash')
        })

        it('leaves other users alone', () => {
            setCredentials('normal', 'mine')
            updateAdminPassword('new')
            expect(getCredentials()?.passwordHash).toBe(sha256Hex('mine'))
        })

        it('does nothing when nobody is logged in', () => {
            updateAdminPassword('new')
            expect(getCredentials()).toBeNull()
        })
    })
})
