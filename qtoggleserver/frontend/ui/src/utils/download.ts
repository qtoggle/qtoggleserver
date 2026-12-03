/** Offer text as a file the browser saves. */
export function downloadFile(filename: string, mimeType: string, content: string): void {
    const url = URL.createObjectURL(new Blob([content], {type: mimeType}))
    const link = document.createElement('a')
    link.href = url
    link.download = filename
    document.body.append(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
}
