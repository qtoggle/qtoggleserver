import type {AttrChoice} from '@/attrdefs/types'
import {strings} from '@/strings'
import {netmaskFromLen} from '@/utils/network'

const t = strings.attrdefs.network

/** The attributes that hold the static network settings; empty means automatic. */
export const NETWORK_ATTRS = ['ip_address', 'ip_netmask', 'ip_gateway', 'ip_dns']
/** The attributes that report the settings in use. */
export const CURRENT_NETWORK_ATTRS = NETWORK_ATTRS.map(name => `${name}_current`)

/** The network settings as the form edits them. The netmask is a length in bits. */
export interface NetworkValue {
    ipAuto: boolean
    address: string
    netmask: number | null
    gateway: string
    dnsAuto: boolean
    dns: string
}

/** The settings the device uses now, whether they come from DHCP or not. */
export interface NetworkCurrent {
    address: string
    netmask: number | null
    gateway: string
    dns: string
}

export type NetworkErrors = Partial<Record<'address' | 'netmask' | 'gateway' | 'dns', string>>

const IP_PATTERN = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/
const MIN_NETMASK = 8
const MAX_NETMASK = 30

const text = (value: unknown): string => typeof value === 'string' ? value : ''
const length = (value: unknown): number | null => typeof value === 'number' && value > 0 ? value : null

/** The settings from the device's attributes. A static address needs its netmask, as on qtoggleOS. */
export function networkFromAttrs(attrs: Record<string, unknown>): NetworkValue {
    const address = text(attrs.ip_address)
    const netmask = length(attrs.ip_netmask)
    const ipAuto = !address || !netmask
    const dns = text(attrs.ip_dns)

    return {
        ipAuto,
        address: ipAuto ? '' : address,
        netmask: ipAuto ? null : netmask,
        gateway: ipAuto ? '' : text(attrs.ip_gateway),
        dnsAuto: !dns,
        dns
    }
}

export function currentNetwork(attrs: Record<string, unknown>): NetworkCurrent {
    return {
        address: text(attrs.ip_address_current),
        netmask: length(attrs.ip_netmask_current),
        gateway: text(attrs.ip_gateway_current),
        dns: text(attrs.ip_dns_current)
    }
}

/** The attributes to send. A manual address always sends a DNS server: without DHCP, nothing else gives one. */
export function networkToAttrs(value: NetworkValue): Record<string, unknown> {
    if (value.ipAuto) {
        return {ip_address: '', ip_netmask: 0, ip_gateway: '', ip_dns: value.dnsAuto ? '' : value.dns}
    }

    return {ip_address: value.address, ip_netmask: value.netmask ?? 0, ip_gateway: value.gateway, ip_dns: value.dns}
}

/** Switch between automatic and manual addresses. Manual starts from the settings in use, so they are easy to keep. */
export function withIpAuto(value: NetworkValue, auto: boolean, current: NetworkCurrent): NetworkValue {
    if (auto) {
        return {...value, ipAuto: true, address: '', netmask: null, gateway: '', dns: value.dnsAuto ? '' : value.dns}
    }

    return {
        ...value,
        ipAuto: false,
        address: value.address || current.address,
        netmask: value.netmask ?? current.netmask,
        gateway: value.gateway || current.gateway,
        dns: value.dns || current.dns
    }
}

export function withDnsAuto(value: NetworkValue, auto: boolean, current: NetworkCurrent): NetworkValue {
    return auto ? {...value, dnsAuto: true, dns: ''} : {...value, dnsAuto: false, dns: value.dns || current.dns}
}

function ipNumber(ip: string): number {
    return ip.split('.').reduce((result, part) => result * 256 + Number(part), 0)
}

function checkIp(ip: string): string | undefined {
    if (!ip) {
        return strings.attrdefs.validation.required
    }

    return IP_PATTERN.test(ip) ? undefined : t.invalidIp
}

/** What is wrong with each manual setting; empty when all is well. */
export function networkErrors(value: NetworkValue): NetworkErrors {
    const errors: NetworkErrors = {}
    if (!value.ipAuto) {
        errors.address = checkIp(value.address)
        errors.netmask = value.netmask ? undefined : strings.attrdefs.validation.required
        // Without a gateway, the device only reaches its own network.
        errors.gateway = value.gateway ? checkIp(value.gateway) : undefined
        if (!errors.address && !errors.netmask && !errors.gateway && value.gateway && value.netmask) {
            const network = (ip: string): number => Math.floor(ipNumber(ip) / 2 ** (32 - value.netmask!))
            if (network(value.address) !== network(value.gateway)) {
                errors.gateway = t.gatewayOutside
            }
        }
    }
    if (!value.ipAuto || !value.dnsAuto) {
        errors.dns = checkIp(value.dns)
    }

    return Object.fromEntries(Object.entries(errors).filter(([, error]) => error)) as NetworkErrors
}

export function netmaskLabel(len: number): string {
    return `${netmaskFromLen(len)} (/${len})`
}

/** The usual netmasks, widest network first, plus `current` when it is not among them. */
export function netmaskChoices(current: number | null): AttrChoice[] {
    const lengths = Array.from({length: MAX_NETMASK - MIN_NETMASK + 1}, (_, i) => MIN_NETMASK + i)
    if (current && !lengths.includes(current)) {
        lengths.push(current)
        lengths.sort((a, b) => a - b)
    }

    return lengths.map(len => ({value: len, display_name: netmaskLabel(len)}))
}
