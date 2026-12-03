import type {DeviceAttrs, Port, SlaveDevice} from '@/api/types'

export interface PortChoice {
    value: string
    label: string
    /** The device path shown under the port name, empty for local ports when slaves are off. */
    device: string
    /** Searched text: each id part as shown, followed by the id part itself when that differs. */
    phrase: string
}

/** The ports a port field offers, sorted by id, which already groups them by device. Internal ports are left out. */
export function portChoices(
    ports: Port[], slaves: Record<string, SlaveDevice>, mainDevice: DeviceAttrs | null, slavesEnabled: boolean,
    filter: (port: Port) => boolean = () => true
): PortChoice[] {
    return ports
        .filter(port => !port.internal && filter(port))
        .sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
        .map((port) => {
            const parts = port.id.split('.')
            const slave = parts.length > 1 ? slaves[parts[0]!] : undefined
            if (parts.length === 1 && slavesEnabled && mainDevice) {
                parts.unshift(mainDevice.display_name || mainDevice.name)
            }

            const shown = parts.map((part, i) => {
                if (i === 0 && slave?.attrs.display_name) {
                    return slave.attrs.display_name
                }
                return i === parts.length - 1 && port.display_name ? port.display_name : part
            })
            const phrase = parts.flatMap((part, i) => shown[i] === part ? [part] : [shown[i]!, part]).join(' ')
            return {value: port.id, label: shown.at(-1)!, device: shown.slice(0, -1).join(' / '), phrase}
        })
}
