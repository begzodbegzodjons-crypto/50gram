import { createPortal } from 'react-dom';
import { CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { useApp } from '@/store/AppContext';

export function ToastHost() {
  const { toasts, dismissToast } = useApp();

  if (!toasts.length) return null;

  return createPortal(
    <div className="toast-host" role="status" aria-live="polite">
      {toasts.map((toast) => (
        <div className={`toast ${toast.tone}`} key={toast.id}>
          <span className="toast-icon">
            {toast.tone === 'success' ? (
              <CheckCircle2 size={16} />
            ) : toast.tone === 'error' ? (
              <XCircle size={16} />
            ) : (
              <Info size={16} />
            )}
          </span>
          <span className="grow">{toast.message}</span>
          <button
            type="button"
            className="icon-btn sm"
            aria-label="Bildirishnomani yopish"
            onClick={() => dismissToast(toast.id)}
          >
            <X size={14} />
          </button>
        </div>
      ))}
    </div>,
    document.body,
  );
}
