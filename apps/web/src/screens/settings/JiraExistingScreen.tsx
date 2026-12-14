import { Plug } from 'lucide-react';
import { PlaceholderScreen } from '../PlaceholderScreen';

/** Placeholder: a later stage replaces this screen. */
export function JiraExistingScreen() {
  return <PlaceholderScreen title="Jira" icon={<Plug size={18} />} note="Existing Jira integration, not connected (screen 21)" />;
}
