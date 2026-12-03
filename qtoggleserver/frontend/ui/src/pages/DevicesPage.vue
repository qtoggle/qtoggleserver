<script setup lang="ts">
import DeviceTable from '@/components/devices/DeviceTable.vue'
import {useDataStore} from '@/stores/data'

const data = useDataStore()
</script>

<template>
    <div class="flex h-full flex-col gap-4">
        <DeviceTable v-if="data.loaded" />
    </div>
</template>
