import { useState, type ReactNode } from 'react';
import { ArrowRight, MessageSquare, MessagesSquare } from 'lucide-react';
import { Avatar } from './Avatar';
import { EmptyState } from './EmptyState';
import './pane.css';

export interface ConversationMessage { id: string | number; author: string; avatarSrc?: string; time: string; body: ReactNode }

export interface ConversationProps {
  messages?: ConversationMessage[];
  /** Date divider shown above the first message, e.g. "24 Sep". */
  dateLabel?: string;
  onSend?: (text: string) => void;
}

/** Right-hand "Conversations" column of the task pane: message list + composer. */
export function Conversation({ messages = [], dateLabel, onSend }: ConversationProps) {
  const [text, setText] = useState('');
  const send = () => { if (text.trim()) { onSend?.(text.trim()); setText(''); } };
  return (
    <aside className="conv" aria-label="Conversations">
      <header className="conv-head"><MessageSquare size={16} /><h2>Conversations</h2></header>
      <div className="conv-list">
        {messages.length === 0 ? (
          <div className="conv-empty">
            <EmptyState icon={<MessagesSquare />} title="Start a conversation" text="Discuss this with your project team. Messages are saved with the task." />
          </div>
        ) : (
          <>
            {dateLabel && <div className="conv-date"><span>{dateLabel}</span></div>}
            {messages.map((m) => (
              <div className="conv-msg" key={m.id}>
                <Avatar name={m.author} src={m.avatarSrc} size={32} />
                <div>
                  <div className="conv-meta"><b>{m.author}</b><span>{m.time}</span></div>
                  <div className="conv-body">{m.body}</div>
                </div>
              </div>
            ))}
          </>
        )}
      </div>
      <div className="conv-composer">
        <textarea rows={1} value={text} onChange={(e) => setText(e.target.value)} placeholder="Type a message" aria-label="Type a message" onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } }} />
        <div className="conv-tools">
          <button type="button" className="conv-send" aria-label="Send" onClick={send} disabled={!text.trim()}><ArrowRight size={16} /></button>
        </div>
      </div>
    </aside>
  );
}

/** Highlighted @mention inside a message body. */
export const Mention = ({ children }: { children: ReactNode }) => <span className="mention">{children}</span>;
