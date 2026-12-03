<script setup lang="ts">
import {computed, ref} from 'vue'

import type {DashboardNode} from '@/api/types'
import {nameToId, sortedChildren} from '@/dashboard/tree'
import {strings} from '@/strings'
import {searchRegExp} from '@/utils/search'

const props = defineProps<{nodes: DashboardNode[], path: string[]}>()

const search = ref('')
const items = computed(() => {
    const re = searchRegExp(search.value)
    return sortedChildren(props.nodes)
        .filter(node => !re || re.test(node.name))
        .map(node => ({node, to: `/dashboard/${[...props.path, nameToId(node.name)].join('/')}`}))
})
</script>

<template>
    <div class="mx-auto flex max-w-xl flex-col gap-3">
        <UInput
            v-if="nodes.length"
            v-model="search"
            icon="i-lucide-search"
            :placeholder="strings.dashboard.search"
            data-testid="dashboard-search"
        />
        <p v-if="!nodes.length" class="py-8 text-center text-muted">
            {{ strings.dashboard.empty }}
        </p>
        <p v-else-if="!items.length" class="py-8 text-center text-muted">
            {{ strings.dashboard.noMatches }}
        </p>
        <nav class="flex flex-col divide-y divide-default">
            <RouterLink
                v-for="item in items"
                :key="item.node.name"
                :to="item.to"
                class="flex items-center gap-3 rounded-md px-2 py-3 hover:bg-elevated"
                :data-node="item.node.name"
            >
                <UIcon
                    :name="item.node.type === 'group' ? 'i-lucide-folder' : 'i-lucide-layout-grid'"
                    class="size-5 text-muted"
                />
                <span>{{ item.node.name }}</span>
            </RouterLink>
        </nav>
    </div>
</template>
