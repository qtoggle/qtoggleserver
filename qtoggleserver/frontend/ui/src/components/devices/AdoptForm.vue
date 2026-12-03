<script setup lang="ts">
import {computed, ref} from 'vue'

import {
    adoptErrors, CUSTOM_PASSWORD_PREF, MAX_KEY_LENGTH, MAX_PASSWORD_LENGTH, MAX_SSID_LENGTH, TARGET_KEY_PREF,
    TARGET_SSID_PREF, USE_CUSTOM_PASSWORD_PREF, USE_IP_ADDRESSES_PREF
} from '@/devices/discover'
import type {AdoptSettings} from '@/devices/discover'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'

const emit = defineEmits<{submit: [settings: AdoptSettings], cancel: []}>()

const t = strings.devices.discover.form

const data = useDataStore()

// The old UI offered the hub's own network, and kept the choices as prefs.
const pref = (path: string[], fallback: unknown): unknown => data.getPref(path) ?? fallback
const ssid = ref(String(pref(TARGET_SSID_PREF, data.mainDevice?.wifi_ssid ?? '')))
const key = ref(String(pref(TARGET_KEY_PREF, data.mainDevice?.wifi_key ?? '')))
const useIpAddresses = ref(pref(USE_IP_ADDRESSES_PREF, false) === true)
const useCustomPassword = ref(pref(USE_CUSTOM_PASSWORD_PREF, false) === true)
const customPassword = ref(String(pref(CUSTOM_PASSWORD_PREF, '')))
const touched = ref(false)

const settings = computed<AdoptSettings>(() => ({
    ssid: ssid.value, key: key.value, useIpAddresses: useIpAddresses.value,
    useCustomPassword: useCustomPassword.value, customPassword: customPassword.value
}))
const errors = computed(() => adoptErrors(settings.value, !!data.mainDevice?.admin_password))

function submit(): void {
    touched.value = true
    if (errors.value.length) {
        return
    }
    data.setPref(TARGET_SSID_PREF, ssid.value)
    data.setPref(TARGET_KEY_PREF, key.value)
    data.setPref(USE_IP_ADDRESSES_PREF, useIpAddresses.value)
    data.setPref(USE_CUSTOM_PASSWORD_PREF, useCustomPassword.value)
    data.setPref(CUSTOM_PASSWORD_PREF, customPassword.value)
    // The page may reload the prefs right after adopting, so save them now.
    data.flushSaves()
    emit('submit', settings.value)
}
</script>

<template>
    <form class="flex flex-col gap-4" data-testid="adopt-form" @submit.prevent="submit">
        <UFormField
            :label="t.ssid"
            :description="t.ssidDescription"
            :error="touched && errors.includes('ssid') ? t.ssidRequired : undefined"
            required
        >
            <UInput
                v-model="ssid"
                :maxlength="MAX_SSID_LENGTH"
                autocomplete="off"
                class="w-full"
                data-testid="adopt-ssid"
            />
        </UFormField>
        <UFormField :label="t.key" :description="t.keyDescription">
            <UInput
                v-model="key"
                type="password"
                :maxlength="MAX_KEY_LENGTH"
                autocomplete="off"
                class="w-full"
                data-testid="adopt-key"
            />
        </UFormField>
        <UCheckbox
            v-model="useIpAddresses"
            :label="t.useIpAddresses"
            :description="t.useIpAddressesDescription"
            data-testid="adopt-use-ip"
        />
        <UCheckbox
            v-model="useCustomPassword"
            :label="t.useCustomPassword"
            :description="t.useCustomPasswordDescription"
            data-testid="adopt-use-custom-password"
        />
        <UFormField
            v-if="useCustomPassword"
            :label="t.customPassword"
            :error="touched && errors.includes('customPassword') ? t.customPasswordRequired : undefined"
            required
        >
            <UInput
                v-model="customPassword"
                type="password"
                :maxlength="MAX_PASSWORD_LENGTH"
                autocomplete="off"
                class="w-full"
                data-testid="adopt-custom-password"
            />
        </UFormField>
        <UAlert
            v-if="errors.includes('adminPassword')"
            color="warning"
            variant="subtle"
            icon="i-lucide-triangle-alert"
            :description="t.noAdminPassword"
            data-testid="adopt-no-admin-password"
        />
        <div class="flex justify-end gap-2">
            <UButton
                :label="t.cancel"
                color="neutral"
                variant="ghost"
                @click="emit('cancel')"
            />
            <UButton
                type="submit"
                :label="t.submit"
                :disabled="errors.includes('adminPassword')"
                data-testid="adopt-submit"
            />
        </div>
    </form>
</template>
