<script setup lang="ts">
import type {ListView} from '@/client-settings'
import {strings} from '@/strings'

import TipButton from './TipButton.vue'

const view = defineModel<ListView>({required: true})
</script>

<template>
    <!-- Switches a list between cards and a table. It shows the view it switches to. -->
    <TipButton
        :tip="view === 'list' ? strings.lists.showCards : strings.lists.showList"
        :aria-label="view === 'list' ? strings.lists.showCards : strings.lists.showList"
        :icon="view === 'list' ? 'i-bi-grid' : 'i-bi-list-ul'"
        color="neutral"
        variant="outline"
        data-testid="view-button"
        @click="view = view === 'list' ? 'cards' : 'list'"
    />
</template>
