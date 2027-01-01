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
    /** Why the server has disabled it, if the user hasn't done so. */
    error?: string | null
    /** Names of attributes (and `webhooks`, `reverse`) that wait for the device to come back online. */
    provisioning?: string[]
    attrs: DeviceAttrs
    [field: string]: unknown
}

/** What profiles are for. Events and API paths about profiles start with it. */
export type DriverProfileKind = 'peripheral' | 'event-handler'

/** Named params of a driver, which several peripherals or event handlers can share. It may lack some params. */
export interface DriverProfile {
    id: string
    driver: string
    driver_display_name: string
    display_name: string
    params: Record<string, unknown>
    /** Why its driver can't be loaded. */
    error: string | null
}

export interface EventHandler {
    id: string
    driver: string
    driver_display_name: string
    display_name: string
    enabled: boolean
    /** Whether it can handle fake events. */
    testable: boolean
    /** The id of its profile, which gives the params that it doesn't have itself. */
    profile_id: string | null
    params: Record<string, unknown>
    /** Why the server could not create it, such as a missing driver. */
    error: string | null
}

export interface Peripheral {
    /** The name, or one made from the driver and params when there is no name. */
    id: string
    name: string | null
    display_name: string
    driver: string
    driver_display_name: string
    /** The id of its profile, which gives the params that it doesn't have itself. */
    profile_id: string | null
    params: Record<string, unknown>
    /** `true` and `false` force the state; `null` follows the ports. */
    force_enabled: boolean | null
    enabled: boolean
    online: boolean
    /** Why the server could not create it, such as a missing driver. */
    error: string | null
    /** Full ids of its ports. */
    ports: string[]
}

export interface FirmwareInfo {
    version: string
    latest_version?: string
    latest_date?: string
    latest_url?: string
    /** `idle`, `error` or a step of an update in progress. */
    status: string
}

/** An endpoint a device offers for backup and restore, besides the standard ones. */
export interface BackupEndpointInfo {
    path: string
    display_name: string
    order: number
    restore_method: string
}

export type Prefs = Record<string, unknown>

/** UI settings that all users share; only admin changes them. */
export type FrontendSettings = Record<string, unknown>

// Dashboard panels, as the old UI stores them. Unknown fields must be kept and written back unchanged.

export interface DashboardWidget {
    type: string
    id: string
    label?: string
    /** Position and size, in panel cells. */
    left: number
    top: number
    width?: number
    height?: number
    /** Seconds to wait for a written value to take effect. */
    requestTimeout?: number
    config?: Record<string, unknown>
    [field: string]: unknown
}

export interface DashboardPanel {
    type: 'panel'
    name: string
    /** In cells. */
    width?: number
    height?: number
    /** How the panel fits landscape and portrait screens; see `PanelFit`. */
    fit?: {landscape?: string, portrait?: string}
    /** Percent of the screen left empty on each side the panel fits, on landscape and portrait screens. */
    padding?: {landscape?: number, portrait?: number}
    widgets?: DashboardWidget[]
    [field: string]: unknown
}

export interface DashboardGroup {
    type: 'group'
    name: string
    children?: DashboardNode[]
    [field: string]: unknown
}

export type DashboardNode = DashboardPanel | DashboardGroup

export type ServerEvent =
    | {type: 'value-change', params: {id: string, value: PortValue, old_value?: PortValue}}
    | {type: 'port-add' | 'port-update', params: Port}
    | {type: 'port-remove', params: {id: string, permanent?: boolean}}
    | {type: 'port-rename', params: {id: string, new_id: string}}
    | {type: 'device-update', params: DeviceAttrs}
    | {type: 'full-update', params: Record<string, never>}
    /** A renamed device is added with its new name, then removed with the old one. */
    | {type: 'slave-device-add', params: SlaveDevice & {old_name?: string}}
    | {type: 'slave-device-update', params: SlaveDevice}
    | {type: 'slave-device-remove', params: {name: string}}
    | {type: 'peripheral-add', params: Peripheral}
    /** A renamed peripheral has its previous id in `old_id`. */
    | {type: 'peripheral-update', params: Peripheral & {old_id?: string}}
    | {type: 'peripheral-remove', params: {id: string}}
    | {type: 'event-handler-add' | 'event-handler-update', params: EventHandler}
    | {type: 'event-handler-remove', params: {id: string}}
    | {type: `${DriverProfileKind}-profile-${'add' | 'update'}`, params: DriverProfile}
    | {type: `${DriverProfileKind}-profile-remove`, params: {id: string}}
    | {type: 'dashboard-update', params: {panels: DashboardNode[]}, session_id?: string}
    | {type: 'frontend-settings-update', params: {settings: FrontendSettings}, session_id?: string}
