import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';

export type PaneKind = 'task' | 'phase';
export interface PaneParam {
  kind: PaneKind | null;
  id: string | null;
  open: (kind: PaneKind, id: string | number) => void;
  close: () => void;
}

/** The task/phase pane opens over any page via `?task=<id>` or `?phase=<id>`. Other search params are preserved. */
export function usePaneParam(): PaneParam {
  const [params, setParams] = useSearchParams();
  const task = params.get('task');
  const phase = params.get('phase');
  const kind: PaneKind | null = task ? 'task' : phase ? 'phase' : null;
  const id = task ?? phase;
  const open = useCallback((k: PaneKind, i: string | number) => {
    setParams((p) => {
      const n = new URLSearchParams(p);
      n.delete('task'); n.delete('phase');
      n.set(k, String(i));
      return n;
    });
  }, [setParams]);
  const close = useCallback(() => {
    setParams((p) => {
      const n = new URLSearchParams(p);
      n.delete('task'); n.delete('phase');
      return n;
    });
  }, [setParams]);
  return { kind, id, open, close };
}
