import { AppRoutes } from './routes';
import { ToastProvider } from './ui/Toast';

export function App() {
  return (
    <ToastProvider>
      <AppRoutes />
    </ToastProvider>
  );
}
