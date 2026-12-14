import { Wrench } from 'lucide-react';
import { PlaceholderScreen } from '../PlaceholderScreen';

/** Placeholder: a later stage replaces this screen. */
export function DevScreen() {
  return <PlaceholderScreen title="Dev panel" icon={<Wrench size={18} />} note="Dev panel: reset, keys, deliveries, fire event, Jira simulation, faults" />;
}
