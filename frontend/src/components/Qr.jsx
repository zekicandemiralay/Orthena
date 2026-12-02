import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import Icon from './Icons';
import { Button, Spinner } from './ui';
import { toast } from '../store/uiStore';
import { useFmt } from '../lib/format';

export function QrCode({ text, size = 220, className = '' }) {
  const [svg, setSvg] = useState('');
  useEffect(() => {
    let alive = true;
    QRCode.toString(text, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#0a0a0a', light: '#ffffff' } })
      .then((s) => alive && setSvg(s))
      .catch(() => alive && setSvg(''));
    return () => {
      alive = false;
    };
  }, [text]);
  return (
    <div
      className={`rounded-2xl bg-white p-3 shadow-soft ring-1 ring-neutral-200 [&>svg]:h-full [&>svg]:w-full ${className}`}
      style={{ width: size, height: size }}
      dangerouslySetInnerHTML={{ __html: svg }}
      role="img"
      aria-label="QR"
    />
  );
}

export const formatCode = (c) => (c ? `${c.slice(0, 3)} ${c.slice(3)}` : '');

/**
 * What a new user needs for their first sign-in: QR (opens the activation
 * page with everything filled in), and username + code for typing by hand.
 */
export function ActivationCard({ activation, name, who = 'client', onRegenerate, busy }) {
  const { t } = useTranslation();
  const fmt = useFmt();
  if (!activation) return null;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(activation.url);
      toast(t('activation.linkCopied'), { kind: 'success' });
    } catch {
      toast(activation.url, { duration: 10000 });
    }
  };
  const share = async () => {
    const text = t('activation.shareText', { username: activation.username, code: formatCode(activation.code) });
    try {
      await navigator.share({ title: t('app.name'), text, url: activation.url });
    } catch {
      copy();
    }
  };
  return (
    <div className="print-area flex flex-col items-center text-center">
      <div className="hidden print:mb-6 print:block">
        <img src="/logo.png" alt="" className="mx-auto h-16 w-16" />
        <h1 className="mt-2 text-2xl font-semibold">{t('app.name')}</h1>
        {name && <p className="mt-1 text-lg">{name}</p>}
      </div>
      <QrCode text={activation.url} size={232} />
      <p className="mt-4 max-w-xs text-sm text-neutral-500 print:text-base print:text-black">
        {who === 'provider' ? t('activation.scanHintProvider') : t('activation.scanHint')}
      </p>
      <div className="mt-4 grid w-full max-w-xs grid-cols-2 gap-2">
        <div className="rounded-xl bg-neutral-100 px-3 py-2.5 dark:bg-neutral-800 print:border print:bg-white">
          <div className="text-[11px] font-medium uppercase tracking-wide text-neutral-500">{t('auth.username')}</div>
          <div className="mt-0.5 truncate font-mono text-[15px] font-semibold">{activation.username}</div>
        </div>
        <div className="rounded-xl bg-neutral-100 px-3 py-2.5 dark:bg-neutral-800 print:border print:bg-white">
          <div className="text-[11px] font-medium uppercase tracking-wide text-neutral-500">{t('activation.code')}</div>
          <div className="mt-0.5 font-mono text-[17px] font-bold tracking-widest text-accent-dark dark:text-accent-light" data-testid="activation-code">
            {formatCode(activation.code)}
          </div>
        </div>
      </div>
      <p className={`mt-3 text-xs ${activation.expired ? 'font-medium text-rose-600' : 'text-neutral-500'}`}>
        {activation.expired ? t('activation.expired') : t('activation.validUntil', { date: fmt.date(activation.expires_at) })}
      </p>
      <div className="mt-4 flex flex-wrap justify-center gap-2 print:hidden">
        {typeof navigator !== 'undefined' && navigator.share ? (
          <Button size="sm" variant="secondary" icon="share" onClick={share}>
            {t('common.share')}
          </Button>
        ) : (
          <Button size="sm" variant="secondary" icon="copy" onClick={copy}>
            {t('activation.copyLink')}
          </Button>
        )}
        <Button size="sm" variant="secondary" icon="printer" onClick={() => window.print()}>
          {t('common.print')}
        </Button>
        {onRegenerate && (
          <Button size="sm" variant="ghost" icon="refresh" onClick={onRegenerate} busy={busy}>
            {t('activation.newCode')}
          </Button>
        )}
      </div>
    </div>
  );
}

/** username + code from a scanned QR, or null when it isn't ours. */
export function parseActivationQr(text) {
  try {
    const url = new URL(String(text).trim());
    const u = url.searchParams.get('u');
    const c = (url.searchParams.get('c') || '').replace(/\D/g, '');
    if (u && c.length === 6 && /\/activate\/?$/.test(url.pathname)) return { username: u, code: c };
  } catch {
    /* not a URL */
  }
  return null;
}

function decodeFromCanvas(canvas, ctx) {
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  return jsQR(img.data, img.width, img.height, { inversionAttempts: 'attemptBoth' });
}

/**
 * Camera QR scanner (getUserMedia + jsQR, no native plugin — the Android
 * WebView asks for the camera permission itself). Falls back to reading a photo.
 */
/** The camera, reading QR codes. `parse` turns a code's text into a result, or null when it isn't one of ours. */
export function QrScanner({ onResult, onClose, parse = parseActivationQr }) {
  const { t } = useTranslation();
  const video = useRef(null);
  const canvas = useRef(null);
  const [state, setState] = useState('starting'); // starting | scanning | denied | unsupported
  const [bad, setBad] = useState(false);

  useEffect(() => {
    let stream;
    let raf;
    let stopped = false;
    let last = 0;
    const handle = (text) => {
      const parsed = parse(text);
      if (parsed) {
        stopped = true;
        onResult(parsed);
      } else {
        setBad(true);
      }
    };
    const loop = (ts) => {
      if (stopped) return;
      raf = requestAnimationFrame(loop);
      if (ts - last < 120) return;
      last = ts;
      const v = video.current;
      const c = canvas.current;
      if (!v || !c || v.readyState < 2) return;
      const w = Math.min(640, v.videoWidth);
      const h = Math.round((v.videoHeight / v.videoWidth) * w);
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(v, 0, 0, w, h);
      const code = decodeFromCanvas(c, ctx);
      if (code?.data) handle(code.data);
    };
    (async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setState('unsupported');
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
        if (stopped) return;
        video.current.srcObject = stream;
        await video.current.play().catch(() => {});
        setState('scanning');
        raf = requestAnimationFrame(loop);
      } catch {
        setState('denied');
      }
    })();
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((tr) => tr.stop());
    };
  }, [onResult, parse]);

  const fromPhoto = async (file) => {
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const c = canvas.current;
      const scale = Math.min(1, 1200 / Math.max(img.width, img.height));
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      const code = decodeFromCanvas(c, ctx);
      const parsed = code?.data ? parse(code.data) : null;
      if (parsed) onResult(parsed);
      else setBad(true);
    };
    img.src = url;
  };

  return (
    <div className="flex flex-col items-center">
      <div className="relative aspect-square w-full max-w-xs overflow-hidden rounded-3xl bg-neutral-950">
        <video ref={video} playsInline muted className="h-full w-full object-cover" />
        {state === 'scanning' && (
          <div className="pointer-events-none absolute inset-8 rounded-2xl border-2 border-white/80 shadow-[0_0_0_999px_rgba(0,0,0,.35)]">
            <div className="absolute inset-x-3 top-1/2 h-0.5 animate-pulse bg-accent-light" />
          </div>
        )}
        {state === 'starting' && (
          <div className="absolute inset-0 flex items-center justify-center text-white">
            <Spinner size={28} />
          </div>
        )}
        {(state === 'denied' || state === 'unsupported') && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-6 text-center text-sm text-white/90">
            <Icon name="camera" size={32} />
            {state === 'denied' ? t('scan.denied') : t('scan.unsupported')}
          </div>
        )}
      </div>
      <canvas ref={canvas} className="hidden" />
      <p className={`mt-3 text-center text-sm ${bad ? 'text-rose-600' : 'text-neutral-500'}`}>{bad ? t('scan.notOurs') : t('scan.hint')}</p>
      <div className="mt-4 flex gap-2">
        <label className="inline-flex h-9 cursor-pointer items-center gap-2 rounded-xl bg-neutral-100 px-3 text-sm font-medium hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700">
          <Icon name="image" size={16} />
          {t('scan.fromPhoto')}
          <input type="file" accept="image/*" className="hidden" onChange={(e) => fromPhoto(e.target.files?.[0])} />
        </label>
        {onClose && (
          <Button size="sm" variant="ghost" onClick={onClose}>
            {t('common.cancel')}
          </Button>
        )}
      </div>
    </div>
  );
}
