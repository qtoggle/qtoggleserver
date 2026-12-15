<script setup lang="ts">
import {computed, ref} from 'vue'
import {useRouter} from 'vue-router'

import CardGrid from '@/components/CardGrid.vue'
import LinkCard from '@/components/LinkCard.vue'
import ListToolbar from '@/components/ListToolbar.vue'
import PageContainer from '@/components/PageContainer.vue'
import StatusDot from '@/components/ports/StatusDot.vue'
import {peripheralRows, rowSearchText} from '@/peripherals/peripherals'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {useListState} from '@/utils/list-state'
import {usePageActions} from '@/utils/page-actions'
import {searchRegExp} from '@/utils/search'
import {useDialogHistory} from '@/utils/dialog-history'

import AddPeripheralForm from './AddPeripheralForm.vue'

const t = strings.peripherals

const data = useDataStore()
const router = useRouter()
const search = useListState('peripherals:search', '')
const addOpen = ref(false)
useDialogHistory(() => addOpen.value, () => {
    addOpen.value = false
})
function openAdd(): void {
    addOpen.value = true
}
usePageActions(() => [
    {label: t.add, icon: 'i-bi-plus', button: 'primary', clearIcon: true, testid: 'add-peripheral', onSelect: openAdd}
])

const rows = computed(() => {
    const re = searchRegExp(search.value)

    return peripheralRows(Object.values(data.peripherals)).filter(row => !re || re.test(rowSearchText(row)))
})

function added(id: string): void {
    addOpen.value = false
    void router.push(`/peripherals/${encodeURIComponent(id)}`)
}
</script>

<template>
    <PageContainer>
        <ListToolbar>
            <template #search>
                <UInput
                    v-model="search"
                    icon="i-bi-search"
                    :placeholder="t.search"
                    class="w-full"
                    data-testid="peripheral-search"
                />
            </template>
        </ListToolbar>
        <UModal v-model:open="addOpen" :title="t.add">
            <template #body>
                <AddPeripheralForm @added="added" @cancel="addOpen = false" />
            </template>
        </UModal>
        <p v-if="!Object.keys(data.peripherals).length" class="py-8 text-muted" data-testid="no-peripherals">
            {{ t.none }}
        </p>
        <p v-else-if="!rows.length" class="py-8 text-muted">
            {{ t.noMatches }}
        </p>
        <CardGrid v-else data-testid="peripheral-table">
            <LinkCard
                v-for="row in rows"
                :key="row.id"
                :to="`/peripherals/${encodeURIComponent(row.id)}`"
                :data-peripheral="row.id"
            >
                <span class="flex items-center gap-2.5">
                    <StatusDot :status="row.status" />
                    <span class="flex min-h-10 min-w-0 flex-col justify-center">
                        <span class="truncate font-normal">{{ row.label }}</span>
                        <span v-if="row.label !== row.id" class="truncate text-xs text-muted">{{ row.id }}</span>
                    </span>
                </span>
                <span class="flex items-center gap-2 text-sm text-toned">
                    <UIcon name="i-bi-cpu" class="size-4 shrink-0 text-muted" />
                    <span class="truncate" :title="row.driver" data-cell="driver">{{ row.shortDriver }}</span>
                    <UBadge
                        v-if="row.static"
                        :label="t.static"
                        :title="t.staticTip"
                        color="neutral"
                        variant="subtle"
                        size="sm"
                        class="ml-auto shrink-0"
                        data-badge="static"
                    />
                </span>
            </LinkCard>
        </CardGrid>
    </PageContainer>
</template>
