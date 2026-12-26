<script setup lang="ts">
import {ref, useTemplateRef} from 'vue'
import {useRouter} from 'vue-router'

import {APIError} from '@/api/errors'
import LeaveModal from '@/components/LeaveModal.vue'
import {useConnectionStore} from '@/stores/connection'
import {strings} from '@/strings'
import {showFirstError} from '@/utils/show-first-error'
import {useLeaveGuard} from '@/utils/use-leave-guard'

/** The form around the fields of something new that a driver runs. */
const props = defineProps<{
    valid: boolean
    /** The user has typed something. */
    dirty: boolean
    /** Add it on the server. */
    add: () => Promise<void>
    /** The list that it belongs to, which shows once it's added. */
    listPath: string
    /** The page of what it's a copy of, where Cancel goes back to. */
    originalPath?: string
    testPrefix: string
}>()

const t = strings.drivers

const connection = useConnectionStore()
const router = useRouter()
const form = useTemplateRef('form')
const tried = ref(false)
const busy = ref(false)
const added = ref(false)
const apiError = ref<string | null>(null)

const leaveGuard = useLeaveGuard(() => !added.value && props.dirty)

async function submit(): Promise<void> {
    if (busy.value) {
        return
    }
    tried.value = true
    if (!props.valid) {
        await showFirstError(form.value)
        return
    }

    busy.value = true
    apiError.value = null
    try {
        await props.add()
        added.value = true
        await router.replace(props.listPath)
    }
    catch (e) {
        apiError.value = e instanceof APIError ? e.pretty : String(e)
    }
    finally {
        busy.value = false
    }
}
</script>

<template>
    <form
        ref="form"
        autocomplete="off"
        novalidate
        class="flex flex-col"
        :data-testid="`${testPrefix}-form`"
        @submit.prevent="submit"
    >
        <slot :tried="tried" />
        <UAlert
            v-if="apiError"
            :description="apiError"
            color="error"
            variant="subtle"
            icon="i-bi-exclamation-triangle"
            class="mb-6"
            :data-testid="`${testPrefix}-error`"
        />
        <div class="flex justify-end gap-2 border-t border-default pt-6">
            <UButton
                :to="originalPath ?? listPath"
                :label="t.cancel"
                color="neutral"
                variant="outline"
                :data-testid="`${testPrefix}-cancel`"
            />
            <UButton
                type="submit"
                :label="t.add"
                :disabled="!connection.canWrite"
                :loading="busy"
                :data-testid="`${testPrefix}-submit`"
            />
        </div>
        <LeaveModal :open="leaveGuard.pending()" @answer="leaveGuard.respond" />
    </form>
</template>
