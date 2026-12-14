import type { MenuEntry } from '../../ui/Menu';

export type JiraObjectType = 'PHASE' | 'TASK' | 'SUBTASK';

export interface JiraSlotProps {
  objectType: JiraObjectType;
  objectId: number;
  projectId: number;
}

/**
 * Extension slot: menu items inserted at the top of the pane's "More actions" menu.
 * `close` dismisses the menu. Stage 4c fills this in; returns null until then.
 */
export function JiraMenuItems(_props: JiraSlotProps & { close: () => void }): MenuEntry[] | null {
  return null;
}

/** Extension slot: section rendered in the pane's Task Info tab below the description. Stage 4c fills this in. */
export function JiraPaneSection(_props: JiraSlotProps): JSX.Element | null {
  return null;
}
