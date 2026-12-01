'use client';

import type React from 'react';
import { useState, useRef, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import {
  Building2,
  User,
  Check,
  ChevronsUpDown,
  Plus,
  Settings2,
  Loader2,
  Shield,
} from 'lucide-react';
import { useWorkspace } from '@/lib/workspace-context';
import { createOrganization } from '@/lib/api';
import { prefixPath } from '@/lib/path-prefix';
import { useToast } from '@/components/ui/toast';
import { cn } from '@/lib/utils';

export function WorkspaceSwitcher({
  compact = false,
  onSwitched,
}: {
  compact?: boolean;
  onSwitched?: () => void;
}) {
  const { activeOrgId, activeOrg, organizations, setActiveOrgId, refreshOrganizations } =
    useWorkspace();
  const router = useRouter();
  const toast = useToast();

  const [isOpen, setIsOpen] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [oidcGroup, setOidcGroup] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);

  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    }
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (showCreateModal && !isSubmitting) setShowCreateModal(false);
        else if (isOpen) setIsOpen(false);
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, showCreateModal, isSubmitting]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;

    setIsSubmitting(true);
    try {
      const newOrg = await createOrganization({
        name: name.trim(),
        description: description.trim() || undefined,
        oidcGroup: oidcGroup.trim() || undefined,
      });

      await refreshOrganizations();
      setActiveOrgId(newOrg.id);
      setShowCreateModal(false);
      setName('');
      setDescription('');
      setOidcGroup('');
      toast.success('Team created', {
        description: `Switched to ${newOrg.name}`,
      });
      onSwitched?.();
    } catch (err) {
      toast.error('Failed to create team', {
        description: err instanceof Error ? err.message : 'Unknown error',
      });
    } finally {
      setIsSubmitting(false);
    }
  }

  function handleSwitch(orgId: string | null) {
    setIsOpen(false);
    if (orgId === activeOrgId) return;
    setActiveOrgId(orgId);
    toast.info('Workspace switched', {
      description: orgId
        ? `Switched to ${organizations.find((o) => o.id === orgId)?.name ?? 'team workspace'}`
        : 'Switched to Personal Workspace',
    });
    onSwitched?.();
  }

  const label = activeOrg ? activeOrg.name : 'Personal Workspace';

  return (
    <div
      className={cn('relative border-b border-border', compact ? 'px-2 py-2' : 'px-3 py-2')}
      ref={dropdownRef}
    >
      <button
        type="button"
        onClick={() => setIsOpen(!isOpen)}
        title={compact ? `Workspace: ${label}` : undefined}
        className={cn(
          'w-full flex items-center rounded-sm border border-border bg-card hover:bg-secondary/60 transition-colors text-left font-mono',
          compact ? 'justify-center p-1.5' : 'justify-between gap-2 p-2'
        )}
        aria-label="Select workspace"
      >
        <div className={cn('flex items-center min-w-0', !compact && 'gap-2.5')}>
          <div className="h-6 w-6 rounded-sm bg-secondary/80 flex items-center justify-center shrink-0 text-foreground">
            {activeOrg ? <Building2 className="h-3.5 w-3.5" /> : <User className="h-3.5 w-3.5" />}
          </div>
          {!compact && (
            <div className="min-w-0 flex-1">
              <p className="text-[12px] font-semibold text-foreground truncate leading-none">
                {label}
              </p>
              <p className="text-[10px] text-muted-foreground mt-0.5 truncate uppercase tracking-wider">
                {activeOrg ? `${activeOrg.member_role || 'member'} · team` : 'Personal Account'}
              </p>
            </div>
          )}
        </div>
        {!compact && <ChevronsUpDown className="h-3.5 w-3.5 text-muted-foreground shrink-0" />}
      </button>

      {isOpen && (
        <div
          className={cn(
            'absolute top-full mt-1.5 z-50 rounded-sm border border-border bg-card text-card-foreground shadow-2xl py-1 font-mono text-[12px] animate-in fade-in-0 zoom-in-95',
            compact ? 'left-2 w-60' : 'left-3 right-3'
          )}
        >
          <div className="max-h-72 overflow-y-auto">
            <div className="px-2.5 py-1 text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
              Personal
            </div>
            <button
              type="button"
              onClick={() => handleSwitch(null)}
              className="w-full flex items-center justify-between px-2.5 py-1.5 hover:bg-secondary/60 text-foreground text-left transition-colors"
            >
              <div className="flex items-center gap-2 min-w-0">
                <User className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                <span className="truncate">Personal Workspace</span>
              </div>
              {!activeOrgId && <Check className="h-3.5 w-3.5 text-signal shrink-0" />}
            </button>

            {organizations.length > 0 && (
              <>
                <div className="my-1 border-t border-border" />
                <div className="px-2.5 py-1 text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">
                  Teams &amp; Organizations ({organizations.length})
                </div>
                {organizations.map((org) => (
                  <button
                    key={org.id}
                    type="button"
                    onClick={() => handleSwitch(org.id)}
                    className="w-full flex items-center justify-between px-2.5 py-1.5 hover:bg-secondary/60 text-foreground text-left transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Building2 className="h-3.5 w-3.5 text-muted-foreground shrink-0" />
                      <div className="min-w-0">
                        <p className="truncate leading-none font-medium">{org.name}</p>
                        <span className="text-[9px] text-muted-foreground capitalize">
                          {org.member_role || 'member'}
                        </span>
                      </div>
                    </div>
                    {activeOrgId === org.id && (
                      <Check className="h-3.5 w-3.5 text-signal shrink-0" />
                    )}
                  </button>
                ))}
              </>
            )}
          </div>

          <div className="my-1 border-t border-border" />

          <button
            type="button"
            onClick={() => {
              setIsOpen(false);
              setShowCreateModal(true);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-1.5 hover:bg-secondary/60 text-signal text-left transition-colors font-medium"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>Create New Team</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setIsOpen(false);
              onSwitched?.();
              router.push(prefixPath('/teams'));
            }}
            className="w-full flex items-center gap-2 px-2.5 py-1.5 hover:bg-secondary/60 text-muted-foreground hover:text-foreground text-left transition-colors"
          >
            <Settings2 className="h-3.5 w-3.5" />
            <span>Manage Teams</span>
          </button>
        </div>
      )}

      {/* Create Team Modal */}
      {showCreateModal && (
        <div
          className="fixed inset-0 bg-background/80 backdrop-blur-sm z-50 flex items-center justify-center p-4"
          onClick={(e) => {
            if (e.target === e.currentTarget && !isSubmitting) setShowCreateModal(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Create New Team"
            className="w-full max-w-md bg-card text-card-foreground border border-border rounded-sm shadow-2xl p-6 font-mono space-y-4 animate-in fade-in-0 zoom-in-95"
          >
            <div className="flex items-center gap-2.5 text-foreground border-b border-border pb-3">
              <Building2 className="h-5 w-5 text-signal" />
              <div>
                <h3 className="text-sm font-semibold uppercase tracking-wider">Create New Team</h3>
                <p className="text-[11px] text-muted-foreground">
                  Collaborate and share actors, datasets, and runs
                </p>
              </div>
            </div>

            <form onSubmit={(e) => void handleCreate(e)} className="space-y-4">
              <div>
                <label className="block text-[11px] text-muted-foreground uppercase tracking-wider mb-1">
                  Team / Organization Name *
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  placeholder="e.g. Scraper Engineering"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full h-8 px-2.5 text-xs bg-surface-2 border border-border rounded-sm text-foreground focus:outline-none focus:border-signal"
                />
              </div>

              <div>
                <label className="block text-[11px] text-muted-foreground uppercase tracking-wider mb-1">
                  Description (Optional)
                </label>
                <input
                  type="text"
                  placeholder="e.g. Shared workspace for automated crawlers"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full h-8 px-2.5 text-xs bg-surface-2 border border-border rounded-sm text-foreground focus:outline-none focus:border-signal"
                />
              </div>

              <div>
                <label className="block text-[11px] text-muted-foreground uppercase tracking-wider mb-1">
                  OIDC Group Name (Optional Auto-Sync)
                </label>
                <div className="flex items-center gap-2">
                  <Shield className="h-4 w-4 text-muted-foreground shrink-0" />
                  <input
                    type="text"
                    placeholder="e.g. ads-scrapers"
                    value={oidcGroup}
                    onChange={(e) => setOidcGroup(e.target.value)}
                    className="w-full h-8 px-2.5 text-xs bg-surface-2 border border-border rounded-sm text-foreground focus:outline-none focus:border-signal"
                  />
                </div>
                <p className="text-[10px] text-muted-foreground/70 mt-1">
                  Users with this claim group on SSO login will automatically join this team.
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-border">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  disabled={isSubmitting}
                  className="px-3 py-1.5 text-xs border border-border hover:bg-secondary/40 rounded-sm text-muted-foreground transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting || !name.trim()}
                  className="flex items-center gap-2 px-3 py-1.5 text-xs bg-signal text-background font-semibold rounded-sm hover:opacity-90 transition-opacity disabled:opacity-50"
                >
                  {isSubmitting ? (
                    <>
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      <span>Creating...</span>
                    </>
                  ) : (
                    <span>Create Team</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
