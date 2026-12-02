export function getCookie(name: string): string | null {
    for (const part of document.cookie.split(';')) {
        const [key, ...rest] = part.trim().split('=')
        if (key === name) {
            return decodeURIComponent(rest.join('='))
        }
    }

    return null
}

/** Set a cookie on path `/`, so the old UI at `/frontend/` sees it too. */
export function setCookie(name: string, value: string, validDays: number): void {
    const expires = new Date(Date.now() + validDays * 24 * 3600 * 1000).toUTCString()
    document.cookie = `${name}=${encodeURIComponent(value)}; expires=${expires}; path=/`
}

export function clearCookie(name: string): void {
    document.cookie = `${name}=; expires=${new Date(0).toUTCString()}; path=/`
}
