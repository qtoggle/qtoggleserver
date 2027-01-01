import {useRouter} from 'vue-router'

/** A function that changes one param of the open page's address, keeping the rest. */
export function useReplaceParam(): (name: string, value: string) => void {
    const router = useRouter()

    return (name, value) => {
        const {params, query} = router.currentRoute.value
        void router.replace({params: {...params, [name]: value}, query})
    }
}
