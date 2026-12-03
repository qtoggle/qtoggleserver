<script setup lang="ts">
import {strings} from '@/strings'

import ColorField from './ColorField.vue'
import {configRef} from './context'

const props = defineProps<{config: Record<string, unknown>}>()

const config = (): Record<string, unknown> => props.config
const url = configRef(config, 'url', '')
const backgroundColor = configRef(config, 'backgroundColor', '@background-color')
const preserveAspectRatio = configRef(config, 'preserveAspectRatio', true)
</script>

<template>
    <UFormField :label="strings.widgets.video.url" required>
        <UInput
            v-model="url"
            class="w-full"
            data-testid="video-url"
        />
    </UFormField>
    <UFormField :label="strings.widgets.video.backgroundColor">
        <ColorField v-model="backgroundColor" />
    </UFormField>
    <UCheckbox v-model="preserveAspectRatio" :label="strings.widgets.video.preserveAspectRatio" />
</template>
