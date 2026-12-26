import type {Method, Query} from '@/api/client'
import type {BackupEndpointInfo} from '@/api/types'
import {ownAttrdefs} from '@/attrdefs/build'
import {STD_DEVICE_ATTRDEFS} from '@/attrdefs/device'
import {strings} from '@/strings'
import {formatText} from '@/utils/format'

const E = strings.devices.tools.endpoints
const R = strings.devices.tools.restoreDialog

/** What has secrets, which come hidden unless asked for. */
const SECRET_PATHS = ['/peripherals', '/peripheral-profiles', '/event-handlers', '/event-handler-profiles']

export interface BackupEndpoint {
    path: string
    displayName: string
    order: number
    backupMethod: Method
    backupQuery?: Query
    restoreMethod: Method
    /** Fields left out of the backup and of the restore. */
    exclude: (field: string) => boolean
}

function endpoint(path: string, displayName: string, order: number, options: Partial<BackupEndpoint> = {}) {
    const result: BackupEndpoint = {
        path, displayName, order, backupMethod: 'GET', restoreMethod: 'PUT', exclude: () => false, ...options
    }

    return result
}

/** The key of an endpoint in the backup file, such as `system_configuration` for `/system/configuration`. */
export function endpointName(path: string): string {
    return path.replace(/[^a-z0-9]/g, '_').replace(/^_/, '').replace(/_$/, '')
}

/** Network settings are left out, so that a backup can be restored on a device in another network. */
const isNetworkField = (field: string): boolean => field.startsWith('wifi_') || field.startsWith('ip_')

const DEVICE = endpoint('/device', E.device, 10, {exclude: isNetworkField})
/** For devices without backup support, which accept only a change of attributes. */
const DEVICE_PATCH = endpoint('/device', E.device, 10, {restoreMethod: 'PATCH'})
const PORTS = endpoint('/ports', E.ports, 20)
const WEBHOOKS = endpoint('/webhooks', E.webhooks, 30)
const REVERSE = endpoint('/reverse', E.reverse, 40)
const SLAVES = endpoint('/devices', E.slaves, 15)

const byOrder = (a: BackupEndpoint, b: BackupEndpoint): number => a.order - b.order

/** Whether the device lists more endpoints through `GET /backup/endpoints`. */
export const hasBackupSupport = (flags: string[]): boolean => flags.includes('backup')

/** The endpoints every device with these flags has, without the ones it lists itself. */
export function standardEndpoints(flags: string[]): BackupEndpoint[] {
    const result = hasBackupSupport(flags) ? [DEVICE, PORTS] : [DEVICE_PATCH]
    if (flags.includes('webhooks')) {
        result.push(WEBHOOKS)
    }
    if (flags.includes('reverse')) {
        result.push(REVERSE)
    }
    if (flags.includes('master') && hasBackupSupport(flags)) {
        result.push(SLAVES)
    }

    return result.sort(byOrder)
}

/** The standard endpoints and the ones the device lists, in order. */
export function allEndpoints(flags: string[], listed: BackupEndpointInfo[]): BackupEndpoint[] {
    const extra = listed.map(e => (
        endpoint(e.path, e.display_name, e.order, {
            restoreMethod: e.restore_method as Method,
            // Without it, secrets come hidden, and restoring the backup on a new device would lose them
            backupQuery: SECRET_PATHS.includes(e.path) ? {secrets: true} : undefined
        })
    ))

    return [...standardEndpoints(flags), ...extra].sort(byOrder)
}

const isObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)

function filtered(endpoint: BackupEndpoint, data: unknown): unknown {
    if (!isObject(data)) {
        return data
    }

    return Object.fromEntries(Object.entries(data).filter(([field]) => !endpoint.exclude(field)))
}

/** What goes into the backup file for what the device answered. */
export const prepareBackupData = filtered

/** The device tells only that a password is set, with this text; restoring it would make it the password. */
const HIDDEN_VALUE = 'set'

/** What to send to the device for an endpoint's part of the backup file. */
export function prepareRestoreData(endpoint: BackupEndpoint, content: Record<string, unknown>): unknown {
    const data = filtered(endpoint, content[endpointName(endpoint.path)])
    if (endpoint.path !== '/device' || !isObject(data)) {
        return data
    }

    const defs = {...STD_DEVICE_ATTRDEFS, ...ownAttrdefs(data.definitions)}

    return Object.fromEntries(Object.entries(data)
        .filter(([name, value]) => !(defs[name]?.sensitive && value === HIDDEN_VALUE)))
}

/** The text of a backup file, as the old UI wrote it: an object of endpoint data, indented by 4. */
export function buildBackupFile(data: Record<string, unknown>): string {
    return JSON.stringify(data, null, 4)
}

const pad = (n: number): string => String(n).padStart(2, '0')

export function backupFileName(deviceName: string, date: Date): string {
    return `backup-${deviceName}-${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}.json`
}

export interface BackupFile {
    content: Record<string, unknown>
    /** The names of the endpoints that are both in the file and offered by the device. */
    supplied: string[]
}

/** Read a backup file; null when it is not one or has nothing this device can restore. */
export function parseBackupFile(text: string, endpoints: BackupEndpoint[]): BackupFile | null {
    let content: unknown
    try {
        content = JSON.parse(text)
    }
    catch {
        return null
    }
    if (!isObject(content)) {
        return null
    }

    const supplied = endpoints.map(e => endpointName(e.path)).filter(name => name in content)

    return supplied.length ? {content, supplied} : null
}

/** Whether restoring this endpoint renames the device, and to what. */
export function renamedTo(endpoint: BackupEndpoint, data: unknown): string | null {
    if (endpoint.path !== '/device' || !isObject(data) || typeof data.name !== 'string') {
        return null
    }

    return data.name
}

/** A slave URL without its password, safe to show. */
function withoutPassword(url: string): string {
    return url.replace(/^([a-z][a-z0-9+.-]*:\/\/[^/:@]*):[^/@]*@/i, '$1@')
}

/** A hint about which device or port made a restore fail, from the error's parameters. */
export function restoreErrorHint(data: unknown, params: Record<string, unknown>): string | null {
    if (!Array.isArray(data)) {
        return null
    }

    if ('index' in params) {
        const position = Number(params.index)
        const url = data[position]
        if (typeof url === 'string') {
            return formatText(R.problemDevice, {url: withoutPassword(url), position})
        }
    }

    if ('id' in params && data.some(item => isObject(item) && item.id === params.id)) {
        return formatText(R.problemPort, {id: params.id})
    }

    return null
}
