// Search as in the old UI: typed characters must be adjacent, and whitespace-separated groups must appear in order.

function escape(text: string): string {
    return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/** A case-insensitive expression for `query`, or null when it is empty. */
export function searchRegExp(query: string): RegExp | null {
    const groups = query.trim().split(/\s+/).filter(Boolean)
    return groups.length ? new RegExp(groups.map(escape).join('.*'), 'i') : null
}
