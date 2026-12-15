<script setup lang="ts">
import type {DropdownMenuItem} from '@nuxt/ui'
import {computed} from 'vue'

import {useSmallScreen} from '@/client-settings'
import TipButton from '@/components/TipButton.vue'
import {strings} from '@/strings'
import {arrangeActions, currentPageActions, type PageAction} from '@/utils/page-actions'

const small = useSmallScreen()

const arranged = computed(() => arrangeActions(currentPageActions() ?? [], small.value))
const menuItems = computed(() => arranged.value.menu.map(group => group.map(menuItem)))

function menuItem(action: PageAction): DropdownMenuItem {
    // The test id is passed through to the menu item, so tests can find it.
    const attrs = {'data-testid': action.testid}
    return {
        label: action.label,
        icon: action.icon,
        to: action.to,
        disabled: action.disabled,
        color: action.danger ? 'error' : undefined,
        onSelect: action.onSelect,
        ...attrs
    }
}
</script>

<template>
    <!-- 36px high, like the bar's other buttons. Small screens show icons only, with the label as a tip. -->
    <TipButton
        v-for="action in arranged.buttons"
        :key="action.testid"
        :tip="small ? action.label : undefined"
        :icon="action.icon"
        :label="small ? undefined : action.label"
        :aria-label="action.label"
        :to="action.to"
        :disabled="action.disabled"
        :color="action.button"
        :variant="action.button === 'primary' ? 'solid' : 'ghost'"
        :class="small ? 'p-2.5' : 'px-3 py-2'"
        :data-testid="action.testid"
        @click="action.onSelect?.()"
    />
    <!-- A plain tooltip, shown on hover only: the menu opens as soon as a finger touches the button. -->
    <UDropdownMenu v-if="menuItems.length" :items="menuItems" :content="{align: 'end'}">
        <UTooltip :text="strings.pageBar.more">
            <UButton
                icon="i-bi-three-dots-vertical"
                color="neutral"
                variant="ghost"
                class="p-2.5"
                :aria-label="strings.pageBar.more"
                data-testid="page-menu"
            />
        </UTooltip>
    </UDropdownMenu>
</template>
