import {describe, expect, it} from 'vitest'

import {arrangeActions, type PageAction} from './page-actions'

const add: PageAction = {label: 'Add', icon: 'i-bi-plus', button: 'primary', clearIcon: true, testid: 'add'}
const history: PageAction = {label: 'History', icon: 'i-bi-graph-up', button: 'neutral', testid: 'history'}
const reboot: PageAction = {label: 'Reboot', icon: 'i-bi-arrow-clockwise', testid: 'reboot'}
const remove: PageAction = {label: 'Remove', icon: 'i-bi-trash', danger: true, testid: 'remove'}
const ids = (actions: PageAction[]) => actions.map(action => action.testid)

describe('arrangeActions', () => {
    it('shows the buttons in the bar, and the rest in the menu with the risky ones last', () => {
        const {buttons, menu} = arrangeActions([remove, add, reboot, history], false)
        expect(ids(buttons)).toEqual(['add', 'history'])
        expect(menu.map(ids)).toEqual([['reboot'], ['remove']])
    })

    it('keeps only the first button on small screens', () => {
        const {buttons, menu} = arrangeActions([add, history, remove], true)
        expect(ids(buttons)).toEqual(['add'])
        expect(menu.map(ids)).toEqual([['history'], ['remove']])
    })

    it('moves a first button whose icon needs its label into the menu on small screens', () => {
        const {buttons, menu} = arrangeActions([history, remove], true)
        expect(buttons).toEqual([])
        expect(menu.map(ids)).toEqual([['history'], ['remove']])
    })

    it('has no menu when every action is a button', () => {
        expect(arrangeActions([add], false).menu).toEqual([])
    })
})
