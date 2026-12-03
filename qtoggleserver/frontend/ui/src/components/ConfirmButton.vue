<script setup lang="ts">
// A button that asks first: the action runs only from the confirm button in its popover.
// Attributes, such as the label or a test id, go to the first button; `confirmTestid` names the second.
defineOptions({inheritAttrs: false})
defineProps<{question: string, action: string, confirmTestid?: string}>()
const emit = defineEmits<{confirm: []}>()
</script>

<template>
    <UPopover>
        <UButton icon="i-lucide-trash-2" color="error" v-bind="$attrs" />
        <template #content>
            <div class="flex items-center gap-2 p-2 text-sm">
                {{ question }}
                <UButton
                    color="error"
                    size="xs"
                    :label="action"
                    :data-testid="confirmTestid"
                    @click="emit('confirm')"
                />
            </div>
        </template>
    </UPopover>
</template>
