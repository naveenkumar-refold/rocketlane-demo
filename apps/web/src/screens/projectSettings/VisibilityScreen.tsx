import { Eye } from 'lucide-react';
import { PlaceholderScreen } from '../PlaceholderScreen';

/** Placeholder: a later stage replaces this screen. */
export function VisibilityScreen() {
  return <PlaceholderScreen title="Project visibility" icon={<Eye size={18} />} note="Project settings: visibility" />;
}
