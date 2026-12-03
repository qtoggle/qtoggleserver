import {describe, expect, it} from 'vitest'

import {searchRegExp} from './search'

describe('searchRegExp', () => {
    it('matches adjacent characters and ordered groups', () => {
        const re = searchRegExp(' temp  sens ')!
        expect(re.test('Temperature Sensor')).toBe(true)
        expect(re.test('sensor temperature')).toBe(false)
        expect(searchRegExp('tmp')!.test('temperature')).toBe(false)
    })

    it('escapes special characters and ignores empty queries', () => {
        expect(searchRegExp('a.b')!.test('axb')).toBe(false)
        expect(searchRegExp('  ')).toBeNull()
    })
})
