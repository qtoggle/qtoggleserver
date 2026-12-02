<script setup lang="ts">
import {config} from '@/config'
import {strings} from '@/strings'
</script>

<template>
    <UContainer class="flex min-h-screen flex-col items-center justify-center gap-4">
        <h1 class="text-2xl font-semibold">
            {{ strings.appName }}
        </h1>
        <p class="text-muted">
            {{ strings.newUIPreview }} &middot; {{ strings.version }} {{ config.version }}
        </p>
        <UColorModeButton />
    </UContainer>
</template>
