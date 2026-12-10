<script setup lang="ts">
import DeviceTable from '@/components/devices/DeviceTable.vue'
import {useDataStore} from '@/stores/data'

const data = useDataStore()
</script>

<template>
    <div class="flex min-h-full shrink-0 flex-col gap-4">
        <DeviceTable v-if="data.loaded" />
    </div>
</template>
