import {nextTick} from 'vue'

/** Scroll to the first field of a form that shows an error. */
export async function showFirstError(form: HTMLElement | null): Promise<void> {
    await nextTick()
    form?.querySelector('[id$="-error"], [data-testid="nested-error"]')?.scrollIntoView({block: 'center'})
}
