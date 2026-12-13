/** The browser window's title: the app name, then the page, as the old UI showed it. */
export function windowTitle(appName: string, page: string | null | undefined): string {
    return page ? `${appName} - ${page}` : appName
}
