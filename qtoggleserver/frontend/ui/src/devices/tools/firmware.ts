import type {FirmwareInfo} from '@/api/types'

/** Milliseconds between checks of a running update, as in the old UI. */
export const POLL_INTERVAL = 1000

export type FirmwareStatus = 'uptodate' | 'updatable' | 'not-available' | 'error' | string

/** The statuses that mean nothing is going on. */
const SETTLED = ['uptodate', 'updatable', 'not-available', 'error']

export interface FirmwareState {
    status: FirmwareStatus
    /** Whether an update is still going on. */
    running: boolean
}

/** Turn what the device reports into a status to show; an idle device is compared with the latest version. */
export function firmwareState(info: FirmwareInfo): FirmwareState {
    if (info.status === 'idle') {
        let status: FirmwareStatus = 'not-available'
        if (info.version === info.latest_version) {
            status = 'uptodate'
        }
        else if (info.latest_version) {
            status = 'updatable'
        }

        return {status, running: false}
    }

    return {status: info.status, running: info.status !== 'error'}
}

/** Whether to show a spinner for this status. */
export const isInProgress = (status: FirmwareStatus): boolean => !SETTLED.includes(status)

export interface UpdateChoice {
    advanced: boolean
    version: string
    url: string
    status: FirmwareStatus
    latestVersion?: string
}

export type UpdateCheck =
    | {ok: true, params: {version: string} | {url: string}}
    | {ok: false, error: 'missing' | 'both' | null}

/** What to ask the device for. `error: null` means the update is simply not possible yet. */
export function checkUpdate(choice: UpdateChoice): UpdateCheck {
    if (choice.advanced) {
        const version = choice.version.trim()
        const url = choice.url.trim()
        if (!version && !url) {
            return {ok: false, error: 'missing'}
        }
        if (version && url) {
            return {ok: false, error: 'both'}
        }

        return {ok: true, params: url ? {url} : {version}}
    }

    const canUpdate = choice.status === 'updatable' || choice.status === 'error'
    if (!canUpdate || !choice.latestVersion) {
        return {ok: false, error: null}
    }

    return {ok: true, params: {version: choice.latestVersion}}
}

/** The device offers firmware updates only when it says so. */
export const supportsFirmware = (flags: string[]): boolean => flags.includes('firmware')
