import {describe, expect, it} from 'vitest'

import {checkUpdate, firmwareState, isInProgress, POLL_INTERVAL, supportsFirmware} from './firmware'

describe('firmwareState', () => {
    it('compares versions of an idle device', () => {
        expect(firmwareState({version: '1', latest_version: '1', status: 'idle'}))
            .toEqual({status: 'uptodate', running: false})
        expect(firmwareState({version: '1', latest_version: '2', status: 'idle'}))
            .toEqual({status: 'updatable', running: false})
        expect(firmwareState({version: '1', status: 'idle'})).toEqual({status: 'not-available', running: false})
    })

    it('keeps the status of an update in progress', () => {
        expect(firmwareState({version: '1', status: 'flashing'})).toEqual({status: 'flashing', running: true})
    })

    it('stops at an error', () => {
        expect(firmwareState({version: '1', status: 'error'})).toEqual({status: 'error', running: false})
    })
})

describe('isInProgress', () => {
    it('is true only while something happens', () => {
        for (const status of ['checking', 'downloading', 'validating', 'extracting', 'flashing', 'restarting']) {
            expect(isInProgress(status)).toBe(true)
        }
        for (const status of ['uptodate', 'updatable', 'not-available', 'error']) {
            expect(isInProgress(status)).toBe(false)
        }
    })
})

describe('checkUpdate', () => {
    const base = {advanced: false, version: '', url: '', status: 'updatable', latestVersion: '2.0'}

    it('updates to the latest version when one is newer', () => {
        expect(checkUpdate(base)).toEqual({ok: true, params: {version: '2.0'}})
        expect(checkUpdate({...base, status: 'error'})).toEqual({ok: true, params: {version: '2.0'}})
    })

    it('is not possible when up to date, unavailable or without a latest version', () => {
        expect(checkUpdate({...base, status: 'uptodate'})).toEqual({ok: false, error: null})
        expect(checkUpdate({...base, status: 'flashing'})).toEqual({ok: false, error: null})
        expect(checkUpdate({...base, latestVersion: ''})).toEqual({ok: false, error: null})
    })

    it('takes a version or a URL in advanced mode, whatever the status', () => {
        const advanced = {...base, advanced: true, status: 'uptodate'}
        expect(checkUpdate({...advanced, version: ' 1.5 '})).toEqual({ok: true, params: {version: '1.5'}})
        expect(checkUpdate({...advanced, url: 'http://x/fw.bin'})).toEqual({ok: true, params: {url: 'http://x/fw.bin'}})
    })

    it('needs exactly one of version and URL in advanced mode', () => {
        const advanced = {...base, advanced: true}
        expect(checkUpdate(advanced)).toEqual({ok: false, error: 'missing'})
        expect(checkUpdate({...advanced, version: ' ', url: ' '})).toEqual({ok: false, error: 'missing'})
        expect(checkUpdate({...advanced, version: '1', url: 'u'})).toEqual({ok: false, error: 'both'})
    })
})

it('polls every second, as the old UI did', () => {
    expect(POLL_INTERVAL).toBe(1000)
})

it('offers firmware updates only to devices that say so', () => {
    expect(supportsFirmware(['firmware', 'backup'])).toBe(true)
    expect(supportsFirmware(['backup'])).toBe(false)
})
