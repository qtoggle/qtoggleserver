<script setup lang="ts" generic="K extends string">
import {strings} from '@/strings'
import {formatText} from '@/utils/format'
import {pageScrolled} from '@/utils/top-bar'

const props = defineProps<{
    columns: {key: K, label: string, class: string}[]
    /** How far from the top it sticks: the height of the toolbar above it. */
    top: number
}>()

const sortKey = defineModel<K>('sortKey', {required: true})
const descending = defineModel<boolean>('descending', {required: true})

function sortBy(key: K): void {
    descending.value = sortKey.value === key ? !descending.value : false
    sortKey.value = key
}

function ariaSort(key: K): 'ascending' | 'descending' | 'none' {
    return sortKey.value !== key ? 'none' : descending.value ? 'descending' : 'ascending'
}
</script>

<template>
    <!-- The header row of a list's table, which sticks under the list's toolbar. Extra columns go in the slot. -->
    <thead
        class="sticky z-4 text-xs font-medium text-muted after:absolute after:inset-y-0 after:-z-1
            after:panel-wide after:border-b after:border-default after:bg-(--app-chrome)
            after:transition-shadow"
        :class="pageScrolled && 'after:shadow-[0_5px_8px_-5px_rgb(0_0_0/0.2)]'"
        :style="{top: `${props.top}px`}"
    >
        <tr>
            <th
                v-for="column in columns"
                :key="column.key"
                scope="col"
                class="p-0"
                :class="column.class"
                :aria-sort="ariaSort(column.key)"
            >
                <button
                    type="button"
                    class="flex w-full cursor-pointer items-center gap-1 rounded px-3 py-2 text-left font-medium
                        outline-0 outline-solid outline-primary/25 transition-[color,box-shadow,outline-width]
                        hover:text-highlighted focus-visible:outline-3 focus-visible:ring
                        focus-visible:ring-primary"
                    :class="sortKey === column.key ? 'text-highlighted' : ''"
                    :title="formatText(strings.lists.sortBy, {column: column.label})"
                    :data-testid="`sort-${column.key}`"
                    @click="sortBy(column.key)"
                >
                    <span :class="column.key === 'status' ? 'sr-only' : ''">{{ column.label }}</span>
                    <UIcon
                        :name="sortKey !== column.key ? 'i-bi-arrow-down-up'
                            : descending ? 'i-bi-arrow-down' : 'i-bi-arrow-up'"
                        class="size-4"
                        :class="sortKey === column.key ? '' : 'opacity-40'"
                    />
                </button>
            </th>
            <slot />
        </tr>
    </thead>
</template>
