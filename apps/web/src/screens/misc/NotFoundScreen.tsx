import { Link } from 'react-router-dom';
import { Compass } from 'lucide-react';
import { EmptyState } from '../../ui/EmptyState';

export function NotFoundScreen() {
  return (
    <div className="stack" style={{ alignItems: 'center', justifyContent: 'center' }}>
      <EmptyState icon={<Compass />} title="Page not found" text="There is nothing at this address." action={<Link to="/" className="btn btn-primary">Go home</Link>} />
    </div>
  );
}
