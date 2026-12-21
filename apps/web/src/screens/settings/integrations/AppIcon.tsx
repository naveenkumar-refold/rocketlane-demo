import { useState } from 'react';
import { avatarColor } from '../../../ui/colors';
import type { RefoldApp } from './api';
import '../integrations.css';

/** App logo from Refold, or coloured initials when it is missing or fails to load. */
export function AppIcon({ app }: { app: Pick<RefoldApp, 'slug' | 'name' | 'icon'> }) {
  const [broken, setBroken] = useState(false);
  if (app.icon && !broken) return <img className="rf-icon" src={app.icon} alt="" onError={() => setBroken(true)} />;
  const initials = app.name.split(/\s+/).map((w) => w[0]).join('').slice(0, 2).toUpperCase();
  return <span className="rf-icon rf-icon-tile" style={{ background: avatarColor(app.slug) }} aria-hidden>{initials}</span>;
}
