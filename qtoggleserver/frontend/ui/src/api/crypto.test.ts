import {describe, expect, it} from 'vitest'

import {makeJWT, randomHex, sha256Hex} from './crypto'

// Checked against Python's hashlib and the server's `parse_auth_header()`.
const PASSWORD_HASH = '46970bef70aced8123f0d5d094717e2a5cd412041e03b26376049fe65b2834a4'
const JWT = 'eyJ0eXAiOiJKV1QiLCJhbGciOiJIUzI1NiJ9.' +
    'eyJ1c3IiOiJhZG1pbiIsIm9yaSI6ImNvbnN1bWVyIiwiaXNzIjoicVRvZ2dsZSIsImlhdCI6MTcwMDAwMDAwMH0.' +
    'pOv1WqFIlAnWIAKPlWqygsuBX1YSW5cYPznX9Y6GjzA'

describe('sha256Hex', () => {
    it('hashes UTF-8 text like the server', () => {
        expect(sha256Hex('pässwörd')).toBe(PASSWORD_HASH)
        expect(sha256Hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855')
    })
})

describe('makeJWT', () => {
    it('makes a token the server accepts', () => {
        const claims = {usr: 'admin', ori: 'consumer', iss: 'qToggle', iat: 1700000000}
        expect(makeJWT(claims, PASSWORD_HASH)).toBe(JWT)
    })
})

describe('randomHex', () => {
    it('returns the requested length', () => {
        expect(randomHex(8)).toMatch(/^[0-9a-f]{16}$/)
    })
})
