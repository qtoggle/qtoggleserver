<script setup lang="ts">
import {computed} from 'vue'

import type {Attrdef} from '@/attrdefs/types'
import SegmentedControl from '@/components/SegmentedControl.vue'
import type {NetworkCurrent, NetworkValue} from '@/devices/network'
import {netmaskChoices, netmaskLabel, networkErrors, withDnsAuto, withIpAuto} from '@/devices/network'
import {strings} from '@/strings'

import AttrdefField from './AttrdefField.vue'

const props = defineProps<{
    def: Attrdef
    error?: string | null
    warning?: string | null
}>()
const model = defineModel<NetworkValue>({required: true})

const d = strings.attrdefs.device
const n = strings.attrdefs.network
const MODES = [{value: true, label: n.automatic}, {value: false, label: n.manual}]
const MODE_UI = {container: 'flex flex-col items-end'}

const current = computed(() => props.def.context as unknown as NetworkCurrent)
// Shown only once the form finds a problem, as with other fields.
const errors = computed(() => props.error ? networkErrors(model.value) : {})
const otherError = computed(() => props.error && !Object.keys(errors.value).length ? props.error : null)
// A manual address has no DHCP to give it a DNS server.
const dnsAuto = computed(() => model.value.ipAuto && model.value.dnsAuto)

const shown = (name: string): Attrdef => ({display_name: name, type: 'string', modifiable: false})
const input = (name: string, placeholder: string, description?: string): Attrdef => ({
    display_name: name, type: 'string', modifiable: true, placeholder, description
})
const netmaskDef = computed<Attrdef>(() => ({
    display_name: d.ipNetmask.name, type: 'number', modifiable: true, choices: netmaskChoices(model.value.netmask)
}))

function set(change: Partial<NetworkValue>): void {
    model.value = {...model.value, ...change}
}

function setIpAuto(auto: unknown): void {
    model.value = withIpAuto(model.value, auto === true, current.value)
}

function setDnsAuto(auto: unknown): void {
    model.value = withDnsAuto(model.value, auto === true, current.value)
}
</script>

<template>
    <div class="contents" data-testid="network-field">
        <UFormField
            :label="n.ipMode.name"
            :description="n.ipMode.description"
            orientation="horizontal"
            :ui="MODE_UI"
        >
            <SegmentedControl
                :model-value="model.ipAuto"
                :items="MODES"
                data-testid="network-ip-mode"
                @update:model-value="setIpAuto"
            />
        </UFormField>
        <template v-if="model.ipAuto">
            <AttrdefField name="ip_address" :def="shown(d.ipAddress.name)" :model-value="current.address" />
            <AttrdefField
                name="ip_netmask"
                :def="shown(d.ipNetmask.name)"
                :model-value="current.netmask ? netmaskLabel(current.netmask) : ''"
            />
            <AttrdefField name="ip_gateway" :def="shown(d.ipGateway.name)" :model-value="current.gateway" />
        </template>
        <template v-else>
            <AttrdefField
                name="ip_address"
                :def="input(d.ipAddress.name, '192.168.1.10')"
                :model-value="model.address"
                :error="errors.address"
                @update:model-value="set({address: String($event)})"
            />
            <AttrdefField
                name="ip_netmask"
                :def="netmaskDef"
                :model-value="model.netmask"
                :error="errors.netmask"
                @update:model-value="set({netmask: Number($event) || null})"
            />
            <AttrdefField
                name="ip_gateway"
                :def="input(d.ipGateway.name, '192.168.1.1', n.gatewayHint)"
                :model-value="model.gateway"
                :error="errors.gateway"
                @update:model-value="set({gateway: String($event)})"
            />
        </template>

        <UFormField
            :label="n.dnsMode.name"
            :description="model.ipAuto ? n.dnsMode.description : n.dnsMode.manualOnly"
            orientation="horizontal"
            :ui="MODE_UI"
        >
            <SegmentedControl
                :model-value="dnsAuto"
                :items="MODES"
                :disabled="!model.ipAuto"
                data-testid="network-dns-mode"
                @update:model-value="setDnsAuto"
            />
        </UFormField>
        <AttrdefField
            v-if="dnsAuto"
            name="ip_dns"
            :def="shown(d.ipDns.name)"
            :model-value="current.dns"
        />
        <AttrdefField
            v-else
            name="ip_dns"
            :def="input(d.ipDns.name, '192.168.1.1')"
            :model-value="model.dns"
            :error="errors.dns"
            @update:model-value="set({dns: String($event)})"
        />

        <p v-if="otherError" class="text-sm text-error" data-testid="network-error">
            {{ otherError }}
        </p>
        <p v-if="warning" class="flex items-start gap-1 text-sm text-warning" data-testid="attr-warning">
            <UIcon name="i-bi-exclamation-triangle" class="mt-0.5 size-4 shrink-0" />
            {{ warning }}
        </p>
    </div>
</template>
