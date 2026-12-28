<script setup lang="ts">
import {computed, ref, watch} from 'vue'

import {postEventHandlerTest} from '@/api/endpoints'
import type {EventHandler} from '@/api/types'
import {validateAttr, valueFromUI, valueToUI} from '@/attrdefs/build'
import {valueAttrdef} from '@/attrdefs/port'
import type {Attrdef} from '@/attrdefs/types'
import AttrdefField from '@/components/attrdefs/AttrdefField.vue'
import ChoiceSelect from '@/components/attrdefs/ChoiceSelect.vue'
import {testPortIds, testValue} from '@/event-handlers/test-event'
import {usePortChoices} from '@/ports/port-choices'
import {useConnectionStore} from '@/stores/connection'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {useDialogHistory} from '@/utils/dialog-history'
import {errorText, useErrorToast} from '@/utils/use-error-toast'

/** Sends the message of an event handler for a made-up value change, which starts with what its filter waits for. */
const props = defineProps<{handler: EventHandler}>()
const open = defineModel<boolean>('open', {required: true})
useDialogHistory(() => open.value, () => {
    open.value = false
})

const t = strings.eventHandlers.test

const data = useDataStore()
const connection = useConnectionStore()
const toast = useToast()
const showError = useErrorToast()
const allChoices = usePortChoices()

const portId = ref<string>()
/** As the field holds it. */
const value = ref<unknown>(null)
const error = ref<string | null>(null)
const busy = ref(false)

const profile = computed(() => data.driverProfiles['event-handler'][props.handler.profile_id ?? ''])
const port = computed(() => (portId.value ? data.ports[portId.value] : undefined))
const choices = computed(() => {
    const known = testPortIds(props.handler, profile.value).filter(id => data.ports[id])

    return known.length
        ? known.map(id => allChoices.value.find(c => c.value === id) ?? {value: id, label: id})
        : allChoices.value
})
// Ports may read values that aren't on their step
const valueDef = computed((): Attrdef | null => port.value
    ? {...valueAttrdef(port.value), display_name: t.value, modifiable: true, required: true, step: undefined}
    : null)
const valueError = computed(() => (valueDef.value ? validateAttr(valueDef.value, value.value) : null))
const canSend = computed(() => !!port.value && !valueError.value && connection.canWrite)

function pick(id: string | number | undefined): void {
    portId.value = id as string | undefined
    error.value = null
    if (port.value && valueDef.value) {
        value.value = valueToUI(valueDef.value, testValue(port.value, props.handler, profile.value))
    }
}

watch(open, (isOpen) => {
    if (isOpen) {
        // Without ports in the filter, any would be a wild guess
        const known = testPortIds(props.handler, profile.value).find(id => data.ports[id])
        pick(known)
    }
}, {immediate: true})

async function send(): Promise<void> {
    if (!canSend.value || busy.value) {
        return
    }
    busy.value = true
    error.value = null
    try {
        await postEventHandlerTest(
            props.handler.id, portId.value!, valueFromUI(valueDef.value!, value.value) as boolean | number
        )
        open.value = false
        toast.add({title: t.sent, color: 'success'})
    }
    catch (e) {
        // The user may have closed the dialog in the meantime
        if (open.value) {
            error.value = errorText(e)
        }
        else {
            showError(e)
        }
    }
    finally {
        busy.value = false
    }
}
</script>

<template>
    <UModal v-model:open="open" :title="t.title" :description="t.description">
        <template #body>
            <form
                id="test-handler"
                autocomplete="off"
                novalidate
                class="flex flex-col gap-5"
                data-testid="test-handler-dialog"
                @submit.prevent="send"
            >
                <UFormField :label="t.port">
                    <ChoiceSelect
                        :model-value="portId"
                        :items="choices"
                        :placeholder="strings.widgets.pickPort"
                        data-testid="test-handler-port"
                        @update:model-value="pick"
                    />
                </UFormField>
                <AttrdefField
                    v-if="valueDef"
                    :key="portId"
                    v-model="value"
                    name="value"
                    :def="valueDef"
                    :error="valueError"
                />
                <UAlert
                    v-if="error"
                    :description="error"
                    color="error"
                    variant="subtle"
                    icon="i-bi-exclamation-triangle"
                    :ui="{description: 'wrap-break-word'}"
                    data-testid="test-handler-error"
                />
            </form>
        </template>
        <template #footer>
            <div class="flex w-full justify-end gap-2">
                <UButton
                    :label="strings.drivers.cancel"
                    color="neutral"
                    variant="outline"
                    data-testid="test-handler-cancel"
                    @click="open = false"
                />
                <UButton
                    type="submit"
                    form="test-handler"
                    :label="t.send"
                    :loading="busy"
                    :disabled="!canSend"
                    data-testid="test-handler-send"
                />
            </div>
        </template>
    </UModal>
</template>
