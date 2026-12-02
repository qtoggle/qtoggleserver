import {apiCall} from './client'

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

export async function getAccess(): Promise<AccessLevel> {
    const response = await apiCall<{level: AccessLevelName}>({path: '/access'})

    return LEVELS[response.level] ?? AccessLevel.None
}
