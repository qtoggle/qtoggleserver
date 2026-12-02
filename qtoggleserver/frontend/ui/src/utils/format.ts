/** Fill in `%(name)s` placeholders, as in the old UI's texts. */
export function formatText(text: string, values: Record<string, unknown>): string {
    return text.replace(/%\((\w+)\)s/g, (_, name: string) => String(values[name] ?? ''))
}
