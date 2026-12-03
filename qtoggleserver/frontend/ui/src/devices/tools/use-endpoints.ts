import {ref} from 'vue'

import {getBackupEndpoints} from '@/api/endpoints'
import {slaveOf} from './target'
import type {ToolsTarget} from './target'
import {allEndpoints, hasBackupSupport, standardEndpoints} from './backup'
import type {BackupEndpoint} from './backup'

/** The backup endpoints of a device: the standard ones and, for a device with backup support, the ones it lists. */
export function useBackupEndpoints() {
    const endpoints = ref<BackupEndpoint[]>([])
    const failed = ref(false)

    async function load(target: ToolsTarget): Promise<void> {
        failed.value = false
        endpoints.value = []
        if (!hasBackupSupport(target.flags)) {
            endpoints.value = standardEndpoints(target.flags)
            return
        }

        try {
            endpoints.value = allEndpoints(target.flags, await getBackupEndpoints(slaveOf(target)))
        }
        catch {
            failed.value = true
        }
    }

    return {endpoints, failed, load}
}
