<script setup lang="ts">
import type {DropdownMenuItem} from '@nuxt/ui'
import {computed} from 'vue'
import {useRoute, useRouter} from 'vue-router'

import {useSmallScreen} from '@/client-settings'
import StatusDot from '@/components/ports/StatusDot.vue'
import {SECTIONS, sectionOfRoute} from '@/sections'
import {strings} from '@/strings'
import {currentPageCrumbs, goUp, parentCrumb, type PageCrumb} from '@/utils/page-crumbs'

const route = useRoute()
const router = useRouter()
const small = useSmallScreen()

// Pages without a path of their own show the route's title, with their section's icon.
const crumbs = computed<PageCrumb[]>(() => {
    const own = currentPageCrumbs()
    if (own) {
        return own
    }
    const title = route.meta.title
    const section = SECTIONS.find(section => section.name === sectionOfRoute(route.name))
    return title ? [{label: title, icon: section?.icon}] : []
})
const current = computed(() => crumbs.value.at(-1))
const parent = computed(() => parentCrumb(crumbs.value))

// On a small screen, the parent's name opens the rest of the path.
const pathItems = computed<DropdownMenuItem[]>(() => crumbs.value.slice(0, -1).filter(crumb => crumb.to)
    .map(crumb => ({label: crumb.label, icon: crumb.icon, to: crumb.to})).reverse())
</script>

<template>
    <template v-if="!small">
        <h1 class="sr-only">
            {{ current?.label }}
        </h1>
        <UBreadcrumb :items="crumbs" data-testid="breadcrumbs">
            <template #item-label="{item}">
                <span :data-testid="item.testid" class="flex min-w-0 items-center gap-1.5">
                    <StatusDot v-if="item.status" :status="item.status" />
                    <span class="truncate" :title="item.label">{{ item.label }}</span>
                </span>
            </template>
        </UBreadcrumb>
    </template>
    <div v-else-if="current" class="flex min-w-0 items-center gap-1.5" data-testid="breadcrumbs">
        <UButton
            v-if="parent"
            icon="i-bi-arrow-left"
            color="neutral"
            variant="ghost"
            :aria-label="strings.pageBar.up"
            data-testid="up"
            @click="goUp(router, parent.to!)"
        />
        <div class="flex min-w-0 flex-col">
            <UDropdownMenu v-if="parent" :items="pathItems" :content="{align: 'start'}">
                <button
                    type="button"
                    class="flex min-w-0 items-center gap-1 text-left text-xs font-normal text-muted"
                    :aria-label="strings.pageBar.path"
                    data-testid="path"
                >
                    <span class="truncate" :title="parent.label">{{ parent.label }}</span>
                    <UIcon name="i-bi-chevron-down" class="size-3 shrink-0" />
                </button>
            </UDropdownMenu>
            <h1 class="flex min-w-0 items-center gap-1.5 leading-tight" :data-testid="current.testid">
                <StatusDot v-if="current.status" :status="current.status" />
                <span class="truncate" :title="current.label">{{ current.label }}</span>
            </h1>
        </div>
    </div>
</template>
