import type {NetworkValue} from '@/devices/network'
import {
    CURRENT_NETWORK_ATTRS, NETWORK_ATTRS, currentNetwork, networkErrors, networkFromAttrs, networkToAttrs
} from '@/devices/network'
import type {WifiValue} from '@/devices/wifi'
import {
    BSSID_PATTERN, CURRENT_WIFI_ATTRS, WIFI_ATTRS, currentWifi, wifiErrors, wifiFromAttrs, wifiToAttrs
} from '@/devices/wifi'
import {strings} from '@/strings'
import {formatSpan} from '@/utils/format'
import {netmaskFromLen, netmaskToLen} from '@/utils/network'

import {combineAttrdefs, ownAttrdefs} from './build'
import {configChoices, provisioningConfigs} from './provisioning'
import {TIMEZONES} from './timezones'
import type {Attrdef, Attrdefs} from './types'

const d = strings.attrdefs.device

const IP_ADDRESS_PATTERN = /^([0-9]{1,3}\.){3}[0-9]{1,3}$/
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
        group: 'Security',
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
        group: 'General',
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
        group: 'General',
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
        group: 'General',
        order: 120
    },
    firmware_auto_update: {
        group: 'General',
        display_name: d.firmwareAutoUpdate.name,
        description: d.firmwareAutoUpdate.description,
        type: 'boolean',
        modifiable: true,
        optional: true,
        standard: true,
        order: 130
    },
    api_version: {
        group: 'General',
        display_name: d.apiVersion.name,
        description: d.apiVersion.description,
        type: 'string',
        modifiable: false,
        standard: true,
        order: 140
    },
    vendor: {
        display_name: d.vendor.name,
        type: 'string',
        modifiable: false,
        standard: true,
        group: 'General',
        order: 150
    },
    admin_password: passwordDef(d.adminPassword.name, d.adminPassword.description, 200),
    normal_password: passwordDef(d.normalPassword.name, d.normalPassword.description, 210, {optional: true}),
    viewonly_password: passwordDef(d.viewonlyPassword.name, d.viewonlyPassword.description, 220, {optional: true}),
    date: {
        group: 'Time',
        display_name: d.date.name,
        description: d.date.description,
        type: 'string',
        modifiable: true,
        optional: true,
        standard: true,
        order: 300,
        pattern: DATE_PATTERN,
        valueToUI: value => typeof value === 'number' ? formatDate(value) : null,
        valueFromUI: value => Math.round(Date.parse(String(value)) / 1000)
    },
    timezone: {
        group: 'Time',
        display_name: d.timezone.name,
        type: 'string',
        choices: TIMEZONES.map(zone => ({display_name: zone, value: zone})),
        modifiable: true,
        optional: true,
        standard: true,
        order: 310
    },
    uptime: {
        group: 'Time',
        display_name: d.uptime.name,
        description: d.uptime.description,
        type: 'number',
        integer: true,
        modifiable: false,
        optional: true,
        standard: true,
        order: 320,
        valueToUI: value => typeof value === 'number' ? formatSpan(value) : null
    },
    wifi_ssid: {
        group: 'Network',
        display_name: d.wifiSsid.name,
        description: d.wifiSsid.description,
        type: 'string',
        modifiable: true,
        reconnect: true,
        max: 32,
        optional: true,
        standard: true,
        order: 480
    },
    wifi_key: {
        group: 'Network',
        display_name: d.wifiKey.name,
        description: d.wifiKey.description,
        type: 'string',
        modifiable: true,
        reconnect: true,
        max: 64,
        optional: true,
        standard: true,
        order: 490,
        widget: 'password',
        maxLength: 64
    },
    wifi_bssid: {
        group: 'Network',
        display_name: d.wifiBssid.name,
        description: d.wifiBssid.description,
        type: 'string',
        modifiable: true,
        reconnect: true,
        optional: true,
        standard: true,
        order: 500,
        placeholder: 'AA:BB:CC:DD:EE:FF',
        pattern: BSSID_PATTERN
    },
    wifi_bssid_current: {
        group: 'Network',
        display_name: d.wifiBssidCurrent.name,
        description: d.wifiBssidCurrent.description,
        type: 'string',
        modifiable: false,
        optional: true,
        standard: true,
        order: 510
    },
    wifi_signal_strength: {
        group: 'Network',
        display_name: d.wifiSignal.name,
        description: d.wifiSignal.description,
        type: 'number',
        modifiable: false,
        optional: true,
        standard: true,
        order: 520,
        meter: 'wifi'
    },
    ip_address: {
        group: 'Network',
        display_name: d.ipAddress.name,
        description: d.ipAddress.description,
        type: 'string',
        modifiable: true,
        reconnect: true,
        optional: true,
        standard: true,
        order: 400,
        placeholder: '192.168.1.2',
        pattern: IP_ADDRESS_PATTERN
    },
    ip_netmask: {
        group: 'Network',
        display_name: d.ipNetmask.name,
        description: d.ipNetmask.description,
        type: 'number',
        modifiable: true,
        integer: true,
        reconnect: true,
        optional: true,
        standard: true,
        order: 410,
        widget: 'text',
        placeholder: '255.255.255.0',
        pattern: IP_ADDRESS_PATTERN,
        valueToUI: value => typeof value === 'number' && value ? netmaskFromLen(value) : '',
        valueFromUI: value => value ? netmaskToLen(String(value)) : 0
    },
    ip_gateway: {
        group: 'Network',
        display_name: d.ipGateway.name,
        description: d.ipGateway.description,
        type: 'string',
        modifiable: true,
        reconnect: true,
        optional: true,
        standard: true,
        order: 420,
        placeholder: '192.168.1.1',
        pattern: IP_ADDRESS_PATTERN
    },
    ip_dns: {
        group: 'Network',
        display_name: d.ipDns.name,
        description: d.ipDns.description,
        type: 'string',
        modifiable: true,
        reconnect: true,
        optional: true,
        standard: true,
        order: 430,
        placeholder: '192.168.1.1',
        pattern: IP_ADDRESS_PATTERN
    },
    ip_address_current: {
        group: 'Network',
        display_name: d.ipAddressCurrent.name,
        type: 'string',
        modifiable: false,
        optional: true,
        standard: true,
        order: 440
    },
    ip_netmask_current: {
        group: 'Network',
        display_name: d.ipNetmaskCurrent.name,
        type: 'number',
        modifiable: false,
        optional: true,
        standard: true,
        order: 450,
        widget: 'text',
        valueToUI: value => typeof value === 'number' && value ? netmaskFromLen(value) : ''
    },
    ip_gateway_current: {
        group: 'Network',
        display_name: d.ipGatewayCurrent.name,
        type: 'string',
        modifiable: false,
        optional: true,
        standard: true,
        order: 460
    },
    ip_dns_current: {
        group: 'Network',
        display_name: d.ipDnsCurrent.name,
        type: 'string',
        modifiable: false,
        optional: true,
        standard: true,
        order: 470
    },
    cpu_usage: {
        group: 'System',
        display_name: d.cpuUsage.name,
        unit: '%',
        type: 'number',
        modifiable: false,
        optional: true,
        standard: true,
        order: 600,
        meter: 'usage'
    },
    mem_usage: {
        group: 'System',
        display_name: d.memUsage.name,
        unit: '%',
        type: 'number',
        modifiable: false,
        optional: true,
        standard: true,
        order: 610,
        meter: 'usage'
    },
    storage_usage: {
        group: 'System',
        display_name: d.storageUsage.name,
        unit: '%',
        type: 'number',
        modifiable: false,
        optional: true,
        standard: true,
        order: 620,
        meter: 'usage'
    },
    temperature: {
        group: 'System',
        display_name: d.temperature.name,
        unit: '°C',
        type: 'number',
        modifiable: false,
        optional: true,
        standard: true,
        order: 630,
        meter: 'temperature'
    },
    battery_level: {
        group: 'System',
        display_name: d.batteryLevel.name,
        unit: '%',
        type: 'number',
        modifiable: false,
        optional: true,
        standard: true,
        order: 640,
        meter: 'battery'
    },
    low_battery: {
        group: 'System',
        display_name: d.lowBattery.name,
        type: 'boolean',
        modifiable: false,
        optional: true,
        standard: true,
        order: 650
    },
    flags: {
        group: 'Advanced',
        display_name: d.flags.name,
        description: d.flags.description,
        type: 'flags',
        standard: true,
        order: 700
    },
    config_name: {
        group: 'Advanced',
        display_name: d.configName.name,
        description: d.configName.description,
        type: 'string',
        modifiable: true,
        optional: true,
        standard: true,
        allowCustom: true,
        order: 710
    },
    virtual_ports: {
        group: 'Advanced',
        display_name: d.virtualPorts.name,
        description: d.virtualPorts.description,
        type: 'number',
        integer: true,
        modifiable: false,
        optional: true,
        standard: true,
        order: 720
    }
}

/** The standard device attribute definitions. */
export const STD_DEVICE_ATTRDEFS: Attrdefs = STD_DEFS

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
    result[name] = {modifiable: true, reconnect: true, standard: true, covers: edits, ...def}

    return result
}

/** The network and Wi-Fi settings, with the ones in use, become one field each, with switches. */
function withCompounds(defs: Attrdefs, attrs: Record<string, unknown>): Attrdefs {
    const network = withCompound(defs, attrs, 'ip_config', NETWORK_ATTRS, CURRENT_NETWORK_ATTRS, {
        group: 'Network',
        display_name: strings.attrdefs.network.ipMode.name,
        order: 400,
        widget: 'network',
        context: {...currentNetwork(attrs)},
        validate: value => Object.values(networkErrors(value as NetworkValue))[0] ?? null,
        valueFromUI: value => networkToAttrs(value as NetworkValue)
    })

    return withCompound(network, attrs, 'wifi_config', WIFI_ATTRS, CURRENT_WIFI_ATTRS, {
        group: 'Network',
        display_name: strings.attrdefs.wifi.mode.name,
        order: 480,
        widget: 'wifi',
        context: {...currentWifi(attrs)},
        validate: value => Object.values(wifiErrors(value as WifiValue))[0] ?? null,
        valueFromUI: value => wifiToAttrs(value as WifiValue)
    })
}

/** The definitions that apply to a device: standard and own combined, without those it does not have. */
export function deviceAttrdefs(attrs: Record<string, unknown>): Attrdefs {
    const defs = combineAttrdefs(STD_DEVICE_ATTRDEFS, ownAttrdefs(attrs.definitions))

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
