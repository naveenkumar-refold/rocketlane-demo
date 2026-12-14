import { useState, type ReactNode } from 'react';
import { ArrowRight, Eye, MessageSquare, MessagesSquare, MoreVertical, Plus, Smile, SquareCode } from 'lucide-react';
import { Avatar } from './Avatar';
import { EmptyState } from './EmptyState';
import { IconButton } from './IconButton';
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
      <div className="conv-sub"><IconButton icon={<MoreVertical size={15} />} label="Conversation options" /></div>
      <div className="conv-list">
        {messages.length === 0 ? (
          <div className="conv-empty">
            <EmptyState icon={<MessagesSquare size={64} strokeWidth={1.4} />} title="Initiate a conversation" text="Have relevant conversations with your project team" />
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
          <IconButton icon={<Plus size={16} />} label="Add" noTooltip />
          <IconButton icon={<Eye size={16} />} label="Visibility" noTooltip />
          <IconButton icon={<SquareCode size={16} />} label="Formatting" noTooltip />
          <IconButton icon={<Smile size={16} />} label="Emoji" noTooltip />
          <button type="button" className="conv-send" aria-label="Send" onClick={send} disabled={!text.trim()}><ArrowRight size={16} /></button>
        </div>
      </div>
    </aside>
  );
}

/** Highlighted @mention inside a message body. */
export const Mention = ({ children }: { children: ReactNode }) => <span className="mention">{children}</span>;
