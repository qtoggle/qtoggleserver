<script setup lang="ts">
import type {NavigationMenuItem} from '@nuxt/ui'
import {computed} from 'vue'
import {RouterView, useRoute} from 'vue-router'

import {mobileScreenMode} from '@/client-settings'
import LogoutButton from '@/components/LogoutButton.vue'
import StatusIndicator from '@/components/StatusIndicator.vue'
import {config} from '@/config'
import {requiredLevel} from '@/router/access'
import {SECTIONS} from '@/sections'
import {useConnectionStore} from '@/stores/connection'
import {useSessionStore} from '@/stores/session'
import {strings} from '@/strings'

const session = useSessionStore()
const connection = useConnectionStore()
const route = useRoute()

// Sections above the user's level are left out of the menu, as in the old UI.
const items = computed<NavigationMenuItem[]>(() => SECTIONS
    .filter(section => session.accessLevel >= section.minLevel)
    .map(section => ({label: section.title, icon: section.icon, to: section.path})))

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

const authorized = computed(() => session.accessLevel >= requiredLevel(route))
</script>

<template>
    <UDashboardGroup storage="local" storage-key="qtoggleserver-ui">
        <UDashboardSidebar collapsible :ui="{footer: 'flex-col items-stretch gap-1', ...sidebarUi}">
            <template #header="{collapsed}">
                <span v-if="!collapsed" class="truncate font-semibold">{{ config.display_name }}</span>
            </template>
            <template #default="{collapsed}">
                <UNavigationMenu
                    :items="items"
                    orientation="vertical"
                    :collapsed="collapsed"
                    data-testid="menu"
                />
            </template>
            <template #footer>
                <UColorModeButton />
                <LogoutButton />
            </template>
        </UDashboardSidebar>

        <UDashboardPanel>
            <template #header>
                <UDashboardNavbar :title="route.meta.title" :toggle="{class: toggleClass}">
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
                    icon="i-lucide-wifi-off"
                    class="rounded-none"
                    data-testid="reconnect-banner"
                />
            </template>
            <template #body>
                <RouterView v-if="authorized" />
                <p v-else class="py-16 text-center text-muted" data-testid="not-authorized">
                    {{ strings.notAuthorized }}
                </p>
            </template>
        </UDashboardPanel>
    </UDashboardGroup>
</template>
