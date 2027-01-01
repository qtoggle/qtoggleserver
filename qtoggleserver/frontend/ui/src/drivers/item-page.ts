import type {ComputedRef, Ref} from 'vue'
import {computed, ref, watch} from 'vue'
import {useRoute, useRouter} from 'vue-router'

import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {useReplaceParam} from '@/utils/replace-param'

/**
 * What the page of one item needs, such as of a peripheral: the item that the route parameter `param` names. When there
 * is none, or no longer, it goes to the list, or to the new id that `renamed` gives by the old one. The form sets
 * `leaving` while it changes or removes the item itself.
 */
export function useDriverItem<I>(
    param: string, items: () => Record<string, I>, listPath: string, renamed?: () => Record<string, string>
): {id: ComputedRef<string | null>, item: ComputedRef<I | null>, leaving: Ref<boolean>} {
    const data = useDataStore()
    const route = useRoute()
    const router = useRouter()
    const toast = useToast()
    const replaceParam = useReplaceParam()

    const id = computed(() => {
        const value = route.params[param]
        return typeof value === 'string' ? value : null
    })

    // A change or removal that this page asked for is not an error, and the form must stay until it is done.
    const leaving = ref(false)
    // The form that sent the flag is gone once the page shows another item.
    watch(id, () => {
        leaving.value = false
    })
    const last = ref(null) as Ref<I | null>
    watch(() => id.value && items()[id.value], (item) => {
        if (item) {
            last.value = item
        }
    }, {immediate: true})

    const item = computed(() => {
        const current = id.value ? items()[id.value] : null
        return current ?? (leaving.value ? last.value : null)
    })

    // A snapshot may predate a newer item, so wait for the server.
    watch(() => data.fromServer && !item.value, (missing) => {
        if (!missing) {
            return
        }
        const newId = renamed?.()[id.value ?? '']
        if (newId && items()[newId]) {
            replaceParam(param, newId)
            return
        }
        if (!leaving.value) {
            toast.add({title: strings.pageNotFound, color: 'error'})
        }
        void router.replace(listPath)
    }, {immediate: true})

    return {id, item, leaving}
}
