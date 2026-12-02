import {describe, expect, it} from 'vitest'

import {sequenceConfig} from './sequence'

describe('sequenceConfig', () => {
    it('reads the stored sequence, repeating once by default', () => {
        expect(sequenceConfig({values: [true, false], delays: [100, 200]}))
            .toEqual({values: [true, false], delays: [100, 200], repeat: 1})
        expect(sequenceConfig({values: [1], delays: [50], repeatCount: 0})!.repeat).toBe(0)
    })

    it('rejects sequences that cannot be played', () => {
        expect(sequenceConfig({})).toBeNull()
        expect(sequenceConfig({values: [true], delays: []})).toBeNull()
        expect(sequenceConfig({values: ['x'], delays: [10]})).toBeNull()
    })
})
