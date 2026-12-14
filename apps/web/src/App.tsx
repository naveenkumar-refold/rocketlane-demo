import { AppRoutes } from './routes';
import { ToastProvider } from './ui/Toast';
import './screens/core.css';

export function App() {
  return (
    <ToastProvider>
      <AppRoutes />
    </ToastProvider>
  );
}
