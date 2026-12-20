<script setup lang="ts">
// Names a port group; a blank name goes back to the one made from its prefix.
import {ref} from 'vue'

import {strings} from '@/strings'

const t = strings.ports.groups

const props = defineProps<{name: string, defaultName: string, busy?: boolean}>()
const emit = defineEmits<{save: [name: string], cancel: []}>()

const name = ref(props.name === props.defaultName ? '' : props.name)
</script>

<template>
    <form class="flex flex-col gap-4" data-testid="rename-group-form" @submit.prevent="emit('save', name)">
        <UFormField :label="t.name" :help="t.hint">
            <UInput
                v-model="name"
                :maxlength="64"
                :placeholder="defaultName"
                class="w-full"
                autofocus
                data-testid="group-name"
            />
        </UFormField>
        <div class="flex justify-end gap-2">
            <UButton
                :label="t.cancel"
                color="neutral"
                variant="outline"
                @click="emit('cancel')"
            />
            <UButton
                type="submit"
                :label="t.save"
                :loading="busy"
                data-testid="group-name-save"
            />
        </div>
    </form>
</template>
