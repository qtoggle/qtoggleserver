/** An IPv4 netmask such as `255.255.255.0` from its length in bits. */
export function netmaskFromLen(len: number): string {
    const bits = Math.min(32, Math.max(0, Math.round(len)))
    const mask = bits === 0 ? 0 : (0xFFFFFFFF << (32 - bits)) >>> 0

    return [24, 16, 8, 0].map(shift => (mask >>> shift) & 0xFF).join('.')
}

/** The length in bits of an IPv4 netmask; 0 when it is empty or not made of four numbers. */
export function netmaskToLen(netmask: string): number {
    const parts = netmask.split('.').map(part => parseInt(part, 10))
    if (parts.length !== 4 || parts.some(part => Number.isNaN(part))) {
        return 0
    }
    let mask = ((parts[0]! << 24) + (parts[1]! << 16) + (parts[2]! << 8) + parts[3]!) >>> 0
    if (!mask) {
        return 0
    }

    let len = 0
    while ((mask & 1) === 0) {
        mask >>>= 1
        len++
    }

    return 32 - len
}
