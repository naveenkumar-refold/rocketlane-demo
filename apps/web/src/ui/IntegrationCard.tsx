import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight } from 'lucide-react';
import './content.css';

/** Integration tile for the Settings → Integrations grid: logo, name, description, trailing arrow. */
export function IntegrationCard({ logo, name, description, to }: { logo: ReactNode; name: string; description: string; to?: string }) {
  const body = (
    <>
      <div className="int-logo">{logo}</div>
      <h3>{name}</h3>
      <p>{description}</p>
      <ArrowRight size={20} className="int-arrow" />
    </>
  );
  return to ? <Link to={to} className="int-card" aria-label={name}>{body}</Link> : <div className="int-card">{body}</div>;
}
