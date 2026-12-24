<script setup lang="ts">
import {computed, ref, useTemplateRef} from 'vue'
import {useRouter} from 'vue-router'

import {postPeripheral} from '@/api/endpoints'
import type {PeripheralDriver} from '@/api/endpoints'
import {APIError} from '@/api/errors'
import LeaveModal from '@/components/LeaveModal.vue'
import {addBody, emptyFormValues, formErrors, formValuesEqual} from '@/peripherals/peripherals'
import {useConnectionStore} from '@/stores/connection'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {showFirstError} from '@/utils/show-first-error'
import {useLeaveGuard} from '@/utils/use-leave-guard'

import PeripheralFields from './PeripheralFields.vue'

const props = defineProps<{drivers: PeripheralDriver[]}>()

const t = strings.peripherals.form

const data = useDataStore()
const connection = useConnectionStore()
const router = useRouter()
const form = useTemplateRef('form')
const values = ref(emptyFormValues())
const tried = ref(false)
const busy = ref(false)
const added = ref(false)
const apiError = ref<string | null>(null)

const errors = computed(() => formErrors(values.value, data.slaves, props.drivers))
const leaveGuard = useLeaveGuard(() => (
    !added.value && !formValuesEqual(values.value, emptyFormValues(), props.drivers)
))

async function submit(): Promise<void> {
    if (busy.value) {
        return
    }
    tried.value = true
    if (!errors.value.valid) {
        await showFirstError(form.value)
        return
    }

    busy.value = true
    apiError.value = null
    try {
        const peripheral = await postPeripheral(addBody(values.value, props.drivers))
        // The server's event comes soon after; the page of the peripheral must not wait for it.
        data.setPeripheral(peripheral)
        added.value = true
        await router.replace(`/peripherals/${encodeURIComponent(peripheral.id)}`)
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
        data-testid="add-peripheral-form"
        @submit.prevent="submit"
    >
        <PeripheralFields
            v-model="values"
            :drivers="drivers"
            :errors="errors"
            :show-missing="tried"
            test-prefix="add-peripheral"
            hide-force-enabled
        />
        <UAlert
            v-if="apiError"
            :description="apiError"
            color="error"
            variant="subtle"
            icon="i-bi-exclamation-triangle"
            class="mb-6"
            data-testid="add-peripheral-error"
        />
        <div class="flex justify-end gap-2 border-t border-default pt-6">
            <UButton
                to="/peripherals"
                :label="t.cancel"
                color="neutral"
                variant="outline"
                data-testid="add-peripheral-cancel"
            />
            <UButton
                type="submit"
                :label="t.add"
                :disabled="!connection.canWrite"
                :loading="busy"
                data-testid="add-peripheral-submit"
            />
        </div>
        <LeaveModal :open="leaveGuard.pending()" @answer="leaveGuard.respond" />
    </form>
</template>
