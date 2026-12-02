import {describe, expect, it} from 'vitest'

import {parseConfig} from './config'

describe('parseConfig', () => {
    it('fills in defaults for missing values', () => {
        const config = parseConfig('{"version": "1.2.3", "slaves_enabled": false}')
        expect(config.version).toBe('1.2.3')
        expect(config.slaves_enabled).toBe(false)
        expect(config.base_prefix).toBe('/')
    })

    it('uses defaults for empty or invalid input', () => {
        expect(parseConfig(null).base_prefix).toBe('/')
        expect(parseConfig('not json').version).toBe('unknown')
    })
})
