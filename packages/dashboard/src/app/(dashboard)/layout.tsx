import { ToastProvider } from '@/components/ui/toast';
import { ConfirmProvider } from '@/components/ui/confirm';
import { WorkspaceProvider } from '@/lib/workspace-context';
import { AuthProvider } from '@/lib/auth';
import { DashboardShell } from '@/components/dashboard-shell';

export default function DashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <AuthProvider>
      <ToastProvider>
        <ConfirmProvider>
          <WorkspaceProvider>
            <DashboardShell>{children}</DashboardShell>
          </WorkspaceProvider>
        </ConfirmProvider>
      </ToastProvider>
    </AuthProvider>
  );
}
