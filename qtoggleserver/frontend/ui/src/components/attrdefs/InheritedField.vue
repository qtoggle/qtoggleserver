<script setup lang="ts">
import {computed} from 'vue'

import {overrideText} from '@/attrdefs/differences'
import type {EntryPath} from '@/attrdefs/entries'
import type {Attrdef, FieldErrors} from '@/attrdefs/types'
import {strings} from '@/strings'

import AttrdefField from './AttrdefField.vue'

/** A param that the profile gives. It only shows, until the user overrides it. */
const props = defineProps<{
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

const source = computed(() => props.overridden ? overrideText(props.def, model.value) : t.inherited)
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
            <span class="min-w-0 break-words" data-testid="param-source">{{ source }}</span>
            <UButton
                v-if="def.modifiable"
                :label="overridden ? t.reset : t.override"
                variant="link"
                size="sm"
                class="shrink-0 p-0"
                :data-testid="overridden ? 'param-reset' : 'param-override'"
                @click="overridden ? $emit('reset') : $emit('override')"
            />
        </div>
    </div>
</template>
