import {useDataStore} from '@/stores/data'
import {useOpenWhenLoaded} from '@/utils/open-when-loaded'

/** Go to a new device's page once its `slave-device-add` event has put it in the store. */
export function useOpenNewDevice(): (name: string) => void {
    const data = useDataStore()

    return useOpenWhenLoaded(name => !!data.slaves[name], name => `/devices/${encodeURIComponent(name)}`)
}
