import type { Metadata, Viewport } from 'next';
import AuthProvider from '@/components/AuthProvider';
import './globals.css';

export const metadata: Metadata = {
  title: 'NomNominate',
  description:
    'Overengineered restaurant decisions for hangry groups, powered by the Analytic Hierarchy Process.',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'default',
    title: 'NomNominate',
  },
};

export const viewport: Viewport = {
  themeColor: '#f97316',
  width: 'device-width',
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="font-sans antialiased bg-gray-50 text-gray-900">
          <AuthProvider>{children}</AuthProvider>
        </body>
    </html>
  );
}
