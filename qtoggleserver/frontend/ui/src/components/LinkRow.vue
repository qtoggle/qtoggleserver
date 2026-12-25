<script setup lang="ts">
import type {RouteLocationRaw} from 'vue-router'
import {useRouter} from 'vue-router'

const props = defineProps<{
    to: RouteLocationRaw
    label: string
    /** A second line, such as the id. */
    subLabel?: string | null
}>()

const router = useRouter()
</script>

<template>
    <!-- A table row that opens a page: a mark, the name, then the cells of the default slot. -->
    <tr class="row-interactive cursor-pointer" @click="router.push(props.to)">
        <td class="px-3 py-3">
            <!-- One width for icons and dots, so they line up. -->
            <span class="flex size-4 items-center justify-center">
                <slot name="mark" />
            </span>
        </td>
        <td class="min-w-0 px-3 py-3">
            <!-- A tighter line height for the name, so the gaps between the lines come out even. -->
            <div class="flex min-h-10 min-w-0 flex-col justify-center gap-1">
                <RouterLink
                    :to="to"
                    class="block truncate rounded leading-5 font-normal outline-0 outline-solid
                        outline-primary/25 transition-[color,box-shadow,outline-width] focus-visible:outline-3
                        focus-visible:ring focus-visible:ring-primary"
                    @click.stop
                >
                    {{ label }}
                </RouterLink>
                <span v-if="subLabel" class="block truncate text-xs text-muted">{{ subLabel }}</span>
                <slot name="below" />
            </div>
        </td>
        <slot />
    </tr>
</template>
