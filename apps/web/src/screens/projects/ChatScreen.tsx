import { MessageSquare } from 'lucide-react';
import { PlaceholderScreen } from '../PlaceholderScreen';

/** Placeholder: a later stage replaces this screen. */
export function ChatScreen() {
  return <PlaceholderScreen title="Chat" icon={<MessageSquare size={18} />} note="Chat" bare />;
}
