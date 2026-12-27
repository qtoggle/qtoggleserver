import type {Driver} from '@/api/endpoints'
import type {DriverProfile, DriverProfileKind, EventHandler, Peripheral} from '@/api/types'
import {attrLabel, orderedProperties, simpleText} from '@/attrdefs/build'
import {PASSWORD_MASK, isLarge, isMasked, nestedToUI} from '@/attrdefs/nested'
import {copiedValues, driverFormLogic, driverValuesFrom, emptyDriverValues, findDriver} from '@/drivers/form'
import type {DriverFormErrors, DriverFormValues, DriverItem, ProfiledDriver} from '@/drivers/form'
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

/** A link to what can use a profile. */
export interface InstanceLink {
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

/** Links to the peripherals or event handlers that pass the test, by label. */
export function instanceLinks(
    kind: DriverProfileKind, {peripherals, eventHandlers}: Instances,
    test: (instance: Peripheral | EventHandler) => boolean
): InstanceLink[] {
    const links = kind === 'peripheral'
        ? Object.values(peripherals).filter(test).map(p => (
                {id: p.id, label: peripheralLabel(p), status: peripheralStatus(p), path: peripheralPath(p.id)}
            ))
        : Object.values(eventHandlers).filter(test).map(h => (
                {id: h.id, label: handlerLabel(h), status: handlerStatus(h), path: handlerPath(h.id)}
            ))

    return links.sort((a, b) => collator.compare(a.label, b.label) || collator.compare(a.id, b.id))
}

/** What uses a profile. */
export function dependentInstances(kind: DriverProfileKind, id: string, instances: Instances): InstanceLink[] {
    return instanceLinks(kind, instances, instance => instance.profile_id === id)
}

/** A param that can go into a new profile. */
interface ShareableParam {
    name: string
    label: string
    /** Empty if it's too large to show. */
    value: string
}

/** The params that something has and its driver takes, as in its form. */
export function shareableParams({driver, params}: DriverItem, drivers: Driver[]): ShareableParam[] {
    const properties = findDriver(drivers, driver)?.params?.properties ??
        Object.fromEntries(Object.keys(params).map(name => [name, {}]))
    const own = Object.fromEntries(Object.entries(properties).filter(([name]) => Object.hasOwn(params, name)))

    return orderedProperties(own).map(({name, def}) => {
        const value = nestedToUI(def, params[name])
        const large = isLarge(def) || value == null

        return {
            name, label: attrLabel(name, def),
            value: isMasked(def, value) ? PASSWORD_MASK : large ? '' : simpleText(def, value)
        }
    })
}

/** The body for adding a profile with some params of what is on the server, which knows their hidden values. */
export function profileBodyFrom(
    {id, driver, params}: DriverItem & {id: string}, displayName: string, names: string[]
): Record<string, unknown> {
    return {
        driver, display_name: displayName, copy_of_instance: id,
        params: Object.fromEntries(names.map(name => [name, params[name]]))
    }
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
