import type {NetworkValue} from '@/devices/network'
import {
    CURRENT_NETWORK_ATTRS, NETWORK_ATTRS, currentNetwork, networkErrors, networkFromAttrs, networkToAttrs
} from '@/devices/network'
import type {WifiValue} from '@/devices/wifi'
import {CURRENT_WIFI_ATTRS, WIFI_ATTRS, currentWifi, wifiErrors, wifiFromAttrs, wifiToAttrs} from '@/devices/wifi'
import {strings} from '@/strings'
import {formatSpan} from '@/utils/format'
import {netmaskFromLen, netmaskToLen} from '@/utils/network'

import {combineAttrdefs} from './build'
import {configChoices, provisioningConfigs} from './provisioning'
import {TIMEZONES} from './timezones'
import type {Attrdef, Attrdefs} from './types'

const d = strings.attrdefs.device

const IP_ADDRESS_PATTERN = /^([0-9]{1,3}\.){3}[0-9]{1,3}$/
const BSSID_PATTERN = /^[a-fA-F0-9]{2}(:[a-fA-F0-9]{2}){5}$/
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/

/** Attributes that change often and don't normally come with events; a change to them is not news. */
export const NO_EVENT_DEVICE_ATTRS = ['uptime', 'date']

/** What a set password shows as; the real one is never sent. */
export const PASSWORD_MASK = '*****'

const pad = (n: number): string => String(n).padStart(2, '0')

function formatDate(seconds: number): string {
    const date = new Date(seconds * 1000)
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
        `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function passwordDef(
    name: string, description: string, order: number, extra: Attrdef = {}
): Attrdef {
    return {
        display_name: name,
        description,
        type: 'string',
        max: 32,
        modifiable: true,
        standard: true,
        section: 'security',
        showAnyway: true,
        order,
        widget: 'password',
        maxLength: 32,
        placeholder: d.unset,
        checkWarning: value => value ? null : d.passwordDescription,
        ...extra
    }
}

const STD_DEFS: Attrdefs = {
    name: {
        section: 'general',
        display_name: d.name.name,
        description: d.name.description,
        type: 'string',
        max: 32,
        required: true,
        modifiable: true,
        standard: true,
        order: 100,
        maxLength: 32,
        pattern: /^[_a-zA-Z][_a-zA-Z0-9-]*$/
    },
    display_name: {
        section: 'general',
        display_name: d.displayName.name,
        description: d.displayName.description,
        type: 'string',
        max: 64,
        modifiable: true,
        standard: true,
        order: 110
    },
    version: {
        display_name: d.version.name,
        type: 'string',
        modifiable: false,
        standard: true,
        section: 'general',
        order: 120
    },
    firmware_auto_update: {
        section: 'general',
        display_name: d.firmwareAutoUpdate.name,
        description: d.firmwareAutoUpdate.description,
        type: 'boolean',
        modifiable: true,
        optional: true,
        standard: true,
        order: 121
    },
    api_version: {
        section: 'general',
        display_name: d.apiVersion.name,
        description: d.apiVersion.description,
        type: 'string',
        modifiable: false,
        standard: true,
        order: 130
    },
    vendor: {
        display_name: d.vendor.name,
        type: 'string',
        modifiable: false,
        standard: true,
        section: 'general',
        order: 140
    },
    admin_password: passwordDef(d.adminPassword.name, d.adminPassword.description, 150),
    normal_password: passwordDef(d.normalPassword.name, d.normalPassword.description, 151, {optional: true}),
    viewonly_password: passwordDef(d.viewonlyPassword.name, d.viewonlyPassword.description, 152, {optional: true}),
    date: {
        section: 'time',
        display_name: d.date.name,
        description: d.date.description,
        type: 'string',
        modifiable: true,
        optional: true,
        standard: true,
        order: 160,
        pattern: DATE_PATTERN,
        valueToUI: value => typeof value === 'number' ? formatDate(value) : null,
        valueFromUI: value => Math.round(Date.parse(String(value)) / 1000)
    },
    timezone: {
        section: 'time',
        display_name: d.timezone.name,
        type: 'string',
        choices: TIMEZONES.map(zone => ({display_name: zone, value: zone})),
        modifiable: true,
        optional: true,
        standard: true,
        order: 161
    },
    uptime: {
        section: 'time',
        display_name: d.uptime.name,
        description: d.uptime.description,
        type: 'number',
        integer: true,
        modifiable: false,
        optional: true,
        standard: true,
        order: 162,
        valueToUI: value => typeof value === 'number' ? formatSpan(value) : null
    },
    wifi_ssid: {
        section: 'wifi',
        display_name: d.wifiSsid.name,
        description: d.wifiSsid.description,
        type: 'string',
        modifiable: true,
        reconnect: true,
        max: 32,
        optional: true,
        standard: true,
        order: 170
    },
    wifi_key: {
        section: 'wifi',
        display_name: d.wifiKey.name,
        description: d.wifiKey.description,
        type: 'string',
        modifiable: true,
        reconnect: true,
        max: 64,
        optional: true,
        standard: true,
        order: 171,
        widget: 'password',
        maxLength: 64
    },
    wifi_bssid: {
        section: 'wifi',
        display_name: d.wifiBssid.name,
        description: d.wifiBssid.description,
        type: 'string',
        modifiable: true,
        reconnect: true,
        optional: true,
        standard: true,
        order: 172,
        placeholder: 'AA:BB:CC:DD:EE:FF',
        pattern: BSSID_PATTERN
    },
    wifi_bssid_current: {
        section: 'wifi',
        display_name: d.wifiBssidCurrent.name,
        description: d.wifiBssidCurrent.description,
        type: 'string',
        modifiable: false,
        optional: true,
        standard: true,
        order: 173
    },
    wifi_signal_strength: {
        section: 'wifi',
        display_name: d.wifiSignal.name,
        description: d.wifiSignal.description,
        type: 'number',
        modifiable: false,
        optional: true,
        standard: true,
        order: 174,
        meter: 'wifi'
    },
    ip_address: {
        section: 'network',
        display_name: d.ipAddress.name,
        description: d.ipAddress.description,
        type: 'string',
        modifiable: true,
        reconnect: true,
        optional: true,
        standard: true,
        order: 180,
        placeholder: '192.168.1.2',
        pattern: IP_ADDRESS_PATTERN
    },
    ip_netmask: {
        section: 'network',
        display_name: d.ipNetmask.name,
        description: d.ipNetmask.description,
        type: 'number',
        modifiable: true,
        integer: true,
        reconnect: true,
        optional: true,
        standard: true,
        order: 181,
        widget: 'text',
        placeholder: '255.255.255.0',
        pattern: IP_ADDRESS_PATTERN,
        valueToUI: value => typeof value === 'number' && value ? netmaskFromLen(value) : '',
        valueFromUI: value => value ? netmaskToLen(String(value)) : 0
    },
    ip_gateway: {
        section: 'network',
        display_name: d.ipGateway.name,
        description: d.ipGateway.description,
        type: 'string',
        modifiable: true,
        reconnect: true,
        optional: true,
        standard: true,
        order: 182,
        placeholder: '192.168.1.1',
        pattern: IP_ADDRESS_PATTERN
    },
    ip_dns: {
        section: 'network',
        display_name: d.ipDns.name,
        description: d.ipDns.description,
        type: 'string',
        modifiable: true,
        reconnect: true,
        optional: true,
        standard: true,
        order: 183,
        placeholder: '192.168.1.1',
        pattern: IP_ADDRESS_PATTERN
    },
    ip_address_current: {
        section: 'network',
        display_name: d.ipAddressCurrent.name,
        type: 'string',
        modifiable: false,
        optional: true,
        standard: true,
        order: 184
    },
    ip_netmask_current: {
        section: 'network',
        display_name: d.ipNetmaskCurrent.name,
        type: 'number',
        modifiable: false,
        optional: true,
        standard: true,
        order: 185,
        widget: 'text',
        valueToUI: value => typeof value === 'number' && value ? netmaskFromLen(value) : ''
    },
    ip_gateway_current: {
        section: 'network',
        display_name: d.ipGatewayCurrent.name,
        type: 'string',
        modifiable: false,
        optional: true,
        standard: true,
        order: 186
    },
    ip_dns_current: {
        section: 'network',
        display_name: d.ipDnsCurrent.name,
        type: 'string',
        modifiable: false,
        optional: true,
        standard: true,
        order: 187
    },
    cpu_usage: {
        section: 'system',
        display_name: d.cpuUsage.name,
        unit: '%',
        type: 'number',
        modifiable: false,
        optional: true,
        standard: true,
        order: 190,
        meter: 'usage'
    },
    mem_usage: {
        section: 'system',
        display_name: d.memUsage.name,
        unit: '%',
        type: 'number',
        modifiable: false,
        optional: true,
        standard: true,
        order: 191,
        meter: 'usage'
    },
    storage_usage: {
        section: 'system',
        display_name: d.storageUsage.name,
        unit: '%',
        type: 'number',
        modifiable: false,
        optional: true,
        standard: true,
        order: 192,
        meter: 'usage'
    },
    temperature: {
        section: 'system',
        display_name: d.temperature.name,
        unit: '°C',
        type: 'number',
        modifiable: false,
        optional: true,
        standard: true,
        order: 193,
        meter: 'temperature'
    },
    battery_level: {
        section: 'system',
        display_name: d.batteryLevel.name,
        unit: '%',
        type: 'number',
        modifiable: false,
        optional: true,
        standard: true,
        order: 194,
        meter: 'battery'
    },
    low_battery: {
        section: 'system',
        display_name: d.lowBattery.name,
        type: 'boolean',
        modifiable: false,
        optional: true,
        standard: true,
        order: 195
    },
    flags: {
        section: 'advanced',
        display_name: d.flags.name,
        description: d.flags.description,
        type: 'flags',
        standard: true,
        order: 200
    },
    config_name: {
        section: 'advanced',
        display_name: d.configName.name,
        description: d.configName.description,
        type: 'string',
        modifiable: true,
        optional: true,
        standard: true,
        allowCustom: true,
        order: 210
    },
    virtual_ports: {
        section: 'advanced',
        display_name: d.virtualPorts.name,
        description: d.virtualPorts.description,
        type: 'number',
        integer: true,
        modifiable: false,
        optional: true,
        standard: true,
        order: 220
    }
}

/** Standard definitions, all known, so own ones that the device adds come after them. */
export const STD_DEVICE_ATTRDEFS: Attrdefs = Object.fromEntries(
    Object.entries(STD_DEFS).map(([name, def]) => [name, {...def, known: true}])
)

/** Passwords that are set show as a mask, so the real ones are never kept in the page. */
export function preprocessDeviceAttrs(attrs: Record<string, unknown>): Record<string, unknown> {
    const result: Record<string, unknown> = {}
    for (const [name, value] of Object.entries(attrs)) {
        result[name] = name.endsWith('_password') && value ? PASSWORD_MASK : value
    }
    if (NETWORK_ATTRS.every(name => name in attrs)) {
        result.ip_config = networkFromAttrs(attrs)
    }
    if (WIFI_ATTRS.every(name => name in attrs)) {
        result.wifi_config = wifiFromAttrs(attrs)
    }

    return result
}

/**
 * Replace the fields of `edits` and `shows` with one field that edits `edits` together and shows `shows` beside them.
 * Only when every attribute of `edits` can be changed.
 */
function withCompound(
    defs: Attrdefs, attrs: Record<string, unknown>, name: string, edits: string[], shows: string[], def: Attrdef
): Attrdefs {
    if (!edits.every(other => defs[other]?.modifiable && other in attrs)) {
        return defs
    }

    const covered = [...edits, ...shows]
    const result = Object.fromEntries(Object.entries(defs).filter(([other]) => !covered.includes(other)))
    result[name] = {modifiable: true, reconnect: true, known: true, standard: true, covers: edits, ...def}

    return result
}

/** The network and Wi-Fi settings, with the ones in use, become one field each, with switches. */
function withCompounds(defs: Attrdefs, attrs: Record<string, unknown>): Attrdefs {
    const network = withCompound(defs, attrs, 'ip_config', NETWORK_ATTRS, CURRENT_NETWORK_ATTRS, {
        section: 'network',
        display_name: strings.attrdefs.network.ipMode.name,
        order: 180,
        widget: 'network',
        context: {...currentNetwork(attrs)},
        validate: value => Object.values(networkErrors(value as NetworkValue))[0] ?? null,
        valueFromUI: value => networkToAttrs(value as NetworkValue)
    })

    return withCompound(network, attrs, 'wifi_config', WIFI_ATTRS, CURRENT_WIFI_ATTRS, {
        section: 'wifi',
        display_name: strings.attrdefs.wifi.mode.name,
        order: 170,
        widget: 'wifi',
        context: {...currentWifi(attrs)},
        validate: value => Object.values(wifiErrors(value as WifiValue))[0] ?? null,
        valueFromUI: value => wifiToAttrs(value as WifiValue)
    })
}

/** The definitions that apply to a device: standard and own combined, without those it does not have. */
export function deviceAttrdefs(attrs: Record<string, unknown>): Attrdefs {
    const own = attrs.definitions && typeof attrs.definitions === 'object' ? attrs.definitions as Attrdefs : {}
    const defs = combineAttrdefs(STD_DEVICE_ATTRDEFS, own)

    // Without choices, the configuration name is a plain text field.
    const configs = configChoices(attrs.vendor, provisioningConfigs.value)
    if (defs.config_name && configs.length) {
        defs.config_name = {...defs.config_name, choices: configs}
    }

    const shown = Object.fromEntries(Object.entries(defs).filter(([name, def]) => {
        const showAnyway = typeof def.showAnyway === 'function' ? def.showAnyway(attrs, defs) : def.showAnyway

        return def.common || showAnyway || name in attrs
    }))

    return withCompounds(shown, attrs)
}
