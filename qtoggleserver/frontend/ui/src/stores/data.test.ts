import {createPinia, setActivePinia} from 'pinia'
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest'
import {isReactive} from 'vue'

import {sessionId} from '@/api/client'
import {putDashboardPanels, putFrontendSettings, putPrefs} from '@/api/endpoints'

import type {Port} from '@/api/types'

import {useDataStore} from './data'

vi.mock('@/api/endpoints', () => ({
    putPrefs: vi.fn(async () => {}),
    putDashboardPanels: vi.fn(async () => {}),
    putFrontendSettings: vi.fn(async () => {})
}))

function makePort(id: string, extra: Partial<Port> = {}): Port {
    return {id, type: 'boolean', display_name: '', writable: true, enabled: true, value: false, ...extra}
}

describe('data store', () => {
    beforeEach(() => setActivePinia(createPinia()))

    it('gives raw objects for the snapshot, not reactive ones', () => {
        const store = useDataStore()
        store.setLoaded({mainDevice: null, ports: [makePort('a')], slaves: [], peripherals: [], prefs: {a: {}},
            panels: [], settings: {}})
        const data = store.toLoadedData()
        expect(isReactive(data.ports[0])).toBe(false)
        expect(isReactive(data.prefs)).toBe(false)
        expect(data.ports).toEqual([makePort('a')])
    })

    it('keeps unchanged ports on reload, so their views do not redraw', () => {
        const store = useDataStore()
        store.setLoaded({mainDevice: null, ports: [makePort('a'), makePort('b')], slaves: [], peripherals: [],
            prefs: {}, panels: [], settings: {}})
        const portA = store.ports.a
        const portB = store.ports.b

        const ports = [makePort('a'), makePort('b', {value: true}), makePort('c')]
        store.setLoaded({mainDevice: null, ports, slaves: [], peripherals: [], prefs: {}, panels: [], settings: {}})
        expect(store.ports.a).toBe(portA)
        expect(store.ports.b).not.toBe(portB)
        expect(store.ports.b!.value).toBe(true)
        expect(Object.keys(store.ports)).toEqual(['a', 'b', 'c'])

        store.setLoaded({mainDevice: null, ports: [makePort('c')], slaves: [], peripherals: [], prefs: {},
            panels: [], settings: {}})
        expect(Object.keys(store.ports)).toEqual(['c'])
    })

    it('applies events', () => {
        const store = useDataStore()
        store.setLoaded({mainDevice: null, ports: [makePort('a')], slaves: [], peripherals: [], prefs: {},
            panels: [], settings: {}})

        store.applyEvent({type: 'value-change', params: {id: 'a', value: true}})
        expect(store.ports.a!.value).toBe(true)

        store.applyEvent({type: 'value-change', params: {id: 'unknown', value: 1}})
        expect(store.ports.unknown).toBeUndefined()

        store.applyEvent({type: 'port-add', params: makePort('b')})
        store.applyEvent({type: 'port-update', params: makePort('a', {display_name: 'A'})})
        expect(store.ports.a!.display_name).toBe('A')
        store.applyEvent({type: 'port-remove', params: {id: 'b'}})
        expect(Object.keys(store.ports)).toEqual(['a'])

        store.applyEvent({type: 'port-rename', params: {id: 'a', new_id: 'c'}})
        expect(store.ports).toEqual({c: makePort('c', {display_name: 'A'})})
        expect(store.renamedPorts).toEqual({a: 'c'})
        store.applyEvent({type: 'port-add', params: makePort('a')})
        expect(store.renamedPorts).toEqual({})
        store.applyEvent({type: 'port-rename', params: {id: 'c', new_id: 'a'}})
        expect(store.ports).toEqual({a: makePort('a')})
        expect(store.renamedPorts).toEqual({c: 'a'})
        store.applyEvent({type: 'port-rename', params: {id: 'unknown', new_id: 'd'}})
        expect(Object.keys(store.ports)).toEqual(['a'])

        const attrs = {name: 's', display_name: '', version: '1', api_version: '1.4', flags: []}
        const slave = {
            name: 's', enabled: true, online: true, scheme: 'http', host: 'h', port: 80, path: '/', poll_interval: 0,
            listen_enabled: true, attrs
        }
        store.applyEvent({type: 'slave-device-add', params: slave})
        expect(store.slaves.s).toEqual(slave)
        store.applyEvent({type: 'slave-device-remove', params: {name: 's'}})
        expect(store.slaves).toEqual({})
    })

    it('remembers renamed slaves and peripherals, and renames the ports of slaves', () => {
        const store = useDataStore()
        const attrs = {name: 's', display_name: '', version: '1', api_version: '1.4', flags: []}
        const slave = {
            name: 's', enabled: true, online: true, scheme: 'http', host: 'h', port: 80, path: '/', poll_interval: 0,
            listen_enabled: true, attrs
        }
        store.applyEvent({type: 'slave-device-add', params: slave})
        store.applyEvent({type: 'port-add', params: makePort('s.a')})
        store.applyEvent({type: 'port-add', params: makePort('s2.a')})
        store.applyEvent({type: 'slave-device-add', params: {...slave, name: 't', old_name: 's'}})
        expect(store.slaves).toEqual({t: {...slave, name: 't'}})
        expect(Object.keys(store.ports).sort()).toEqual(['s2.a', 't.a'])
        expect(store.renamedSlaves).toEqual({s: 't'})
        expect(store.renamedPorts).toEqual({'s.a': 't.a'})
        store.applyEvent({type: 'slave-device-remove', params: {name: 's'}})
        store.applyEvent({type: 'slave-device-add', params: slave})
        expect(Object.keys(store.slaves).sort()).toEqual(['s', 't'])
        expect(store.renamedSlaves).toEqual({})

        const peripheral = {
            id: 'p', name: 'p', display_name: '', driver: 'a.B', driver_display_name: 'B', profile_id: null, params: {},
            force_enabled: null, enabled: true, online: true, ports: [], error: null
        }
        store.applyEvent({type: 'peripheral-add', params: peripheral})
        store.applyEvent({type: 'peripheral-update', params: {...peripheral, id: 'q', old_id: 'p'}})
        store.applyEvent({type: 'peripheral-update', params: {...peripheral, id: 'q', online: false}})
        expect(store.peripherals).toEqual({q: {...peripheral, id: 'q', online: false}})
        expect(store.renamedPeripherals).toEqual({p: 'q'})
    })

    it('applies event handler events and answers', () => {
        const store = useDataStore()
        const handler = {
            id: 'h', driver: 'a.B', driver_display_name: 'B', display_name: '', enabled: true, testable: false,
            profile_id: null, params: {}, error: null
        }
        store.applyEvent({type: 'event-handler-add', params: handler})
        store.applyEvent({type: 'event-handler-update', params: {...handler, enabled: false}})
        expect(store.eventHandlers).toEqual({h: {...handler, enabled: false}})
        store.setEventHandler({...handler, id: 'g'})
        store.applyEvent({type: 'event-handler-remove', params: {id: 'h'}})
        expect(store.toLoadedData().eventHandlers).toEqual([{...handler, id: 'g'}])
        store.setEventHandlers([])
        expect(store.eventHandlers).toEqual({})
    })

    it('applies profile events and answers, for each kind', () => {
        const store = useDataStore()
        const profile = {id: 'p', driver: 'a.B', driver_display_name: 'B', display_name: '', params: {}, error: null}
        store.applyEvent({type: 'peripheral-profile-add', params: profile})
        store.applyEvent({type: 'event-handler-profile-add', params: profile})
        store.applyEvent({type: 'event-handler-profile-update', params: {...profile, display_name: 'P'}})
        expect(store.driverProfiles).toEqual({
            'peripheral': {p: profile}, 'event-handler': {p: {...profile, display_name: 'P'}}
        })
        store.applyEvent({type: 'peripheral-profile-remove', params: {id: 'p'}})
        store.setDriverProfile('peripheral', {...profile, id: 'q'})
        store.setDriverProfiles('event-handler', [])
        expect(store.toLoadedData().driverProfiles).toEqual({
            'peripheral': [{...profile, id: 'q'}], 'event-handler': []
        })
    })

    it('applies peripheral events and answers', () => {
        const store = useDataStore()
        const peripheral = {id: 'p', name: 'p', display_name: '', driver: 'a.B', error: null, driver_display_name: 'B',
            profile_id: null, params: {}, force_enabled: null, enabled: true, online: true, ports: []}
        store.applyEvent({type: 'peripheral-add', params: peripheral})
        expect(store.peripherals.p).toEqual(peripheral)
        store.applyEvent({type: 'peripheral-update', params: {...peripheral, online: false}})
        expect(store.peripherals.p!.online).toBe(false)
        store.setPeripheral({...peripheral, id: 'q', name: 'q'}, 'p')
        expect(Object.keys(store.peripherals)).toEqual(['q'])
        store.applyEvent({type: 'peripheral-remove', params: {id: 'q'}})
        expect(store.peripherals).toEqual({})
    })

    it('finds the peripheral of a port, following peripheral events', () => {
        const store = useDataStore()
        const peripheral = {id: 'p', name: 'p', display_name: '', driver: 'a.B', error: null, driver_display_name: 'B',
            profile_id: null, params: {}, force_enabled: null, enabled: true, online: true, ports: []}
        store.applyEvent({type: 'peripheral-add', params: peripheral})
        expect(store.portPeripherals.get('p.a')).toBeUndefined()
        store.applyEvent({type: 'peripheral-update', params: {...peripheral, ports: ['p.a', 'p.b']}})
        expect(store.portPeripherals.get('p.a')?.id).toBe('p')
        store.applyEvent({type: 'peripheral-update', params: {...peripheral, ports: ['p.b']}})
        expect(store.portPeripherals.has('p.a')).toBe(false)
        store.applyEvent({type: 'peripheral-remove', params: {id: 'p'}})
        expect(store.portPeripherals.size).toBe(0)
    })

    describe('prefs', () => {
        beforeEach(() => vi.useFakeTimers())
        afterEach(() => {
            vi.useRealTimers()
            vi.mocked(putPrefs).mockClear()
        })

        it('reads and sets nested prefs, keeping the others, and saves after a second', () => {
            const store = useDataStore()
            const prefs = {ports: {filter_type: 'all'}, dashboard: {x: 1}}
            store.setLoaded({mainDevice: null, ports: [], slaves: [], peripherals: [], prefs, panels: [], settings: {}})
            expect(store.getPref(['ports', 'filter_type'])).toBe('all')
            expect(store.getPref(['nope', 'deeper'])).toBeUndefined()

            store.setPref(['dashboard', 'default_panel'], ['a', 'b'])
            store.setPref(['new', 'key'], true)
            expect(store.prefs).toEqual({ports: {filter_type: 'all'}, dashboard: {x: 1, default_panel: ['a', 'b']},
                new: {key: true}})
            expect(putPrefs).not.toHaveBeenCalled()
            vi.advanceTimersByTime(1000)
            expect(putPrefs).toHaveBeenCalledOnce()
            expect(putPrefs).toHaveBeenCalledWith(store.prefs)
        })

        it('moves the chart options of a renamed port, as the server does, without saving them', () => {
            const store = useDataStore()
            const history_chart = {smooth: true}
            store.setLoaded({mainDevice: null, ports: [makePort('a.x')], slaves: [], peripherals: [],
                prefs: {ports: {a: {x: {history_chart}, y: 1}}}, panels: [], settings: {}})

            store.applyEvent({type: 'port-rename', params: {id: 'a.x', new_id: 'b.x'}})
            store.applyEvent({type: 'port-rename', params: {id: 'a.z', new_id: 'b.z'}})
            expect(store.getPref(['ports', 'a', 'x', 'history_chart'])).toBeUndefined()
            expect(store.getPref(['ports', 'a', 'y'])).toBe(1)
            expect(store.getPref(['ports', 'b'])).toEqual({x: {history_chart}})
            vi.advanceTimersByTime(1000)
            expect(putPrefs).not.toHaveBeenCalled()
        })

        it('can still change prefs after a port with chart options is renamed', () => {
            const store = useDataStore()
            store.setLoaded({mainDevice: null, ports: [], slaves: [], peripherals: [],
                prefs: {ports: {a: {x: {history_chart: {smooth: true}}, y: {history_chart: {smooth: false}}}}},
                panels: [], settings: {}})

            store.applyEvent({type: 'port-rename', params: {id: 'a.x', new_id: 'b.x'}})
            store.applyEvent({type: 'port-rename', params: {id: 'a.y', new_id: 'b.y'}})
            store.setPref(['ports', 'filter_type'], 'all')
            expect(store.getPref(['ports', 'b'])).toEqual(
                {x: {history_chart: {smooth: true}}, y: {history_chart: {smooth: false}}})
            expect(store.getPref(['ports', 'filter_type'])).toBe('all')
        })

        it('removes a pref, keeping the others, and does nothing for a missing one', () => {
            const store = useDataStore()
            store.setLoaded({mainDevice: null, ports: [], slaves: [], peripherals: [],
                prefs: {devices: {a: 1, b: 2}}, panels: [], settings: {}})
            store.removePref(['devices', 'x'])
            store.removePref(['nope', 'deeper'])
            vi.advanceTimersByTime(1000)
            expect(putPrefs).not.toHaveBeenCalled()

            store.removePref(['devices', 'a'])
            expect(store.prefs).toEqual({devices: {b: 2}})
            vi.advanceTimersByTime(1000)
            expect(putPrefs).toHaveBeenCalledWith({devices: {b: 2}})
        })
    })

    it('replaces the panels on dashboard-update', () => {
        const store = useDataStore()
        store.applyEvent({type: 'dashboard-update', params: {panels: [{type: 'panel', name: 'P'}]}})
        expect(store.panels).toEqual([{type: 'panel', name: 'P'}])
    })

    it('counts dashboard changes by other clients, but not its own', () => {
        const store = useDataStore()
        store.applyEvent({type: 'dashboard-update', params: {panels: []}, session_id: sessionId})
        expect(store.externalDashboardChanges).toBe(0)
        store.applyEvent({type: 'dashboard-update', params: {panels: []}, session_id: 'other'})
        store.applyEvent({type: 'dashboard-update', params: {panels: []}})
        expect(store.externalDashboardChanges).toBe(2)
    })

    it('shows saved panels at once and puts the old ones back when saving fails', async () => {
        const store = useDataStore()
        const old = [{type: 'panel' as const, name: 'A'}]
        const next = [{type: 'panel' as const, name: 'B'}]
        store.panels = old
        await store.savePanels(next)
        expect(store.panels).toEqual(next)
        expect(putDashboardPanels).toHaveBeenCalledWith(next)

        vi.mocked(putDashboardPanels).mockRejectedValueOnce(new Error('no'))
        const saving = store.savePanels(old)
        expect(store.panels).toEqual(old)
        await expect(saving).rejects.toThrow('no')
        expect(store.panels).toEqual(next)
    })

    it('sends delayed saves on flush and tells while a save is unanswered', async () => {
        const store = useDataStore()
        const flush = vi.fn()
        const stop = store.onFlush(flush)
        expect(store.flushSaves()).toBe(false)
        expect(flush).toHaveBeenCalledOnce()

        let answer!: () => void
        vi.mocked(putDashboardPanels).mockReturnValueOnce(new Promise<void>((resolve) => {
            answer = resolve
        }))
        const saving = store.savePanels([])
        stop()
        expect(store.flushSaves()).toBe(true)
        expect(flush).toHaveBeenCalledOnce()
        await vi.waitFor(() => expect(answer).toBeDefined())
        answer()
        await saving
        expect(store.flushSaves()).toBe(false)
    })

    describe('settings', () => {
        function loaded(settings: Record<string, unknown>): ReturnType<typeof useDataStore> {
            const store = useDataStore()
            store.setLoaded({mainDevice: null, ports: [], slaves: [], peripherals: [], prefs: {}, panels: [], settings})
            vi.mocked(putFrontendSettings).mockClear()
            return store
        }

        it('reads, sets and removes by path, saving at once', async () => {
            const store = loaded({port_groups: {a: {display_name: 'A'}}})
            expect(store.getSetting(['port_groups', 'a', 'display_name'])).toBe('A')
            expect(store.getSetting(['nope', 'deeper'])).toBeUndefined()

            await store.saveSetting(['port_groups', 'b', 'display_name'], 'B')
            expect(putFrontendSettings).toHaveBeenLastCalledWith(
                {port_groups: {a: {display_name: 'A'}, b: {display_name: 'B'}}})

            await store.saveSetting(['port_groups', 'a'], undefined)
            expect(store.settings).toEqual({port_groups: {b: {display_name: 'B'}}})
            expect(putFrontendSettings).toHaveBeenCalledTimes(2)
        })

        it('saves nothing when removing what is not there', async () => {
            const store = loaded({})
            await store.saveSetting(['port_groups', 'x'], undefined)
            expect(putFrontendSettings).not.toHaveBeenCalled()
            expect(store.settings).toEqual({})
        })

        it('puts the old settings back when a save fails', async () => {
            const store = loaded({a: 1})
            vi.mocked(putFrontendSettings).mockRejectedValueOnce(new Error('no'))
            await expect(store.saveSetting(['a'], 2)).rejects.toThrow('no')
            expect(store.settings).toEqual({a: 1})
        })

        it('takes updates from events', () => {
            const store = loaded({a: 1})
            store.applyEvent({type: 'frontend-settings-update', params: {settings: {a: 2}}, session_id: 'other'})
            expect(store.settings).toEqual({a: 2})
        })
    })
})
