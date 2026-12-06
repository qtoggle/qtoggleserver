<script setup lang="ts">
import {computed, ref} from 'vue'

import {postPeripheral} from '@/api/endpoints'
import {APIError} from '@/api/errors'
import {addBody, emptyFormValues, formErrors} from '@/peripherals/peripherals'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'

import PeripheralFields from './PeripheralFields.vue'

const emit = defineEmits<{added: [id: string], cancel: []}>()

const t = strings.peripherals.form

const data = useDataStore()
const values = ref(emptyFormValues())
const busy = ref(false)
const apiError = ref<string | null>(null)

const errors = computed(() => formErrors(values.value, data.slaves))

async function submit(): Promise<void> {
    if (!errors.value.valid || busy.value) {
        return
    }
    busy.value = true
    apiError.value = null
    try {
        const peripheral = await postPeripheral(addBody(values.value))
        // The server's event comes soon after; the list must not wait for it.
        data.setPeripheral(peripheral)
        emit('added', peripheral.id)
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
        autocomplete="off"
        class="flex flex-col gap-4"
        data-testid="add-peripheral-form"
        @submit.prevent="submit"
    >
        <PeripheralFields
            v-model="values"
            :errors="errors"
            test-prefix="add-peripheral"
            hide-force-enabled
        />
        <p v-if="apiError" class="text-sm text-error" data-testid="add-peripheral-error">
            {{ apiError }}
        </p>
        <div class="flex justify-end gap-2">
            <UButton
                :label="t.cancel"
                color="neutral"
                variant="outline"
                @click="emit('cancel')"
            />
            <UButton
                type="submit"
                :label="t.add"
                :disabled="!errors.valid"
                :loading="busy"
                data-testid="add-peripheral-submit"
            />
        </div>
    </form>
</template>
