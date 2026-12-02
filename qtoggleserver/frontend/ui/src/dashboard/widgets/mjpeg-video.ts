// Rules for the MJPEGVideo widget.
import {cfgBoolean, cfgString} from './config'

export interface MJPEGVideoConfig {
    url: string
    backgroundColor: string
    preserveAspectRatio: boolean
}

export function mjpegVideoConfig(config: Record<string, unknown> | undefined): MJPEGVideoConfig {
    return {
        url: cfgString(config, 'url'),
        backgroundColor: cfgString(config, 'backgroundColor', '@background-color') || '@background-color',
        preserveAspectRatio: cfgBoolean(config, 'preserveAspectRatio', true)
    }
}

/** The widget needs a URL, and the stream must not have failed to load. */
export function mjpegVideoValid(url: string, failed: boolean): boolean {
    return url !== '' && !failed
}

export function mjpegVideoFit(preserveAspectRatio: boolean): 'contain' | 'fill' {
    return preserveAspectRatio ? 'contain' : 'fill'
}
