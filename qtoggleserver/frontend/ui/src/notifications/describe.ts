import type {
    DriverProfile, DriverProfileKind, EventHandler, Peripheral, Port, ServerEvent, SlaveDevice
} from '@/api/types'
import {profileLabel} from '@/driver-profiles/driver-profiles'
import {handlerLabel} from '@/event-handlers/event-handlers'
import {peripheralLabel} from '@/peripherals/peripherals'
import {isExpectedEvent} from '@/sync/expected'
import {strings} from '@/strings'
import {deepEqual} from '@/utils/deep-equal'
import {formatText} from '@/utils/format'

export interface EventMessage {
    text: string
    type: 'info' | 'warning'
    /** For messages such as "N ports ...": the ids of all, and what later batches must match to join the same toast. */
    group?: MessageGroup
}

export interface MessageGroup {
    key: string
    ids: string[]
    /** The text for many of them, with a `count` placeholder. */
    many: string
}

/** Changes to these alone are not worth telling the user about, as in the old UI. */
const IGNORED_PORT_ATTRS = new Set(['value'])
const IGNORED_DEVICE_ATTRS = new Set(['uptime', 'date', 'battery_level'])
const PERIPHERAL_STATE_FIELDS = new Set(['enabled', 'online'])
const HANDLER_STATE_FIELDS = new Set(['enabled'])
const IGNORED_SLAVE_FIELDS = new Set(['last_seen', 'attrs'])

const E = strings.events

/** The slave owning a port: its id starts with the slave's name and a dot, and names can't contain dots. */
function findPortSlave(portId: string, slaves: Record<string, SlaveDevice>): SlaveDevice | null {
    const dot = portId.indexOf('.')

    return dot < 0 ? null : slaves[portId.substring(0, dot)] ?? null
}

function changedBesides(oldObj: object, newObj: object, ignored: Set<string>): boolean {
    const oldRecord = oldObj as Record<string, unknown>
    const newRecord = newObj as Record<string, unknown>

    return Object.keys(oldRecord).some(key => !ignored.has(key) && !deepEqual(oldRecord[key], newRecord[key]))
}

/** Ports changed together in a batch, by owning device, so "N ports ..." can replace one message per port. */
class PortGroups {

    private groups = new Map<string, Map<SlaveDevice | null, Set<string>>>()

    add(kind: string, device: SlaveDevice | null, portId: string): void {
        let byDevice = this.groups.get(kind)
        if (!byDevice) {
            byDevice = new Map()
            this.groups.set(kind, byDevice)
        }
        let ids = byDevice.get(device)
        if (!ids) {
            ids = new Set()
            byDevice.set(device, ids)
        }
        ids.add(portId)
    }

    ids(kind: string, device: SlaveDevice | null): string[] {
        return [...this.groups.get(kind)?.get(device) ?? []]
    }

}

/**
 * Messages for a batch of events, compared with the state before they are applied. Unlike the old UI, which kept
 * only the last message of a batch, every distinct message is returned.
 */
export function describeEvents(
    events: ServerEvent[], ports: Record<string, Port>, slaves: Record<string, SlaveDevice>,
    peripherals: Record<string, Peripheral> = {}, eventHandlers: Record<string, EventHandler> = {},
    profiles?: Record<DriverProfileKind, Record<string, DriverProfile>>
): EventMessage[] {
    // Changes this session made itself are not news to the user.
    const relevant = events.filter(e => !(isExpectedEvent(e) &&
        (e.type === 'port-update' || e.type === 'slave-device-update')))

    const groups = new PortGroups()
    for (const event of relevant) {
        if (event.type === 'port-update') {
            const port = ports[event.params.id]
            if (port) {
                const device = findPortSlave(port.id, slaves)
                if (!port.online && event.params.online) {
                    groups.add('online', device, port.id)
                }
                else if (port.online && !event.params.online) {
                    groups.add('offline', device, port.id)
                }
            }
        }
        else if (event.type === 'port-add') {
            groups.add('added', findPortSlave(event.params.id, slaves), event.params.id)
        }
        else if (event.type === 'port-remove') {
            groups.add('removed', findPortSlave(event.params.id, slaves), event.params.id)
        }
    }

    const messages = new Map<string, EventMessage>()
    function add(text: string, type: EventMessage['type'], values: Record<string, unknown>,
        group?: MessageGroup): void {
        const formatted = formatText(text, values)
        messages.set(formatted, {text: formatted, type, ...group && {group}})
    }
    function addGrouped(kind: string, device: SlaveDevice | null, label: string, one: string, many: string,
        type: EventMessage['type']): void {
        const ids = groups.ids(kind, device)
        add(ids.length > 1 ? many : one, type, {port: label, count: ids.length},
            {key: `${kind}:${device?.name ?? ''}`, ids, many})
    }

    /** One change may update many peripherals or event handlers, such as that of a profile. */
    function addUpdated(kind: string, id: string, text: string, many: string): void {
        const key = `updated:${kind}`
        const ids = [...new Set([...messages.get(key)?.group?.ids ?? [], id])]
        messages.set(key, {
            text: ids.length > 1 ? formatText(many, {count: ids.length}) : text, type: 'info', group: {key, ids, many}
        })
    }

    for (const event of relevant) {
        switch (event.type) {
            case 'slave-device-update': {
                const device = slaves[event.params.name]
                if (!device || (!changedBesides(device, event.params, IGNORED_SLAVE_FIELDS) &&
                    !changedBesides(device.attrs, event.params.attrs, IGNORED_DEVICE_ATTRS))) {
                    break
                }

                const label = event.params.attrs.display_name || event.params.name
                if (!device.enabled && event.params.enabled) {
                    add(E.deviceEnabled, 'info', {device: label})
                }
                else if (device.enabled && !event.params.enabled) {
                    add(E.deviceDisabled, 'info', {device: label})
                }
                else if (!device.online && event.params.online) {
                    add(E.deviceOnline, 'info', {device: label})
                }
                else if (device.online && !event.params.online) {
                    add(E.deviceOffline, 'warning', {device: label})
                }
                break
            }
            case 'slave-device-add': {
                const device = event.params.attrs.display_name || event.params.name
                add(event.params.old_name ? E.deviceRenamed : E.deviceAdded, 'info', {device})
                break
            }
            case 'slave-device-remove': {
                const device = slaves[event.params.name]
                const renamed = relevant.some(e => (
                    e.type === 'slave-device-add' && e.params.old_name === event.params.name
                ))
                if (device && !renamed) {
                    add(E.deviceRemoved, 'info', {device: device.attrs.display_name || device.name})
                }
                break
            }
            case 'peripheral-add':
                add(E.peripheralAdded, 'info', {peripheral: peripheralLabel(event.params)})
                break
            case 'peripheral-remove': {
                const peripheral = peripherals[event.params.id]
                const label = peripheral ? peripheralLabel(peripheral) : event.params.id
                add(E.peripheralRemoved, 'info', {peripheral: label})
                break
            }
            case 'peripheral-update': {
                const peripheral = peripherals[event.params.id]
                const label = peripheralLabel(event.params)
                if (!peripheral || changedBesides(peripheral, event.params, PERIPHERAL_STATE_FIELDS)) {
                    const text = formatText(E.peripheralUpdated, {peripheral: label})
                    addUpdated('peripheral', event.params.id, text, E.peripheralsUpdated)
                }
                else if (!peripheral.enabled && event.params.enabled) {
                    add(E.peripheralEnabled, 'info', {peripheral: label})
                }
                else if (peripheral.enabled && !event.params.enabled) {
                    add(E.peripheralDisabled, 'info', {peripheral: label})
                }
                else if (!peripheral.online && event.params.online) {
                    add(E.peripheralOnline, 'info', {peripheral: label})
                }
                else if (peripheral.online && !event.params.online) {
                    add(E.peripheralOffline, 'warning', {peripheral: label})
                }
                break
            }
            case 'event-handler-add':
                add(E.eventHandlerAdded, 'info', {handler: handlerLabel(event.params)})
                break
            case 'event-handler-remove': {
                const handler = eventHandlers[event.params.id]
                add(E.eventHandlerRemoved, 'info', {handler: handler ? handlerLabel(handler) : event.params.id})
                break
            }
            case 'event-handler-update': {
                const old = eventHandlers[event.params.id]
                const handler = handlerLabel(event.params)
                if (!old || changedBesides(old, event.params, HANDLER_STATE_FIELDS)) {
                    const text = formatText(E.eventHandlerUpdated, {handler})
                    addUpdated('event-handler', event.params.id, text, E.eventHandlersUpdated)
                }
                else if (old.enabled !== event.params.enabled) {
                    add(event.params.enabled ? E.eventHandlerEnabled : E.eventHandlerDisabled, 'info', {handler})
                }
                break
            }
            case 'peripheral-profile-add':
            case 'event-handler-profile-add':
                add(E.profileAdded, 'info', {profile: profileLabel(event.params)})
                break
            case 'peripheral-profile-update':
            case 'event-handler-profile-update':
                add(E.profileUpdated, 'info', {profile: profileLabel(event.params)})
                break
            case 'peripheral-profile-remove':
            case 'event-handler-profile-remove': {
                const kind = event.type === 'peripheral-profile-remove' ? 'peripheral' : 'event-handler'
                const profile = profiles?.[kind][event.params.id]
                add(E.profileRemoved, 'info', {profile: profile ? profileLabel(profile) : event.params.id})
                break
            }
            case 'port-update': {
                const port = ports[event.params.id]
                if (!port || !changedBesides(port, event.params, IGNORED_PORT_ATTRS)) {
                    break
                }

                const device = findPortSlave(port.id, slaves)
                // Slaves that are neither listened to nor polled send many events through webhooks; stay quiet.
                if (device && !device.listen_enabled && !device.poll_interval) {
                    break
                }

                const label = event.params.display_name || event.params.id
                if (!port.enabled && event.params.enabled) {
                    add(E.portEnabled, 'info', {port: label})
                }
                else if (port.enabled && !event.params.enabled) {
                    add(E.portDisabled, 'info', {port: label})
                }
                else if (!port.online && event.params.online) {
                    addGrouped('online', device, label, E.portOnline, E.portsOnline, 'info')
                }
                else if (port.online && !event.params.online) {
                    addGrouped('offline', device, label, E.portOffline, E.portsOffline, 'warning')
                }
                break
            }
            case 'port-add': {
                const device = findPortSlave(event.params.id, slaves)
                const label = event.params.display_name || event.params.id
                addGrouped('added', device, label, E.portAdded, E.portsAdded, 'info')
                break
            }
            case 'port-remove': {
                const port = ports[event.params.id]
                if (port) {
                    addGrouped('removed', findPortSlave(port.id, slaves), port.display_name || port.id,
                        E.portRemoved, E.portsRemoved, 'info')
                }
                break
            }
        }
    }

    return [...messages.values()]
}
