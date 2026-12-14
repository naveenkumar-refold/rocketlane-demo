import type { ReactNode } from 'react';
import { EmptyState } from '../ui/EmptyState';
import { PageHeader } from '../ui/PageHeader';

/** Stage 3a stand-in for a screen that a later stage builds. Make the real screen replace this file's usage. */
export function PlaceholderScreen({ title, icon, note, bare }: { title: string; icon?: ReactNode; note: string; bare?: boolean }) {
  return (
    <div className="stack">
      {!bare && <PageHeader icon={icon} title={title} />}
      <div className="scroll page-pad" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <EmptyState title={title} text={note} />
      </div>
    </div>
  );
}
