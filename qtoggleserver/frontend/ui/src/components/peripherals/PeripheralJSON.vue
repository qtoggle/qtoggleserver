<script setup lang="ts">
import {computed} from 'vue'

import type {PeripheralDriver} from '@/api/endpoints'
import type {Problem} from '@/attrdefs/problems'
import {withJSON} from '@/peripherals/peripherals'
import type {PeripheralFormValues} from '@/peripherals/peripherals'
import {strings} from '@/strings'

/** All the values of a peripheral as one JSON text, with what is wrong with it below. */
const props = defineProps<{
    drivers: PeripheralDriver[]
    problems: Problem[]
    testPrefix: string
    readonly?: boolean
}>()
const values = defineModel<PeripheralFormValues>({required: true})

const text = computed({
    get: () => values.value.json ?? '',
    set: (json: string) => {
        values.value = withJSON(values.value, json, props.drivers)
    }
})
</script>

<template>
    <div class="flex flex-col gap-3 pb-6">
        <UTextarea
            v-model="text"
            :rows="16"
            :disabled="readonly"
            :color="problems.length ? 'error' : undefined"
            :highlight="!!problems.length"
            :aria-label="strings.peripherals.form.views.json"
            :ui="{base: 'font-mono text-sm'}"
            autoresize
            spellcheck="false"
            autocomplete="off"
            class="w-full"
            :data-testid="`${testPrefix}-json`"
        />
        <ul v-if="problems.length" class="text-sm text-error" :data-testid="`${testPrefix}-problems`">
            <li v-for="(problem, i) in problems" :key="i">
                <code v-if="problem.path" class="font-semibold">{{ problem.path }}: </code>{{ problem.message }}
            </li>
        </ul>
    </div>
</template>
