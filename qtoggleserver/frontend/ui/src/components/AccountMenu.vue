<script setup lang="ts">
import type {DropdownMenuItem} from '@nuxt/ui'
import {computed, ref} from 'vue'

import {AccessLevel} from '@/api/access'
import type {ThemeChoice} from '@/client-settings'
import {useTheme} from '@/client-settings'
import {uiBase} from '@/config'
import {useSessionStore} from '@/stores/session'
import {strings} from '@/strings'

defineProps<{collapsed?: boolean}>()

const session = useSessionStore()
const theme = useTheme()
const busy = ref(false)

// Passed through to the menu item, so tests can find it.
const LOGOUT_ATTRS = {'data-testid': 'logout'}
const THEME_ICONS: Record<ThemeChoice, string> = {
    light: 'i-bi-sun',
    dark: 'i-bi-moon',
    auto: 'i-bi-circle-half'
}

const levelName = computed(() => strings.login.levels[session.accessLevel] ?? '')
// The icon's color shows the access level, as the old UI's key did.
const levelColor = computed(() => {
    switch (session.accessLevel) {
        case AccessLevel.Admin:
            return 'text-error'
        case AccessLevel.Normal:
            return 'text-primary'
        default:
            return 'text-muted'
    }
})

async function logout(): Promise<void> {
    busy.value = true
    await session.logout()
    // A full reload leaves no state of the old session behind.
    window.location.assign(uiBase)
}

const items = computed<DropdownMenuItem[][]>(() => [
    [
        {type: 'label', label: strings.settings.theme},
        ...(['light', 'dark', 'auto'] as ThemeChoice[]).map((value): DropdownMenuItem => ({
            label: strings.settings.themes[value],
            icon: THEME_ICONS[value],
            type: 'checkbox',
            checked: theme.value === value,
            onUpdateChecked: () => {
                theme.value = value
            }
        }))
    ],
    [{
        label: strings.login.logout,
        icon: 'i-bi-box-arrow-right',
        color: 'error',
        disabled: busy.value,
        ...LOGOUT_ATTRS,
        onSelect: logout
    } as DropdownMenuItem]
])
</script>

<template>
    <UDropdownMenu
        :items="items"
        :content="{side: 'top', align: 'start'}"
        :ui="{content: 'min-w-56 w-(--reka-dropdown-menu-trigger-width)'}"
    >
        <!-- Its icon stays in place when the sidebar folds, in line with the menu icons. -->
        <UButton
            color="neutral"
            :variant="collapsed ? 'ghost' : 'outline'"
            :block="!collapsed"
            :square="collapsed"
            :class="collapsed ? 'self-start px-2.5 py-[15px]' : 'justify-start gap-2 px-2.5'"
            :title="session.username ?? undefined"
            data-testid="account-menu"
        >
            <UIcon name="i-bi-person-circle" class="size-4 shrink-0" :class="levelColor" />
            <span v-if="!collapsed" class="flex min-w-0 flex-1 flex-col text-left leading-4.5">
                <span class="truncate font-medium text-highlighted" data-testid="account-name">
                    {{ session.username ?? levelName }}
                </span>
                <span v-if="session.username" class="truncate text-xs text-muted">{{ levelName }}</span>
            </span>
            <UIcon v-if="!collapsed" name="i-bi-three-dots" class="size-4 shrink-0 text-muted" />
        </UButton>
    </UDropdownMenu>
</template>
