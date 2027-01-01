import {toValue} from 'vue'
import type {MaybeRefOrGetter} from 'vue'
import {useRouter} from 'vue-router'

import type {SlaveDevice} from '@/api/types'
import {localId} from '@/ports/ports'
import {useDataStore} from '@/stores/data'

/** For pages whose route has a `port` param. The returned function goes to the new id of the port, if it has one. */
export function useFollowRename(
    fullId: MaybeRefOrGetter<string | null>, slave: MaybeRefOrGetter<SlaveDevice | null>
): () => boolean {
    const data = useDataStore()
    const router = useRouter()

    return () => {
        const newId = data.renamedPorts[toValue(fullId) ?? '']
        if (!newId || !data.ports[newId]) {
            return false
        }
        const {params, query} = router.currentRoute.value
        void router.replace({params: {...params, port: localId(newId, toValue(slave))}, query})

        return true
    }
}
