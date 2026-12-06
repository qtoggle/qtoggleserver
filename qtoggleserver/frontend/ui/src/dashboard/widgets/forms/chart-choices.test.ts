import {describe, expect, it} from 'vitest'

import {groupsChoices, groupsFromKey, groupsKey, intervalChoices} from './chart-choices'

describe('chart choices', () => {
    it('offers the old intervals in seconds', () => {
        const choices = intervalChoices()
        expect(choices).toHaveLength(17)
        expect(choices[0]).toEqual({value: 1, label: '1 second'})
        expect(choices.find(c => c.value === 900)?.label).toBe('15 minutes')
        expect(choices.at(-1)).toEqual({value: 86400 * 366, label: '1 year'})
    })

    it('offers the old time groups', () => {
        const choices = groupsChoices()
        expect(choices).toHaveLength(13)
        expect(choices[0]).toEqual({value: '60:second', label: '1 minute (every second)'})
        expect(choices.find(c => c.value === '7:weekDay')?.label).toBe('1 week (every day)')
    })

    it('converts time groups to and from a key', () => {
        expect(groupsKey({multiplier: 24, unit: 'hour'})).toBe('24:hour')
        expect(groupsFromKey('24:hour')).toEqual({multiplier: 24, unit: 'hour'})
        expect(groupsFromKey('nonsense')).toBeNull()
    })
})
