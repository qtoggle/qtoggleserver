<script setup lang="ts">
import {computed} from 'vue'
import {useRoute, useRouter} from 'vue-router'

import {useSmallScreen} from '@/client-settings'
import StatusDot from '@/components/ports/StatusDot.vue'
import TipButton from '@/components/TipButton.vue'
import {SECTIONS, sectionOfRoute} from '@/sections'
import {strings} from '@/strings'
import {formatText} from '@/utils/format'
import {crumbStatus, currentPageCrumbs, goUp, parentCrumb, type PageCrumb} from '@/utils/page-crumbs'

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
const currentTitle = computed(() => current.value && (current.value.title ?? current.value.label))
const status = computed(() => crumbStatus(crumbs.value))
const parent = computed(() => parentCrumb(crumbs.value))
</script>

<template>
    <template v-if="!small">
        <h1 class="sr-only">
            {{ currentTitle }}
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
        <TipButton
            v-if="parent"
            :tip="formatText(strings.pageBar.back, {name: parent.label})"
            icon="i-bi-arrow-left"
            class="p-2.5"
            color="neutral"
            variant="ghost"
            :aria-label="strings.pageBar.up"
            data-testid="up"
            @click="goUp(router, parent.to!)"
        />
        <h1 class="flex min-w-0 items-center gap-1.5" :data-testid="current.testid">
            <StatusDot v-if="status" :status="status" />
            <span class="truncate" :title="currentTitle">{{ currentTitle }}</span>
        </h1>
    </div>
</template>
