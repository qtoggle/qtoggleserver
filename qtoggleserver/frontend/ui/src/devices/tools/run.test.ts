import {describe, expect, it} from 'vitest'

import {runSteps} from './run'
import type {StepState} from './run'

function setup(cancelAfter = Infinity) {
    const states: Record<string, StepState[]> = {}
    const ran: string[] = []
    const hooks = {
        onState: (name: string, state: StepState) => {
            (states[name] ??= []).push(state)
        },
        isCancelled: () => ran.length >= cancelAfter,
        skippedMessage: 'skipped'
    }

    return {states, ran, hooks}
}

describe('runSteps', () => {
    it('runs the steps in order', async () => {
        const {states, ran, hooks} = setup()
        const ok = await runSteps(['a', 'b'], async (name) => {
            ran.push(name)
        }, hooks)
        expect(ok).toBe(true)
        expect(ran).toEqual(['a', 'b'])
        expect(states.a!.map(s => s.status)).toEqual(['running', 'done'])
    })

    it('marks the failed step and skips the rest', async () => {
        const {states, ran, hooks} = setup()
        const ok = await runSteps(['a', 'b', 'c'], async (name) => {
            ran.push(name)
            if (name === 'b') {
                throw new Error('broken')
            }
        }, hooks)
        expect(ok).toBe(false)
        expect(ran).toEqual(['a', 'b'])
        expect(states.b!.at(-1)).toEqual({status: 'failed', message: 'broken'})
        expect(states.c).toEqual([{status: 'skipped', message: 'skipped'}])
    })

    it('skips the rest when cancelled', async () => {
        const {states, ran, hooks} = setup(1)
        const ok = await runSteps(['a', 'b'], async (name) => {
            ran.push(name)
        }, hooks)
        expect(ok).toBe(false)
        expect(ran).toEqual(['a'])
        expect(states.b).toEqual([{status: 'skipped', message: 'skipped'}])
    })
})
