import { ClipboardList } from 'lucide-react';
import { PlaceholderScreen } from '../PlaceholderScreen';

/** Placeholder: a later stage replaces this screen. */
export function GeneralScreen() {
  return <PlaceholderScreen title="General information" icon={<ClipboardList size={18} />} note="Project settings: general information (screen 10)" />;
}
