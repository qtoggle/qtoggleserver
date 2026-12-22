import {describe, expect, it} from 'vitest'

import {STD_DEVICE_ATTRDEFS} from './device'
import {STD_PORT_ATTRDEFS} from './port'
import serverStd from './server-std.json'
import type {Attrdefs} from './types'

// Fields that limit or hide values; the UI must set each one the server sets, to the same value
const CHECKED_FIELDS = ['type', 'min', 'max', 'integer', 'step', 'pattern', 'choices', 'exclude', 'sensitive'] as const

// Fields the UI sets differently on purpose, with the reason
const KNOWN_DIFFERENCES: Record<string, string> = {
    'device.date.type': 'shown and edited as a date text',
    'device.flags.type': 'its own type until flags becomes a list',
    'device.ip_address.pattern': 'a manual address needs a value; DHCP is a separate switch',
    'device.ip_dns.pattern': 'a manual DNS server needs a value; DHCP is a separate switch',
    'device.ip_gateway.pattern': 'a manual gateway needs a value; DHCP is a separate switch',
    'device.wifi_bssid.pattern': 'a chosen access point needs a value; any access point is a separate switch',
    'device.ip_netmask.min': 'edited as a dotted mask',
    'device.ip_netmask.max': 'edited as a dotted mask',
    'port.last_read.type': 'shown as a time ago',
    'port.last_read.integer': 'shown as a time ago'
}

type ServerAttrdefs = Record<string, Record<string, unknown>>

// Choice labels are representation, so only the values must match
function comparable(field: string, value: unknown): string {
    const list = field === 'choices' && Array.isArray(value)
        ? value.map(choice => (choice as {value: unknown}).value)
        : value

    return JSON.stringify(list)
}

function differences(kind: string, uiDefs: Attrdefs, serverDefs: ServerAttrdefs): string[] {
    const found: string[] = []
    for (const [name, serverDef] of Object.entries(serverDefs)) {
        const uiDef = uiDefs[name] as Record<string, unknown> | undefined
        if (!uiDef) {
            continue
        }
        for (const field of CHECKED_FIELDS) {
            const key = `${kind}.${name}.${field}`
            const ui = comparable(field, uiDef[field])
            const server = comparable(field, serverDef[field])
            if (field in serverDef && !(key in KNOWN_DIFFERENCES) && ui !== server) {
                found.push(`${key}: UI ${ui}, server ${server}`)
            }
        }
    }

    return found
}

describe('standard attrdefs', () => {
    it('limit device attribute values like the server does', () => {
        expect(differences('device', STD_DEVICE_ATTRDEFS, serverStd.device)).toEqual([])
    })

    it('limit port attribute values like the server does', () => {
        expect(differences('port', STD_PORT_ATTRDEFS, serverStd.port)).toEqual([])
    })

    it('list only known differences that still exist', () => {
        const std: Record<string, Attrdefs> = {device: STD_DEVICE_ATTRDEFS, port: STD_PORT_ATTRDEFS}
        const server: Record<string, ServerAttrdefs> = serverStd
        for (const key of Object.keys(KNOWN_DIFFERENCES)) {
            const [kind, name, field] = key.split('.') as [string, string, string]
            const uiDef = std[kind]![name] as Record<string, unknown>
            expect(comparable(field, uiDef[field]), key).not.toBe(comparable(field, server[kind]![name]![field]))
        }
    })
})
