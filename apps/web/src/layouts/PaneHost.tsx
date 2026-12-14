import { EmptyState } from '../ui/EmptyState';
import { SlideOverPane } from '../ui/SlideOverPane';
import { usePaneParam } from './usePaneParam';

/**
 * Renders the task/phase pane at shell level whenever `?task=` or `?phase=` is present.
 * Stage 3b replaces the placeholder body with the real pane.
 */
export function PaneHost() {
  const { kind, id, close } = usePaneParam();
  if (!kind || !id) return null;
  return (
    <SlideOverPane open onClose={close} title={`${kind === 'task' ? 'Task' : 'Phase'} ${id}`}>
      <EmptyState title="Task pane" text={`The ${kind} pane for ${id} will be built in stage 3b.`} />
    </SlideOverPane>
  );
}
