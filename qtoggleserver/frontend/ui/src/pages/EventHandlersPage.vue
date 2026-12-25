<script setup lang="ts">
import EventHandlerList from '@/components/event-handlers/EventHandlerList.vue'
import {useDataStore} from '@/stores/data'

const data = useDataStore()
</script>

<template>
    <div class="flex min-h-full shrink-0 flex-col gap-4">
        <EventHandlerList v-if="data.loaded" />
    </div>
</template>
