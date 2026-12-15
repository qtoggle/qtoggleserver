<script setup lang="ts">
import {computed} from 'vue'

import type {Attrdef} from '@/attrdefs/types'
import SegmentedControl from '@/components/SegmentedControl.vue'
import {MAX_KEY_LENGTH, MAX_SSID_LENGTH} from '@/devices/discover'
import type {WifiCurrent, WifiValue} from '@/devices/wifi'
import {isConnected, wifiErrors, withAnyAp} from '@/devices/wifi'
import {strings} from '@/strings'

import AttrdefField from './AttrdefField.vue'

const props = defineProps<{
    def: Attrdef
    error?: string | null
    warning?: string | null
}>()
const model = defineModel<WifiValue>({required: true})

const w = strings.attrdefs.wifi
const ON_OFF = [{value: false, label: strings.attrdefs.off}, {value: true, label: strings.attrdefs.on}]
const AP_MODES = [{value: true, label: w.any}, {value: false, label: w.specific}]
const MODE_UI = {container: 'flex flex-col items-end'}

const current = computed(() => props.def.context as unknown as WifiCurrent)
const connected = computed(() => isConnected(current.value))
// Shown only once the form finds a problem, as with other fields.
const errors = computed(() => props.error ? wifiErrors(model.value) : {})
const otherError = computed(() => props.error && !Object.keys(errors.value).length ? props.error : null)

const shown = (name: string): Attrdef => ({display_name: name, type: 'string', modifiable: false})
const SSID_DEF: Attrdef = {display_name: w.ssid, type: 'string', modifiable: true, maxLength: MAX_SSID_LENGTH}
const KEY_DEF: Attrdef = {
    display_name: w.key.name, description: w.key.description, type: 'string', modifiable: true, widget: 'password',
    maxLength: MAX_KEY_LENGTH
}
const BSSID_DEF: Attrdef = {
    display_name: w.apAddress, type: 'string', modifiable: true, placeholder: 'AA:BB:CC:DD:EE:FF'
}
const SIGNAL_DEF: Attrdef = {display_name: w.signal, type: 'number', modifiable: false, meter: 'wifi'}

function set(change: Partial<WifiValue>): void {
    model.value = {...model.value, ...change}
}

function setAnyAp(any: unknown): void {
    model.value = withAnyAp(model.value, any === true, current.value)
}
</script>

<template>
    <div class="contents" data-testid="wifi-field">
        <UFormField
            :label="w.mode.name"
            :description="w.mode.description"
            orientation="horizontal"
            :ui="MODE_UI"
        >
            <SegmentedControl
                :model-value="model.on"
                :items="ON_OFF"
                data-testid="wifi-mode"
                @update:model-value="set({on: $event === true})"
            />
        </UFormField>
        <template v-if="model.on">
            <AttrdefField
                name="wifi_ssid"
                :def="SSID_DEF"
                :model-value="model.ssid"
                :error="errors.ssid"
                @update:model-value="set({ssid: String($event)})"
            />
            <AttrdefField
                name="wifi_key"
                :def="KEY_DEF"
                :model-value="model.key"
                @update:model-value="set({key: String($event)})"
            />
            <UFormField
                :label="w.apMode.name"
                :description="w.apMode.description"
                orientation="horizontal"
                :ui="MODE_UI"
            >
                <SegmentedControl
                    :model-value="model.anyAp"
                    :items="AP_MODES"
                    data-testid="wifi-ap-mode"
                    @update:model-value="setAnyAp"
                />
            </UFormField>
            <AttrdefField
                v-if="!model.anyAp"
                name="wifi_bssid"
                :def="BSSID_DEF"
                :model-value="model.bssid"
                :error="errors.bssid"
                @update:model-value="set({bssid: String($event)})"
            />

            <!-- Only for devices that report the access point in use: without it, the state is unknown. -->
            <template v-if="current.bssid !== null">
                <AttrdefField
                    name="wifi_status"
                    :def="shown(w.status)"
                    :model-value="connected ? w.connected : w.notConnected"
                />
                <template v-if="connected">
                    <AttrdefField
                        v-if="current.strength !== null"
                        name="wifi_signal_strength"
                        :def="SIGNAL_DEF"
                        :model-value="current.strength"
                    />
                    <AttrdefField name="wifi_bssid_current" :def="shown(w.apInUse)" :model-value="current.bssid" />
                </template>
            </template>
        </template>

        <p v-if="otherError" class="text-sm text-error" data-testid="wifi-error">
            {{ otherError }}
        </p>
        <p v-if="warning" class="flex items-start gap-1 text-sm text-warning" data-testid="attr-warning">
            <UIcon name="i-bi-exclamation-triangle" class="mt-0.5 size-4 shrink-0" />
            {{ warning }}
        </p>
    </div>
</template>
