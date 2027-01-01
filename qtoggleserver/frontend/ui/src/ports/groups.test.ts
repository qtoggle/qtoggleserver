import {describe, expect, it} from 'vitest'

import type {Port} from '@/api/types'

import type {PortGroup, PortTree} from './groups'
import {
    buildPortTree, countShown, findGroup, groupDefaultName, groupName, groupNameChange, groupPath, groupSettingPath,
    groupsBelow, portGroupSettings, renamedGroup
} from './groups'

function port(id: string): Port {
    return {id, type: 'boolean', display_name: '', writable: true, enabled: true, value: null}
}

function tree(ids: string[], rootPrefix?: string): PortTree {
    return buildPortTree(ids.map(port), rootPrefix)
}

/** A readable outline: groups as `key/` with their contents, ports as ids. */
function outline(group: PortGroup): unknown {
    return {
        ...group.own ? {own: group.own.id} : {},
        groups: Object.fromEntries(group.groups.map(g => [g.key, outline(g)])),
        ports: group.ports.map(p => p.id)
    }
}

describe('buildPortTree', () => {
    it('keeps ports without dots at the top', () => {
        expect(outline(tree(['a', 'b']).root)).toEqual({groups: {}, ports: ['a', 'b']})
    })

    it('groups ports under a common prefix', () => {
        const t = tree(['alarm.armed', 'alarm.zone1', 'alarm.zone2', 'x'])
        expect(outline(t.root)).toEqual({
            groups: {alarm: {groups: {}, ports: ['alarm.armed', 'alarm.zone1', 'alarm.zone2']}},
            ports: ['x']
        })
        expect(t.root.portCount).toBe(4)
        expect(t.byKey.get('alarm')!.portCount).toBe(3)
    })

    it('merges a group that only holds a single subgroup', () => {
        const t = tree(['alarm.area1.armed', 'alarm.area1.zone1', 'alarm.area1.zone2'])
        expect(outline(t.root)).toEqual({
            groups: {
                'alarm.area1': {groups: {}, ports: ['alarm.area1.armed', 'alarm.area1.zone1', 'alarm.area1.zone2']}
            },
            ports: []
        })
        expect(t.byKey.get('alarm.area1')!.relative).toBe('alarm.area1')
        expect(t.byKey.has('alarm')).toBe(false)
    })

    it('nests a subgroup next to ports, keeping a single-port group', () => {
        const t = tree(['alarm.area1.armed', 'alarm.zone1', 'alarm.zone2'])
        expect(outline(t.root)).toEqual({
            groups: {
                alarm: {
                    groups: {'alarm.area1': {groups: {}, ports: ['alarm.area1.armed']}},
                    ports: ['alarm.zone1', 'alarm.zone2']
                }
            },
            ports: []
        })
        expect(t.byKey.get('alarm.area1')!.relative).toBe('area1')
    })

    it('puts a port with the same id as a group inside that group', () => {
        const t = tree(['alarm', 'alarm.zone1'])
        expect(outline(t.root)).toEqual({
            groups: {alarm: {own: 'alarm', groups: {}, ports: ['alarm.zone1']}},
            ports: []
        })
        expect(t.byKey.get('alarm')!.portCount).toBe(2)
    })

    it('does not merge a group that has its own port', () => {
        const t = tree(['a.b', 'a.b.c'])
        expect(outline(t.root)).toEqual({
            groups: {'a.b': {own: 'a.b', groups: {}, ports: ['a.b.c']}},
            ports: []
        })
    })

    it('takes the root prefix off first, and never merges the top', () => {
        const t = tree(['hub.power', 'hub.battery.soc', 'hub.battery.voltage'], 'hub')
        expect(t.root.key).toBe('hub')
        expect(outline(t.root)).toEqual({
            groups: {'hub.battery': {groups: {}, ports: ['hub.battery.soc', 'hub.battery.voltage']}},
            ports: ['hub.power']
        })
        expect(t.byKey.get('hub.battery')!.relative).toBe('battery')
    })

    it('keeps the top group when it holds a single subgroup', () => {
        const t = tree(['z2m.lamp.state', 'z2m.lamp.brightness'])
        expect(outline(t.root)).toEqual({
            groups: {'z2m.lamp': {groups: {}, ports: ['z2m.lamp.state', 'z2m.lamp.brightness']}},
            ports: []
        })
    })

    it('leaves ports outside the root prefix at the top', () => {
        const t = tree(['hub.a', 'other.b'], 'hub')
        expect(outline(t.root)).toEqual({groups: {}, ports: ['hub.a', 'other.b']})
    })

    it('treats empty segments as normal ones', () => {
        const t = tree(['a..b', 'a..c', 'a.d', 'e.'])
        expect(outline(t.root)).toEqual({
            groups: {
                a: {groups: {'a.': {groups: {}, ports: ['a..b', 'a..c']}}, ports: ['a.d']},
                e: {groups: {}, ports: ['e.']}
            },
            ports: []
        })
    })
})

describe('findGroup', () => {
    const t = tree(['alarm.area1.armed', 'alarm.zone1'])

    it('finds a group by key', () => {
        expect(findGroup(t, 'alarm.area1').key).toBe('alarm.area1')
    })

    it('goes up to the closest group when the key is gone', () => {
        expect(findGroup(t, 'alarm.area2.x').key).toBe('alarm')
        expect(findGroup(t, 'gone.deeper').key).toBe('')
    })

    it('gives the top group for no key', () => {
        expect(findGroup(t, null)).toBe(t.root)
        expect(findGroup(t, '')).toBe(t.root)
    })

    it('stays inside a list with a root prefix', () => {
        const hub = tree(['hub.a.x', 'hub.a.y'], 'hub')
        expect(findGroup(hub, 'hub.b').key).toBe('hub')
        expect(findGroup(hub, 'other').key).toBe('hub')
    })
})

describe('groupPath', () => {
    it('lists the groups from the top down', () => {
        const t = tree(['alarm.area1.armed', 'alarm.zone1'])
        expect(groupPath(t.byKey.get('alarm.area1')!).map(g => g.key)).toEqual(['', 'alarm', 'alarm.area1'])
    })
})

describe('group names', () => {
    const t = tree(['alarm.area1.armed', 'alarm.zone1', 'downstairs.bedroom_light.state', 'downstairs.x', 'z-2m.a'])

    it('capitalizes the words of the relative prefix', () => {
        expect(groupDefaultName(t.byKey.get('alarm')!)).toBe('Alarm')
        expect(groupDefaultName(t.byKey.get('alarm.area1')!)).toBe('Area1')
        expect(groupDefaultName(t.byKey.get('downstairs.bedroom_light')!)).toBe('Bedroom Light')
        expect(groupDefaultName(t.byKey.get('z-2m')!)).toBe('Z 2m')
    })

    it('names a merged group after all its parts', () => {
        expect(groupDefaultName(tree(['alarm.area1.a', 'alarm.area1.b']).byKey.get('alarm.area1')!))
            .toBe('Alarm Area1')
    })

    it('uses the saved name when there is one', () => {
        const settings = portGroupSettings({port_groups: {'alarm': {display_name: 'Home Alarm'}, 'alarm.area1': {}}})
        expect(groupName(t.byKey.get('alarm')!, settings)).toBe('Home Alarm')
        expect(groupName(t.byKey.get('alarm.area1')!, settings)).toBe('Area1')
    })

    it('ignores blank or missing settings', () => {
        expect(portGroupSettings({})).toEqual({})
        expect(portGroupSettings({port_groups: 'bad'})).toEqual({})
        expect(groupName(t.byKey.get('alarm')!, {alarm: {display_name: ' '}})).toBe('Alarm')
    })

    it('keeps settings under the full key', () => {
        expect(groupSettingPath('hub.alarm', 'display_name')).toEqual(['port_groups', 'hub.alarm', 'display_name'])
    })
})

describe('countShown', () => {
    it('counts shown ports with subgroups and own ports', () => {
        const t = tree(['alarm', 'alarm.zone1', 'alarm.area1.armed', 'alarm.area1.x', 'y'])
        const counts = countShown(t.root, p => p.id !== 'alarm.area1.x')
        expect(counts.get('')).toBe(4)
        expect(counts.get('alarm')).toBe(3)
        expect(counts.get('alarm.area1')).toBe(1)
    })
})

describe('groupNameChange', () => {
    it('saves a trimmed name', () => {
        expect(groupNameChange({}, 'alarm', ' Home ')).toEqual(
            {path: ['port_groups', 'alarm', 'display_name'], value: 'Home'})
    })

    it('drops the group settings for a blank name when nothing else is in them', () => {
        expect(groupNameChange({alarm: {display_name: 'A'}}, 'alarm', ' ')).toEqual(
            {path: ['port_groups', 'alarm'], value: undefined})
    })

    it('keeps other group settings for a blank name', () => {
        const settings = {alarm: {display_name: 'A', icon: 'x'} as Record<string, string>}
        expect(groupNameChange(settings, 'alarm', '')).toEqual(
            {path: ['port_groups', 'alarm', 'display_name'], value: undefined})
    })
})

describe('groupsBelow', () => {
    it('lists the group and all below it, with the groups between', () => {
        const t = tree(['a.x.p', 'a.x.y.q', 'a.x.y.r', 'a.z', 'b'])
        const found = groupsBelow(t.byKey.get('a')!).map(e => [e.group.key, e.trail.map(g => g.key)])
        expect(found).toEqual([['a', []], ['a.x', []], ['a.x.y', ['a.x']]])
    })
})

describe('renamedGroup', () => {
    it('finds the new key through the ports of the group', () => {
        expect(renamedGroup('a.b', {'a.bc.x': 'z.x', 'a.b.c.x': 'd.c.x'})).toBe('d')
        expect(renamedGroup('a', {'a.x': 'x'})).toBe('')
    })

    it('finds nothing for a group whose ports were not renamed with it', () => {
        expect(renamedGroup('a', {'b.x': 'c.x', 'a.x': 'a2.y'})).toBeUndefined()
    })
})
