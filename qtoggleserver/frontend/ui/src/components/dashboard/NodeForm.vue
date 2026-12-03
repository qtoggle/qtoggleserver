<script setup lang="ts">
// Names a new panel or group, or renames a group.
import {computed, ref} from 'vue'

import {strings} from '@/strings'

const props = defineProps<{name?: string, chooseType?: boolean, nameTaken: (name: string) => boolean}>()
const emit = defineEmits<{save: [result: {name: string, type: 'panel' | 'group'}], cancel: []}>()

const name = ref(props.name ?? '')
const type = ref<'panel' | 'group'>('panel')
const types = [
    {value: 'panel', label: strings.dashboard.panel},
    {value: 'group', label: strings.dashboard.group}
]

const error = computed(() => {
    if (!name.value.trim()) {
        return strings.dashboard.nameRequired
    }
    return props.nameTaken(name.value.trim()) ? strings.dashboard.nameExists : null
})

function submit(): void {
    if (!error.value) {
        emit('save', {name: name.value.trim(), type: type.value})
    }
}
</script>

<template>
    <form class="flex flex-col gap-4" data-testid="node-form" @submit.prevent="submit">
        <UFormField v-if="chooseType" :label="strings.dashboard.addNew">
            <URadioGroup
                v-model="type"
                :items="types"
                orientation="horizontal"
                data-testid="node-type"
            />
        </UFormField>
        <UFormField :label="strings.dashboard.name">
            <UInput
                v-model="name"
                :maxlength="64"
                :placeholder="strings.dashboard.namePlaceholder"
                class="w-full"
                autofocus
                data-testid="node-name"
            />
        </UFormField>
        <p v-if="error && name" class="text-sm text-error" data-testid="node-error">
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
                :label="chooseType ? strings.dashboard.add : strings.dashboard.save"
                :disabled="!!error"
                data-testid="node-save"
            />
        </div>
    </form>
</template>
