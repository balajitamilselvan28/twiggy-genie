import type { Metadata } from 'next';
import './globals.css';
import { AuthProvider } from '@/lib/auth';

export const metadata: Metadata = {
  title: 'Twiggy Genie — Order Food from Any AI Assistant, Over MCP',
  description:
    'AI-powered food ordering with backend-enforced dietary & allergen guardrails, cryptographic two-step order confirmation, and a genuine Streamable HTTP MCP server.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen font-sans antialiased">
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
