<script setup lang="ts">
import IconChip from '@/components/IconChip.vue'
import {strings} from '@/strings'

defineProps<{
    type?: 'boolean' | 'number'
    writable?: boolean
    virtual?: boolean
}>()
</script>

<template>
    <IconChip
        v-if="type === 'boolean'"
        icon="i-bi-toggle-on"
        color="blue"
        :tooltip="strings.ports.filters.boolean"
        data-chip="boolean"
    />
    <IconChip
        v-else-if="type === 'number'"
        icon="i-qt-chip-hash"
        color="blue"
        :tooltip="strings.ports.filters.number"
        data-chip="number"
    />
    <IconChip
        v-if="writable"
        icon="i-qt-chip-writable"
        color="cyan"
        :tooltip="strings.ports.writable"
        data-badge="W"
    />
    <IconChip
        v-if="virtual"
        icon="i-qt-chip-braces"
        color="magenta"
        :tooltip="strings.ports.virtual"
        data-badge="V"
    />
</template>
