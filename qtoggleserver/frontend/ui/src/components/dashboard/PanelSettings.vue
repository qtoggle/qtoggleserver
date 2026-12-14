<script setup lang="ts">
import {computed, ref} from 'vue'

import type {DashboardPanel} from '@/api/types'
import FormGroup from '@/components/FormGroup.vue'
import type {PanelFit, ScreenShape} from '@/dashboard/layout'
import {
    DEFAULT_FIT, DEFAULT_PANEL_HEIGHT, DEFAULT_PANEL_WIDTH, MAX_PANEL_PADDING, PANEL_FITS, panelFit, panelPadding,
    snapPadding
} from '@/dashboard/layout'
import {widgetSize} from '@/dashboard/widgets/registry'
import {strings} from '@/strings'

const props = defineProps<{panel: DashboardPanel, nameTaken: (name: string) => boolean, isDefault: boolean}>()
const emit = defineEmits<{
    save: [changes: PanelChanges]
    cancel: []
}>()

export interface PanelChanges {
    name: string
    width: number
    height: number
    /** Left out when both shapes use the default. */
    fit: Record<ScreenShape, PanelFit> | undefined
    /** Left out when both shapes have none. */
    padding: Record<ScreenShape, number> | undefined
    makeDefault: boolean
}

const name = ref(props.panel.name)
const width = ref(props.panel.width ?? DEFAULT_PANEL_WIDTH)
const height = ref(props.panel.height ?? DEFAULT_PANEL_HEIGHT)
const makeDefault = ref(props.isDefault)
const SHAPES: ScreenShape[] = ['landscape', 'portrait']
const perShape = <T>(get: (shape: ScreenShape) => T): Record<ScreenShape, T> =>
    ({landscape: get('landscape'), portrait: get('portrait')})
const fit = ref(perShape(shape => panelFit(props.panel, shape)))
const padding = ref(perShape(shape => panelPadding(props.panel, shape)))

function setPadding(shape: ScreenShape, value: number | undefined): void {
    padding.value[shape] = snapPadding(value ?? 0, padding.value[shape])
}

const fitItems = PANEL_FITS.map(value => ({value, label: strings.dashboard.fits[value]}))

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
        const fits = {...fit.value}
        const isDefaultFit = fits.landscape === DEFAULT_FIT.landscape && fits.portrait === DEFAULT_FIT.portrait
        const paddings = {...padding.value}
        const hasPadding = paddings.landscape > 0 || paddings.portrait > 0
        emit('save', {
            name: name.value.trim(), width: width.value, height: height.value,
            fit: isDefaultFit ? undefined : fits, padding: hasPadding ? paddings : undefined,
            makeDefault: makeDefault.value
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
                    invert-wheel-change
                    :min="1"
                    :max="20"
                    class="w-full"
                    data-testid="panel-width"
                />
            </UFormField>
            <UFormField :label="strings.dashboard.height" class="flex-1">
                <UInputNumber
                    v-model="height"
                    invert-wheel-change
                    :min="1"
                    :max="100"
                    class="w-full"
                    data-testid="panel-height"
                />
            </UFormField>
        </div>
        <USwitch
            v-model="makeDefault"
            :label="strings.dashboard.defaultPanel"
            :description="strings.dashboard.defaultPanelHelp"
            data-testid="panel-default"
        />
        <!-- The help text shows in the first group only. -->
        <FormGroup
            v-for="(shape, i) in SHAPES"
            :key="shape"
            :title="strings.dashboard.screens[shape]"
            class="border-t border-default pt-4"
            :data-testid="`panel-${shape}`"
        >
            <UFormField :label="strings.dashboard.fit">
                <USelect
                    v-model="fit[shape]"
                    :items="fitItems"
                    class="w-full"
                    :data-testid="`panel-fit-${shape}`"
                />
            </UFormField>
            <UFormField
                :label="strings.dashboard.padding"
                :hint="`${padding[shape]}%`"
                :description="i === 0 ? strings.dashboard.paddingHelp : undefined"
            >
                <USlider
                    :model-value="padding[shape]"
                    :min="0"
                    :max="MAX_PANEL_PADDING"
                    class="py-2"
                    :data-testid="`panel-padding-${shape}`"
                    @update:model-value="setPadding(shape, $event)"
                />
            </UFormField>
        </FormGroup>
        <p v-if="error" class="text-sm text-error" data-testid="panel-settings-error">
            {{ error }}
        </p>
        <div class="flex justify-end gap-2">
            <UButton
                :label="strings.dashboard.cancel"
                color="neutral"
                variant="outline"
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
