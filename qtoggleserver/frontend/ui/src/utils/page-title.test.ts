import {describe, expect, it} from 'vitest'

import {windowTitle} from './page-title'

describe('windowTitle', () => {
    it('puts the page after the app name', () => {
        expect(windowTitle('Hub', 'Living room')).toBe('Hub - Living room')
    })

    it('shows just the app name without a page', () => {
        expect(windowTitle('Hub', null)).toBe('Hub')
        expect(windowTitle('Hub', '')).toBe('Hub')
    })
})
