<script setup lang="ts">
import {computed, ref} from 'vue'

import type {DashboardPanel} from '@/api/types'
import {DEFAULT_PANEL_HEIGHT, DEFAULT_PANEL_WIDTH} from '@/dashboard/layout'
import {widgetSize} from '@/dashboard/widgets/registry'
import {strings} from '@/strings'

const props = defineProps<{panel: DashboardPanel, nameTaken: (name: string) => boolean, isDefault: boolean}>()
const emit = defineEmits<{
    save: [changes: {name: string, width: number, height: number, makeDefault: boolean}]
    cancel: []
}>()

const name = ref(props.panel.name)
const width = ref(props.panel.width ?? DEFAULT_PANEL_WIDTH)
const height = ref(props.panel.height ?? DEFAULT_PANEL_HEIGHT)
const makeDefault = ref(props.isDefault)

// The smallest size that still holds every widget, so shrinking can't cut one off.
const needed = computed(() => (props.panel.widgets ?? []).reduce((size, w) => {
    const own = widgetSize(w)
    return {width: Math.max(size.width, w.left + own.width), height: Math.max(size.height, w.top + own.height)}
}, {width: 1, height: 1}))

const error = computed(() => {
    if (!name.value.trim()) {
        return strings.dashboard.nameRequired
    }
    if (props.nameTaken(name.value.trim())) {
        return strings.dashboard.nameExists
    }
    if (width.value < needed.value.width || height.value < needed.value.height) {
        return strings.dashboard.widgetsDontFit
    }
    return null
})

function submit(): void {
    if (!error.value) {
        emit('save', {
            name: name.value.trim(), width: width.value, height: height.value, makeDefault: makeDefault.value
        })
    }
}
</script>

<template>
    <form class="flex flex-col gap-4" data-testid="panel-settings" @submit.prevent="submit">
        <UFormField :label="strings.dashboard.name">
            <UInput
                v-model="name"
                class="w-full"
                autofocus
                data-testid="panel-name"
            />
        </UFormField>
        <div class="flex gap-4">
            <UFormField :label="strings.dashboard.width" class="flex-1">
                <UInputNumber
                    v-model="width"
                    :min="1"
                    :max="20"
                    class="w-full"
                    data-testid="panel-width"
                />
            </UFormField>
            <UFormField :label="strings.dashboard.height" class="flex-1">
                <UInputNumber
                    v-model="height"
                    :min="1"
                    :max="100"
                    class="w-full"
                    data-testid="panel-height"
                />
            </UFormField>
        </div>
        <UFormField :help="strings.dashboard.defaultPanelHelp">
            <UCheckbox
                v-model="makeDefault"
                :label="isDefault ? strings.dashboard.isDefault : strings.dashboard.setDefault"
                :disabled="isDefault"
                data-testid="panel-default"
            />
        </UFormField>
        <p v-if="error" class="text-sm text-error" data-testid="panel-settings-error">
            {{ error }}
        </p>
        <div class="flex justify-end gap-2">
            <UButton
                :label="strings.dashboard.cancel"
                color="neutral"
                variant="ghost"
                @click="emit('cancel')"
            />
            <UButton
                type="submit"
                :label="strings.dashboard.save"
                :disabled="!!error"
                data-testid="panel-settings-save"
            />
        </div>
    </form>
</template>
