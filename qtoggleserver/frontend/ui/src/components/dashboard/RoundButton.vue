<script setup lang="ts">
// The round button face of PushButton and SequencePushButton; pointer handlers pass through to the button.
import {CELL_PADDING} from '@/dashboard/layout'

import {BEZEL_CSS} from './round'

defineOptions({inheritAttrs: false})
defineProps<{color: string, pressed: boolean}>()

const diameter = `calc(100cqmin - ${2 * CELL_PADDING}em)`
</script>

<template>
    <div class="flex size-full items-center justify-center">
        <div
            class="round-track"
            :style="{width: diameter, height: diameter, padding: BEZEL_CSS}"
        >
            <button
                type="button"
                data-no-press
                class="round-handle block size-full touch-none select-none transition-[filter,box-shadow]"
                :class="pressed ? 'round-pressed' : ''"
                :style="{backgroundColor: color}"
                v-bind="$attrs"
            />
        </div>
    </div>
</template>
