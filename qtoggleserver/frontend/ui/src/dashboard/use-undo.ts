import type {DashboardNode} from '@/api/types'
import type {Restored} from '@/dashboard/edit'
import {useDataStore} from '@/stores/data'
import {strings} from '@/strings'
import {useErrorToast} from '@/utils/use-error-toast'

/** How long the Undo toast stays, in milliseconds. */
export const UNDO_DURATION = 6000

const FAILURES = {
    'panel-gone': strings.dashboard.undoNoPanel,
    'group-gone': strings.dashboard.undoNoGroup,
    'name-taken': strings.dashboard.undoNameTaken
}

/**
 * A removal that shows a toast with Undo instead of asking first. `restore` puts the item back into the dashboard as
 * it is when Undo is clicked, not as it was at removal, so changes made meanwhile are kept.
 */
export function useUndoToast(): (
    title: string, restore: (roots: DashboardNode[]) => Restored, afterUndo?: () => void | Promise<void>
) => void {
    const toast = useToast()
    const data = useDataStore()
    const showError = useErrorToast()

    return (title, restore, afterUndo) => {
        const shown = toast.add({
            title,
            icon: 'i-lucide-trash-2',
            duration: UNDO_DURATION,
            actions: [{
                label: strings.dashboard.undo,
                color: 'neutral',
                variant: 'outline',
                // Not in the button props' type, but passed on to the button.
                ...{'data-testid': 'undo-remove'},
                onClick: async () => {
                    toast.remove(shown.id)
                    const result = restore(data.panels)
                    if ('error' in result) {
                        toast.add({title: FAILURES[result.error], color: 'error'})
                        return
                    }
                    try {
                        if (result.roots !== data.panels) {
                            await data.savePanels(result.roots)
                        }
                        await afterUndo?.()
                    }
                    catch (e) {
                        showError(e, strings.dashboard.undoFailed)
                    }
                }
            }]
        })
    }
}
