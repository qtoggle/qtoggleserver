import type {Port} from '@/api/types'
import {strings} from '@/strings'
import {formatText, formatTimeAgo} from '@/utils/format'

import {combineAttrdefs, orderedAttrdefs} from './build'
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
        display_name: p.enabled.name,
        type: 'boolean',
        modifiable: true,
        standard: true,
        order: 110
    },
    online: {
        display_name: p.online.name,
        type: 'boolean',
        modifiable: false,
        standard: true,
        optional: true,
        order: 120
    },
    last_read: {
        display_name: p.lastRead.name,
        description: p.lastRead.description,
        type: 'string',
        modifiable: false,
        standard: true,
        optional: true,
        valueToUI: value => formatTimeAgo(value as number | null),
        order: 125
    },
    expires: {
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
        display_name: p.type.name,
        description: p.type.description,
        type: 'string',
        choices: [
            {display_name: p.type.boolean, value: 'boolean'},
            {display_name: p.type.number, value: 'number'}
        ],
        modifiable: false,
        separator: true,
        standard: true,
        order: 150
    },
    display_name: {
        display_name: p.displayName.name,
        description: p.displayName.description,
        type: 'string',
        max: 64,
        modifiable: true,
        standard: true,
        order: 160
    },
    unit: {
        display_name: p.unit.name,
        description: p.unit.description,
        type: 'string',
        max: 64,
        modifiable: true,
        standard: true,
        optional: true,
        order: 170
    },
    writable: {
        display_name: p.writable.name,
        description: p.writable.description,
        type: 'boolean',
        modifiable: false,
        standard: true,
        order: 180
    },
    // Legacy attribute from API versions before 1.3.
    persisted: {
        display_name: p.persisted.name,
        description: p.persisted.description,
        type: 'boolean',
        modifiable: true,
        standard: true,
        optional: true,
        order: 181
    },
    internal: {
        display_name: p.internal.name,
        description: p.internal.description,
        type: 'boolean',
        modifiable: true,
        standard: true,
        optional: true,
        order: 182
    },
    min: {
        display_name: p.min.name,
        description: p.min.description,
        type: 'number',
        modifiable: false,
        separator: true,
        standard: true,
        optional: true,
        order: 190
    },
    max: {
        display_name: p.max.name,
        description: p.max.description,
        type: 'number',
        modifiable: false,
        standard: true,
        optional: true,
        order: 200
    },
    integer: {
        display_name: p.integer.name,
        description: p.integer.description,
        type: 'boolean',
        modifiable: false,
        standard: true,
        optional: true,
        order: 210
    },
    step: {
        display_name: p.step.name,
        description: p.step.description,
        type: 'number',
        modifiable: false,
        standard: true,
        optional: true,
        order: 220
    },
    virtual: {
        display_name: p.virtual.name,
        description: p.virtual.description,
        type: 'boolean',
        modifiable: false,
        standard: true,
        optional: true,
        order: 240
    },
    expression: {
        display_name: p.expression.name,
        description: p.expression.description,
        type: 'string',
        modifiable: true,
        separator: true,
        standard: true,
        optional: true,
        order: 250,
        widget: 'textarea'
    },
    // The display name and order of the `device_*` definitions are set per port, see `buildPortAttrdefs()`.
    device_expression: {
        description: p.deviceExpression.description,
        type: 'string',
        modifiable: true,
        standard: true,
        optional: true,
        widget: 'textarea'
    },
    transform_write: {
        display_name: p.transformWrite.name,
        description: p.transformWrite.description,
        type: 'string',
        modifiable: true,
        standard: true,
        optional: true,
        order: 260
    },
    transform_read: {
        display_name: p.transformRead.name,
        description: p.transformRead.description,
        type: 'string',
        modifiable: true,
        standard: true,
        optional: true,
        order: 270
    },
    write_retry_count: {
        display_name: p.writeRetryCount.name,
        description: p.writeRetryCount.description,
        type: 'number',
        widget: 'slider',
        ticks: WRITE_RETRY_COUNT_TICKS,
        modifiable: true,
        separator: true,
        standard: true,
        optional: true,
        order: 275
    },
    write_retry_interval: {
        display_name: p.writeRetryInterval.name,
        description: p.writeRetryInterval.description,
        type: 'number',
        choices: WRITE_RETRY_INTERVAL_CHOICES,
        modifiable: true,
        standard: true,
        optional: true,
        order: 276
    },
    enforce_value: {
        display_name: p.enforceValue.name,
        description: p.enforceValue.description,
        type: 'boolean',
        modifiable: true,
        standard: true,
        optional: true,
        order: 277
    },
    history_interval: {
        display_name: p.historyInterval.name,
        description: p.historyInterval.description,
        type: 'number',
        choices: HISTORY_INTERVAL_CHOICES,
        modifiable: true,
        standard: true,
        optional: true,
        separator: true,
        order: 280
    },
    device_history_interval: {
        description: p.deviceHistoryInterval.description,
        type: 'number',
        choices: HISTORY_INTERVAL_CHOICES,
        modifiable: true,
        standard: true,
        optional: true,
        separator: true
    },
    history_retention: {
        display_name: p.historyRetention.name,
        description: p.historyRetention.description,
        type: 'number',
        choices: HISTORY_RETENTION_CHOICES,
        modifiable: true,
        standard: true,
        optional: true,
        order: 290
    },
    device_history_retention: {
        description: p.deviceHistoryRetention.description,
        type: 'number',
        choices: HISTORY_RETENTION_CHOICES,
        modifiable: true,
        standard: true,
        optional: true
    }
}

/** The standard port attribute definitions. All of them are known. */
export const STD_PORT_ATTRDEFS: Attrdefs = Object.fromEntries(
    Object.entries(STD_DEFS).map(([name, def]) => [name, {...def, known: true}])
)

/** Attributes that a master repeats for the slave's own copy: `expression`, `device_expression`, and so on. */
export const DOUBLED_ATTRS_DETAILS = [
    {name: 'expression', group: 'expressions', displayName1: p.deviceExpression.name1,
        displayNameN: p.deviceExpression.nameN},
    {name: 'history_interval', group: 'history', displayName1: p.deviceHistoryInterval.name1,
        displayNameN: p.deviceHistoryInterval.nameN},
    {name: 'history_retention', group: 'history', displayName1: p.deviceHistoryRetention.name1,
        displayNameN: p.deviceHistoryRetention.nameN}
]

/** A disabled port shows only these. */
const DISABLED_PORT_VISIBLE_ATTRS = ['id', 'enabled']
/** Doubling goes at most this deep: `device_expression`, `device_device_expression`, and so on. */
const MAX_DOUBLING = 8

/** The `definitions` the port itself sends. */
function ownDefinitions(port: Port): Attrdefs {
    const defs = port.definitions
    return defs && typeof defs === 'object' ? defs as Attrdefs : {}
}

/** Add the definitions of the `device_*` attributes this port has, right after the attribute they repeat. */
function addDoubledDefs(defs: Attrdefs, port: Port): Map<string, boolean> {
    // Whether a group already has a separator above it; the first attribute of a group decides.
    const separated = new Map<string, boolean>()
    for (const details of DOUBLED_ATTRS_DETAILS) {
        if (!separated.has(details.group)) {
            separated.set(details.group, details.name in port)
        }

        for (let i = 1; i <= MAX_DOUBLING; i++) {
            const attrName = `${'device_'.repeat(i)}${details.name}`
            const base = defs[`device_${details.name}`]
            if (!(attrName in port) || !base) {
                continue
            }

            const def: Attrdef = {...base, separator: false}
            def.display_name = i === 1 ? details.displayName1 : formatText(details.displayNameN, {nth: i})
            def.order = (STD_PORT_ATTRDEFS[details.name]?.order ?? 0) + i
            if (!separated.get(details.group)) {
                def.separator = true
                separated.set(details.group, true)
            }
            defs[attrName] = def
        }
    }

    return separated
}

/** The attribute definitions to show for a port: standard and own combined, filtered and in display order. */
export function buildPortAttrdefs(port: Port): OrderedAttrdef[] {
    let defs = combineAttrdefs(STD_PORT_ATTRDEFS, ownDefinitions(port))
    // The old UI never showed the tag.
    delete defs.tag
    const separated = addDoubledDefs(defs, port)

    const visible = (name: string, def: Attrdef): boolean => {
        if (!port.enabled) {
            return DISABLED_PORT_VISIBLE_ATTRS.includes(name)
        }
        const showAnyway = typeof def.showAnyway === 'function' ? def.showAnyway(port, defs) : def.showAnyway

        return !!def.common || !!showAnyway || name in port
    }
    defs = Object.fromEntries(Object.entries(defs).filter(([name, def]) => visible(name, def)))

    // Without an expression, the transforms start the expressions group.
    if (!separated.get('expressions')) {
        const first = defs.transform_write ? 'transform_write' : defs.transform_read ? 'transform_read' : null
        if (first) {
            defs[first] = {...defs[first], separator: true}
        }
    }

    return orderedAttrdefs(defs)
}

/** The provisioning names that refer to the slave's own attributes get the `device_` prefix, as they are doubled. */
export function provisioningNames(port: Port): string[] {
    const names = Array.isArray(port.provisioning) ? port.provisioning as string[] : []

    return names.map((name) => {
        const doubled = DOUBLED_ATTRS_DETAILS.some(details => (
            name === details.name || new RegExp(`^(device_)+${details.name}$`).test(name)
        ))

        return doubled ? `device_${name}` : name
    })
}

/** The port value as a definition, for the Value field. */
export function valueAttrdef(port: Port): Attrdef {
    const def: Attrdef = {
        display_name: t.value,
        type: port.type,
        modifiable: !!port.writable,
        required: false,
        unit: port.unit,
        min: port.min,
        max: port.max,
        step: port.step,
        integer: port.integer,
        choices: port.choices,
        known: true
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
