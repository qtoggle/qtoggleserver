<script setup lang="ts">
import type {NavigationMenuItem} from '@nuxt/ui'
import {computed} from 'vue'
import {RouterView, useRoute, useRouter} from 'vue-router'

import {mobileScreenMode} from '@/client-settings'
import AccountMenu from '@/components/AccountMenu.vue'
import StatusIndicator from '@/components/StatusIndicator.vue'
import {requiredLevel} from '@/router/access'
import {usePageKey} from '@/router/page-key'
import {SCROLL_CLASS} from '@/router/scroll'
import {SECTIONS, sectionOfRoute} from '@/sections'
import {useConnectionStore} from '@/stores/connection'
import {useDataStore} from '@/stores/data'
import {useSessionStore} from '@/stores/session'
import {strings} from '@/strings'

const session = useSessionStore()
const connection = useConnectionStore()
const data = useDataStore()
const route = useRoute()
const pageKey = usePageKey(useRouter())

// Sections above the user's level are left out of the menu, as in the old UI.
const items = computed<NavigationMenuItem[]>(() => SECTIONS
    .filter(section => session.accessLevel >= section.minLevel)
    .map(section => ({
        label: section.title,
        icon: section.icon,
        to: section.path,
        active: sectionOfRoute(route.name) === section.name
    })))

// The layout switches through Tailwind's `lg` classes; "always" and "never" override them.
const sidebarUi = computed(() => {
    switch (mobileScreenMode.value) {
        case 'always':
            return {root: 'lg:hidden', content: 'lg:flex', overlay: 'lg:block'}
        case 'never':
            return {root: 'flex', content: 'hidden', overlay: 'hidden'}
        default:
            return {}
    }
})
const toggleClass = computed(() => ({always: 'lg:inline-flex', never: 'hidden', auto: ''})[mobileScreenMode.value])
const collapseClass = computed(() => ({always: 'lg:hidden', never: 'flex', auto: ''})[mobileScreenMode.value])

const authorized = computed(() => session.accessLevel >= requiredLevel(route))
</script>

<template>
    <UDashboardGroup storage="local" storage-key="qtoggleserver-ui">
        <!-- Folding and unfolding slide the width; the labels are clipped meanwhile.
             8px gaps on all sides, folded or not, so the icons don't move. The top is 1px short: the menu draws its
             highlight 1px inside its links. -->
        <UDashboardSidebar
            id="main"
            collapsible
            :ui="{
                body: 'px-2 pt-[calc(--spacing(2)-1px)]',
                footer: 'flex-col items-stretch px-2 pb-2',
                ...sidebarUi,
                root: ['overflow-hidden motion-safe:transition-[width] duration-200 ease-out', sidebarUi.root]
            }"
        >
            <template #default="{collapsed}">
                <UNavigationMenu
                    :items="items"
                    orientation="vertical"
                    :collapsed="collapsed"
                    tooltip
                    data-testid="menu"
                />
            </template>
            <template #footer="{collapsed}">
                <AccountMenu :collapsed="collapsed" />
            </template>
        </UDashboardSidebar>

        <UDashboardPanel :ui="{body: SCROLL_CLASS}">
            <template #header>
                <UDashboardNavbar :title="route.meta.title" :toggle="{class: toggleClass}">
                    <!-- Folds the sidebar to its icons; the browser keeps the choice. -->
                    <template #leading>
                        <UDashboardSidebarCollapse :class="collapseClass" data-testid="sidebar-collapse" />
                    </template>
                    <template #right>
                        <StatusIndicator />
                    </template>
                </UDashboardNavbar>
                <!-- Only after the fast retries fail, so short blips don't flash it, as in the old UI. -->
                <UAlert
                    v-if="connection.status === 'disconnected' && connection.retrySeconds > 1"
                    :title="strings.reconnecting"
                    :description="connection.error?.pretty"
                    color="warning"
                    variant="subtle"
                    icon="i-bi-wifi-off"
                    class="rounded-none"
                    data-testid="reconnect-banner"
                />
            </template>
            <template #body>
                <p v-if="!authorized" class="py-16 text-center text-muted" data-testid="not-authorized">
                    {{ strings.notAuthorized }}
                </p>
                <!-- Neither a snapshot nor the server's data is here yet. -->
                <div
                    v-else-if="!data.loaded"
                    class="flex items-center justify-center gap-2 py-16 text-muted"
                    data-testid="loading"
                >
                    <UIcon name="i-bi-arrow-repeat" class="animate-spin" />
                    {{ strings.loadingData }}
                </div>
                <!-- A new page fades in. Query-only changes keep the page mounted. -->
                <RouterView v-else v-slot="{Component}">
                    <Transition name="page">
                        <component :is="Component" :key="pageKey" />
                    </Transition>
                </RouterView>
            </template>
        </UDashboardPanel>
    </UDashboardGroup>
</template>
