<script setup lang="ts">
import type {Ref, WritableComputedRef} from 'vue'
import {computed, ref} from 'vue'

import type {DashboardPanel} from '@/api/types'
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
const fitLandscape = ref(panelFit(props.panel, 'landscape'))
const fitPortrait = ref(panelFit(props.panel, 'portrait'))
const paddingLandscape = ref(panelPadding(props.panel, 'landscape'))
const paddingPortrait = ref(panelPadding(props.panel, 'portrait'))
const paddingLandscapeSlider = snappingSlider(paddingLandscape)
const paddingPortraitSlider = snappingSlider(paddingPortrait)
function snappingSlider(padding: Ref<number>): WritableComputedRef<number> {
    return computed({
        get: () => padding.value,
        set: (value) => {
            padding.value = snapPadding(value, padding.value)
        }
    })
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
        const fit = {landscape: fitLandscape.value, portrait: fitPortrait.value}
        const isDefaultFit = fit.landscape === DEFAULT_FIT.landscape && fit.portrait === DEFAULT_FIT.portrait
        const padding = {landscape: paddingLandscape.value, portrait: paddingPortrait.value}
        const hasPadding = padding.landscape > 0 || padding.portrait > 0
        emit('save', {
            name: name.value.trim(), width: width.value, height: height.value,
            fit: isDefaultFit ? undefined : fit, padding: hasPadding ? padding : undefined,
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
        <UFormField :label="strings.dashboard.fitLandscape">
            <USelect
                v-model="fitLandscape"
                :items="fitItems"
                class="w-full"
                data-testid="panel-fit-landscape"
            />
        </UFormField>
        <UFormField :label="strings.dashboard.fitPortrait">
            <USelect
                v-model="fitPortrait"
                :items="fitItems"
                class="w-full"
                data-testid="panel-fit-portrait"
            />
        </UFormField>
        <UFormField
            :label="strings.dashboard.paddingLandscape"
            :hint="`${paddingLandscape}%`"
            :description="strings.dashboard.paddingHelp"
        >
            <USlider
                v-model="paddingLandscapeSlider"
                :min="0"
                :max="MAX_PANEL_PADDING"
                class="py-2"
                data-testid="panel-padding-landscape"
            />
        </UFormField>
        <UFormField :label="strings.dashboard.paddingPortrait" :hint="`${paddingPortrait}%`">
            <USlider
                v-model="paddingPortraitSlider"
                :min="0"
                :max="MAX_PANEL_PADDING"
                class="py-2"
                data-testid="panel-padding-portrait"
            />
        </UFormField>
        <USwitch
            v-model="makeDefault"
            :label="strings.dashboard.defaultPanel"
            :description="strings.dashboard.defaultPanelHelp"
            data-testid="panel-default"
        />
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
