import {addIcon, getIcon} from '@iconify/vue'
import {describe, expect, it} from 'vitest'

import {registerSharpIcons} from '@/icons'

describe('registerSharpIcons', () => {
    it('moves icons with straddling lines by half a pixel, keeping their shape', () => {
        const body = '<path d="M2.5 8h11"/>'
        addIcon('bi:list', {body, width: 16, height: 16})
        registerSharpIcons()
        expect(getIcon('bi:list')).toMatchObject({body, left: 0, top: -0.5, width: 16, height: 16})
    })
})
