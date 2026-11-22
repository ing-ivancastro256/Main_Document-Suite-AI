import type { Metadata } from 'next';
import localFont from 'next/font/local';
import './globals.css';
import { AppProviders } from '@/components/providers/AppProviders';

const roboto = localFont({
  src: [
    {
      path: '../public/fonts/Roboto-Regular.ttf',
      weight: '400',
      style: 'normal',
    },
    {
      path: '../public/fonts/Roboto-Italic.ttf',
      weight: '400',
      style: 'italic',
    },
    {
      path: '../public/fonts/Roboto-Bold.ttf',
      weight: '700',
      style: 'normal',
    },
  ],
  variable: '--font-roboto',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'Document Suite AI',
  description:
    'Traduce de forma segura, eficiente y precisa. Suite interna para analizar, traducir, convertir y gestionar documentos PDF, Markdown y TXT.',
  openGraph: {
    title: 'Document Suite AI',
    description:
      'Traduce de forma segura, eficiente y precisa. Suite interna para analizar, traducir, convertir y gestionar documentos PDF, Markdown y TXT.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Document Suite AI',
    description:
      'Traduce de forma segura, eficiente y precisa. Suite interna para analizar, traducir, convertir y gestionar documentos PDF, Markdown y TXT.',
  },
};

const EXTENSION_ERROR_GUARD_SCRIPT = `
(function () {
  try {
    var ownDesc = Object.getOwnPropertyDescriptor(window, 'fetch');
    var proto = Object.getPrototypeOf(window);
    var protoDesc = !ownDesc && proto ? Object.getOwnPropertyDescriptor(proto, 'fetch') : null;
    var desc = ownDesc || protoDesc;
    if (desc && desc.get && !desc.set && (!ownDesc || ownDesc.configurable)) {
      var currentFetch = desc.get.call(window);
      Object.defineProperty(window, 'fetch', {
        configurable: true,
        enumerable: Boolean(desc.enumerable),
        get: function () { return currentFetch; },
        set: function (next) {
          if (typeof next === 'function') { currentFetch = next; }
        }
      });
    }
  } catch (_) {}

  window.addEventListener('error', function (event) {
    try {
      var src = event && event.filename ? String(event.filename) : '';
      var msg = event && event.message ? String(event.message) : '';
      if (src.indexOf('chrome-extension://') === 0 || msg.indexOf('chrome-extension://') !== -1) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    } catch (_) {}
  }, true);

  window.addEventListener('unhandledrejection', function (event) {
    try {
      var reason = event && event.reason;
      var stack = reason && reason.stack ? String(reason.stack) : String(reason || '');
      if (stack.indexOf('chrome-extension://') !== -1) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    } catch (_) {}
  }, true);
})();
`;

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="es" className={roboto.variable} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: EXTENSION_ERROR_GUARD_SCRIPT }} />
      </head>
      <body className="antialiased" suppressHydrationWarning>
        <AppProviders>{children}</AppProviders>
      </body>
    </html>
  );
}
