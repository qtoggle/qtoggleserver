import type {SlaveDevice} from '@/api/types'
import {combineAttrdefs} from '@/attrdefs/build'
import {deviceAttrdefs, preprocessDeviceAttrs} from '@/attrdefs/device'
import type {AttrChoice, Attrdefs} from '@/attrdefs/types'
import {strings} from '@/strings'
import {formatText, formatTimeAgo} from '@/utils/format'

import {deviceUrl} from './add-device'

const t = strings.devices
const f = t.form

/** The fields that live on the master; the rest are attributes of the slave device itself. */
export const MASTER_FIELDS = ['url', 'enabled', 'poll_interval', 'listen_enabled', 'last_seen']
/** The master fields that can be changed. */
export const PATCHABLE_MASTER_FIELDS = ['enabled', 'poll_interval', 'listen_enabled']

/** Seconds to wait for a device to go offline when it reconnects, and then to come back, as in the old UI. */
export const GO_OFFLINE_TIMEOUT = 20
export const COME_ONLINE_TIMEOUT = 60

const count = (text: string, n: number): string => formatText(text, {count: n})

export const POLL_CHOICES: AttrChoice[] = [
    {display_name: t.poll.disabled, value: 0},
    {display_name: t.poll.second, value: 1},
    {display_name: count(t.poll.seconds, 5), value: 5},
    {display_name: count(t.poll.seconds, 10), value: 10},
    {display_name: count(t.poll.seconds, 30), value: 30},
    {display_name: t.poll.minute, value: 60},
    {display_name: count(t.poll.minutes, 5), value: 300},
    {display_name: count(t.poll.minutes, 10), value: 600},
    {display_name: count(t.poll.minutes, 15), value: 900},
    {display_name: count(t.poll.minutes, 30), value: 1800},
    {display_name: t.poll.hour, value: 3600},
    {display_name: count(t.poll.hours, 4), value: 14400},
    {display_name: count(t.poll.hours, 8), value: 28800},
    {display_name: count(t.poll.hours, 12), value: 43200},
    {display_name: t.poll.day, value: 86400}
]

/** A polling interval set elsewhere may not be in the list; it still has to show. */
export function pollChoices(current: unknown): AttrChoice[] {
    if (typeof current !== 'number' || POLL_CHOICES.some(choice => choice.value === current)) {
        return POLL_CHOICES
    }

    const extra = {display_name: count(t.poll.seconds, current), value: current}

    return [...POLL_CHOICES, extra].sort((a, b) => Number(a.value) - Number(b.value))
}

function masterDefs(slave: SlaveDevice): Attrdefs {
    const defs: Attrdefs = {
        url: {display_name: f.url, type: 'string', modifiable: false, known: true, order: 10},
        enabled: {display_name: f.enabled, type: 'boolean', modifiable: true, known: true, order: 20},
        poll_interval: {
            display_name: f.pollInterval,
            type: 'number',
            choices: pollChoices(slave.poll_interval),
            modifiable: true,
            known: true,
            order: 30
        },
        listen_enabled: {display_name: f.listenEnabled, type: 'boolean', modifiable: true, known: true, order: 40},
        last_seen: {
            display_name: f.lastSeen,
            type: 'string',
            modifiable: false,
            known: true,
            order: 50,
            valueToUI: value => formatTimeAgo(value as number | null)
        }
    }

    return Object.fromEntries(Object.entries(defs).map(([name, def]) => [name, {...def, section: 'connection'}]))
}

/** The definitions the form shows: the master fields and, for an enabled device, its own attributes. */
export function deviceFormAttrdefs(slave: SlaveDevice): Attrdefs {
    const master = masterDefs(slave)

    return slave.enabled ? combineAttrdefs(master, deviceAttrdefs(slave.attrs ?? {})) : master
}

/** The values the form shows: the master fields and, for an enabled device, its attributes. */
export function deviceFormAttrs(slave: SlaveDevice, lastSeen: unknown): Record<string, unknown> {
    return {
        ...(slave.enabled ? preprocessDeviceAttrs(slave.attrs ?? {}) : {}),
        url: deviceUrl(slave),
        enabled: slave.enabled,
        poll_interval: slave.poll_interval,
        listen_enabled: slave.listen_enabled,
        last_seen: lastSeen
    }
}

export interface SplitChanges {
    /** All three patchable master fields: the server rejects listening with polling only when both are in the body. */
    master: Record<string, unknown> | null
    attrs: Record<string, unknown>
}

/** Split the form's changes into what goes to the master and what goes to the device. */
export function splitChanges(changes: Record<string, unknown>, slave: SlaveDevice): SplitChanges {
    const attrs: Record<string, unknown> = {}
    let masterChanged = false
    for (const [name, value] of Object.entries(changes)) {
        if (PATCHABLE_MASTER_FIELDS.includes(name)) {
            masterChanged = true
        }
        else if (!MASTER_FIELDS.includes(name)) {
            attrs[name] = value
        }
    }

    if (!masterChanged) {
        return {master: null, attrs}
    }

    const master = {
        enabled: changes.enabled ?? slave.enabled,
        poll_interval: changes.poll_interval ?? slave.poll_interval,
        listen_enabled: changes.listen_enabled ?? slave.listen_enabled
    }

    return {master, attrs}
}

/** The question to ask before applying attribute changes, or null. One question only, the first that applies. */
export function confirmQuestion(newAttrs: Record<string, unknown>, defs: Attrdefs): string | null {
    if ('config_name' in newAttrs) {
        return f.confirmConfig
    }
    if ('name' in newAttrs) {
        return f.confirmRename
    }
    if (willReconnect(newAttrs, defs)) {
        return f.confirmReconnect
    }

    return null
}

/** Whether changing these attributes makes the device reconnect. */
export function willReconnect(newAttrs: Record<string, unknown>, defs: Attrdefs): boolean {
    const covering = Object.values(defs).filter(def => def.covers)

    return Object.keys(newAttrs).some(name => (
        defs[name]?.reconnect || covering.some(def => def.reconnect && def.covers!.includes(name))
    ))
}

/** A device that is enabled but never polled or listened to will not come online by itself. */
export function isJustEnabled(master: SplitChanges['master'], slave: SlaveDevice): boolean {
    const neverChecked = slave.poll_interval === 0 && !slave.listen_enabled

    return !!master && !!master.enabled && !slave.enabled && !neverChecked
}
