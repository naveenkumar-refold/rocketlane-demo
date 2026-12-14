import { LayoutGrid } from 'lucide-react';
import { PlaceholderScreen } from '../PlaceholderScreen';

/** Placeholder: a later stage replaces this screen. */
export function BoardScreen() {
  return <PlaceholderScreen title="Board" icon={<LayoutGrid size={18} />} note="Project status board (screen 13)" bare />;
}
