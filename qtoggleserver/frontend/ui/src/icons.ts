import {addIcon} from '@iconify/vue'

// The Bootstrap plus and dash have 1px strokes centered on a pixel edge, so they blur. These sit on whole pixels.
const SHARP_ICONS: Record<string, string> = {
    plus: '<path fill="currentColor" d="M7 3h1v4h4v1H8v4H7V8H3V7h4z"/>',
    dash: '<path fill="currentColor" d="M3 7h9v1H3z"/>'
}

// Port chip glyphs, drawn on a 12px grid with whole-pixel strokes. Bootstrap's 16px ones blur when shrunk.
const CHIP_ICONS: Record<string, string> = {
    'chip-hash': '<path fill="currentColor" d="M4 2h1v8H4zM7 2h1v8H7zM2 4h8v1H2zM2 7h8v1H2z"/>',
    'chip-braces': '<path fill="currentColor" d="M3 2h2v1H3zM3 3h1v7H3zM2 6h1v1H2zM3 10h2v1H3z' +
        'M7 2h2v1H7zM8 3h1v7H8zM9 6h1v1H9zM7 10h2v1H7z"/>',
    'chip-writable': '<path fill="currentColor" d="M1 2h1v3H1zM5 2h2v3H5zM10 2h1v3h-1zM1 5h1v1H1zM4 5h1v1H4z' +
        'M7 5h1v1H7zM10 5h1v1h-1zM2 6h1v2H2zM4 6h1v2H4zM7 6h1v2H7zM9 6h1v2H9zM2 8h2v1H2zM8 8h2v1H8z' +
        'M3 9h1v1H3zM8 9h1v1H8z"/>'
}

/** Replace blurry Bootstrap icons and add our own. Call after the UI plugin, which registers the originals. */
export function registerSharpIcons(): void {
    for (const [name, body] of Object.entries(SHARP_ICONS)) {
        addIcon(`bi:${name}`, {body, width: 16, height: 16})
    }
    for (const [name, body] of Object.entries(CHIP_ICONS)) {
        addIcon(`qt:${name}`, {body, width: 12, height: 12})
    }
}
