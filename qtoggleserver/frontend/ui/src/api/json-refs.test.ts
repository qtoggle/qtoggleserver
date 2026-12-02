import {describe, expect, it} from 'vitest'

import {resolveJSONRefs} from './json-refs'

describe('resolveJSONRefs', () => {
    it('replaces references with their targets', () => {
        const data = {
            defs: {'a/b': {x: 1}, 'c~d': [2, 3]},
            first: {$ref: '#/defs/a~1b'},
            list: [{$ref: '#/defs/c~0d/1'}]
        }
        const resolved = resolveJSONRefs(data)
        expect(resolved.first).toEqual({x: 1})
        expect(resolved.list).toEqual([3])
    })

    it('leaves objects with other keys alone', () => {
        expect(resolveJSONRefs({a: {$ref: '#/b', c: 1}})).toEqual({a: {$ref: '#/b', c: 1}})
    })
})
