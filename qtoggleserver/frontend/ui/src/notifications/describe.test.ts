import {describe, expect, it} from 'vitest'

import type {EventHandler, Peripheral, Port, ServerEvent, SlaveDevice} from '@/api/types'
import {expectEvent, matchExpectedEvent} from '@/sync/expected'

import {describeEvents} from './describe'

function port(id: string, extra: Partial<Port> = {}): Port {
    return {id, type: 'boolean', display_name: '', writable: true, enabled: true, online: true, value: false, ...extra}
}

function slave(name: string, extra: Partial<SlaveDevice> = {}): SlaveDevice {
    return {name, enabled: true, online: true, scheme: 'http', host: 'h', port: 80, path: '/', poll_interval: 0,
        listen_enabled: true, attrs: {name, display_name: '', version: '1', api_version: '1.4', flags: []}, ...extra}
}

function peripheral(id: string, extra: Partial<Peripheral> = {}): Peripheral {
    return {id, name: id, display_name: '', driver: 'a.B', error: null, driver_display_name: 'B',
        profile_id: null, params: {}, force_enabled: null, enabled: true, online: true,
        ports: [], ...extra}
}

function texts(
    events: ServerEvent[], ports: Record<string, Port>, slaves: Record<string, SlaveDevice> = {},
    peripherals: Record<string, Peripheral> = {}
): string[] {
    return describeEvents(events, ports, slaves, peripherals).map(m => `${m.type}: ${m.text}`)
}

describe('describeEvents', () => {
    it('tells about port state changes', () => {
        const ports = {a: port('a'), b: port('b', {display_name: 'Bee', enabled: false})}
        expect(texts([
            {type: 'port-update', params: port('a', {online: false})},
            {type: 'port-update', params: port('b', {display_name: 'Bee'})}
        ], ports)).toEqual(['warning: Port a is offline.', 'info: Port Bee has been enabled.'])
    })

    it('ignores value changes and value-only updates', () => {
        const ports = {a: port('a')}
        expect(texts([
            {type: 'value-change', params: {id: 'a', value: true}},
            {type: 'port-update', params: port('a', {value: true})}
        ], ports)).toEqual([])
    })

    it('groups ports of one device into one message', () => {
        const slaves = {hub: slave('hub')}
        const ports = {'hub.a': port('hub.a'), 'hub.b': port('hub.b'), 'c': port('c')}
        expect(texts([
            {type: 'port-update', params: port('hub.a', {online: false})},
            {type: 'port-update', params: port('hub.b', {online: false})},
            {type: 'port-update', params: port('c', {online: false})},
            {type: 'port-add', params: port('hub.x')},
            {type: 'port-add', params: port('hub.y')}
        ], ports, slaves)).toEqual([
            'warning: 2 ports are offline.', 'warning: Port c is offline.', 'info: 2 ports have been added.'
        ])
    })

    it('uses the old state for removed ports', () => {
        expect(texts([{type: 'port-remove', params: {id: 'a'}}], {a: port('a', {display_name: 'Lamp'})}))
            .toEqual(['info: Port Lamp has been removed.'])
        expect(texts([{type: 'port-remove', params: {id: 'gone'}}], {})).toEqual([])
    })

    it('stays quiet for ports of slaves that are neither listened to nor polled', () => {
        const slaves = {hub: slave('hub', {listen_enabled: false, poll_interval: 0})}
        expect(texts([{type: 'port-update', params: port('hub.a', {online: false})}], {'hub.a': port('hub.a')}, slaves))
            .toEqual([])

        const polled = {hub: slave('hub', {listen_enabled: false, poll_interval: 10})}
        expect(texts([{type: 'port-update', params: port('hub.a', {online: false})}], {'hub.a': port('hub.a')}, polled))
            .toEqual(['warning: Port hub.a is offline.'])
    })

    it('tells about slave devices, ignoring last_seen and uptime', () => {
        const slaves = {hub: slave('hub')}
        expect(texts([{type: 'slave-device-update', params: slave('hub', {last_seen: 5})}], {}, slaves)).toEqual([])
        expect(texts([{type: 'slave-device-update', params: slave('hub', {online: false})}], {}, slaves))
            .toEqual(['warning: Device hub is offline.'])
        expect(texts([{type: 'slave-device-add', params: slave('new')}, {type: 'slave-device-remove',
            params: {name: 'hub'}}], {}, slaves)).toEqual(['info: Device new has been added.',
            'info: Device hub has been removed.'])
        expect(texts([{type: 'slave-device-add', params: {...slave('new'), old_name: 'hub'}},
            {type: 'slave-device-remove', params: {name: 'hub'}}], {}, slaves))
            .toEqual(['info: Device new has been renamed.'])
    })

    it('leaves out changes this session expected', () => {
        expectEvent('port-update', {id: 'a'})
        const event: ServerEvent = {type: 'port-update', params: port('a', {enabled: false})}
        matchExpectedEvent(event)
        expect(texts([event], {a: port('a')})).toEqual([])
    })

    it('tells about peripherals being added, updated and removed', () => {
        const known = {p1: peripheral('p1'), p2: peripheral('p2', {display_name: 'Heater'})}
        expect(texts([
            {type: 'peripheral-add', params: peripheral('p3', {display_name: 'New'})},
            {type: 'peripheral-update', params: peripheral('p1', {params: {a: 1}})},
            {type: 'peripheral-remove', params: {id: 'p2'}},
            {type: 'peripheral-remove', params: {id: 'unknown'}}
        ], {}, {}, known)).toEqual([
            'info: Peripheral New has been added.',
            'info: Peripheral p1 has been updated.',
            'info: Peripheral Heater has been removed.',
            'info: Peripheral unknown has been removed.'
        ])
    })

    it('tells about peripheral state changes apart from updates', () => {
        const known = {p1: peripheral('p1')}
        expect(texts([{type: 'peripheral-update', params: peripheral('p1', {online: false})}], {}, {}, known))
            .toEqual(['warning: Peripheral p1 is offline.'])
        expect(texts([{type: 'peripheral-update', params: peripheral('p1', {enabled: false})}], {}, {}, known))
            .toEqual(['info: Peripheral p1 has been disabled.'])
        expect(texts([{type: 'peripheral-update', params: peripheral('p1')}], {}, {}, known)).toEqual([])
        expect(texts([{type: 'peripheral-update', params: peripheral('new')}], {}, {}, known))
            .toEqual(['info: Peripheral new has been updated.'])
    })

    it('groups updates of many peripherals or event handlers', () => {
        const known = {p1: peripheral('p1'), p2: peripheral('p2')}
        const update = (id: string): ServerEvent => (
            {type: 'peripheral-update', params: peripheral(id, {profile_id: 'p'})}
        )

        expect(describeEvents([update('p1'), update('p2'), update('p1')], {}, {}, known)).toEqual([{
            text: '2 peripherals have been updated.', type: 'info', group: {
                key: 'updated:peripheral', ids: ['p1', 'p2'], many: '%(count)s peripherals have been updated.'
            }
        }])
    })

    it('tells about event handlers being added, changed and removed', () => {
        const handler = (id: string, extra: Partial<EventHandler> = {}): EventHandler => (
            {id, driver: 'a.B', driver_display_name: 'B', display_name: '', enabled: true, testable: false,
                profile_id: null, params: {}, error: null, ...extra}
        )
        const known = {h1: handler('h1'), h2: handler('h2', {display_name: 'Alarm', enabled: false})}
        const messages = describeEvents([
            {type: 'event-handler-add', params: handler('h3', {display_name: 'New'})},
            {type: 'event-handler-update', params: handler('h1', {params: {a: 1}})},
            {type: 'event-handler-update', params: handler('h1', {enabled: false})},
            {type: 'event-handler-update', params: {...known.h2, enabled: true}},
            {type: 'event-handler-update', params: handler('h1')},
            {type: 'event-handler-remove', params: {id: 'h2'}},
            {type: 'event-handler-remove', params: {id: 'unknown'}}
        ], {}, {}, {}, known)

        expect(messages.map(m => m.text)).toEqual([
            'Event handler New has been added.',
            'Event handler B has been updated.',
            'Event handler B has been disabled.',
            'Event handler Alarm has been enabled.',
            'Event handler Alarm has been removed.',
            'Event handler unknown has been removed.'
        ])
    })

    it('tells about profiles being added, changed and removed', () => {
        const profile = {
            id: 'p', driver: 'a.B', driver_display_name: 'B', display_name: 'Home', params: {}, error: null
        }
        const messages = describeEvents([
            {type: 'peripheral-profile-add', params: {...profile, display_name: ''}},
            {type: 'event-handler-profile-update', params: profile},
            {type: 'event-handler-profile-remove', params: {id: 'p'}},
            {type: 'peripheral-profile-remove', params: {id: 'p'}}
        ], {}, {}, {}, {}, {'peripheral': {}, 'event-handler': {p: profile}})

        expect(messages.map(m => m.text)).toEqual([
            'Profile B has been added.',
            'Profile Home has been updated.',
            'Profile Home has been removed.',
            'Profile p has been removed.'
        ])
    })
})
