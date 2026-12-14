<script setup lang="ts">
import {computed} from 'vue'

import type {DashboardNode} from '@/api/types'
import CardGrid from '@/components/CardGrid.vue'
import LinkCard from '@/components/LinkCard.vue'
import ListToolbar from '@/components/ListToolbar.vue'
import PageContainer from '@/components/PageContainer.vue'
import StarIcon from '@/components/StarIcon.vue'
import {nodeMeta} from '@/dashboard/meta'
import {DEFAULT_PANEL_PREF, defaultPanelPath, nameToId, sortedChildren} from '@/dashboard/tree'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {useListState} from '@/utils/list-state'
import {searchRegExp} from '@/utils/search'

const props = defineProps<{nodes: DashboardNode[], path: string[]}>()

const data = useDataStore()
const search = useListState(`dashboard:${props.path.join('/')}:search`, '')
const defaultPath = computed(() => defaultPanelPath(data.panels, data.getPref(DEFAULT_PANEL_PREF))?.join('/'))
const items = computed(() => {
    const re = searchRegExp(search.value)
    return sortedChildren(props.nodes)
        .filter(node => !re || re.test(node.name))
        .map((node) => {
            const ids = [...props.path, nameToId(node.name)]
            const key = ids.join('/')
            return {node, meta: nodeMeta(node), to: `/dashboard/${key}`, ids, isDefault: key === defaultPath.value}
        })
})

function setDefault(ids: string[]): void {
    data.setPref(DEFAULT_PANEL_PREF, ids)
}
</script>

<template>
    <PageContainer>
        <ListToolbar v-if="nodes.length" scrolls>
            <template #search>
                <UInput
                    v-model="search"
                    icon="i-bi-search"
                    :placeholder="strings.dashboard.search"
                    class="w-full"
                    data-testid="dashboard-search"
                />
            </template>
        </ListToolbar>
        <p v-if="!nodes.length" class="py-8 text-muted">
            {{ strings.dashboard.empty }}
        </p>
        <p v-else-if="!items.length" class="py-8 text-muted">
            {{ strings.dashboard.noMatches }}
        </p>
        <CardGrid v-else dense>
            <LinkCard
                v-for="item in items"
                :key="item.node.name"
                :to="item.to"
                :data-node="item.node.name"
            >
                <span class="flex items-center gap-3" :class="item.node.type === 'panel' ? 'pr-8' : ''">
                    <span
                        class="flex size-9 shrink-0 items-center justify-center rounded-md"
                        :class="item.node.type === 'group'
                            ? 'bg-warning/15 text-warning' : 'bg-primary/10 text-primary'"
                        :data-kind="item.node.type"
                    >
                        <UIcon :name="item.node.type === 'group' ? 'i-bi-folder-fill' : 'i-bi-grid'" class="size-4" />
                    </span>
                    <span class="min-w-0 truncate font-normal">{{ item.node.name }}</span>
                </span>
                <span class="text-xs text-muted" data-testid="node-meta">{{ item.meta }}</span>
                <template v-if="item.node.type === 'panel'" #corner>
                    <UTooltip
                        :text="item.isDefault ? strings.dashboard.isDefaultTip : strings.dashboard.setDefaultTip"
                    >
                        <UButton
                            :color="item.isDefault ? 'primary' : 'neutral'"
                            variant="soft"
                            size="sm"
                            :aria-label="item.isDefault ? strings.dashboard.isDefault : strings.dashboard.setDefault"
                            :aria-pressed="item.isDefault"
                            data-testid="default-star"
                            :data-default="item.isDefault"
                            @click="setDefault(item.ids)"
                        >
                            <StarIcon :filled="item.isDefault" />
                        </UButton>
                    </UTooltip>
                </template>
            </LinkCard>
        </CardGrid>
    </PageContainer>
</template>
