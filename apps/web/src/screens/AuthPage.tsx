import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ClipboardEvent,
  type FormEvent,
  type KeyboardEvent,
} from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { ArrowRight, Image as ImageIcon, Loader2, MessageCircle, PlayCircle, ShieldCheck, Sparkles } from 'lucide-react';
import { useApp } from '@/store/AppContext';
import { formatPhone, isValidPhone } from '@/lib/format';

const EMPTY_CODE = ['', '', '', '', '', ''];

export function AuthPage() {
  const { tokens, requestOtp, login, toast } = useApp();
  const navigate = useNavigate();
  const [step, setStep] = useState<'phone' | 'otp'>('phone');
  const [phone, setPhone] = useState('+998 ');
  const [digits, setDigits] = useState<string[]>([...EMPTY_CODE]);
  const [demoCode, setDemoCode] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [resend, setResend] = useState(0);
  const inputs = useRef<Array<HTMLInputElement | null>>([]);
  const submittedCode = useRef('');

  useEffect(() => {
    if (resend <= 0) return;
    const timer = window.setTimeout(() => setResend((value) => value - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [resend]);

  const verify = useCallback(
    async (code: string) => {
      if (loading) return;
      setLoading(true);
      setError('');
      try {
        await login(phone, code);
        toast('Xush kelibsiz! 👋', 'success');
        navigate('/', { replace: true });
      } catch (caught) {
        submittedCode.current = '';
        setError(caught instanceof Error ? caught.message : 'Kod noto\'g\'ri');
      } finally {
        setLoading(false);
      }
    },
    [loading, login, navigate, phone, toast],
  );

  useEffect(() => {
    if (step !== 'otp' || !digits.every((digit) => digit.length === 1)) return;
    const code = digits.join('');
    if (submittedCode.current === code) return;
    submittedCode.current = code;
    void verify(code);
  }, [digits, step, verify]);

  if (tokens) return <Navigate to="/" replace />;

  const submitPhone = async (event: FormEvent) => {
    event.preventDefault();
    if (!isValidPhone(phone)) {
      setError('Telefon raqam to\'liq kiritilishi kerak');
      return;
    }
    setLoading(true);
    setError('');
    try {
      const result = await requestOtp(phone);
      setDemoCode(result.demoCode ?? null);
      setResend(result.expiresIn > 0 ? 30 : 0);
      setStep('otp');
      window.setTimeout(() => inputs.current[0]?.focus(), 80);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Kod yuborilmadi');
    } finally {
      setLoading(false);
    }
  };

  const changeDigit = (index: number, value: string) => {
    const digit = value.replace(/\D/g, '').slice(-1);
    setDigits((current) => {
      const next = [...current];
      next[index] = digit;
      return next;
    });
    if (digit && index < 5) inputs.current[index + 1]?.focus();
  };

  const onKeyDown = (index: number, event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Backspace' && !digits[index] && index > 0) {
      inputs.current[index - 1]?.focus();
    }
    if (event.key === 'ArrowLeft' && index > 0) inputs.current[index - 1]?.focus();
    if (event.key === 'ArrowRight' && index < 5) inputs.current[index + 1]?.focus();
  };

  const onPaste = (event: ClipboardEvent<HTMLElement>) => {
    const text = event.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (!text) return;
    event.preventDefault();
    const next = [...text.split(''), ...EMPTY_CODE].slice(0, 6);
    setDigits(next);
    inputs.current[Math.min(text.length, 5)]?.focus();
  };

  const resendCode = async () => {
    if (resend > 0 || loading) return;
    setLoading(true);
    try {
      const result = await requestOtp(phone);
      setDemoCode(result.demoCode ?? null);
      setResend(30);
      setDigits([...EMPTY_CODE]);
      submittedCode.current = '';
      inputs.current[0]?.focus();
      toast('Yangi kod yuborildi', 'success');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Kod yuborilmadi');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-glow one" />
      <div className="auth-glow two" />

      <div className="auth-grid">
        <section className="auth-hero">
          <div className="auth-logo">
            <span className="logo-mark">50</span>
            <span className="text-gradient">gram</span>
          </div>
          <h1>
            Hamma muloqot va <span className="text-gradient">kontent</span> bir joyda
          </h1>
          <p>
            Chatlar, lenta, reels va hikoyalar — bitta ilovada. Do'stlaringiz bilan bog'laning,
            o'zingizni ifoda eting va har lahzani ulashing.
          </p>
          <div className="auth-features">
            <span className="chip"><MessageCircle size={14} /> Realtime chat</span>
            <span className="chip"><Sparkles size={14} /> Hikoyalar</span>
            <span className="chip"><PlayCircle size={14} /> Reels</span>
          </div>
          <div className="floating-cards" aria-hidden="true">
            <div className="float-card one">
              <span className="float-icon"><MessageCircle size={18} /></span>
              <span>
                <strong className="small" style={{ display: 'block' }}>Malika Rahimova</strong>
                <span className="tiny muted">Kino yoki konsert? 😄</span>
              </span>
            </div>
            <div className="float-card two">
              <span className="float-icon"><ImageIcon size={18} /></span>
              <span>
                <strong className="small" style={{ display: 'block' }}>Yangi post</strong>
                <span className="tiny muted">284 ta yoqtirish ❤️</span>
              </span>
            </div>
            <div className="float-card three">
              <span className="float-icon"><PlayCircle size={18} /></span>
              <span>
                <strong className="small" style={{ display: 'block' }}>Trend reels</strong>
                <span className="tiny muted">18.5k ko'rish ▶️</span>
              </span>
            </div>
          </div>
        </section>

        <section className="auth-card">
          {step === 'phone' ? (
            <form onSubmit={submitPhone} className="stack">
              <div>
                <h2>Kirish yoki ro'yxatdan o'tish</h2>
                <p>Raqamingizga tasdiqlash kodi yuboramiz</p>
              </div>

              <div className="field">
                <label className="field-label" htmlFor="phone">Telefon raqami</label>
                <input
                  id="phone"
                  className="input"
                  style={{ fontSize: 16, letterSpacing: '0.02em' }}
                  inputMode="tel"
                  autoComplete="tel"
                  value={phone}
                  onChange={(event) => setPhone(formatPhone(event.target.value))}
                  placeholder="+998 (90) 123-45-67"
                  aria-invalid={Boolean(error)}
                />
              </div>

              {error ? <p className="field-error" role="alert">{error}</p> : null}

              <button type="submit" className="btn btn-primary btn-lg btn-block" disabled={loading}>
                {loading ? <Loader2 size={18} style={{ animation: 'spin 0.8s linear infinite' }} /> : null}
                Davom etish <ArrowRight size={17} />
              </button>

              <p className="tiny muted center">
                Davom etish orqali siz <span className="strong">Foydalanish shartlari</span> va{' '}
                <span className="strong">Maxfiylik siyosati</span>ga rozilik bildirasiz.
              </p>
            </form>
          ) : (
            <div className="stack">
              <div>
                <h2>Kodni tasdiqlang</h2>
                <p>
                  <span className="strong">{phone}</span> uchun 6 xonali kod tayyor. Pullik SMS yuborilmaydi — kod pastda ko‘rsatilgan.
                </p>
              </div>

              {demoCode ? (
                <div className="otp-demo-code" role="status">
                  <span className="otp-demo-label">Tasdiqlash kodi</span>
                  <strong className="otp-demo-digits">{demoCode.split('').join(' ')}</strong>
                  <button
                    type="button"
                    className="otp-demo-fill"
                    onClick={() => {
                      setDigits(demoCode.split(''));
                      inputs.current[5]?.focus();
                    }}
                  >
                    Kodni kataklarga kiritish
                  </button>
                </div>
              ) : null}

              <div className="otp-row" onPaste={onPaste}>
                {digits.map((digit, index) => (
                  <input
                    key={index}
                    ref={(element) => {
                      inputs.current[index] = element;
                    }}
                    className="otp-input"
                    value={digit}
                    onChange={(event) => changeDigit(index, event.target.value)}
                    onKeyDown={(event) => onKeyDown(index, event)}
                    inputMode="numeric"
                    autoComplete={index === 0 ? 'one-time-code' : 'off'}
                    maxLength={1}
                    aria-label={`Kodning ${index + 1}-raqami`}
                    disabled={loading}
                  />
                ))}
              </div>

              <p className="tiny muted center">
                <ShieldCheck size={13} style={{ verticalAlign: '-2px' }} /> Kod faqat sizning ekraningizda ko‘rinadi.
              </p>

              {error ? <p className="field-error" role="alert">{error}</p> : null}

              {loading ? (
                <div className="row muted small"><Loader2 size={16} style={{ animation: 'spin 0.8s linear infinite' }} /> Tasdiqlanmoqda...</div>
              ) : null}

              <div className="spread">
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => { setStep('phone'); setError(''); setDigits([...EMPTY_CODE]); submittedCode.current = ''; }}>
                  Raqamni o'zgartirish
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={resendCode} disabled={resend > 0}>
                  {resend > 0 ? `Qayta yuborish (${resend}s)` : 'Kodni qayta yuborish'}
                </button>
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
