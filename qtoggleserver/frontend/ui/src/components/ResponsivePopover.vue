<script setup lang="ts">
import {useMediaQuery} from '@vueuse/core'
import {ref} from 'vue'

import {useDialogHistory} from '@/utils/dialog-history'

defineProps<{
    /** The modal's title on small screens. */
    title: string
}>()
const emit = defineEmits<{'update:open': [open: boolean]}>()

// Below Tailwind's `md`, a popover is cramped, so the same content goes into a modal.
const small = useMediaQuery('(max-width: 767.98px)')
const open = ref(false)

function setOpen(value: boolean): void {
    open.value = value
    emit('update:open', value)
}

useDialogHistory(() => small.value && open.value, () => setOpen(false))
</script>

<template>
    <UModal
        v-if="small"
        :open="open"
        :title="title"
        @update:open="setOpen"
    >
        <slot />
        <template #body>
            <slot name="content" />
        </template>
    </UModal>
    <!-- Aligned to the button's right edge, which stays put at the end of its row while the button's width changes. -->
    <UPopover
        v-else
        :open="open"
        :content="{align: 'end'}"
        @update:open="setOpen"
    >
        <slot />
        <template #content>
            <div class="p-4">
                <slot name="content" />
            </div>
        </template>
    </UPopover>
</template>
