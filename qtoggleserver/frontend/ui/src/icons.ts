import {addIcon} from '@iconify/vue'

// The Bootstrap plus and dash have 1px strokes centered on a pixel edge, so they blur. These sit on whole pixels.
const SHARP_ICONS: Record<string, string> = {
    plus: '<path fill="currentColor" d="M7 3h1v4h4v1H8v4H7V8H3V7h4z"/>',
    dash: '<path fill="currentColor" d="M3 7h9v1H3z"/>'
}

/** Replace blurry Bootstrap icons. Call after the UI plugin, which registers the originals. */
export function registerSharpIcons(): void {
    for (const [name, body] of Object.entries(SHARP_ICONS)) {
        addIcon(`bi:${name}`, {body, width: 16, height: 16})
    }
}
