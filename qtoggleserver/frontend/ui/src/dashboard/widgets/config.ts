// Readers for stored widget configs, which may be missing keys or hold other types.

export function cfgString(config: Record<string, unknown> | undefined, key: string, fallback = ''): string {
    const value = config?.[key]
    return typeof value === 'string' ? value : fallback
}

export function cfgNumber(config: Record<string, unknown> | undefined, key: string, fallback: number): number {
    const value = config?.[key]
    return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

export function cfgBoolean(config: Record<string, unknown> | undefined, key: string, fallback = false): boolean {
    const value = config?.[key]
    return typeof value === 'boolean' ? value : fallback
}
