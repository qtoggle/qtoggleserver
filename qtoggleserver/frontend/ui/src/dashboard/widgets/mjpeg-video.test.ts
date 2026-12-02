import {describe, expect, it} from 'vitest'

import {mjpegVideoConfig, mjpegVideoFit, mjpegVideoValid} from './mjpeg-video'

describe('MJPEGVideo', () => {
    it('reads defaults from an empty config', () => {
        expect(mjpegVideoConfig(undefined)).toEqual({
            url: '',
            backgroundColor: '@background-color',
            preserveAspectRatio: true
        })
    })

    it('reads stored values and ignores wrong types', () => {
        expect(mjpegVideoConfig({url: 'http://cam/s', backgroundColor: '@red-color', preserveAspectRatio: false}))
            .toEqual({url: 'http://cam/s', backgroundColor: '@red-color', preserveAspectRatio: false})
        expect(mjpegVideoConfig({url: 5, backgroundColor: '', preserveAspectRatio: 'no'}))
            .toEqual({url: '', backgroundColor: '@background-color', preserveAspectRatio: true})
    })

    it('is valid only with a URL and no load failure', () => {
        expect(mjpegVideoValid('', false)).toBe(false)
        expect(mjpegVideoValid('http://cam/s', false)).toBe(true)
        expect(mjpegVideoValid('http://cam/s', true)).toBe(false)
    })

    it('fits by the aspect ratio setting', () => {
        expect(mjpegVideoFit(true)).toBe('contain')
        expect(mjpegVideoFit(false)).toBe('fill')
    })
})
