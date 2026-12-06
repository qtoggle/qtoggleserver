// Pure JS hashing, because `crypto.subtle` is missing on plain HTTP pages, where most devices are reached.
import {hmac} from '@noble/hashes/hmac.js'
import {sha256} from '@noble/hashes/sha2.js'
import {bytesToHex, randomBytes, utf8ToBytes} from '@noble/hashes/utils.js'

export function sha256Hex(text: string): string {
    return bytesToHex(sha256(utf8ToBytes(text)))
}

export function randomHex(byteCount: number): string {
    return bytesToHex(randomBytes(byteCount))
}

function base64url(bytes: Uint8Array): string {
    let binary = ''
    for (const byte of bytes) {
        binary += String.fromCharCode(byte)
    }

    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** Make an HS256 JWT. */
export function makeJWT(claims: object, key: string): string {
    const header = base64url(utf8ToBytes(JSON.stringify({typ: 'JWT', alg: 'HS256'})))
    const payload = base64url(utf8ToBytes(JSON.stringify(claims)))
    const signingInput = `${header}.${payload}`
    const signature = hmac(sha256, utf8ToBytes(key), utf8ToBytes(signingInput))

    return `${signingInput}.${base64url(signature)}`
}
