import type {Driver} from '@/api/endpoints'
import type {DriverProfile, DriverProfileKind, EventHandler, Peripheral} from '@/api/types'
import {copiedValues, driverFormLogic, driverValuesFrom, emptyDriverValues} from '@/drivers/form'
import type {DriverFormErrors, DriverFormValues, ProfiledDriver} from '@/drivers/form'
import {sortRows} from '@/drivers/rows'
import type {DriverRow, DriverSortKey, DriverStatus} from '@/drivers/rows'
import {handlerLabel, handlerPath, handlerStatus} from '@/event-handlers/event-handlers'
import {peripheralLabel, peripheralPath, peripheralStatus} from '@/peripherals/peripherals'
import {collator} from '@/ports/devices'
import {strings} from '@/strings'
import {formatText} from '@/utils/format'

const t = strings.driverProfiles

/** What the pages of the profiles of one kind differ in. */
interface ProfileKindInfo {
    /** The list of profiles. */
    path: string
    /** The section that they belong to: the list of what uses them. */
    section: {label: string, icon: string, to: string}
    /** How the names of the routes start, which tells the section. */
    routePrefix: string
}

export const DRIVER_PROFILE_KINDS: Record<DriverProfileKind, ProfileKindInfo> = {
    'peripheral': {
        path: '/profiles/peripherals', routePrefix: 'peripherals',
        section: {label: strings.sections.peripherals, icon: 'i-bi-cpu', to: '/peripherals'}
    },
    'event-handler': {
        path: '/profiles/event-handlers', routePrefix: 'handlers',
        section: {label: strings.sections.eventHandlers, icon: 'i-bi-lightning', to: '/event-handlers'}
    }
}

/** Two parts, so that it can't be the address of a profile. */
export function addProfilePath(kind: DriverProfileKind): string {
    return `${DRIVER_PROFILE_KINDS[kind].path}/add/new`
}

export function profilePath(kind: DriverProfileKind, id: string): string {
    return `${DRIVER_PROFILE_KINDS[kind].path}/${encodeURIComponent(id)}`
}

/** Ids of profiles are random, so users don't get to see them. */
export function profileLabel(profile: Pick<DriverProfile, 'display_name' | 'driver_display_name'>): string {
    return profile.display_name || profile.driver_display_name
}

/** What uses a profile, as a link to it. */
export interface DependentInstance {
    id: string
    label: string
    status: DriverStatus
    path: string
}

/** All that can use profiles, as the data store has it. */
interface Instances {
    peripherals: Record<string, Peripheral>
    eventHandlers: Record<string, EventHandler>
}

export function dependentInstances(
    kind: DriverProfileKind, id: string, {peripherals, eventHandlers}: Instances
): DependentInstance[] {
    const dependent = kind === 'peripheral'
        ? Object.values(peripherals).filter(p => p.profile_id === id).map(p => (
                {id: p.id, label: peripheralLabel(p), status: peripheralStatus(p), path: peripheralPath(p.id)}
            ))
        : Object.values(eventHandlers).filter(h => h.profile_id === id).map(h => (
                {id: h.id, label: handlerLabel(h), status: handlerStatus(h), path: handlerPath(h.id)}
            ))

    return dependent.sort((a, b) => collator.compare(a.label, b.label) || collator.compare(a.id, b.id))
}

/** Such as "2 peripherals". */
export function instancesText(kind: DriverProfileKind, count: number): string {
    const {one, many} = t.instanceCount[kind]

    return count === 0 ? t.notUsed : count === 1 ? one : formatText(many, {count})
}

export interface ProfileRow extends DriverRow {
    instanceCount: number
}

export type ProfileSortKey = DriverSortKey | 'instances'

export function profileRows(
    kind: DriverProfileKind, profiles: DriverProfile[], instances: Instances, key: ProfileSortKey = 'label',
    descending = false
): ProfileRow[] {
    const rows = profiles.map((p): ProfileRow => ({
        id: p.id, label: profileLabel(p), driver: p.driver, driverName: p.driver_display_name,
        status: p.error ? 'unavailable' : 'online', instanceCount: dependentInstances(kind, p.id, instances).length
    }))

    return sortRows(rows, key, descending, (a, b) => a.instanceCount - b.instanceCount)
}

/** The drivers for the form of what can use a profile. */
export function withProfiles(drivers: Driver[], profiles: DriverProfile[]): ProfiledDriver[] {
    return drivers.map(driver => ({...driver, profiles: profiles.filter(p => p.driver === driver.driver)}))
}

/** The drivers for the form of a profile, which may lack params that they need. */
export function withOptionalParams(drivers: Driver[]): Driver[] {
    return drivers.map((driver) => {
        if (!driver.params?.properties) {
            return driver
        }
        const properties = Object.fromEntries(Object.entries(driver.params.properties)
            .map(([name, def]) => [name, {...def, required: false}]))

        return {...driver, params: {...driver.params, properties}}
    })
}

export const emptyFormValues = emptyDriverValues
export const formValuesFrom: (profile: DriverProfile, drivers: Driver[]) => DriverFormValues = driverValuesFrom

/** What the form for adding starts with to duplicate a profile. */
export function copyOfProfile(profile: DriverProfile, drivers: Driver[]): DriverFormValues {
    return copiedValues(formValuesFrom(profile, drivers), profile.id)
}

export const profileForm = driverFormLogic<DriverFormValues>({
    hasProfile: false, defs: {}, toJSON: (_, common) => common, fromJSON: () => ({})
})

/** The driver of a saved profile stays, but the JSON view can't keep the user from changing it. */
export function profileFormErrors(
    values: DriverFormValues, drivers: Driver[], saved?: DriverFormValues
): DriverFormErrors {
    const changed = saved && values.driver !== saved.driver

    return profileForm.driverErrors(
        values, drivers, changed ? [{path: 'driver', message: t.form.driverFixed}] : [], saved
    )
}
