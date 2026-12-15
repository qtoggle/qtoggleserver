<script setup lang="ts">
import type {NavigationMenuItem} from '@nuxt/ui'
import {useEventListener} from '@vueuse/core'
import {computed} from 'vue'
import {RouterView, useRoute, useRouter} from 'vue-router'

import {mobileScreenMode} from '@/client-settings'
import AccountMenu from '@/components/AccountMenu.vue'
import PageActions from '@/components/PageActions.vue'
import PageBar from '@/components/PageBar.vue'
import SidebarCollapse from '@/components/SidebarCollapse.vue'
import StatusIndicator from '@/components/StatusIndicator.vue'
import {requiredLevel} from '@/router/access'
import {usePageKey} from '@/router/page-key'
import {SCROLL_CLASS} from '@/router/scroll'
import {SECTIONS, sectionOfRoute} from '@/sections'
import {useConnectionStore} from '@/stores/connection'
import {useDataStore} from '@/stores/data'
import {useSessionStore} from '@/stores/session'
import {strings} from '@/strings'
import {currentPageCrumbs, parentCrumb} from '@/utils/page-crumbs'
import {pageScrolled, topBarExtended} from '@/utils/top-bar'
import {useTrickle} from '@/utils/trickle'

const session = useSessionStore()
const connection = useConnectionStore()
const syncProgress = useTrickle(() => connection.busy)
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
// Deep pages show Up in its place, as on Android and in the old UI.
const deepPage = computed(() => Boolean(parentCrumb(currentPageCrumbs() ?? [])))
const toggleClass = computed(() => deepPage.value
    ? 'hidden'
    : ({always: 'lg:inline-flex', never: 'hidden', auto: ''})[mobileScreenMode.value])
const collapseClass = computed(() => ({always: 'lg:hidden', never: 'flex', auto: ''})[mobileScreenMode.value])

const authorized = computed(() => session.accessLevel >= requiredLevel(route))

// A shadow under the bar while the page is scrolled, as in the old UI. Sticky rows under the bar draw it instead.
useEventListener(document, 'scroll', (event: Event) => {
    const target = event.target as HTMLElement
    if (target.classList?.contains(SCROLL_CLASS)) {
        pageScrolled.value = target.scrollTop > 0
    }
}, {capture: true, passive: true})
</script>

<template>
    <UDashboardGroup storage="local" storage-key="qtoggleserver-ui">
        <!-- Folding and unfolding slide the width; the labels are clipped meanwhile.
             8px gaps on all sides, folded or not, so the icons don't move. The top is 1px short: the menu draws its
             highlight 1px inside its links. -->
        <UDashboardSidebar
            id="main"
            collapsible
            :toggle="{class: 'p-2.5', icon: 'i-bi-x-lg'}"
            :ui="{
                header: 'px-2 pt-px sm:px-2',
                body: 'px-2 sm:px-2 pt-[calc(--spacing(2)-1px)]',
                footer: 'flex-col items-stretch px-2 sm:px-2 pb-2',
                ...sidebarUi,
                root: ['overflow-hidden motion-safe:transition-[width]', sidebarUi.root]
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

        <UDashboardPanel :ui="{body: `${SCROLL_CLASS} @container`}">
            <template #header>
                <!-- The page's path is the title. PageBar holds the heading, so the title element is a plain one.
                     Its 36px buttons and the phone menu's get 8px on all sides, like the sidebar's links. -->
                <UDashboardNavbar
                    :as="{title: 'div'}"
                    :toggle="{class: ['p-2.5', toggleClass]}"
                    class="px-2 transition-shadow sm:px-2"
                    :class="pageScrolled && !topBarExtended() && 'relative z-10 shadow-[0_5px_8px_-5px_rgb(0_0_0/0.2)]'"
                    data-testid="top-bar"
                >
                    <!-- Folds the sidebar to its icons; the browser keeps the choice. -->
                    <template #leading>
                        <SidebarCollapse :class="['p-2.5', collapseClass]" data-testid="sidebar-collapse" />
                    </template>
                    <template #title>
                        <PageBar />
                    </template>
                    <template #right>
                        <StatusIndicator />
                        <PageActions />
                    </template>
                </UDashboardNavbar>
                <!-- Requests in flight, along the bar's bottom border. It creeps up while they last, then fills. -->
                <div class="relative">
                    <div
                        v-if="syncProgress !== null"
                        role="progressbar"
                        :aria-label="strings.status.syncing"
                        aria-valuemin="0"
                        aria-valuemax="100"
                        :aria-valuenow="Math.round(syncProgress)"
                        class="absolute inset-x-0 -top-px z-20 h-0.5 transition-opacity duration-200
                            motion-reduce:transition-none"
                        :class="syncProgress === 100 && 'opacity-0 delay-200'"
                        data-testid="sync-line"
                    >
                        <div
                            class="h-full bg-primary transition-[width] duration-200 ease-out
                                motion-reduce:transition-none"
                            :style="{width: `${syncProgress}%`}"
                        />
                    </div>
                </div>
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
