import {AccessLevel} from '@/api/access'
import {config} from '@/config'
import {strings} from '@/strings'

export interface Section {
    /** Also the route name. */
    name: string
    path: string
    title: string
    icon: string
    minLevel: AccessLevel
}

/** The app's main sections, in menu order, as in the old UI. */
export const SECTIONS: Section[] = [
    {name: 'home', path: '/', title: strings.sections.dashboard, icon: 'i-bi-grid-1x2',
        minLevel: AccessLevel.ViewOnly},
    {name: 'ports', path: '/ports', title: strings.sections.ports, icon: 'i-bi-plug', minLevel: AccessLevel.Admin},
    ...(config.slaves_enabled
        ? [{name: 'devices', path: '/devices', title: strings.sections.devices, icon: 'i-bi-router',
                minLevel: AccessLevel.Admin}]
        : []),
    {name: 'peripherals', path: '/peripherals', title: strings.sections.peripherals, icon: 'i-bi-cpu',
        minLevel: AccessLevel.Admin},
    {name: 'handlers', path: '/event-handlers', title: strings.sections.eventHandlers, icon: 'i-bi-lightning',
        minLevel: AccessLevel.Admin},
    {name: 'settings', path: '/settings', title: strings.sections.settings, icon: 'i-bi-gear',
        minLevel: AccessLevel.Admin}
]

/** The name of the section a route belongs to, going by the route name prefix ("ports-port" is in "ports"). */
export function sectionOfRoute(routeName: unknown): string | null {
    if (typeof routeName !== 'string') {
        return null
    }
    const first = routeName.split('-')[0]

    return first === 'dashboard' ? 'home' : first ?? null
}
