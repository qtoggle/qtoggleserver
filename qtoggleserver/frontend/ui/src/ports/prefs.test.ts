import {describe, expect, it} from 'vitest'

import {showOfflineDevices} from './prefs'

describe('showOfflineDevices', () => {
    it('shows offline devices unless the pref is false', () => {
        expect(showOfflineDevices(undefined)).toBe(true)
        expect(showOfflineDevices(true)).toBe(true)
        expect(showOfflineDevices(false)).toBe(false)
    })
})
