import { Component, type ErrorInfo, type ReactNode } from 'react';
import { RotateCcw, TriangleAlert } from 'lucide-react';

interface Props {
  children: ReactNode;
  /** Xatolik yuz bergan bo'lim nomi (xabar uchun). */
  label?: string;
}

interface State {
  error: Error | null;
}

/**
 * Har bir bo'limni o'z xatosidan ajratadi: bitta modul ishlamay qolsa,
 * qolgan ilova normal ishlayveradi. Foydalanuvchiga oddiy qayta urinish taklif qilinadi.
 */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error(`[50gram] "${this.props.label ?? "bo'lim"}" xatosi`, error, info.componentStack);
  }

  private retry = (): void => {
    this.setState({ error: null });
  };

  render(): ReactNode {
    const { error } = this.state;
    if (!error) return this.props.children;

    return (
      <div className="section-error" role="alert">
        <div className="section-error-card">
          <span className="section-error-icon"><TriangleAlert size={22} /></span>
          <h3>{this.props.label ?? 'Bu bo‘lim'} ochilmadi</h3>
          <p>Sahifani qayta yuklab, davom etishingiz mumkin.</p>
          <button type="button" className="btn btn-primary btn-sm" onClick={this.retry}>
            <RotateCcw size={14} /> Qayta urinish
          </button>
        </div>
      </div>
    );
  }
}
