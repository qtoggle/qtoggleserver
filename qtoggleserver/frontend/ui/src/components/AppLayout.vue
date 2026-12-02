<script setup lang="ts">
import type {NavigationMenuItem} from '@nuxt/ui'
import {computed} from 'vue'
import {RouterView, useRoute} from 'vue-router'

import LogoutButton from '@/components/LogoutButton.vue'
import {config} from '@/config'
import {requiredLevel} from '@/router/access'
import {SECTIONS} from '@/sections'
import {useSessionStore} from '@/stores/session'
import {strings} from '@/strings'

const session = useSessionStore()
const route = useRoute()

// Sections above the user's level are left out of the menu, as in the old UI.
const items = computed<NavigationMenuItem[]>(() => SECTIONS
    .filter(section => session.accessLevel >= section.minLevel)
    .map(section => ({label: section.title, icon: section.icon, to: section.path})))

const authorized = computed(() => session.accessLevel >= requiredLevel(route))
</script>

<template>
    <UDashboardGroup storage="local" storage-key="qtoggleserver-ui">
        <UDashboardSidebar collapsible :ui="{footer: 'flex-col items-stretch gap-1'}">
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
                <UDashboardNavbar :title="route.meta.title" />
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
