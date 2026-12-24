<script setup lang="ts">
import {useTimeout} from '@vueuse/core'

import {strings} from '@/strings'

/** Shows while the drivers load. Usually that is quick, so nothing shows at first. */
const slow = useTimeout(300)
</script>

<template>
    <div v-if="slow" class="flex items-center justify-center gap-2 py-16 text-muted" data-testid="loading-drivers">
        <UIcon name="i-bi-arrow-repeat" class="animate-spin" />
        {{ strings.peripherals.form.loadingDrivers }}
    </div>
</template>
