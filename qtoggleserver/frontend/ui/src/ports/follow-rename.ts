import {toValue} from 'vue'
import type {MaybeRefOrGetter} from 'vue'
import {useRouter} from 'vue-router'

import type {SlaveDevice} from '@/api/types'
import {localId} from '@/ports/ports'
import {useDataStore} from '@/stores/data'
import {useReplaceParam} from '@/utils/replace-param'

/** For pages whose route has a `device` param. The returned function goes to the slave's new name, if it has one. */
export function useFollowSlaveRename(): () => boolean {
    const data = useDataStore()
    const router = useRouter()
    const replaceParam = useReplaceParam()

    return () => {
        const newName = data.renamedSlaves[String(router.currentRoute.value.params.device)]
        if (!newName || !data.slaves[newName]) {
            return false
        }
        replaceParam('device', newName)

        return true
    }
}

/** For pages whose route also has a `port` param. The returned function follows a rename of the port or the slave. */
export function useFollowRename(
    fullId: MaybeRefOrGetter<string | null>, slave: MaybeRefOrGetter<SlaveDevice | null>
): () => boolean {
    const data = useDataStore()
    const replaceParam = useReplaceParam()
    const followSlaveRename = useFollowSlaveRename()

    return () => {
        if (followSlaveRename()) {
            return true
        }
        const newId = data.renamedPorts[toValue(fullId) ?? '']
        if (!newId || !data.ports[newId]) {
            return false
        }
        replaceParam('port', localId(newId, toValue(slave)))

        return true
    }
}
