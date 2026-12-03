<script setup lang="ts">
import {computed, provide} from 'vue'

import type {DashboardWidget, Port} from '@/api/types'
import ConfirmButton from '@/components/ConfirmButton.vue'
import {PORT_PICKED} from '@/dashboard/widgets/forms/context'
import NumberField from '@/dashboard/widgets/forms/NumberField.vue'
import {findWidget} from '@/dashboard/widgets/registry'
import {DEFAULT_REQUEST_TIMEOUT} from '@/dashboard/widgets/use-widget'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'

const MAX_REQUEST_TIMEOUT = 3600 // Seconds; the API's limit for a value's confirmation timeout.

// Changed in place; the panel saves each change, as the old UI did.
const widget = defineModel<DashboardWidget & {config: Record<string, unknown>}>({required: true})
defineProps<{moveTargets: {value: string, label: string}[]}>()
const emit = defineEmits<{duplicate: [], move: [target: string], remove: [], done: []}>()

const data = useDataStore()
const definition = computed(() => findWidget(widget.value.type))

const label = computed({
    get: () => widget.value.label ?? '',
    set: (value: string) => {
        widget.value.label = value
    }
})
const requestTimeout = computed({
    get: () => widget.value.requestTimeout ?? DEFAULT_REQUEST_TIMEOUT,
    set: (value: number | null) => {
        widget.value.requestTimeout = Math.min(Math.max(value ?? DEFAULT_REQUEST_TIMEOUT, 0), MAX_REQUEST_TIMEOUT)
    }
})

function portName(port: Port | undefined): string {
    return port ? port.display_name || port.id : ''
}

// The label follows the picked port, unless it was typed by hand.
let portLabel = portName(data.ports[String(widget.value.config.portId ?? '')])
provide(PORT_PICKED, (port) => {
    if (!label.value || label.value === portLabel) {
        label.value = portName(port)
    }
    portLabel = portName(port)
    Object.assign(widget.value.config, definition.value?.fromPort?.(port))
})
</script>

<template>
    <form class="flex flex-col gap-4" data-testid="widget-config" @submit.prevent="emit('done')">
        <UFormField :label="strings.widgets.label">
            <UInput
                v-model="label"
                :maxlength="128"
                class="w-full"
                data-testid="widget-label"
            />
        </UFormField>
        <component
            :is="definition.form"
            v-if="definition?.form"
            v-bind="definition.formProps"
            :config="widget.config"
        />
        <UFormField
            v-if="definition?.requestTimeout"
            :label="strings.widgets.requestTimeout"
            :help="strings.widgets.requestTimeoutHelp"
        >
            <NumberField v-model="requestTimeout" :min="0" :max="MAX_REQUEST_TIMEOUT" />
        </UFormField>
        <div class="flex flex-wrap justify-between gap-2 pt-2">
            <div class="flex gap-2">
                <UButton
                    icon="i-lucide-copy"
                    :label="strings.dashboard.duplicate"
                    color="neutral"
                    variant="outline"
                    data-testid="widget-duplicate"
                    @click="emit('duplicate')"
                />
                <UPopover v-if="moveTargets.length">
                    <UButton
                        icon="i-lucide-move"
                        :label="strings.dashboard.move"
                        color="neutral"
                        variant="outline"
                        data-testid="widget-move"
                    />
                    <template #content>
                        <div class="flex w-72 flex-col gap-2 p-2">
                            <span class="text-sm">{{ strings.dashboard.moveTo }}</span>
                            <USelectMenu
                                :items="moveTargets"
                                value-key="value"
                                class="w-full"
                                data-testid="move-target"
                                @update:model-value="emit('move', $event)"
                            />
                        </div>
                    </template>
                </UPopover>
                <ConfirmButton
                    :question="strings.dashboard.removeWidget"
                    :action="strings.dashboard.remove"
                    :label="strings.dashboard.remove"
                    variant="outline"
                    data-testid="widget-config-remove"
                    confirm-testid="widget-config-remove-confirm"
                    @confirm="emit('remove')"
                />
            </div>
            <UButton type="submit" :label="strings.dashboard.done" data-testid="widget-config-done" />
        </div>
    </form>
</template>
