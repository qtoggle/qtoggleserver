<script setup lang="ts">
// The round button face of PushButton and SequencePushButton; pointer handlers pass through to the button.
import {tint} from '@/dashboard/colors'

defineOptions({inheritAttrs: false})
defineProps<{color: string, pressed: boolean}>()
</script>

<template>
    <div class="flex size-full items-center justify-center">
        <button
            type="button"
            data-no-press
            class="aspect-square touch-none rounded-full select-none
                transition-[background-color,border-color,transform]"
            :class="pressed ? 'scale-95' : ''"
            :style="{
                width: '70cqmin',
                border: `1.5cqmin solid ${pressed ? color : tint(color, 45)}`,
                backgroundColor: pressed ? color : tint(color)
            }"
            v-bind="$attrs"
        />
    </div>
</template>
