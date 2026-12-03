<script setup lang="ts">
import IconChip from '@/components/IconChip.vue'
import {strings} from '@/strings'

defineProps<{
    type?: 'boolean' | 'number'
    writable?: boolean
    virtual?: boolean
    size?: 'sm' | 'md'
}>()
</script>

<template>
    <IconChip
        v-if="type === 'boolean'"
        icon="i-bi-toggle-on"
        color="yellow"
        :size="size"
        :tooltip="strings.ports.filters.boolean"
        data-chip="boolean"
    />
    <IconChip
        v-else-if="type === 'number'"
        icon="i-bi-hash"
        color="blue"
        :size="size"
        :tooltip="strings.ports.filters.number"
        data-chip="number"
    />
    <IconChip
        v-if="writable"
        icon="i-bi-pencil"
        color="cyan"
        :size="size"
        :tooltip="strings.ports.writable"
        data-badge="W"
    />
    <IconChip
        v-if="virtual"
        icon="i-bi-braces"
        color="magenta"
        :size="size"
        :tooltip="strings.ports.virtual"
        data-badge="V"
    />
</template>
