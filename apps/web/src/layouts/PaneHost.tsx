import { PhasePane } from '../screens/pane/PhasePane';
import { TaskPane } from '../screens/pane/TaskPane';
import { usePaneParam } from './usePaneParam';

/** Renders the task/subtask/phase pane at shell level whenever `?task=` or `?phase=` is present. */
export function PaneHost() {
  const { kind, id } = usePaneParam();
  const n = Number(id);
  if (!kind || !Number.isInteger(n)) return null;
  return kind === 'task' ? <TaskPane key={`t${n}`} id={n} /> : <PhasePane key={`p${n}`} id={n} />;
}
