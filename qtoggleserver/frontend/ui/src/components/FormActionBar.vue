<script setup lang="ts">
import {strings} from '@/strings'

const props = defineProps<{
    /** Shows the bar; it is hidden while nothing has changed. */
    visible: boolean
    canApply: boolean
    busy?: boolean
    /** Apply submits the surrounding `<form>` instead of emitting `apply`. */
    submit?: boolean
    /** Prefix of the buttons' test ids. */
    testPrefix: string
}>()
const emit = defineEmits<{discard: [], apply: []}>()

const t = strings.form
</script>

<template>
    <Transition
        enter-active-class="transition duration-150"
        leave-active-class="transition duration-150"
        enter-from-class="translate-y-2 opacity-0"
        leave-to-class="translate-y-2 opacity-0"
    >
        <div
            v-if="visible"
            class="sticky bottom-4 z-10 mt-6 flex items-center gap-3 rounded-lg border border-default bg-default p-3
                shadow-float! dark:bg-(--app-chrome) dark:border-accented"
            data-testid="action-bar"
        >
            <span class="mr-auto text-sm font-medium">{{ t.unapplied }}</span>
            <UButton
                :label="t.discard"
                color="neutral"
                variant="outline"
                :disabled="busy"
                :data-testid="`${testPrefix}-discard`"
                @click="emit('discard')"
            />
            <UButton
                :label="t.apply"
                :disabled="!canApply"
                :loading="busy"
                :type="submit ? 'submit' : 'button'"
                :data-testid="`${testPrefix}-apply`"
                @click="!props.submit && emit('apply')"
            />
        </div>
    </Transition>
</template>
