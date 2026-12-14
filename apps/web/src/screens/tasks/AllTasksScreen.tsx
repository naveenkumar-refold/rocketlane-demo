import { ListChecks } from 'lucide-react';
import { PlaceholderScreen } from '../PlaceholderScreen';

/** Placeholder: a later stage replaces this screen. */
export function AllTasksScreen() {
  return <PlaceholderScreen title="All tasks" icon={<ListChecks size={18} />} note="All tasks with saved-view sidebar (screen 18)" />;
}
