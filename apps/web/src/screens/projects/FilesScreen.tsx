import { Layers } from 'lucide-react';
import { PlaceholderScreen } from '../PlaceholderScreen';

/** Placeholder: a later stage replaces this screen. */
export function FilesScreen() {
  return <PlaceholderScreen title="All files" icon={<Layers size={18} />} note="All files" bare />;
}
