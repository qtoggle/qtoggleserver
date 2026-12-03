<script setup lang="ts">
import {computed, ref} from 'vue'

import {postSlaveDevice} from '@/api/endpoints'
import {APIError} from '@/api/errors'
import {config} from '@/config'
import {addDeviceBody, isValidDeviceUrl, parseDeviceUrl, retryAddress} from '@/devices/add-device'
import type {DeviceAddress} from '@/devices/add-device'
import {expectEvent} from '@/sync/expected'
import {strings} from '@/strings'

const emit = defineEmits<{added: [name: string], cancel: [], discover: []}>()

const t = strings.devices.addForm

const url = ref('http://')
const password = ref('')
const busy = ref(false)
const apiError = ref<string | null>(null)

const urlError = computed(() => url.value.trim() && !isValidDeviceUrl(url.value.trim()) ? t.urlInvalid : null)
const valid = computed(() => !!url.value.trim() && !urlError.value)

/** Add the device; a URL without a path that is not a qToggle device is tried again with `/api`. */
async function add(address: DeviceAddress): Promise<string | undefined> {
    const expected = expectEvent('slave-device-add', {
        scheme: address.scheme, host: address.host, port: address.port, path: address.path + address.search
    })
    try {
        const response = await postSlaveDevice(addDeviceBody(address, password.value))
        return (response as {name?: string} | null)?.name
    }
    catch (e) {
        expected.cancel()
        const retry = retryAddress(address, e)
        if (retry) {
            return add(retry)
        }
        throw e
    }
}

async function submit(): Promise<void> {
    if (!valid.value || busy.value) {
        return
    }
    busy.value = true
    apiError.value = null
    try {
        const name = await add(parseDeviceUrl(url.value.trim()))
        emit('added', name ?? '')
    }
    catch (e) {
        apiError.value = e instanceof APIError ? e.pretty : String(e)
    }
    finally {
        busy.value = false
    }
}
</script>

<template>
    <form
        autocomplete="off"
        class="flex flex-col gap-4"
        data-testid="add-device-form"
        @submit.prevent="submit"
    >
        <UFormField :label="t.url" :error="urlError ?? undefined" required>
            <UInput
                v-model="url"
                :placeholder="t.urlPlaceholder"
                class="w-full"
                autofocus
                autocomplete="off"
                data-testid="add-device-url"
            />
        </UFormField>
        <UFormField :label="t.password">
            <UInput
                v-model="password"
                type="password"
                autocomplete="new-password"
                class="w-full"
                data-testid="add-device-password"
            />
        </UFormField>
        <p v-if="apiError" class="text-sm text-error" data-testid="add-device-error">
            {{ apiError }}
        </p>
        <div class="flex justify-end gap-2">
            <UButton
                :label="t.cancel"
                color="neutral"
                variant="outline"
                @click="emit('cancel')"
            />
            <UButton
                v-if="config.discover_enabled"
                :label="t.discover"
                color="neutral"
                variant="outline"
                icon="i-bi-broadcast"
                data-testid="add-device-discover"
                @click="emit('discover')"
            />
            <UButton
                type="submit"
                :label="t.submit"
                :disabled="!valid"
                :loading="busy"
                data-testid="add-device-submit"
            />
        </div>
    </form>
</template>
