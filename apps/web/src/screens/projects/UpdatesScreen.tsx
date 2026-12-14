import { Megaphone } from 'lucide-react';
import { PlaceholderScreen } from '../PlaceholderScreen';

/** Placeholder: a later stage replaces this screen. */
export function UpdatesScreen() {
  return <PlaceholderScreen title="Project updates" icon={<Megaphone size={18} />} note="Project updates" bare />;
}
