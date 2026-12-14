import { Plane } from 'lucide-react';
import { PlaceholderScreen } from '../PlaceholderScreen';

/** Placeholder: a later stage replaces this screen. */
export function PlanScreen() {
  return <PlaceholderScreen title="Project plan" icon={<Plane size={18} />} note="Project plan: board and timeline (screens 04, 05)" bare />;
}
