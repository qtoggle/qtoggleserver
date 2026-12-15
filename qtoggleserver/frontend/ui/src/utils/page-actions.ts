import {pageSlot} from '@/utils/page-slot'

/** An action of the current page, shown in the top bar. */
export interface PageAction {
    label: string
    icon: string
    /** Shows the action as a button: `primary` for the page's main one. Others go in the ⋮ menu. */
    button?: 'primary' | 'neutral'
    /** The icon says what the action does without its label, such as + for Add. Only such buttons stay on phones. */
    clearIcon?: boolean
    to?: string
    onSelect?: () => void
    disabled?: boolean
    /** For actions that destroy data. The menu shows them in red, after the others. */
    danger?: boolean
    testid: string
}

const actionsSlot = pageSlot<PageAction[]>()

export const currentPageActions = actionsSlot.current

/** Show the page's actions in the top bar while the calling component lives. */
export function usePageActions(actions: () => PageAction[] | null): void {
    actionsSlot.use(actions)
}

/**
 * Splits the actions into the bar's buttons and the menu's groups. Small screens show only the first button, and only
 * when its icon is clear without the label.
 */
export function arrangeActions(actions: PageAction[], small: boolean): {buttons: PageAction[], menu: PageAction[][]} {
    const buttons = small
        ? actions.filter(action => action.button).slice(0, 1).filter(action => action.clearIcon)
        : actions.filter(action => action.button)
    const rest = actions.filter(action => !buttons.includes(action))
    const menu = [rest.filter(action => !action.danger), rest.filter(action => action.danger)]
    return {buttons, menu: menu.filter(group => group.length)}
}
