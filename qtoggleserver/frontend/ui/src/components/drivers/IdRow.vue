<script setup lang="ts">
import {strings} from '@/strings'

defineProps<{id: string, testId: string}>()
</script>

<template>
    <!-- The id can't change here, so it shows as text, like the other forms' read-only fields. -->
    <div class="flex items-center justify-between gap-4 text-sm">
        <span class="font-medium">{{ strings.drivers.id }}</span>
        <span class="text-muted" :data-testid="testId">{{ id }}</span>
    </div>
</template>
