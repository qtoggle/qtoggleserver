import type {Component} from 'vue'
import {createRouter, createWebHistory} from 'vue-router'

import {AccessLevel} from '@/api/access'
import type {DriverProfileKind} from '@/api/types'
import {config, uiBase} from '@/config'
import {DISCOVER_PATH} from '@/devices/discover'
import {DRIVER_PROFILE_KINDS} from '@/driver-profiles/driver-profiles'
import {ADD_PATH as ADD_HANDLER_PATH} from '@/event-handlers/event-handlers'
import AddDriverProfilePage from '@/pages/AddDriverProfilePage.vue'
import AddEventHandlerPage from '@/pages/AddEventHandlerPage.vue'
import AddPeripheralPage from '@/pages/AddPeripheralPage.vue'
import DashboardPage from '@/pages/DashboardPage.vue'
import DiscoveredDevicesPage from '@/pages/DiscoveredDevicesPage.vue'
import DevicePage from '@/pages/DevicePage.vue'
import DevicesPage from '@/pages/DevicesPage.vue'
import DriverProfilePage from '@/pages/DriverProfilePage.vue'
import DriverProfilesPage from '@/pages/DriverProfilesPage.vue'
import DuplicateDriverProfilePage from '@/pages/DuplicateDriverProfilePage.vue'
import DuplicateEventHandlerPage from '@/pages/DuplicateEventHandlerPage.vue'
import DuplicatePeripheralPage from '@/pages/DuplicatePeripheralPage.vue'
import EventHandlerPage from '@/pages/EventHandlerPage.vue'
import EventHandlersPage from '@/pages/EventHandlersPage.vue'
import LoginPage from '@/pages/LoginPage.vue'
import NotFoundPage from '@/pages/NotFoundPage.vue'
import PeripheralPage from '@/pages/PeripheralPage.vue'
import PeripheralPortsPage from '@/pages/PeripheralPortsPage.vue'
import PeripheralsPage from '@/pages/PeripheralsPage.vue'
import PortHistoryPage from '@/pages/PortHistoryPage.vue'
import PortPage from '@/pages/PortPage.vue'
import PortsPage from '@/pages/PortsPage.vue'
import SettingsPage from '@/pages/SettingsPage.vue'
import {ADD_PATH} from '@/peripherals/peripherals'
import {SECTIONS} from '@/sections'
import {useSessionStore} from '@/stores/session'
import {strings} from '@/strings'
import {closeAllDialogs} from '@/utils/dialog-history'

import {checkAccess} from './access'
import {restoreScroll, trackScroll} from './scroll'

/** The page of each section in `SECTIONS`. */
const PAGES: Record<string, Component> = {
    home: DashboardPage, ports: PortsPage, devices: DevicesPage, peripherals: PeripheralsPage,
    handlers: EventHandlersPage, settings: SettingsPage
}

export const router = createRouter({
    history: createWebHistory(uiBase),
    scrollBehavior: restoreScroll,
    routes: [
        ...SECTIONS.map(section => ({
            path: section.path,
            name: section.name,
            component: PAGES[section.name]!,
            meta: {title: section.title, minLevel: section.minLevel}
        })),
        {path: '/login', name: 'login', component: LoginPage, meta: {public: true, title: strings.login.title}},
        // `/` opens the default panel; these never redirect, so breadcrumbs can always go back.
        {path: '/dashboard', name: 'dashboard', component: DashboardPage, meta: {title: strings.sections.dashboard}},
        {
            path: '/dashboard/:path+', name: 'dashboard-path', component: DashboardPage,
            meta: {title: strings.sections.dashboard}
        },
        {
            path: '/ports/:device', name: 'ports-device', component: PortsPage,
            meta: {title: strings.sections.ports, minLevel: AccessLevel.Admin}
        },
        {
            path: '/ports/:device/:port', name: 'ports-port', component: PortPage,
            meta: {title: strings.sections.ports, minLevel: AccessLevel.Admin}
        },
        {
            path: '/ports/:device/:port/history', name: 'ports-port-history', component: PortHistoryPage,
            meta: {title: strings.sections.ports, minLevel: AccessLevel.Admin}
        },
        ...(config.slaves_enabled && config.discover_enabled
            ? [{
                    path: DISCOVER_PATH, name: 'devices-discover', component: DiscoveredDevicesPage,
                    meta: {title: strings.devices.discover.title, minLevel: AccessLevel.Admin}
                }]
            : []),
        ...(config.slaves_enabled
            ? [{
                    path: '/devices/:device', name: 'devices-device', component: DevicePage,
                    meta: {title: strings.sections.devices, minLevel: AccessLevel.Admin}
                }]
            : []),
        {
            path: ADD_PATH, name: 'peripherals-add', component: AddPeripheralPage,
            meta: {title: strings.peripherals.add, minLevel: AccessLevel.Admin}
        },
        {
            path: '/peripherals/:peripheral', name: 'peripherals-peripheral', component: PeripheralPage,
            meta: {title: strings.sections.peripherals, minLevel: AccessLevel.Admin}
        },
        {
            path: '/peripherals/:peripheral/ports', name: 'peripherals-peripheral-ports',
            component: PeripheralPortsPage,
            meta: {title: strings.sections.peripherals, minLevel: AccessLevel.Admin}
        },
        {
            path: '/peripherals/:peripheral/duplicate', name: 'peripherals-peripheral-duplicate',
            component: DuplicatePeripheralPage,
            meta: {title: strings.peripherals.form.duplicate, minLevel: AccessLevel.Admin}
        },
        {
            path: ADD_HANDLER_PATH, name: 'handlers-add', component: AddEventHandlerPage,
            meta: {title: strings.eventHandlers.add, minLevel: AccessLevel.Admin}
        },
        {
            path: '/event-handlers/:handler', name: 'handlers-handler', component: EventHandlerPage,
            meta: {title: strings.sections.eventHandlers, minLevel: AccessLevel.Admin}
        },
        {
            path: '/event-handlers/:handler/duplicate', name: 'handlers-handler-duplicate',
            component: DuplicateEventHandlerPage,
            meta: {title: strings.eventHandlers.form.duplicate, minLevel: AccessLevel.Admin}
        },
        ...(Object.keys(DRIVER_PROFILE_KINDS) as DriverProfileKind[]).flatMap((kind) => {
            const {path, routePrefix} = DRIVER_PROFILE_KINDS[kind]
            const pages: [suffix: string, name: string, component: Component, title: string][] = [
                ['', '', DriverProfilesPage, strings.driverProfiles.title],
                ['/add/new', '-add', AddDriverProfilePage, strings.driverProfiles.add],
                ['/:profile', '-profile', DriverProfilePage, strings.driverProfiles.title],
                [
                    '/:profile/duplicate', '-profile-duplicate', DuplicateDriverProfilePage,
                    strings.driverProfiles.form.duplicate
                ]
            ]

            return pages.map(([suffix, name, component, title]) => ({
                path: path + suffix, name: `${routePrefix}-profiles${name}`, component, props: {kind},
                meta: {title, minLevel: AccessLevel.Admin}
            }))
        }),
        {path: '/:path(.*)*', name: 'not-found', component: NotFoundPage}
    ]
})

// Dialogs leave their history entries behind otherwise.
router.beforeEach(closeAllDialogs)
trackScroll(router)

router.beforeEach(async (to) => {
    const session = useSessionStore()
    await session.whenReady

    return checkAccess(to, session.accessLevel)
})
