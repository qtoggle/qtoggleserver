<script setup lang="ts">
import PeripheralList from '@/components/peripherals/PeripheralList.vue'
import {useDataStore} from '@/stores/data'

const data = useDataStore()
</script>

<template>
    <div class="flex min-h-full shrink-0 flex-col gap-4">
        <PeripheralList v-if="data.loaded" />
    </div>
</template>
