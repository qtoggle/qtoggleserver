<script setup lang="ts">
import {computed, ref, watch} from 'vue'

import {postEventHandlerTest} from '@/api/endpoints'
import type {EventHandler} from '@/api/types'
import type {ChoiceItem} from '@/attrdefs/build'
import {parseJSON} from '@/attrdefs/nested'
import ChoiceSelect from '@/components/attrdefs/ChoiceSelect.vue'
import {eventSubject, hasTestAttrs, testIds, testParams, testType} from '@/event-handlers/test-event'
import {peripheralLabel} from '@/peripherals/peripherals'
import {collator} from '@/ports/devices'
import {usePortChoices} from '@/ports/port-choices'
import {useConnectionStore} from '@/stores/connection'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {useDialogHistory} from '@/utils/dialog-history'
import {errorText, useErrorToast} from '@/utils/use-error-toast'

/** Lets an event handler handle a made-up event, whose payload starts with what the filter waits for. */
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
const portChoices = usePortChoices()

const type = ref('')
/** The id or the name of what the event is about. */
const subjectId = ref<string>()
/** The params of the event, as JSON. */
const payload = ref('')
const error = ref<string | null>(null)
const busy = ref(false)

const typeChoices = Object.entries(strings.eventHandlers.eventTypes).map(([value, label]): ChoiceItem => ({
    value, label: label.replace(/\b[a-z]/g, letter => letter.toUpperCase())
}))
const profile = computed(() => data.driverProfiles['event-handler'][props.handler.profile_id ?? ''])
const subject = computed(() => eventSubject(type.value))
const items = computed(() => ({port: data.ports, slave: data.slaves, peripheral: data.peripherals}))

const namedChoice = (value: string, label: string): ChoiceItem => ({
    value, label, id: label === value ? undefined : value, phrase: `${label} ${value}`
})
const allChoices = computed((): ChoiceItem[] => {
    if (subject.value === 'port') {
        return portChoices.value
    }
    const choices = subject.value === 'slave'
        ? Object.values(data.slaves).map(({name, attrs}) => namedChoice(name, attrs.display_name || name))
        : Object.values(data.peripherals).map(p => namedChoice(p.id, peripheralLabel(p)))

    return choices.sort((a, b) => collator.compare(a.label, b.label))
})
/** What the filter asks for, as far as it exists. */
const knownIds = computed(() => subject.value
    ? testIds(subject.value, props.handler, profile.value).filter(id => items.value[subject.value!][id])
    : [])
const choices = computed((): ChoiceItem[] => {
    if (knownIds.value.length) {
        return knownIds.value.map(id => allChoices.value.find(c => c.value === id) ?? {value: id, label: id})
    }

    return allChoices.value.filter(({value}) =>
        hasTestAttrs(subject.value!, items.value[subject.value!][value]!, props.handler, profile.value))
})

const params = computed(() => {
    const value = parseJSON(payload.value)

    return typeof value === 'object' && value && !Array.isArray(value) ? value as Record<string, unknown> : null
})
const ready = computed(() => !subject.value || !!subjectId.value)
const canSend = computed(() => ready.value && !!params.value && connection.canWrite)

function pick(id: string | number | undefined): void {
    subjectId.value = id as string | undefined
    error.value = null
    const item = subject.value ? items.value[subject.value][id ?? ''] : data.mainDevice
    payload.value = JSON.stringify(testParams(type.value, item ?? null, props.handler, profile.value), null, 4)
}

function pickType(newType: string | number | undefined): void {
    const oldSubject = subject.value
    type.value = newType as string
    // Without any in the filter, picking one would be a wild guess
    pick(subject.value === oldSubject && subjectId.value ? subjectId.value : knownIds.value[0])
}

watch(open, (isOpen) => {
    if (isOpen) {
        subjectId.value = undefined
        pickType(testType(props.handler, profile.value))
    }
}, {immediate: true})

async function send(): Promise<void> {
    if (!canSend.value || busy.value) {
        return
    }
    busy.value = true
    error.value = null
    try {
        await postEventHandlerTest(props.handler.id, type.value, params.value!)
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
                <UFormField :label="t.type">
                    <ChoiceSelect
                        :model-value="type"
                        :items="typeChoices"
                        data-testid="test-handler-type"
                        @update:model-value="pickType"
                    />
                </UFormField>
                <UFormField v-if="subject" :key="subject" :label="t.subjects[subject]">
                    <ChoiceSelect
                        :model-value="subjectId"
                        :items="choices"
                        :placeholder="t.pick"
                        data-testid="test-handler-subject"
                        @update:model-value="pick"
                    />
                </UFormField>
                <UFormField
                    v-if="ready"
                    :label="t.payload"
                    :description="t.payloadDescription"
                    :error="params ? undefined : t.payloadError"
                >
                    <UTextarea
                        v-model="payload"
                        :rows="4"
                        :maxrows="16"
                        :ui="{base: 'font-mono text-sm'}"
                        autoresize
                        spellcheck="false"
                        autocomplete="off"
                        class="w-full"
                        data-testid="test-handler-payload"
                    />
                </UFormField>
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
