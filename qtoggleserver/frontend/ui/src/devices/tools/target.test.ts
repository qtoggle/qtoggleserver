import {describe, expect, it} from 'vitest'

import type {DeviceAttrs, SlaveDevice} from '@/api/types'

import {mainTarget, slaveOf, slaveTarget} from './target'

describe('targets', () => {
    it('describes the main device', () => {
        const device = {name: 'hub', display_name: 'The Hub', flags: ['backup']} as DeviceAttrs
        expect(mainTarget(device)).toEqual({name: 'hub', displayName: 'The Hub', flags: ['backup'], slave: false})
    })

    it('describes a slave, even one that sent no attributes yet', () => {
        const slave = {name: 's1', attrs: {display_name: 'Slave', flags: ['firmware']}} as unknown as SlaveDevice
        expect(slaveTarget(slave)).toEqual({name: 's1', displayName: 'Slave', flags: ['firmware'], slave: true})
        const bare = slaveTarget({name: 's2'} as SlaveDevice)
        expect(bare).toEqual({name: 's2', displayName: 's2', flags: [], slave: true})
    })

    it('goes through the master only for a slave', () => {
        expect(slaveOf({name: 's1', slave: true})).toBe('s1')
        expect(slaveOf({name: 'hub', slave: false})).toBeNull()
    })
})
