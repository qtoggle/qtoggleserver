<script setup lang="ts">
import {computed} from 'vue'

import {config} from '@/config'
import {useConnectionStore} from '@/stores/connection'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'

const connection = useConnectionStore()
const data = useDataStore()
const ports = computed(() => Object.values(data.ports).sort((a, b) => a.id.localeCompare(b.id)))
</script>

<template>
    <UContainer class="flex min-h-screen flex-col items-center gap-4 py-16">
        <h1 class="text-2xl font-semibold">
            {{ strings.appName }}
        </h1>
        <p class="text-muted">
            {{ strings.newUIPreview }} &middot; {{ strings.version }} {{ config.version }}
        </p>
        <UBadge data-testid="connection" :color="connection.status === 'connected' ? 'success' : 'neutral'">
            {{ strings.connection[connection.status] }}
        </UBadge>
        <UColorModeButton />

        <section v-if="data.loaded" class="w-full max-w-md">
            <h2 class="mb-2 font-medium">
                {{ strings.ports }}
            </h2>
            <p v-if="!ports.length" class="text-muted">
                {{ strings.noPorts }}
            </p>
            <ul v-else class="divide-y divide-default">
                <li
                    v-for="port in ports"
                    :key="port.id"
                    class="flex justify-between py-1"
                    :data-port="port.id"
                >
                    <span>{{ port.display_name || port.id }}</span>
                    <span class="font-mono" data-testid="value">{{ port.value }}</span>
                </li>
            </ul>
        </section>
    </UContainer>
</template>
