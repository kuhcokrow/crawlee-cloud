'use client';

import { Sidebar } from '@/components/sidebar';
import { Header } from '@/components/header';
import { CommandPalette } from '@/components/command-palette';
import { useWorkspace } from '@/lib/workspace-context';

/**
 * Client shell for the dashboard layout.
 * Keys `<main>` on `workspaceVersion` so switching workspaces cleanly remounts
 * and refetches the active route without a hard `window.location.reload()`,
 * preserving toasts and shell state.
 */
export function DashboardShell({ children }: { children: React.ReactNode }) {
  const { workspaceVersion } = useWorkspace();

  return (
    <div className="flex h-full min-h-screen">
      <Sidebar />
      <div className="flex-1 flex flex-col min-h-screen min-w-0 overflow-hidden">
        <Header />
        <main key={workspaceVersion} className="flex-1 overflow-auto p-4 sm:p-6 md:p-8">
          {children}
        </main>
      </div>
      <CommandPalette />
    </div>
  );
}
