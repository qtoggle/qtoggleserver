import {describe, expect, it} from 'vitest'

import {
    allEndpoints, backupFileName, buildBackupFile, endpointName, parseBackupFile, prepareBackupData,
    prepareRestoreData, renamedTo, restoreErrorHint, standardEndpoints
} from './backup'
import type {BackupEndpoint} from './backup'

const paths = (flags: string[]): string[] => standardEndpoints(flags).map(e => e.path)

describe('endpointName', () => {
    it('makes a key of a path', () => {
        expect(endpointName('/device')).toBe('device')
        expect(endpointName('/system/configuration')).toBe('system_configuration')
        expect(endpointName('/a-b/')).toBe('a_b')
    })
})

describe('standardEndpoints', () => {
    it('offers the device and its ports for a device with backup support', () => {
        const endpoints = standardEndpoints(['backup'])
        expect(endpoints.map(e => e.path)).toEqual(['/device', '/ports'])
        expect(endpoints[0]!.restoreMethod).toBe('PUT')
    })

    it('adds endpoints for the other flags, in order', () => {
        expect(paths(['backup', 'webhooks', 'reverse', 'master']))
            .toEqual(['/device', '/devices', '/ports', '/webhooks', '/reverse'])
    })

    it('offers only a change of attributes without backup support', () => {
        const endpoints = standardEndpoints(['webhooks'])
        expect(endpoints.map(e => e.path)).toEqual(['/device', '/webhooks'])
        expect(endpoints[0]!.restoreMethod).toBe('PATCH')
        expect(paths(['master'])).toEqual(['/device'])
    })
})

describe('allEndpoints', () => {
    it('puts the listed endpoints among the standard ones, by order', () => {
        const listed = [
            {path: '/peripherals', display_name: 'Peripherals', restore_method: 'PUT', order: 15},
            {path: '/peripheral-profiles', display_name: 'Peripheral Profiles', restore_method: 'PUT', order: 14},
            {path: '/event-handlers', display_name: 'Event Handlers', restore_method: 'PUT', order: 50},
            {path: '/system', display_name: 'System Configuration', restore_method: 'PATCH', order: 5}
        ]
        const endpoints = allEndpoints(['backup'], listed)
        expect(endpoints.map(e => e.path)).toEqual([
            '/system', '/device', '/peripheral-profiles', '/peripherals', '/ports', '/event-handlers'
        ])
        expect(endpoints[0]).toMatchObject({displayName: 'System Configuration', restoreMethod: 'PATCH'})
        expect(endpoints.map(e => e.backupQuery)).toEqual([
            undefined, undefined, {secrets: true}, {secrets: true}, undefined, {secrets: true}
        ])
    })
})

describe('backup data', () => {
    const [device, ports] = standardEndpoints(['backup']) as [BackupEndpoint, BackupEndpoint]

    it('leaves out network settings of the device', () => {
        const data = {name: 'a', wifi_ssid: 'x', ip_address: '1.2.3.4', ipx: 1}
        expect(prepareBackupData(device, data)).toEqual({name: 'a', ipx: 1})
        expect(prepareRestoreData(device, {device: data})).toEqual({name: 'a', ipx: 1})
    })

    it('keeps lists and other endpoints as they are', () => {
        const list = [{id: 'p1', wifi_x: 1}]
        expect(prepareBackupData(ports, list)).toEqual(list)
        expect(prepareRestoreData(ports, {ports: list})).toEqual(list)
    })

    it('does not filter a device without backup support', () => {
        const patch = standardEndpoints([])[0]!
        expect(prepareBackupData(patch, {wifi_ssid: 'x'})).toEqual({wifi_ssid: 'x'})
    })

    it('does not restore hidden values', () => {
        const patch = standardEndpoints([])[0]!
        const definitions = {token: {type: 'string', sensitive: true}}
        expect(prepareRestoreData(patch, {device: {
            name: 'set', admin_password: 'set', normal_password: '', wifi_key: 'set', token: 'set', definitions
        }})).toEqual({name: 'set', normal_password: '', definitions})
        expect(prepareRestoreData(patch, {device: {wifi_key: 'from an old backup'}}))
            .toEqual({wifi_key: 'from an old backup'})
    })
})

describe('backup file', () => {
    it('is indented by 4, like the old UI wrote it', () => {
        expect(buildBackupFile({device: {name: 'a'}})).toBe('{\n    "device": {\n        "name": "a"\n    }\n}')
    })

    it('is named after the device and the local date', () => {
        expect(backupFileName('hub', new Date(2024, 0, 5, 23, 59))).toBe('backup-hub-2024-01-05.json')
    })

    it('reads what the device can restore, in endpoint order', () => {
        const endpoints = standardEndpoints(['backup', 'webhooks'])
        const text = JSON.stringify({webhooks: [], device: {}, unknown: 1})
        const file = parseBackupFile(text, endpoints)
        expect(file?.supplied).toEqual(['device', 'webhooks'])
        expect(file?.content).toEqual({webhooks: [], device: {}, unknown: 1})
    })

    it('refuses what is not a backup', () => {
        const endpoints = standardEndpoints(['backup'])
        expect(parseBackupFile('nope', endpoints)).toBeNull()
        expect(parseBackupFile('[1]', endpoints)).toBeNull()
        expect(parseBackupFile('{"other": 1}', endpoints)).toBeNull()
        expect(parseBackupFile('{"webhooks": []}', endpoints)).toBeNull()
    })

    it('reads a backup made by the old UI', () => {
        const old = '{\n    "device": {\n        "name": "x"\n    },\n    "ports": []\n}'
        expect(parseBackupFile(old, standardEndpoints(['backup']))?.supplied).toEqual(['device', 'ports'])
    })
})

describe('renamedTo', () => {
    const [device, ports] = standardEndpoints(['backup']) as [BackupEndpoint, BackupEndpoint]

    it('finds the new name in the device data', () => {
        expect(renamedTo(device, {name: 'new'})).toBe('new')
        expect(renamedTo(device, {display_name: 'x'})).toBeNull()
        expect(renamedTo(ports, {name: 'new'})).toBeNull()
        expect(renamedTo(device, [])).toBeNull()
    })
})

describe('restoreErrorHint', () => {
    it('points at the device that failed, without its password', () => {
        const data = ['http://a.example/api', 'https://user:secret@b.example:8080/api']
        expect(restoreErrorHint(data, {index: 1}))
            .toBe('Problematic device has URL "https://user@b.example:8080/api", at position 1.')
        expect(restoreErrorHint(data, {index: 0})).toContain('"http://a.example/api"')
    })

    it('points at the port that failed', () => {
        expect(restoreErrorHint([{id: 'a'}, {id: 'b'}], {id: 'b'})).toBe('Problematic port has id "b".')
    })

    it('says nothing when it cannot tell', () => {
        expect(restoreErrorHint([{id: 'a'}], {id: 'z'})).toBeNull()
        expect(restoreErrorHint({}, {index: 0})).toBeNull()
        expect(restoreErrorHint(['x'], {})).toBeNull()
    })
})
