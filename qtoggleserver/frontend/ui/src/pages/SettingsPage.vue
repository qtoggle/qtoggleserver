<script setup lang="ts">
import {
    effectsDisabled, mobileScreenMode, SCALING_FACTORS, scalingFactor, useTheme
} from '@/client-settings'
import type {MobileScreenMode, ThemeChoice} from '@/client-settings'
import FormSection from '@/components/FormSection.vue'
import PageContainer from '@/components/PageContainer.vue'
import MainDeviceForm from '@/components/settings/MainDeviceForm.vue'
import {config} from '@/config'
import {install, installAvailable} from '@/pwa'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'

const S = strings.settings
const data = useDataStore()
const theme = useTheme()

const themeItems = (['light', 'dark', 'auto'] as ThemeChoice[]).map(value => ({label: S.themes[value], value}))
const modeItems = (['auto', 'always', 'never'] as MobileScreenMode[])
    .map(value => ({label: S.mobileScreenModes[value], value}))
const scalingItems = SCALING_FACTORS.map(value => ({label: `${Math.round(value * 100)}%`, value}))
</script>

<template>
    <PageContainer>
        <MainDeviceForm v-if="data.mainDevice" :device="data.mainDevice">
            <FormSection :title="S.browser" :description="S.browserDescription" data-testid="browser-card">
                <UFormField :label="S.theme">
                    <USelect
                        v-model="theme"
                        :items="themeItems"
                        class="w-48"
                        data-testid="theme"
                    />
                </UFormField>
                <UFormField :label="S.mobileScreenMode">
                    <USelect
                        v-model="mobileScreenMode"
                        :items="modeItems"
                        class="w-48"
                        data-testid="mobile-mode"
                    />
                </UFormField>
                <UFormField :label="S.scalingFactor">
                    <USelect
                        v-model="scalingFactor"
                        :items="scalingItems"
                        class="w-48"
                        data-testid="scaling"
                    />
                </UFormField>
                <USwitch v-model="effectsDisabled" :label="S.effectsDisabled" data-testid="effects" />
                <UFormField v-if="installAvailable" :description="strings.pwa.installDescription">
                    <UButton
                        icon="i-bi-phone"
                        :label="strings.pwa.installApp"
                        color="neutral"
                        variant="outline"
                        data-testid="install"
                        @click="install"
                    />
                </UFormField>
                <UFormField :label="S.appVersion">
                    <span class="font-mono" data-testid="app-version">{{ config.version }}</span>
                </UFormField>
            </FormSection>
        </MainDeviceForm>
    </PageContainer>
</template>
