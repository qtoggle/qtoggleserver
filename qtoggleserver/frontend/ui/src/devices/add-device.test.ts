import {describe, expect, it} from 'vitest'

import {APIError} from '@/api/errors'

import {addDeviceBody, deviceUrl, isValidDeviceUrl, parseDeviceUrl, retryAddress} from './add-device'

describe('isValidDeviceUrl', () => {
    it('accepts http and https addresses', () => {
        for (const url of ['http://192.168.1.123/device', 'https://example.com', 'http://localhost:8888/api',
            'http://user:pass@10.0.0.1', 'http://my-hub.local/x?y=1']) {
            expect(isValidDeviceUrl(url), url).toBe(true)
        }
    })

    it('rejects the rest', () => {
        for (const url of ['http://', '192.168.1.123', 'ftp://10.0.0.1', 'http://a b', '']) {
            expect(isValidDeviceUrl(url), url).toBe(false)
        }
    })
})

describe('parseDeviceUrl', () => {
    it('fills in the port and the path', () => {
        expect(parseDeviceUrl('http://10.0.0.1')).toEqual(
            {scheme: 'http', host: '10.0.0.1', port: 80, path: '/', search: '', password: ''}
        )
        expect(parseDeviceUrl('https://hub.local')).toMatchObject({scheme: 'https', port: 443})
        expect(parseDeviceUrl('http://10.0.0.1:8080/device?x=1')).toMatchObject(
            {port: 8080, path: '/device', search: '?x=1'}
        )
    })

    it('takes the password from the URL', () => {
        expect(parseDeviceUrl('http://admin:s%40crt@10.0.0.1/api').password).toBe('s@crt')
    })
})

describe('addDeviceBody', () => {
    const address = parseDeviceUrl('http://admin:fromurl@10.0.0.1:81/device?x=1')

    it('sends the query as part of the path', () => {
        expect(addDeviceBody(address, '')).toEqual(
            {scheme: 'http', host: '10.0.0.1', port: 81, path: '/device?x=1', admin_password: 'fromurl'}
        )
    })

    it('prefers the typed password', () => {
        expect(addDeviceBody(address, 'typed').admin_password).toBe('typed')
    })
})

describe('retryAddress', () => {
    const bare = parseDeviceUrl('http://10.0.0.1')

    it('retries a bare URL with /api for the old errors', () => {
        expect(retryAddress(bare, new APIError('x', 404, ''))).toMatchObject({path: '/api'})
        expect(retryAddress(bare, new APIError('no-such-function', 400, ''))).toMatchObject({path: '/api'})
        expect(retryAddress(bare, new APIError('invalid-device', 500, ''))).toMatchObject({path: '/api'})
    })

    it('keeps the query on the retry', () => {
        expect(retryAddress(parseDeviceUrl('http://10.0.0.1/?x=1'), new APIError('x', 404, ''))).toMatchObject(
            {path: '/api', search: '?x=1'}
        )
    })

    it('does not retry anything else', () => {
        expect(retryAddress(bare, new APIError('forbidden', 403, ''))).toBeNull()
        expect(retryAddress(bare, new Error('boom'))).toBeNull()
        expect(retryAddress(parseDeviceUrl('http://10.0.0.1/api'), new APIError('x', 404, ''))).toBeNull()
        expect(retryAddress(parseDeviceUrl('http://10.0.0.1/device'), new APIError('x', 404, ''))).toBeNull()
    })
})

describe('deviceUrl', () => {
    it('leaves out the default port', () => {
        expect(deviceUrl({scheme: 'http', host: 'a', port: 80, path: '/api'})).toBe('http://a/api')
        expect(deviceUrl({scheme: 'https', host: 'a', port: 443, path: '/'})).toBe('https://a/')
        expect(deviceUrl({scheme: 'http', host: 'a', port: 8080, path: 'x'})).toBe('http://a:8080/x')
        expect(deviceUrl({scheme: 'http', host: 'a', port: 443, path: '/'})).toBe('http://a:443/')
    })
})
