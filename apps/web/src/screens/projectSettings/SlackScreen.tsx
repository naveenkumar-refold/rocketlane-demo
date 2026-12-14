import { Bell } from 'lucide-react';
import { PlaceholderScreen } from '../PlaceholderScreen';

/** Placeholder: a later stage replaces this screen. */
export function SlackScreen() {
  return <PlaceholderScreen title="Slack notifications" icon={<Bell size={18} />} note="Project settings: Slack notifications" />;
}
