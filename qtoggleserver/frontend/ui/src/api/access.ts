import {apiCall, isClockSkewed} from './client'

export type AccessLevelName = 'admin' | 'normal' | 'viewonly' | 'none'

export enum AccessLevel {
    None = 0,
    ViewOnly = 10,
    Normal = 20,
    Admin = 30
}

const LEVELS: Record<AccessLevelName, AccessLevel> = {
    admin: AccessLevel.Admin,
    normal: AccessLevel.Normal,
    viewonly: AccessLevel.ViewOnly,
    none: AccessLevel.None
}

async function askAccess(): Promise<AccessLevel> {
    const response = await apiCall<{level: AccessLevelName}>({path: '/access'})

    return LEVELS[response.level] ?? AccessLevel.None
}

export async function getAccess(): Promise<AccessLevel> {
    const skewKnown = isClockSkewed()
    const level = await askAccess()
    // The first answer may show a wrong local clock, which got our `iat` rejected. Retries leave `iat` out.
    if (level === AccessLevel.None && !skewKnown && isClockSkewed()) {
        return askAccess()
    }

    return level
}
