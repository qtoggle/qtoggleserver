<script setup lang="ts">
import type {EntryPath} from '@/attrdefs/entries'
import type {Attrdef, FieldErrors} from '@/attrdefs/types'
import {strings} from '@/strings'

import AttrdefField from './AttrdefField.vue'

/** A param that the profile gives. It only shows, until the user overrides it. */
defineProps<{
    name: string
    def: Attrdef
    path: EntryPath
    overridden: boolean
    error?: string
    inside?: Record<string, FieldErrors>
}>()
const model = defineModel<unknown>({required: true})
defineEmits<{override: [], reset: []}>()

const t = strings.drivers.profile
</script>

<template>
    <div :data-testid="`param-${name}`">
        <AttrdefField
            :name="name"
            :def="overridden ? def : {...def, modifiable: false}"
            :path="path"
            :model-value="overridden ? model : def.inherited?.value"
            :error="error"
            :inside="inside"
            @update:model-value="model = $event"
        />
        <div class="mt-1 flex items-center justify-between gap-2 text-sm text-muted">
            <span data-testid="param-source">{{ overridden ? t.overridden : t.inherited }}</span>
            <UButton
                v-if="def.modifiable"
                :label="overridden ? t.reset : t.override"
                variant="link"
                size="sm"
                class="p-0"
                :data-testid="overridden ? 'param-reset' : 'param-override'"
                @click="overridden ? $emit('reset') : $emit('override')"
            />
        </div>
    </div>
</template>
