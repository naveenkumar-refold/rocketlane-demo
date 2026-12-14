import { ClipboardCheck } from 'lucide-react';
import { PlaceholderScreen } from '../PlaceholderScreen';

/** Placeholder: a later stage replaces this screen. */
export function NewProjectScreen() {
  return <PlaceholderScreen title="New project" icon={<ClipboardCheck size={18} />} note="New project form (screen 03)" />;
}
