import { Search } from 'lucide-react';
import { PlaceholderScreen } from '../PlaceholderScreen';

/** Placeholder: a later stage replaces this screen. */
export function NotFoundScreen() {
  return <PlaceholderScreen title="Page not found" icon={<Search size={18} />} note="There is nothing at this address." />;
}
