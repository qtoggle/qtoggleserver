import {strings} from '@/strings'

/** Fill in `%(name)s` placeholders, as in the old UI's texts. */
export function formatText(text: string, values: Record<string, unknown>): string {
    return text.replace(/%\((\w+)\)s/g, (_, name: string) => String(values[name] ?? ''))
}

function formatAge(seconds: number): string {
    if (seconds < 60) {
        return formatText(strings.attrdefs.age.seconds, {count: seconds})
    }
    if (seconds < 3600) {
        return formatText(strings.attrdefs.age.minutes, {count: Math.floor(seconds / 60)})
    }
    if (seconds < 86400) {
        return formatText(strings.attrdefs.age.hours, {count: Math.floor(seconds / 3600)})
    }

    return formatText(strings.attrdefs.age.days, {count: Math.floor(seconds / 86400)})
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

    return `${time} (${formatText(strings.attrdefs.ago, {age: formatAge(age)})})`
}
