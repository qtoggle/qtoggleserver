import {afterEach, beforeAll, beforeEach, describe, expect, it, vi} from 'vitest'
import type {RouteLocationNormalized, Router} from 'vue-router'

import {RESTORE_TIMEOUT, SCROLL_CLASS, restoreScroll, trackScroll} from './scroll'

const back = {path: '/ports/a'} as RouteLocationNormalized
const port = {path: '/ports/a/p1'} as RouteLocationNormalized

let frames: FrameRequestCallback[] = []
let now = 0
let element: HTMLElement
// The largest offset the browser allows, which grows as the page fills in.
let maxOffset = 0
let scrollTop = 0
let startNavigation: () => void

function runFrame(): void {
    const pending = frames
    frames = []
    pending.forEach(frame => frame(now))
}

/** Scroll the page as the user would, saving the offset of the history entry at `position`. */
function scrollTo(position: number, offset: number): void {
    history.replaceState({position}, '')
    scrollTop = offset
    element.dispatchEvent(new Event('scroll'))
}

beforeAll(() => {
    trackScroll({
        beforeEach: (hook: () => void) => {
            startNavigation = hook
        },
        afterEach: vi.fn()
    } as unknown as Router)
})

beforeEach(() => {
    vi.stubGlobal('requestAnimationFrame', (frame: FrameRequestCallback) => frames.push(frame))
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    element = document.createElement('div')
    element.className = SCROLL_CLASS
    Object.defineProperty(element, 'scrollTop', {
        get: () => scrollTop,
        set: (value: number) => {
            scrollTop = Math.min(value, maxOffset)
        }
    })
    document.body.append(element)
    frames = []
    now = 0
    maxOffset = 500
})

afterEach(() => {
    element.remove()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

describe('restoreScroll', () => {
    it('opens a new page at the top', () => {
        scrollTop = 300
        restoreScroll(port, back, null)
        runFrame()
        expect(scrollTop).toBe(0)
    })

    it('keeps trying until the page is tall enough for the saved offset', () => {
        scrollTo(1, 300)
        maxOffset = 100
        restoreScroll(back, port, {})
        runFrame()
        expect(scrollTop).toBe(100)

        maxOffset = 500
        runFrame()
        expect(scrollTop).toBe(300)
        expect(frames).toHaveLength(0)
    })

    it('gives up after a while', () => {
        scrollTo(1, 300)
        maxOffset = 100
        restoreScroll(back, port, {})
        runFrame()
        now = RESTORE_TIMEOUT
        runFrame()
        expect(frames).toHaveLength(0)
        expect(scrollTop).toBe(100)
    })

    it('stops when the user scrolls', () => {
        scrollTo(1, 300)
        maxOffset = 100
        restoreScroll(back, port, {})
        runFrame()
        document.dispatchEvent(new Event('wheel'))
        maxOffset = 500
        scrollTop = 50
        runFrame()
        expect(scrollTop).toBe(50)
    })
})

describe('trackScroll', () => {
    it('ignores a key press while a page is swapped but not yet restoring', () => {
        scrollTo(1, 200)
        startNavigation()
        document.dispatchEvent(new Event('keydown'))
        // The swap scrolls the page on its own.
        scrollTo(1, 0)
        restoreScroll(back, port, {})
        runFrame()
        expect(scrollTop).toBe(200)
    })

    it('ignores a key press while a page is swapped during an earlier restore', () => {
        scrollTo(1, 200)
        maxOffset = 100
        restoreScroll(back, port, {})
        runFrame()
        startNavigation()
        document.dispatchEvent(new Event('keydown'))
        scrollTo(1, 0)
        runFrame()
        restoreScroll(back, port, {})
        runFrame()
        expect(scrollTop).toBe(100)
    })
})
