import {describe, expect, it} from 'vitest'

import type {DeviceAttrs, Port, SlaveDevice} from '@/api/types'

import {portChoices} from './port-choices'

function port(id: string, extra: Partial<Port> = {}): Port {
    return {id, type: 'boolean', display_name: '', writable: true, enabled: true, value: null, ...extra}
}

const main = {name: 'main', display_name: 'Main'} as DeviceAttrs
const slaves = {hub: {name: 'hub', attrs: {name: 'hub', display_name: 'The Hub'}} as SlaveDevice}

describe('portChoices', () => {
    it('names, sorts and leaves out internal ports', () => {
        const ports = [port('relay', {display_name: 'Relay'}), port('hub.temp'), port('a', {internal: true})]
        expect(portChoices(ports, slaves, main, true, {})).toEqual([
            {
                value: 'hub.temp', label: 'temp', description: 'The Hub', id: 'hub.temp',
                phrase: 'The Hub hub temp hub.temp'
            },
            {value: 'relay', label: 'Relay', description: 'Main', id: 'relay', phrase: 'Main main Relay relay'}
        ])
    })

    it('skips the main device when slaves are off, and applies the filter', () => {
        const ports = [port('relay'), port('temp', {type: 'number'})]
        expect(portChoices(ports, {}, main, false, {}, p => p.type === 'number')).toEqual([
            {value: 'temp', label: 'temp', description: '', phrase: 'temp'}
        ])
    })

    it('shows the port groups by their names, as the Ports page does', () => {
        const ports = [
            port('alarm.area1.armed', {display_name: 'Armed'}), port('alarm.area1.zone1'), port('hub.bat.soc'),
            port('hub.bat.volt')
        ]
        const settings = {port_groups: {'alarm.area1': {display_name: 'Ground Floor'}}}
        const choices = portChoices(ports, slaves, main, true, settings)
        expect(choices.map(c => [c.value, c.label, c.description])).toEqual([
            ['alarm.area1.armed', 'Armed', 'Main › Ground Floor'],
            ['alarm.area1.zone1', 'zone1', 'Main › Ground Floor'],
            ['hub.bat.soc', 'soc', 'The Hub › Bat'],
            ['hub.bat.volt', 'volt', 'The Hub › Bat']
        ])
        // The search finds a port by its group's name and by its id.
        expect(choices[0]!.phrase).toBe('Main main Ground Floor Armed alarm.area1.armed')
    })
})
