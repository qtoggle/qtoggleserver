import {addIcon, getIcon} from '@iconify/vue'

const STROKE = 'fill="none" stroke="currentColor"'
/** What the arrows of "download" and "upload" go into or out of. It is 15px wide, so that its middle is a pixel. */
const TRAY = `<path ${STROKE} d="M.5 10v3A1.5 1.5 0 0 0 2 14.5h11a1.5 1.5 0 0 0 1.5-1.5v-3"/>`

// These Bootstrap icons have 1px strokes centered on a pixel edge, so they blur. These sit on whole pixels.
const SHARP_ICONS: Record<string, string> = {
    'plus': '<path fill="currentColor" d="M7 3h1v4h4v1H8v4H7V8H3V7h4z"/>',
    'dash': '<path fill="currentColor" d="M3 7h9v1H3z"/>',
    'sliders2': '<path fill="currentColor" d="M1 3h9v1H1zM10 1h1v5h-1zM12 3h3v1h-3zM1 7h3v1H1zM5 5h1v5H5zM6 7h9v1H6z' +
        'M1 11h9v1H1zM10 9h1v5h-1zM12 11h3v1h-3z"/>',
    'card-list': `<path ${STROKE} d="M2 1.5h12A1.5 1.5 0 0 1 15.5 3v9a1.5 1.5 0 0 1-1.5 1.5H2` +
        'A1.5 1.5 0 0 1 .5 12V3A1.5 1.5 0 0 1 2 1.5z"/>' +
        '<path fill="currentColor" d="M3 4h1v1H3zM5 4h8v1H5zM3 7h1v1H3zM5 7h8v1H5zM3 10h1v1H3zM5 10h8v1H5z"/>',
    'download': `${TRAY}<path ${STROKE} d="M7.5 1v10.5M4.5 8.5l3 3 3-3"/>`,
    'upload': `${TRAY}<path ${STROKE} d="M7.5 12V1.5M4.5 4.5l3-3 3 3"/>`
}

// Other Bootstrap icons whose 1px lines straddle two pixels. Half a pixel right or down makes them sharp.
const SHIFTED_ICONS: Record<string, [x: number, y: number]> = {
    'arrow-left': [0, 0.5],
    'arrow-right': [0, 0.5],
    'arrow-up': [0.5, 0],
    'arrow-down': [0.5, 0],
    'arrow-bar-left': [0, 0.5],
    'arrow-bar-right': [0, 0.5],
    'arrows-move': [0, 0.5],
    'grip-vertical': [0, 0.5],
    'list': [0, 0.5],
    'plus-slash-minus': [0.5, 0.5]
}

// Port chip glyphs, drawn on a 12px grid with whole-pixel strokes. Bootstrap's 16px ones blur when shrunk.
const CHIP_ICONS: Record<string, string> = {
    'chip-hash': '<path fill="currentColor" d="M4 2h1v8H4zM7 2h1v8H7zM2 4h8v1H2zM2 7h8v1H2z"/>',
    'chip-braces': '<path fill="currentColor" d="M3 2h2v1H3zM3 3h1v7H3zM2 6h1v1H2zM3 10h2v1H3z' +
        'M7 2h2v1H7zM8 3h1v7H8zM9 6h1v1H9zM7 10h2v1H7z"/>',
    // A pencil writing on a line. Its slanted edges are smoothed; the line sits on whole pixels.
    'chip-writable': '<path fill="currentColor" d="M1.8 8.6L4.45 8.11L8.9 4.11L7.03 2.03L2.58 6.02Z' +
        'M9.49 3.58L10.54 2.64L8.66 0.56L7.62 1.49ZM1 10h10v1H1z"/>'
}

/** Replace blurry Bootstrap icons and add our own. Call after the UI plugin, which registers the originals. */
export function registerSharpIcons(): void {
    for (const [name, body] of Object.entries(SHARP_ICONS)) {
        addIcon(`bi:${name}`, {body, width: 16, height: 16})
    }
    for (const [name, [x, y]] of Object.entries(SHIFTED_ICONS)) {
        const icon = getIcon(`bi:${name}`)
        if (icon) {
            addIcon(`bi:${name}`, {...icon, left: icon.left - x, top: icon.top - y})
        }
    }
    for (const [name, body] of Object.entries(CHIP_ICONS)) {
        addIcon(`qt:${name}`, {body, width: 12, height: 12})
    }
}
