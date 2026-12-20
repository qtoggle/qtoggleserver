<script setup lang="ts">
import {computed, ref} from 'vue'

import SegmentedControl from '@/components/SegmentedControl.vue'
import {postPort} from '@/api/endpoints'
import {APIError} from '@/api/errors'
import type {SlaveDevice} from '@/api/types'
import OptionalNumberField from '@/dashboard/widgets/forms/OptionalNumberField.vue'
import {newPortBody, stepVisible, validateId} from '@/ports/add-port'
import type {NewPort} from '@/ports/add-port'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'

const props = defineProps<{
    slave: SlaveDevice | null
    /** Put before the id typed, so the port goes into the open group, such as `alarm.`. */
    prefix?: string
}>()
const emit = defineEmits<{added: [id: string], cancel: []}>()

const data = useDataStore()
const id = ref('')
const type = ref<NewPort['type']>('boolean')
const min = ref<number | null>(null)
const max = ref<number | null>(null)
const integer = ref(false)
const step = ref<number | null>(null)
const busy = ref(false)
const apiError = ref<string | null>(null)

const types = [
    {value: 'boolean', label: strings.ports.filters.boolean},
    {value: 'number', label: strings.ports.filters.number}
]

const fullId = computed(() => `${props.prefix ?? ''}${id.value}`)
const idError = computed(() => id.value ? validateId(fullId.value, !props.slave, data.slaves) : null)
const showStep = computed(() => stepVisible({type: type.value, min: min.value}))

async function submit(): Promise<void> {
    if (!id.value || idError.value || busy.value) {
        return
    }
    busy.value = true
    apiError.value = null
    try {
        const port: NewPort = {id: fullId.value, type: type.value, min: min.value, max: max.value,
            integer: integer.value, step: step.value}
        await postPort(newPortBody(port), props.slave?.name ?? null)
        emit('added', props.slave ? `${props.slave.name}.${fullId.value}` : fullId.value)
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
        data-testid="add-port-form"
        @submit.prevent="submit"
    >
        <UFormField :label="strings.ports.add.id" required>
            <UFieldGroup class="w-full">
                <UBadge
                    v-if="prefix"
                    :label="prefix"
                    :title="prefix"
                    color="neutral"
                    variant="outline"
                    size="lg"
                    class="max-w-1/2 truncate"
                    data-testid="add-port-prefix"
                />
                <UInput
                    v-model="id"
                    :placeholder="strings.ports.add.idPlaceholder"
                    class="min-w-0 flex-1"
                    autofocus
                    autocomplete="off"
                    data-testid="add-port-id"
                />
            </UFieldGroup>
        </UFormField>
        <p v-if="idError" class="-mt-2 text-sm text-error" data-testid="add-port-id-error">
            {{ idError }}
        </p>
        <UFormField :label="strings.ports.add.type">
            <SegmentedControl v-model="type" :items="types" data-testid="add-port-type" />
        </UFormField>
        <template v-if="type === 'number'">
            <div class="flex gap-4">
                <UFormField :label="strings.ports.add.min" class="flex-1">
                    <OptionalNumberField v-model="min" data-testid="add-port-min" />
                </UFormField>
                <UFormField :label="strings.ports.add.max" class="flex-1">
                    <OptionalNumberField v-model="max" data-testid="add-port-max" />
                </UFormField>
            </div>
            <USwitch v-model="integer" :label="strings.ports.add.integer" data-testid="add-port-integer" />
            <UFormField v-if="showStep" :label="strings.ports.add.step">
                <OptionalNumberField v-model="step" data-testid="add-port-step" />
            </UFormField>
        </template>
        <p v-if="apiError" class="text-sm text-error" data-testid="add-port-error">
            {{ apiError }}
        </p>
        <div class="flex justify-end gap-2">
            <UButton
                :label="strings.ports.add.cancel"
                color="neutral"
                variant="outline"
                @click="emit('cancel')"
            />
            <UButton
                type="submit"
                :label="strings.ports.add.submit"
                :disabled="!id || !!idError"
                :loading="busy"
                data-testid="add-port-submit"
            />
        </div>
    </form>
</template>
