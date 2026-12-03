<script setup lang="ts">
import {computed, ref} from 'vue'
import {useRouter} from 'vue-router'

import StatusDot from '@/components/ports/StatusDot.vue'
import {peripheralRows, rowSearchText} from '@/peripherals/peripherals'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {searchRegExp} from '@/utils/search'
import {useDialogHistory} from '@/utils/dialog-history'

import AddPeripheralForm from './AddPeripheralForm.vue'

const t = strings.peripherals

const data = useDataStore()
const router = useRouter()
const search = ref('')
const addOpen = ref(false)
useDialogHistory(() => addOpen.value, () => {
    addOpen.value = false
})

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
    <div class="mx-auto flex w-full max-w-4xl flex-col gap-3">
        <div class="flex flex-wrap items-center gap-x-4 gap-y-3">
            <UInput
                v-model="search"
                icon="i-lucide-search"
                :placeholder="t.search"
                class="min-w-48 flex-1"
                data-testid="peripheral-search"
            />
            <UModal v-model:open="addOpen" :title="t.add">
                <UButton icon="i-lucide-plus" :label="t.add" data-testid="add-peripheral" />
                <template #body>
                    <AddPeripheralForm @added="added" @cancel="addOpen = false" />
                </template>
            </UModal>
        </div>
        <p
            v-if="!Object.keys(data.peripherals).length"
            class="py-8 text-center text-muted"
            data-testid="no-peripherals"
        >
            {{ t.none }}
        </p>
        <p v-else-if="!rows.length" class="py-8 text-center text-muted">
            {{ t.noMatches }}
        </p>
        <div v-else data-testid="peripheral-table">
            <div
                class="hidden grid-cols-[minmax(0,2fr)_minmax(0,1.5fr)] gap-4 px-2 pb-2 text-xs font-medium text-muted
                    md:grid"
            >
                <span>{{ t.columns.peripheral }}</span>
                <span>{{ t.columns.driver }}</span>
            </div>
            <nav class="flex flex-col divide-y divide-default border-t border-default">
                <RouterLink
                    v-for="row in rows"
                    :key="row.id"
                    :to="`/peripherals/${encodeURIComponent(row.id)}`"
                    class="flex items-center gap-3 rounded-md px-2 py-3 hover:bg-elevated
                        md:grid md:grid-cols-[minmax(0,2fr)_minmax(0,1.5fr)] md:gap-4"
                    :data-peripheral="row.id"
                >
                    <span class="flex min-w-0 flex-1 items-center gap-3">
                        <StatusDot :status="row.status" />
                        <span class="flex min-w-0 flex-col">
                            <span class="truncate">{{ row.label }}</span>
                            <span v-if="row.label !== row.id" class="truncate text-xs text-muted">{{ row.id }}</span>
                            <span class="truncate text-xs text-muted md:hidden">{{ row.shortDriver }}</span>
                        </span>
                    </span>
                    <span class="hidden truncate md:block" :title="row.driver" data-cell="driver">
                        {{ row.shortDriver }}
                    </span>
                </RouterLink>
            </nav>
        </div>
    </div>
</template>
