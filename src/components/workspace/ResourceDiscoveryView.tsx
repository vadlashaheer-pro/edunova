import React, { useEffect, useMemo, useState } from 'react';
import {
  Bookmark,
  BookmarkCheck,
  ExternalLink,
  Globe,
  Search,
  ShieldCheck,
} from 'lucide-react';
import type { ExternalResource, UserWorkspaceData } from '../../../shared/types';
import { api } from '../../lib/api';
import { Button, Card, Input, Select } from '../ui/Primitives';

interface ResourceDiscoveryViewProps {
  workspace: UserWorkspaceData;
  onWorkspaceUpdated: (ws: UserWorkspaceData) => void;
  onNotify: (tone: 'success' | 'error' | 'info', msg: string) => void;
}

const CATEGORY_LABELS: Record<ExternalResource['category'], string> = {
  open_textbook: 'Open Textbook',
  interactive_simulation: 'Interactive Simulation',
  documentation: 'Technical Documentation',
  video_course: 'University / Video Course',
  reference: 'Academic Reference',
  practice_platform: 'Interactive Practice',
};

export function ResourceDiscoveryView({
  workspace,
  onWorkspaceUpdated,
  onNotify,
}: ResourceDiscoveryViewProps) {
  const [resources, setResources] = useState<ExternalResource[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [onlySaved, setOnlySaved] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .getCatalog()
      .then((res) => {
        if (active) setResources(res.resources || []);
      })
      .catch((err) => {
        if (active) onNotify('error', err instanceof Error ? err.message : 'Unable to load resources.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [onNotify]);

  const savedSet = useMemo(
    () => new Set(workspace.savedResourceIds || []),
    [workspace.savedResourceIds]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return resources.filter((r) => {
      if (categoryFilter !== 'all' && r.category !== categoryFilter) return false;
      if (onlySaved && !savedSet.has(r.id)) return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        r.provider.toLowerCase().includes(q) ||
        r.subject.toLowerCase().includes(q) ||
        r.description.toLowerCase().includes(q)
      );
    });
  }, [resources, query, categoryFilter, onlySaved, savedSet]);

  async function handleToggleSave(resourceId: string) {
    setTogglingId(resourceId);
    try {
      const res = await api.toggleSaveResource(resourceId);
      onWorkspaceUpdated(res.workspace);
      onNotify(
        'info',
        res.saved ? 'Saved to your Learning Library.' : 'Removed from saved resources.'
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Unable to update saved resources.');
    } finally {
      setTogglingId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            Verified Learning Resource Discovery
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            Curated public open educational resources (OER), university archives, and interactive simulations. External links open directly at the official publisher.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
          <ShieldCheck className="w-4 h-4 text-[var(--semantic-success)]" />
          <span>Verified public educational links only · Zero fabricated citations</span>
        </div>
      </div>

      {/* Filters */}
      <Card className="p-4 grid sm:grid-cols-12 gap-3 items-end">
        <div className="sm:col-span-6">
          <Input
            label="Search resources"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search by topic, subject, or publisher (e.g., PhET, MIT, MDN, OpenStax)..."
          />
        </div>
        <div className="sm:col-span-4">
          <Select
            label="Resource Type"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
          >
            <option value="all">All resource types</option>
            {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </Select>
        </div>
        <div className="sm:col-span-2">
          <Button
            variant={onlySaved ? 'primary' : 'secondary'}
            className="w-full"
            onClick={() => setOnlySaved((p) => !p)}
          >
            <Bookmark className="w-4 h-4" />
            Saved ({savedSet.size})
          </Button>
        </div>
      </Card>

      {loading ? (
        <Card className="p-8 text-center text-sm text-[var(--text-muted)]">
          Loading verified educational resources...
        </Card>
      ) : filtered.length === 0 ? (
        <Card className="p-8 text-center space-y-2">
          <Search className="w-6 h-6 mx-auto text-[var(--text-muted)]" />
          <p className="text-sm font-semibold text-[var(--text-primary)]">
            No matching resources found
          </p>
          <p className="text-xs text-[var(--text-muted)]">
            Adjust your search filter or clear the saved-only toggle.
          </p>
        </Card>
      ) : (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((res) => {
            const isSaved = savedSet.has(res.id);
            return (
              <Card key={res.id} className="p-5 flex flex-col justify-between gap-4">
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs text-[var(--text-muted)]">
                    <span className="font-semibold text-[var(--accent-cyan)]">{res.subject}</span>
                    <span>{CATEGORY_LABELS[res.category]}</span>
                  </div>
                  <h2 className="text-base font-bold text-[var(--text-primary)] leading-snug">
                    {res.title}
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    {res.description}
                  </p>
                </div>

                <div className="space-y-3 pt-3 border-t border-[var(--border-subtle)]">
                  <div className="text-[11px] text-[var(--text-muted)] flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="inline-flex items-center gap-1 font-medium text-[var(--text-secondary)]">
                      <Globe className="w-3 h-3" />
                      {res.provider}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{res.license}</span>
                    <span aria-hidden="true">·</span>
                    <span>{res.accessType === 'open_free' ? 'Open & Free' : 'Free to Access'}</span>
                  </div>

                  <div className="flex items-center gap-2">
                    <a
                      href={res.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold edunova-gradient text-white hover:brightness-110 transition-all"
                    >
                      Open External Site
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                    <Button
                      size="sm"
                      variant={isSaved ? 'primary' : 'secondary'}
                      loading={togglingId === res.id}
                      onClick={() => void handleToggleSave(res.id)}
                      aria-label={isSaved ? 'Remove from library' : 'Save to library'}
                    >
                      {isSaved ? (
                        <BookmarkCheck className="w-4 h-4" />
                      ) : (
                        <Bookmark className="w-4 h-4" />
                      )}
                    </Button>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
