// Shapes of what the qToggle API returns. Devices may send more attributes than listed, so all types stay open.

export type PortValue = boolean | number | null

export interface Port {
    id: string
    type: 'boolean' | 'number'
    display_name: string
    writable: boolean
    enabled: boolean
    value: PortValue
    online?: boolean
    unit?: string
    min?: number
    max?: number
    integer?: boolean
    step?: number
    choices?: {value: number, display_name: string}[]
    tag?: string
    virtual?: boolean
    internal?: boolean
    [attr: string]: unknown
}

export interface DeviceAttrs {
    name: string
    display_name: string
    version: string
    api_version: string
    flags: string[]
    virtual_ports?: number
    [attr: string]: unknown
}

export interface SlaveDevice {
    name: string
    enabled: boolean
    online: boolean
    last_seen?: number | null
    scheme: string
    host: string
    port: number
    path: string
    poll_interval: number
    listen_enabled: boolean
    attrs: DeviceAttrs
    [field: string]: unknown
}

export type Prefs = Record<string, unknown>

export type ServerEvent =
    | {type: 'value-change', params: {id: string, value: PortValue, old_value?: PortValue}}
    | {type: 'port-add' | 'port-update', params: Port}
    | {type: 'port-remove', params: {id: string}}
    | {type: 'device-update', params: DeviceAttrs}
    | {type: 'full-update', params: Record<string, never>}
    | {type: 'slave-device-add' | 'slave-device-update', params: SlaveDevice}
    | {type: 'slave-device-remove', params: {name: string}}
    | {type: 'dashboard-update', params: {panels: unknown[]}}
