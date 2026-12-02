import {afterEach, describe, expect, it, vi} from 'vitest'

import {getPortHistory} from '@/api/endpoints'

import {decimate, fetchHistory, HISTORY_PAGE_SIZE, movingAverage, TooMuchHistoryError} from './history'

vi.mock('@/api/endpoints', () => ({getPortHistory: vi.fn()}))

function page(start: number, count: number): {timestamp: number, value: number}[] {
    return Array.from({length: count}, (_, i) => ({timestamp: start + i, value: i}))
}

describe('fetchHistory', () => {
    afterEach(() => {
        vi.mocked(getPortHistory).mockReset()
    })

    it('fetches pages until a short one', async () => {
        vi.mocked(getPortHistory)
            .mockResolvedValueOnce(page(100, HISTORY_PAGE_SIZE))
            .mockResolvedValueOnce(page(100 + HISTORY_PAGE_SIZE, 3))
        const samples = await fetchHistory('p', 100, 99999)
        expect(samples).toHaveLength(HISTORY_PAGE_SIZE + 3)
        expect(vi.mocked(getPortHistory).mock.calls[1])
            .toEqual(['p', 100 + HISTORY_PAGE_SIZE, 99999, HISTORY_PAGE_SIZE])
    })

    it('gives up after 5 full pages', async () => {
        vi.mocked(getPortHistory).mockImplementation(async (_id, from) => page(from, HISTORY_PAGE_SIZE))
        await expect(fetchHistory('p', 0, 1e9)).rejects.toBeInstanceOf(TooMuchHistoryError)
        expect(getPortHistory).toHaveBeenCalledTimes(5)
    })
})

describe('decimate', () => {
    it('keeps each window\'s extremes in time order', () => {
        const points = [5, 1, 9, 3, 2, 8, 7, 0].map((y, x) => ({x, y}))
        expect(decimate(points, 4)).toEqual([{x: 1, y: 1}, {x: 2, y: 9}, {x: 5, y: 8}, {x: 7, y: 0}])
        expect(decimate(points, 100)).toBe(points)
    })
})

describe('movingAverage', () => {
    it('averages around each point', () => {
        const points = [0, 3, 6, 9].map((y, x) => ({x, y}))
        expect(movingAverage(points, 3).map(p => p.y)).toEqual([1.5, 3, 6, 7.5])
    })
})
