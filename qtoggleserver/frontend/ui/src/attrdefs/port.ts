import type {Port} from '@/api/types'
import {strings} from '@/strings'
import {formatText, formatTimeAgo} from '@/utils/format'

import {combineAttrdefs, orderedAttrdefs, ownAttrdefs} from './build'
import type {Attrdef, Attrdefs, AttrChoice, OrderedAttrdef, TickMark} from './types'

const t = strings.attrdefs
const p = t.port
const d = t.durations

const count = (text: string, n: number): string => formatText(text, {count: n})

export const HISTORY_INTERVAL_CHOICES: AttrChoice[] = [
    {display_name: d.disabled, value: 0},
    {display_name: d.onChange, value: -1},
    {display_name: d.second, value: 1},
    {display_name: count(d.seconds, 5), value: 5},
    {display_name: count(d.seconds, 10), value: 10},
    {display_name: count(d.seconds, 30), value: 30},
    {display_name: d.minute, value: 60},
    {display_name: count(d.minutes, 5), value: 300},
    {display_name: count(d.minutes, 10), value: 600},
    {display_name: count(d.minutes, 15), value: 900},
    {display_name: count(d.minutes, 30), value: 1800},
    {display_name: d.hour, value: 3600},
    {display_name: count(d.hours, 4), value: 14400},
    {display_name: count(d.hours, 8), value: 28800},
    {display_name: count(d.hours, 12), value: 43200},
    {display_name: d.day, value: 86400}
]

export const HISTORY_RETENTION_CHOICES: AttrChoice[] = [
    {display_name: d.forever, value: 0},
    {display_name: d.minute, value: 60},
    {display_name: d.hour, value: 3600},
    {display_name: d.day, value: 86400},
    {display_name: d.week, value: 86400 * 7},
    {display_name: d.month, value: 86400 * 31},
    {display_name: d.year, value: 86400 * 366}
]

export const WRITE_RETRY_COUNT_TICKS: TickMark[] = [
    {value: 0, label: t.ticksOff},
    ...[1, 2, 3, 5, 10, 20, 50, 100].map(n => ({value: n, label: String(n)}))
]

export const WRITE_RETRY_INTERVAL_CHOICES: AttrChoice[] = [
    {display_name: d.immediately, value: 0},
    {display_name: count(d.milliseconds, 100), value: 100},
    {display_name: count(d.milliseconds, 500), value: 500},
    {display_name: d.second, value: 1000},
    {display_name: count(d.seconds, 2), value: 2000},
    {display_name: count(d.seconds, 5), value: 5000},
    {display_name: count(d.seconds, 10), value: 10000},
    {display_name: count(d.seconds, 30), value: 30000},
    {display_name: d.minute, value: 60000},
    {display_name: count(d.minutes, 5), value: 300000},
    {display_name: count(d.minutes, 10), value: 600000},
    {display_name: count(d.minutes, 30), value: 1800000},
    {display_name: d.hour, value: 3600000}
]

const STD_DEFS: Attrdefs = {
    id: {
        group: 'General',
        display_name: p.id.name,
        description: p.id.description,
        type: 'string',
        max: 64,
        modifiable: false,
        standard: true,
        order: 100,
        maxLength: 64,
        pattern: /^[_a-zA-Z][._a-zA-Z0-9-]*$/
    },
    enabled: {
        group: 'General',
        display_name: p.enabled.name,
        type: 'boolean',
        modifiable: true,
        standard: true,
        order: 110
    },
    online: {
        group: 'General',
        display_name: p.online.name,
        type: 'boolean',
        modifiable: false,
        standard: true,
        optional: true,
        order: 120
    },
    last_read: {
        group: 'General',
        display_name: p.lastRead.name,
        description: p.lastRead.description,
        type: 'string',
        modifiable: false,
        standard: true,
        optional: true,
        valueToUI: value => formatTimeAgo(value as number | null),
        order: 130
    },
    expires: {
        group: 'General',
        display_name: p.expires.name,
        description: p.expires.description,
        unit: p.expires.unit,
        type: 'number',
        modifiable: true,
        standard: true,
        optional: true,
        min: 0,
        max: 2147483647,
        integer: true,
        order: 140
    },
    type: {
        group: 'Details',
        display_name: p.type.name,
        description: p.type.description,
        type: 'string',
        choices: [
            {display_name: p.type.boolean, value: 'boolean'},
            {display_name: p.type.number, value: 'number'}
        ],
        modifiable: false,
        standard: true,
        order: 200
    },
    display_name: {
        group: 'Details',
        display_name: p.displayName.name,
        description: p.displayName.description,
        type: 'string',
        max: 64,
        modifiable: true,
        standard: true,
        order: 210
    },
    unit: {
        group: 'Details',
        display_name: p.unit.name,
        description: p.unit.description,
        type: 'string',
        max: 64,
        modifiable: true,
        standard: true,
        optional: true,
        order: 220
    },
    writable: {
        group: 'Details',
        display_name: p.writable.name,
        description: p.writable.description,
        type: 'boolean',
        modifiable: false,
        standard: true,
        order: 240
    },
    // Legacy attribute from API versions before 1.3.
    persisted: {
        group: 'Details',
        display_name: p.persisted.name,
        description: p.persisted.description,
        type: 'boolean',
        modifiable: true,
        standard: true,
        optional: true,
        order: 270
    },
    internal: {
        group: 'Details',
        display_name: p.internal.name,
        description: p.internal.description,
        type: 'boolean',
        modifiable: true,
        standard: true,
        optional: true,
        order: 260
    },
    min: {
        group: 'Limits',
        display_name: p.min.name,
        description: p.min.description,
        type: 'number',
        modifiable: false,
        standard: true,
        optional: true,
        order: 300
    },
    max: {
        group: 'Limits',
        display_name: p.max.name,
        description: p.max.description,
        type: 'number',
        modifiable: false,
        standard: true,
        optional: true,
        order: 310
    },
    integer: {
        group: 'Limits',
        display_name: p.integer.name,
        description: p.integer.description,
        type: 'boolean',
        modifiable: false,
        standard: true,
        optional: true,
        order: 320
    },
    step: {
        group: 'Limits',
        display_name: p.step.name,
        description: p.step.description,
        type: 'number',
        modifiable: false,
        standard: true,
        optional: true,
        order: 330
    },
    virtual: {
        group: 'Details',
        display_name: p.virtual.name,
        description: p.virtual.description,
        type: 'boolean',
        modifiable: false,
        standard: true,
        optional: true,
        order: 250
    },
    expression: {
        group: 'Expressions',
        display_name: p.expression.name,
        description: p.expression.description,
        type: 'string',
        modifiable: true,
        standard: true,
        optional: true,
        order: 400,
        widget: 'textarea'
    },
    transform_write: {
        group: 'Expressions',
        display_name: p.transformWrite.name,
        description: p.transformWrite.description,
        type: 'string',
        modifiable: true,
        standard: true,
        optional: true,
        order: 410
    },
    transform_read: {
        group: 'Expressions',
        display_name: p.transformRead.name,
        description: p.transformRead.description,
        type: 'string',
        modifiable: true,
        standard: true,
        optional: true,
        order: 420
    },
    write_retry_count: {
        group: 'Writing',
        display_name: p.writeRetryCount.name,
        description: p.writeRetryCount.description,
        type: 'number',
        widget: 'slider',
        ticks: WRITE_RETRY_COUNT_TICKS,
        modifiable: true,
        standard: true,
        optional: true,
        order: 500
    },
    write_retry_interval: {
        group: 'Writing',
        display_name: p.writeRetryInterval.name,
        description: p.writeRetryInterval.description,
        type: 'number',
        choices: WRITE_RETRY_INTERVAL_CHOICES,
        modifiable: true,
        standard: true,
        optional: true,
        order: 510
    },
    enforce_value: {
        group: 'Writing',
        display_name: p.enforceValue.name,
        description: p.enforceValue.description,
        type: 'boolean',
        modifiable: true,
        standard: true,
        optional: true,
        order: 520
    },
    history_interval: {
        group: 'History',
        display_name: p.historyInterval.name,
        description: p.historyInterval.description,
        type: 'number',
        choices: HISTORY_INTERVAL_CHOICES,
        modifiable: true,
        standard: true,
        optional: true,
        order: 600
    },
    history_retention: {
        group: 'History',
        display_name: p.historyRetention.name,
        description: p.historyRetention.description,
        type: 'number',
        choices: HISTORY_RETENTION_CHOICES,
        modifiable: true,
        standard: true,
        optional: true,
        order: 610
    }
}

/** The standard port attribute definitions. */
export const STD_PORT_ATTRDEFS: Attrdefs = STD_DEFS

/** Attributes that a master repeats for the slave's own copy: `expression`, `device_expression`, and so on. */
export const DOUBLED_ATTRS = ['expression', 'history_interval', 'history_retention']
const DOUBLED_RE = new RegExp(`^(?:device_)+(${DOUBLED_ATTRS.join('|')})$`)

/** A disabled port shows only these. */
const DISABLED_PORT_VISIBLE_ATTRS = ['id', 'enabled']
/** The master defines the slave's own copies (`device_expression`, ...); they edit like the attribute they copy. */
function withDoubledFields(defs: Attrdefs): void {
    for (const [name, def] of Object.entries(defs)) {
        const base = STD_PORT_ATTRDEFS[DOUBLED_RE.exec(name)?.[1] ?? '']
        if (base) {
            defs[name] = {widget: base.widget, choices: base.choices, ...def}
        }
    }
}

/** The attribute definitions to show for a port: standard and own combined, filtered and in display order. */
export function buildPortAttrdefs(port: Port): OrderedAttrdef[] {
    let defs = combineAttrdefs(STD_PORT_ATTRDEFS, ownAttrdefs(port.definitions))
    // The old UI never showed the tag.
    delete defs.tag
    withDoubledFields(defs)

    const visible = (name: string, def: Attrdef): boolean => {
        if (!port.enabled) {
            return DISABLED_PORT_VISIBLE_ATTRS.includes(name)
        }
        const showAnyway = typeof def.showAnyway === 'function' ? def.showAnyway(port, defs) : def.showAnyway

        return !!def.common || !!showAnyway || name in port
    }
    defs = Object.fromEntries(Object.entries(defs).filter(([name, def]) => visible(name, def)))

    return orderedAttrdefs(defs)
}

/** The provisioning names that refer to the slave's own attributes get the `device_` prefix, as they are doubled. */
export function provisioningNames(port: Port): string[] {
    const names = Array.isArray(port.provisioning) ? port.provisioning as string[] : []

    return names.map((name) => {
        const doubled = DOUBLED_ATTRS.includes(name) || DOUBLED_RE.test(name)

        return doubled ? `device_${name}` : name
    })
}

/** The port value as a definition, for the Value field. */
export function valueAttrdef(port: Port): Attrdef {
    const def: Attrdef = {
        display_name: t.value,
        type: port.type,
        modifiable: !!port.writable,
        unit: port.unit,
        min: port.min,
        max: port.max,
        step: port.step,
        integer: port.integer,
        choices: port.choices,
        group: 'Value'
    }
    if (port.type === 'boolean') {
        def.widget = 'buttons'
    }
    // A transform can turn the typed value into an integer, so the port's own rule must not block it.
    if (def.integer && (port.transform_write || port.transform_read)) {
        def.integer = false
    }

    return def
}
