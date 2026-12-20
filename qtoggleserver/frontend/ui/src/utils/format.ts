import {strings} from '@/strings'

/** Fill in `%(name)s` placeholders, as in the old UI's texts. */
export function formatText(text: string, values: Record<string, unknown>): string {
    return text.replace(/%\((\w+)\)s/g, (_, name: string) => String(values[name] ?? ''))
}

const SPAN_UNITS = [['day', 86400], ['hour', 3600], ['minute', 60], ['second', 1]] as const

function spanPart(unit: typeof SPAN_UNITS[number][0], count: number): string {
    return formatText(strings.attrdefs.spans[unit][count === 1 ? 'one' : 'many'], {count})
}

/**
 * A span in seconds, briefly: its largest unit, plus the next one down for days and hours. "3 days 4 h",
 * "4 h 12 min", "12 min" or "5 s". Use it for every duration shown.
 */
export function formatSpan(seconds: number): string {
    const total = Math.max(0, Math.floor(seconds))
    const top = SPAN_UNITS.findIndex(([, size]) => total >= size)
    if (top < 0) {
        return spanPart('second', 0)
    }

    const [unit, size] = SPAN_UNITS[top]!
    const parts = [spanPart(unit, Math.floor(total / size))]
    // Days and hours get the next unit down too, when it isn't zero.
    if (top < 2) {
        const [next, nextSize] = SPAN_UNITS[top + 1]!
        const count = Math.floor(total % size / nextSize)
        if (count) {
            parts.push(spanPart(next, count))
        }
    }

    return parts.join(strings.attrdefs.spanJoin)
}

const pad = (n: number): string => String(n).padStart(2, '0')

/** A time in seconds since Epoch, followed by how long ago it was, as the old UI did. 0 or null means never. */
export function formatTimeAgo(timestamp: number | null | undefined, now: number = Date.now()): string {
    if (!timestamp) {
        return `(${strings.attrdefs.never})`
    }

    const date = new Date(timestamp * 1000)
    const time = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ` +
        `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
    const age = Math.max(0, Math.round(now / 1000 - timestamp))

    return `${time} (${formatText(strings.attrdefs.ago, {age: formatSpan(age)})})`
}

/** Capitalize the first letter of each word, leaving the rest as it is. */
export function capitalizeWords(text: string): string {
    return text.replace(/(^|\s)(\S)/g, (_, space: string, c: string) => space + c.toUpperCase())
}
