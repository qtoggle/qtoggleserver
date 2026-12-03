export const SHOW_OFFLINE_DEVICES_PREF = ['ports', 'show_offline_devices']

/** Offline devices show unless the pref says otherwise. */
export function showOfflineDevices(pref: unknown): boolean {
    return pref !== false
}
