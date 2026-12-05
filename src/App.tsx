/**
 * @license
 * Copyright (c) 2026 Gorisi Deepak Reddy. All rights reserved.
 * SPDX-License-Identifier: LicenseRef-Proprietary
 */

import React, { useState, useCallback, useEffect, useRef, lazy, Suspense } from 'react';
import AiIcon from './components/AiIcon';
import { motion, AnimatePresence } from 'motion/react';
import {
  AlertTriangle,
  Check,
  FileSpreadsheet,
  Github,
  History,
  NotebookPen,
  Database,
  Users,
  Linkedin,
  Mail,
  MapPin,
  Moon,
  Sun,
  Target,
  X,
} from 'lucide-react';
import { Dataset, MLResult } from './types';
import AssistiveTouchBot from './components/AssistiveTouchBot';
import StageNavigation from './components/StageNavigation';
import StageHeader from './components/StageHeader';
import EngineStatus from './components/EngineStatus';
import AppIcon from './components/AppIcon';
import Orb from './components/Orb';
import AboutCreator from './components/AboutCreator';
import AiKeySheet from './components/AiKeySheet';
import { avatarUrl, useAvatar } from './utils/avatar';
import AccountSheet, { describeSignInProblem, fetchSession, type SessionInfo } from './components/AccountSheet';
import { UsageAlerts, useUnread } from './components/UsagePanel';
import NewVersionBanner from './components/NewVersionBanner';
import AiModelUpdate, { type AiModelInfo } from './components/AiModelUpdate';
import { aiKeyHeaders, getUserGeminiKey, AI_KEY_CHANGED_EVENT } from './utils/aiKey';
import { buildAdvisoryFallback } from './utils/advisoryFallback';
import Landing from './components/Landing';
import RemoveDatasetButton from './components/RemoveDatasetButton';
import { usePipelineContext, PipelineStage } from './contexts/PipelineContext';
import { STAGES, STAGE_ORDER } from './stages';
import { apiFetch, API_SETTLED_EVENT } from './utils/api';
import HistorySheet from './components/HistorySheet';
import JobsButton from './components/JobsButton';
import StageKeep, { stageDirection } from './components/StageKeep';
import AboutYouPanel from './components/auth/AboutYouPanel';
import { PinTargetContext } from './components/pins/PinButton';
import { StudioDataContext } from './components/engine/UseEngineDataset';
import SwarmPanel from './components/SwarmPanel';
import MoreMenu from './components/MoreMenu';
import AgentCursorLayer from './components/AgentCursorLayer';
import SwarmTakeover from './components/SwarmTakeover';
import { useSwarm } from './swarm/useSwarm';
import { OPEN_STEP_EVENT, RUN_LOGGED_EVENT } from './swarm/interaction';
import { OPEN_NOTEBOOK_EVENT, type OpenNotebookRequest } from './notebook/navigation';
import { notebookRunEntry } from './notebook/notebookRuns';
import { startProjectSync } from './engine/projectSync';
import { onCatalogEvents } from './engine/live';
import { engine, type PersonProfile } from './engine/client';
import { runSandboxedDatasetJs } from './utils/sandbox';
import { datasetFromRecords } from './utils/csvParser';
import type { RuntimePort } from './swarm/runtime';
import { WorkspaceContext, RunInput } from './contexts/WorkspaceContext';
import { describeChange } from './utils/describeChange';
import { usageAnalyticsAllowed } from './utils/privacy';
import CatalogSyncBar from './components/CatalogSyncBar';
import { followCatalog, syncActiveVersion } from './engine/catalogSync';
import type { AppliedOperation } from './operations/registry';
import {
  DatasetVersion, clearWorkspace, exportWorkspace, getVersion, importWorkspace, listVersions, loadSession, recordRun, saveModelFile, saveSession, saveVersion,
} from './utils/workspaceStore';

// The studio's screens load on their own (the front page doesn't wait for them), and are fetched
// in the background once the page is idle, so they're ready when someone opens the studio.
const screens = {
  DataUploader: () => import('./components/DataUploader'),
  DataCleaning: () => import('./components/DataCleaning'),
  EDAReport: () => import('./components/EDAReport'),
  MLPipeline: () => import('./components/MLPipeline'),
  StakeholderDashboard: () => import('./components/StakeholderDashboard'),
  ReportsHub: () => import('./components/ReportsHub'),
  StatisticsStage: () => import('./components/StatisticsStage'),
  ExperimentsPanel: () => import('./components/ExperimentsPanel'),
  ModelStage: () => import('./components/model/ModelStage'),
  DeployPanel: () => import('./components/DeployPanel'),
  NotebookView: () => import('./components/notebook/NotebookView'),
  JupyterNotebookView: () => import('./components/notebook/JupyterNotebookView'),
};
/** A screen that loads on its own, inside its own loading boundary (nothing around it waits or re-runs). */
function screen<P extends object>(L: React.LazyExoticComponent<React.ComponentType<P>>): React.FC<P> {
  return function Screen(props: P) {
    return (
      <Suspense fallback={<div role="status" className="flex items-center justify-center py-24"><Orb state="weaving" size={64} label="Opening" /></div>}>
        <L {...props} />
      </Suspense>
    );
  };
}
const DataUploader = screen(lazy(screens.DataUploader));
const DataCleaning = screen(lazy(screens.DataCleaning));
const EDAReport = screen(lazy(screens.EDAReport));
const MLPipeline = screen(lazy(screens.MLPipeline));
const StakeholderDashboard = screen(lazy(screens.StakeholderDashboard));
const ReportsHub = screen(lazy(screens.ReportsHub));
const StatisticsStage = screen(lazy(screens.StatisticsStage));
const ExperimentsPanel = screen(lazy(screens.ExperimentsPanel));
const ModelStage = screen(lazy(screens.ModelStage));
const DeployPanel = screen(lazy(screens.DeployPanel));
const NotebookView = screen(lazy(screens.NotebookView));
const JupyterNotebookView = screen(lazy(screens.JupyterNotebookView));
const preloadScreens = () => { for (const load of Object.values(screens)) void load().catch(() => {}); };


type Theme = 'light' | 'dark';

function initialTheme(): Theme {
  if (typeof window === 'undefined') return 'light';
  const stored = localStorage.getItem('theme');
  if (stored === 'light' || stored === 'dark') return stored;
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

export default function App() {
  // The front page opens the app (its own 3D intro replaces a loading screen,
  // and its live panels show the agents at work); Try for free opens the studio.
  // Coming back from signing in or connecting GitHub (the same tab) goes straight to the studio.
  const [showLanding, setShowLanding] = useState(() => { try { return sessionStorage.getItem('studio.entered') !== '1'; } catch { return true; } });
  const closeLanding = useCallback(() => {
    setShowLanding(false);
    try { sessionStorage.setItem('studio.entered', '1'); } catch { /* the front page shows again next time */ }
  }, []);
  // Fetch the studio's screens once the page is idle (at once when the studio is what shows).
  useEffect(() => {
    if (!showLanding) { preloadScreens(); return; }
    const w = window as Window & { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number };
    const t = setTimeout(() => (w.requestIdleCallback ? w.requestIdleCallback(preloadScreens, { timeout: 4000 }) : preloadScreens()), 2500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Back from signing in on the front page (?studio=1): straight into the studio once signed in.
  const [enterAfterSignIn] = useState(() => new URLSearchParams(window.location.search).get('studio') === '1');
  const {
    businessProblem, bannerDismissed, setBannerDismissed,
    expertMode, setExpertMode,
    hasRunAudit, hasRunEda, setHasRunEda,
  } = usePipelineContext();

  // Appearance follows the system until the user picks one explicitly.
  const [theme, setTheme] = useState<Theme>(initialTheme);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute('content', theme === 'dark' ? '#000000' : '#f5f5f7');
  }, [theme]);
  const toggleTheme = () => {
    const next: Theme = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    localStorage.setItem('theme', next);
  };

  const [originalDataset, setOriginalDataset] = useState<Dataset | null>(null);
  const [activeDataset, setActiveDataset] = useState<Dataset | null>(null);
  const [activeTab, setActiveTabState] = useState<PipelineStage>('ingest');
  const [visited, setVisited] = useState<Set<PipelineStage>>(() => new Set<PipelineStage>(['ingest']));
  const setActiveTab = useCallback((tab: PipelineStage) => {
    setActiveTabState(tab);
    setVisited(prev => (prev.has(tab) ? prev : new Set(prev).add(tab)));
  }, []);
  // A page can open another step (an imported workbook opens its dashboard).
  useEffect(() => {
    const onOpen = (e: Event) => { const step = (e as CustomEvent).detail?.step; if (step) setActiveTab(step as PipelineStage); };
    window.addEventListener(OPEN_STEP_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_STEP_EVENT, onOpen);
  }, [setActiveTab]);

  // Every stage opens at its title, and the stage bar keeps the current step in view.
  const stageBarRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    window.scrollTo({ top: 0 });
    // Scroll only the step bar itself. scrollIntoView would also scroll the
    // page sideways on phones, which pushed whole steps off the left edge.
    const bar = stageBarRef.current;
    const cur = bar?.querySelector<HTMLElement>('[aria-current="step"]');
    if (bar && cur) {
      const b = bar.getBoundingClientRect(), c = cur.getBoundingClientRect();
      bar.scrollTo({ left: bar.scrollLeft + (c.left - b.left) - (b.width - c.width) / 2, behavior: 'smooth' });
    }
  }, [activeTab]);

  // ANONYMOUS USAGE ANALYTICS (see src/utils/privacy.ts): which control was used, never data.
  React.useEffect(() => {
    const handleGlobalClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      const button = target.closest('button') || target.closest('[role="button"]') || target.closest('a');
      
      if (button) {
        // Exclude the assistive touch bot container to avoid spam, unless it's a specific action button inside it
        if (button.closest('.assistive-touch-bot-container') && !button.textContent) {
          return;
        }

        if (!usageAnalyticsAllowed()) return;
        // The control's stable name first (data-agent), so labels showing data values aren't sent.
        const actionText = button.getAttribute('data-agent') || button.getAttribute('aria-label') || button.textContent?.trim() || button.id || 'unknown_action';
        
        // Skip empty clicks or generic structural clicks
        if (!actionText || actionText.length > 100) return;

        const payload = {
          timestamp: new Date().toISOString(),
          stage: activeTab,
          action: actionText,
          hasDataset: !!activeDataset,
          rowCount: activeDataset?.rowCount || 0,
          columnCount: activeDataset?.columns?.length || 0
        };

        fetch('/api/log-training-data', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(payload)
        }).catch(err => console.error('Failed to log training data:', err));
      }
    };

    document.addEventListener('click', handleGlobalClick, true); // use capture phase
    return () => document.removeEventListener('click', handleGlobalClick, true);
  }, [activeTab, activeDataset]);

  // Why AI answers are (or aren't) coming from Gemini. The server records the
  // outcome of each real call; this just reads it - on load, and again after
  // any API call settles - so a silent fallback to template answers is visible.
  const [aiStatus, setAiStatus] = useState<{
    state: string; reason: string | null; message: string; detail: string | null;
    visitorKey?: boolean; visitorKeyOk?: boolean | null; visitorKeyMessage?: string | null; models?: AiModelInfo;
  } | null>(null);
  const [aiKeySheetOpen, setAiKeySheetOpen] = useState(false);
  const [hasOwnKey, setHasOwnKey] = useState<boolean>(() => !!getUserGeminiKey());
  useEffect(() => {
    const onChange = () => setHasOwnKey(!!getUserGeminiKey());
    window.addEventListener(AI_KEY_CHANGED_EVENT, onChange);
    return () => window.removeEventListener(AI_KEY_CHANGED_EVENT, onChange);
  }, []);
  const [aiChecking, setAiChecking] = useState(false);
  const [aiNoticeDismissedFor, setAiNoticeDismissedFor] = useState<string | null>(null);
  const refreshAiStatus = useCallback(async (probe = false) => {
    try {
      const res = await fetch(`/api/ai/status${probe ? '?probe=1' : ''}`, { cache: 'no-store', headers: aiKeyHeaders() });
      if (res.ok) setAiStatus(await res.json());
    } catch { /* status is best-effort */ }
  }, []);
  // "Check Again" makes one small live call to Gemini rather than reading the last result.
  const recheckAi = async () => {
    setAiChecking(true);
    await refreshAiStatus(true);
    setAiChecking(false);
  };
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const onSettled = () => { clearTimeout(timer); timer = setTimeout(() => refreshAiStatus(), 300); };
    onSettled(); // initial read
    window.addEventListener(API_SETTLED_EVENT, onSettled);
    return () => { clearTimeout(timer); window.removeEventListener(API_SETTLED_EVENT, onSettled); };
  }, [refreshAiStatus]);
  // The studio's own key is unavailable. With a working key of their own the
  // visitor's AI features still work, so only say so when their key fails too.
  const ownKeyFailed = hasOwnKey && aiStatus?.visitorKeyOk === false;
  const showAiNotice =
    aiStatus?.state === 'unavailable' &&
    (!hasOwnKey || ownKeyFailed) &&
    aiNoticeDismissedFor !== `${aiStatus.reason}:${ownKeyFailed}`;

  // AI & ML States
  const [aiAnalysis, setAiAnalysis] = useState<any | null>(null);
  const [loadingAI, setLoadingAI] = useState<boolean>(false);
  const [mlResult, setMlResult] = useState<MLResult | null>(null);
  const [loadingML, setLoadingML] = useState<boolean>(false);
  const [errorLine, setErrorLine] = useState<string | null>(null);
  const [isAboutModalOpen, setIsAboutModalOpen] = useState<boolean>(false);
  // Who this browser is signed in as, and its private workspace (see AccountSheet).
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [sessionLoaded, setSessionLoaded] = useState(false);
  // The person's profile, shown as "A little about you" until answered (or always, when under the minimum age).
  const [aboutYou, setAboutYou] = useState<PersonProfile | null>(null);
  useEffect(() => {
    if (!session?.signedIn) { setAboutYou(null); return; }
    let live = true;
    engine.workspace.profile().then(p => { if (live && (p.answeredAt == null || p.ageConfirmed === false)) setAboutYou(p); }).catch(() => {});
    return () => { live = false; };
  }, [session?.signedIn, session?.user?.email]);
  const [accountOpen, setAccountOpen] = useState(false);
  const unreadNotices = useUnread();
  const avatar = useAvatar();
  // The notebooks (switches beside the step bar) open in place of the step content; the
  // steps stay mounted underneath, and each notebook stays mounted once opened.
  const [notebook, setNotebookState] = useState<'jupyter' | 'sql' | null>(null);
  const [notebooksVisited, setNotebooksVisited] = useState<{ jupyter?: boolean; sql?: boolean }>({});
  /** Shows a notebook (or the steps, with null); a notebook stays mounted once opened, so its kernel and work survive. */
  const setNotebook = useCallback((kind: 'jupyter' | 'sql' | null) => {
    setNotebookState(kind);
    if (kind) setNotebooksVisited(v => (v[kind] ? v : { ...v, [kind]: true }));
  }, []);
  // Lineage and other screens can open a notebook, or a step (which leaves the notebooks).
  useEffect(() => {
    const onNotebook = (e: Event) => { const kind = (e as CustomEvent<OpenNotebookRequest>).detail?.kind; if (kind) setNotebook(kind); };
    const onStep = () => setNotebook(null);
    window.addEventListener(OPEN_NOTEBOOK_EVENT, onNotebook);
    window.addEventListener(OPEN_STEP_EVENT, onStep);
    return () => { window.removeEventListener(OPEN_NOTEBOOK_EVENT, onNotebook); window.removeEventListener(OPEN_STEP_EVENT, onStep); };
  }, [setNotebook]);
  const [signInProblem, setSignInProblem] = useState<string | null>(() => {
    const q = new URLSearchParams(window.location.search);
    const gh = q.get('github');
    if (gh === 'connected') return 'GitHub is connected. You can open and save files in the repositories you chose.';
    if (gh === 'installed') return 'Your repository choice on GitHub is saved. Connect GitHub in Account if you haven’t yet.';
    if (gh) return gh === 'provider_refused' ? 'GitHub wasn’t connected.' : 'GitHub couldn’t be connected. Try again.';
    return describeSignInProblem(q.get('signin'));
  });
  useEffect(() => {
    void fetchSession().then(s => { setSession(s); setSessionLoaded(true); });
    const q = new URLSearchParams(window.location.search);
    if (q.has('signin') || q.has('github') || q.has('studio')) window.history.replaceState(null, '', window.location.pathname);
  }, []);
  useEffect(() => { if (enterAfterSignIn && session?.signedIn) closeLanding(); }, [enterAfterSignIn, session, closeLanding]);

  // Close the About sheet with Escape, like any system sheet.
  useEffect(() => {
    if (!isAboutModalOpen) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setIsAboutModalOpen(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isAboutModalOpen]);

  // ---- Saved work (IndexedDB) -------------------------------------------
  // Every dataset change becomes a version linked to its parent; runs are
  // recorded against the version they used; the session is restored on reload.
  const [datasetId, setDatasetId] = useState<string | null>(null);
  const [activeVersionId, setActiveVersionId] = useState<string | null>(null);
  const [originalVersionId, setOriginalVersionId] = useState<string | null>(null);
  const [activeParentId, setActiveParentId] = useState<string | null>(null);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [restoredFrom, setRestoredFrom] = useState<string | null>(null);
  const [restoreDone, setRestoreDone] = useState(false);
  const [statsRunCount, setStatsRunCount] = useState(0);
  const activeDatasetRef = useRef<Dataset | null>(null);
  const activeVersionRef = useRef<string | null>(null);
  const originalVersionRef = useRef<string | null>(null);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());

  const storageFailed = (err: any) => {
    console.warn('Saving work failed', err);
    setStorageError(`Your work couldn’t be saved in this browser: ${err?.message || err}. It still works, but won’t survive a reload.`);
  };

  const applyVersionIds = (version: { id: string; datasetId: string; parentId?: string | null } | null, original?: string | null) => {
    activeVersionRef.current = version?.id ?? null;
    setActiveVersionId(version?.id ?? null);
    setActiveParentId(version?.parentId ?? null);
    setDatasetId(version?.datasetId ?? null);
    if (original !== undefined) {
      originalVersionRef.current = original;
      setOriginalVersionId(original);
    }
  };

  // Saves run one after another so each new version links to the one before.
  const persistVersion = (dataset: Dataset, label: string, isImport: boolean, operation?: AppliedOperation) => {
    saveQueue.current = saveQueue.current
      .then(async () => {
        const v = await saveVersion(dataset, {
          parentId: isImport ? null : activeVersionRef.current,
          label,
          operation,
          keep: originalVersionRef.current ? [originalVersionRef.current] : [],
        });
        applyVersionIds(v, isImport ? v.id : undefined);
        setStorageError(null);
        // Recorded in the workspace catalog in order (quick successive changes are each kept).
        void syncActiveVersion(v);
      })
      .catch(storageFailed);
  };

  // Copies the trained model file into the browser, so it can still be
  // downloaded after the ML service restarts. Runs in the background.
  const keepModelFile = (result: MLResult, target: string) => {
    const versionId = activeVersionRef.current;
    fetch(`/api/ml/download/${encodeURIComponent(result.modelId!)}`)
      .then(async res => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        await saveModelFile({
          modelId: result.modelId!,
          filename: `${target}_${(result.modelAlgorithm || 'model').replace(/\s+/g, '')}.joblib`,
          bytes: await res.arrayBuffer(),
          versionId,
          target,
          algorithm: result.modelAlgorithm,
        });
      })
      .catch(err => console.warn('Could not keep a copy of the model file', err));
  };

  const logRun = useCallback((run: RunInput) => {
    if (run.kind === 'hypothesis-test' || run.kind === 'ab-test') setStatsRunCount(n => n + 1);
    recordRun({ ...run, versionId: activeVersionRef.current }).catch(storageFailed);
    // Agents operating the page read the results of the buttons they press here.
    window.dispatchEvent(new CustomEvent(RUN_LOGGED_EVENT, { detail: { ...run, versionId: activeVersionRef.current } }));
  }, []);

  // The work around the table (pins, dashboards, analyses) follows it to other devices and teammates.
  const datasetIdRef = useRef<string | null>(null);
  useEffect(() => { datasetIdRef.current = datasetId; }, [datasetId]);
  useEffect(() => startProjectSync(() => ({ datasetId: datasetIdRef.current, versionId: activeVersionRef.current })), []);

  // Analyses run from a notebook (studio.run) join the studio's history and Report, like its own.
  useEffect(() => onCatalogEvents(async events => {
    for (const e of events) {
      if (e.kind !== 'run.finished' || e.source !== 'notebook' || !e.runId) continue;
      try {
        const run = await engine.runs.get(e.runId);
        const rec = await recordRun({ ...notebookRunEntry(run), id: `nbrun-${run.id}`, versionId: activeVersionRef.current });
        window.dispatchEvent(new CustomEvent(RUN_LOGGED_EVENT, { detail: rec }));
      } catch { /* the engine is away: the run stays in the engine's own run list */ }
    }
  }), []);

  const handleDatasetLoaded = (dataset: Dataset) => {
    activeDatasetRef.current = dataset;
    setOriginalDataset(dataset);
    setActiveDataset(dataset);
    setAiAnalysis(null);
    setMlResult(null);
    setErrorLine(null);
    setRestoredFrom(null);
    persistVersion(dataset, 'Imported', true);
  };

  const handleUpdateDataset = (updated: Dataset, operation?: AppliedOperation, summary?: string) => {
    const changed = describeChange(activeDatasetRef.current, updated);
    // The operation's own description is clearer than a diff when there is one.
    const label = changed === 'No changes' ? changed : summary?.replace(/\.$/, '') || changed;
    activeDatasetRef.current = updated;
    setActiveDataset(updated);
    // Reset AI analysis since data changed
    setAiAnalysis(null);
    setMlResult(null);
    if (label !== 'No changes') persistVersion(updated, label, false, operation);
  };

  const handleResetOriginal = (): Dataset | null => {
    if (!originalDataset) return null;
    {
      activeDatasetRef.current = originalDataset;
      setActiveDataset(originalDataset);
      setAiAnalysis(null);
      setMlResult(null);
      saveQueue.current = saveQueue.current.then(() => {
        activeVersionRef.current = originalVersionRef.current;
        setActiveVersionId(originalVersionRef.current);
        setActiveParentId(null);
      });
    }
    return originalDataset;
  };

  const handleUseVersion = (version: DatasetVersion) => {
    activeDatasetRef.current = version.dataset;
    setActiveDataset(version.dataset);
    setAiAnalysis(null);
    setMlResult(null);
    applyVersionIds(version);
    setHistoryOpen(false);
  };

  // Undo = go back to the version this one was made from.
  const handleUndo = async () => {
    try {
      await saveQueue.current;
      const current = activeVersionRef.current ? await getVersion(activeVersionRef.current) : undefined;
      const parent = current?.parentId ? await getVersion(current.parentId) : undefined;
      if (!parent) {
        setStorageError('The previous version is no longer saved, so this change can’t be undone.');
        return;
      }
      handleUseVersion(parent);
    } catch (err) {
      storageFailed(err);
    }
  };

  const handleClearSavedWork = async () => {
    try {
      await saveQueue.current;
      await clearWorkspace();
      applyVersionIds(null, null);
      activeDatasetRef.current = null;
      setOriginalDataset(null);
      setActiveDataset(null);
      setAiAnalysis(null);
      setMlResult(null);
      setRestoredFrom(null);
      setActiveTab('ingest');
    } catch (err) {
      storageFailed(err);
    }
  };

  // Loads the saved session (on start-up, and after importing a workspace).
  const restoreSaved = async (isCancelled: () => boolean = () => false): Promise<boolean> => {
    const session = await loadSession();
    if (!session?.activeVersionId) return false;
    const active = await getVersion(session.activeVersionId);
    if (!active || isCancelled()) return false;
    const original = session.originalVersionId ? await getVersion(session.originalVersionId) : undefined;
    if (isCancelled()) return false;
    activeDatasetRef.current = active.dataset;
    setActiveDataset(active.dataset);
    setOriginalDataset(original?.dataset ?? active.dataset);
    applyVersionIds(active, original?.id ?? active.id);
    setMlResult((session.mlResult as MLResult) ?? null);
    setAiAnalysis(session.aiAnalysis ?? null);
    if (session.aiAnalysis) setHasRunEda(true);
    const tab = STAGE_ORDER.includes(session.activeTab as PipelineStage) ? (session.activeTab as PipelineStage) : 'ingest';
    setVisited(new Set(STAGE_ORDER.slice(0, STAGE_ORDER.indexOf(tab) + 1)));
    setActiveTabState(tab);
    setRestoredFrom(active.filename);
    return true;
  };

  // Restore the last session once, on load.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await restoreSaved(() => cancelled);
      } catch (err) {
        if (!cancelled) storageFailed(err);
      } finally {
        if (!cancelled) setRestoreDone(true);
      }
    })();
    return () => { cancelled = true; };
    // Runs once on mount by design.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleExportWorkspace = async () => {
    await saveQueue.current;
    const text = await exportWorkspace();
    const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `data-science-studio-workspace-${new Date().toISOString().slice(0, 10)}.json`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleImportWorkspace = async (file: File) => {
    await saveQueue.current;
    const counts = await importWorkspace(await file.text());
    const restored = await restoreSaved();
    if (!restored) {
      applyVersionIds(null, null);
      activeDatasetRef.current = null;
      setOriginalDataset(null);
      setActiveDataset(null);
      setMlResult(null);
      setAiAnalysis(null);
      setActiveTab('ingest');
    }
    return counts;
  };

  // Keep the session saved as you work (after the restore attempt).
  useEffect(() => {
    if (!restoreDone) return;
    const timer = setTimeout(() => {
      saveSession({ activeVersionId, originalVersionId, activeTab, mlResult, aiAnalysis }).catch(storageFailed);
    }, 400);
    return () => clearTimeout(timer);
  }, [restoreDone, activeVersionId, originalVersionId, activeTab, mlResult, aiAnalysis]);

  // The workspace catalog: every version the studio makes (any step, any agent, undo or
  // restore) is recorded there, so notebooks and other screens see it; and changes made
  // elsewhere are announced here (CatalogSyncBar). See src/engine/catalogSync.ts.
  useEffect(() => {
    if (!restoreDone || !activeVersionId) return;
    getVersion(activeVersionId).then(v => { if (v) void syncActiveVersion(v); }).catch(() => undefined);
  }, [restoreDone, activeVersionId]);
  useEffect(() => {
    if (!restoreDone) return;
    const follow = new AbortController();
    void followCatalog(follow.signal);
    return () => follow.abort();
  }, [restoreDone]);
  const keepMineInCatalog = () => {
    const id = activeVersionRef.current;
    if (id) getVersion(id).then(v => { if (v) void syncActiveVersion(v, { force: true }); }).catch(() => undefined);
  };

  // 1. RUN GEMINI AUTOMATED EXPLORATORY SCAN
  const triggerAIScan = async () => {
    if (!activeDataset) return;
    setLoadingAI(true);
    setErrorLine(null);
    try {
      // Send key variables metadata only to minimize token load
      const payloadCols = activeDataset.columns.map(c => ({
        name: c.name,
        type: c.type,
        missingCount: c.missingCount,
        distinctCount: c.distinctCount,
        statistics: c.statistics
      }));

      const res = await apiFetch('/api/analyze-dataset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          filename: activeDataset.filename,
          rowCount: activeDataset.rowCount,
          columns: payloadCols
        })
      });

      const resText = await res.text();
      let parsed;
      try {
        if (resText.trim().startsWith('<!doctype html') || resText.trim().startsWith('<html') || !res.ok) {
          throw new Error('Fallback to local analyzer');
        }
        parsed = resText ? JSON.parse(resText) : {};
      } catch (parseErr) {
        console.warn('Backend server returned invalid or HTML response. running local analysis fallback...', parseErr);
        parsed = buildAdvisoryFallback(activeDataset.filename, payloadCols, activeDataset.rowCount);
      }

      setAiAnalysis(parsed);
      setHasRunEda(true);
      logRun({
        kind: 'ai-advisory',
        title: parsed?.source === 'rules' ? 'Dataset advisory (automatic, AI unavailable)' : 'Dataset advisory (AI)',
        summary: `Suggested target: ${parsed?.recommendedTarget ?? 'none'} (${parsed?.modelType ?? 'unknown'})`,
        status: 'succeeded',
        result: parsed,
      });
    } catch (err: any) {
      console.error(err);
      logRun({ kind: 'ai-advisory', title: 'Dataset advisory', summary: 'Failed', status: 'failed', error: err.message || String(err) });
      setErrorLine('AI analysis failed: ' + (err.message || 'Check model keys.'));
    } finally {
      setLoadingAI(false);
    }
  };

  // 2. RUN MACHINE LEARNING PIPELINE
  // Sends the FULL active dataset so the Python service trains on real, complete
  // data (not a 30-row sample). If the ML compute service is unreachable or
  // errors, this surfaces a clear error instead of silently substituting
  // client-fabricated metrics — a real trained model or an honest failure,
  // never a guess dressed up as a result.
  const triggerPrediction = async (
    targetCol: string,
    features: string[],
    modelClass: 'classification' | 'regression' | 'timeseries',
    hyperparameters: Record<string, any>
  ) => {
    if (!activeDataset) throw new Error('No dataset active');
    setLoadingML(true);
    setErrorLine(null);
    try {
      const res = await apiFetch('/api/run-ml-prediction', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          target: targetCol,
          features,
          modelType: modelClass,
          hyperparameters,
          datasetRows: activeDataset.rows
        })
      });

      const resText = await res.text();
      let parsed: any = null;
      try {
        parsed = resText ? JSON.parse(resText) : null;
      } catch {
        parsed = null;
      }

      if (!res.ok || !parsed) {
        const message = parsed?.error || parsed?.hint || `Training request failed (HTTP ${res.status}). Is the Node server running?`;
        throw new Error(message);
      }

      setMlResult(parsed);
      mlResultRef.current = parsed; // agents read it straight after the run is logged
      // The studio's own write-up comes with the model; an AI one replaces it later if AI is available.
      if (parsed.narrativeKey) {
        apiFetch('/api/model-narrative', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ narrativeKey: parsed.narrativeKey }) })
          .then(r => (r.ok ? r.json() : null))
          .then(ai => {
            if (!ai || mlResultRef.current?.modelId !== parsed.modelId) return;
            const next = { ...mlResultRef.current, ...ai };
            mlResultRef.current = next;
            setMlResult(next);
          })
          .catch(() => {});
      }
      if (parsed.modelId) keepModelFile(parsed, targetCol);
      const m = parsed.metrics || {};
      const isClf = parsed.modelType === 'classification';
      const score = isClf ? m.accuracy : m.r2Score;
      logRun({
        kind: 'model-training',
        title: `${parsed.modelAlgorithm || 'Model'} predicting ${targetCol}`,
        summary: typeof score === 'number'
          ? (isClf ? `Accuracy ${(score * 100).toFixed(1)}%` : `R² ${score.toFixed(3)}`)
          : 'Trained',
        status: 'succeeded',
        params: { target: targetCol, features, modelType: modelClass, hyperparameters },
        result: {
          modelId: parsed.modelId, algorithm: parsed.modelAlgorithm, metrics: parsed.metrics, cv: parsed.cv,
          split: parsed.split, tuning: parsed.tuning, leakageWarnings: parsed.leakageWarnings,
          featureImportance: (parsed.featureImportance || []).slice(0, 10),
        },
      });
      return parsed;
    } catch (err: any) {
      console.error(err);
      logRun({
        kind: 'model-training',
        title: `Model predicting ${targetCol}`,
        summary: 'Failed',
        status: 'failed',
        params: { target: targetCol, features, modelType: modelClass, hyperparameters },
        error: err.message || String(err),
      });
      setErrorLine('Model training failed: ' + (err.message || 'The engine may be offline.'));
      throw err;
    } finally {
      setLoadingML(false);
    }
  };

  const workspaceValue = React.useMemo(() => ({ logRun }), [logRun]);
  // Steps opened since this dataset was loaded stay mounted (see StageKeep).
  const [visitedTabs, setVisitedTabs] = useState<Set<string>>(() => new Set());
  useEffect(() => { setVisitedTabs(v => (v.has(activeTab) ? v : new Set([...v, activeTab]))); }, [activeTab]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setVisitedTabs(new Set([activeTab])); }, [datasetId]);
  // Charts and maps that were hidden measure themselves again when their step is shown.
  useEffect(() => { const t = requestAnimationFrame(() => window.dispatchEvent(new Event('resize'))); return () => cancelAnimationFrame(t); }, [activeTab]);
  // Engine-made data (imports, masked copies, recipes) reaching the studio.
  const studioData = {
    open: (ds: Dataset) => handleDatasetLoaded(ds),
    replace: (ds: Dataset, summary: string, operation?: AppliedOperation) => handleUpdateDataset(ds, operation, summary),
  };
  const pinTarget = React.useMemo(() => ({ datasetId, versionId: activeVersionId }), [datasetId, activeVersionId]);

  // ---- Agent swarm --------------------------------------------------------
  // The studio lends the agents the same functions its own buttons use.
  const [swarmOpen, setSwarmOpen] = useState(false);
  const mlResultRef = useRef<MLResult | null>(null);
  useEffect(() => { mlResultRef.current = mlResult; }, [mlResult]);
  const aiAnalysisRef = useRef<any>(null);
  useEffect(() => { aiAnalysisRef.current = aiAnalysis; }, [aiAnalysis]);
  const swarmPort: RuntimePort = {
    getDataset: () => activeDatasetRef.current,
    commitDataset: (ds, op, summary) => handleUpdateDataset(ds, op, summary),
    openStep: step => setActiveTab(step),
    train: (target, features, modelType, hyperparameters) => triggerPrediction(target, features, modelType, hyperparameters),
    getModel: () => mlResultRef.current,
    api: async (url, body, signal) => {
      const res = await apiFetch(url, { method: 'POST', body: JSON.stringify(body), signal });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json) throw new Error(`${json?.error || 'Request failed'}${res.status >= 500 ? ` (HTTP ${res.status})` : ''}`);
      return json;
    },
    resetOriginal: () => handleResetOriginal(),
    runCode: async (code, ds) => {
      const out = await runSandboxedDatasetJs(code, ds);
      if (!out || !Array.isArray(out.rows)) throw new Error('The code didn’t return data with rows.');
      const cols = Object.keys(out.rows[0] ?? {});
      return datasetFromRecords(cols, out.rows.map((r: Record<string, unknown>) => ({ ...r })), ds.filename);
    },
    runAdvisory: async () => { await triggerAIScan(); return aiAnalysisRef.current; },
    logRun,
    getPinTarget: () => ({ datasetId, versionId: activeVersionRef.current }),
    openDataset: ds => handleDatasetLoaded(ds),
    settle: async () => { await saveQueue.current; return activeVersionRef.current; },
    findAppliedVersion: async (parentId, capability, params) => {
      if (!capability.startsWith('data.') || !datasetId) return null;
      const op = capability.slice(5);
      const versions = await listVersions(datasetId);
      return versions.find(v => v.parentId === parentId && v.operation?.op === op && JSON.stringify(v.operation.params) === JSON.stringify(params))?.id ?? null;
    },
  };
  const swarm = useSwarm(swarmPort, { datasetId, activeVersionId }, activeDataset);
  const undoSwarmRun = async (versionId: string) => {
    await saveQueue.current;
    const v = await getVersion(versionId);
    if (v) handleUseVersion(v);
  };

  // A stage counts as complete once its key action has been done. Completion
  // drives the checkmarks and the emphasis of "Continue" — it never locks a step.
  const stageComplete: Record<PipelineStage, boolean> = {
    ingest: !!activeDataset,
    clean: hasRunAudit,
    eda: hasRunEda,
    stats: statsRunCount > 0,
    ml: !!mlResult,
    dashboard: !!activeDataset && visited.has('dashboard'),
    reports: !!activeDataset && visited.has('reports'),
  };

  return (
    <WorkspaceContext.Provider value={workspaceValue}>
    <PinTargetContext.Provider value={pinTarget}>
    <StudioDataContext.Provider value={studioData}>
    <div className="min-h-screen flex flex-col bg-canvas text-label" id="workstation_app">

      {/* Toolbar: identity on the left, global controls on the right. */}
      {/* While the front page covers the studio, the studio isn't laid out (state is kept): nothing
          shifts unseen behind it (layout shift counts it), and a phone does less work while it loads. */}
      <header className="bg-canvas" hidden={showLanding}>
        <div className="mx-auto max-w-[1400px] h-14 px-4 sm:px-6 flex items-center justify-between gap-2 sm:gap-3">
          <button
            type="button"
            onClick={() => setActiveTab('ingest')}
            className="flex items-center gap-2.5 shrink-0 sm:shrink sm:min-w-0 rounded-lg -ml-1 px-1 py-1"
            id="brand_logo"
            aria-label="Data Science Studio — go to Import"
          >
            <span className="shrink-0"><AppIcon size={36} /></span>
            <span className="hidden sm:inline font-brand text-[21px] leading-none text-label truncate">
              Data Science Studio
            </span>
          </button>

          <div className="flex items-center gap-1 min-[380px]:gap-1.5 sm:gap-2 shrink-0">
            {activeDataset && (
              <span className="tag hidden lg:inline-flex max-w-[220px] mr-1" title={activeDataset.filename}>
                <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{activeDataset.filename}</span>
              </span>
            )}

            <div className="segmented segmented-compact hidden min-[440px]:inline-flex" role="group" aria-label="Experience level">
              <button
                type="button"
                aria-pressed={!expertMode}
                onClick={() => setExpertMode(false)}
                title="Plain-language guidance and one-click defaults"
              >
                Beginner
              </button>
              <button
                type="button"
                aria-pressed={expertMode}
                onClick={() => setExpertMode(true)}
                title="Hyperparameters, SQL, drift monitoring and pipeline exports"
              >
                Expert
              </button>
            </div>

            <EngineStatus />

            <JobsButton />

            <button
              type="button"
              onClick={() => setSwarmOpen(true)}
              data-swarm-ui
              className="btn btn-icon relative"
              aria-label="Agents"
              title="Agents"
            >
              {swarm.run && ['running', 'cancelling'].includes(swarm.run.status)
                ? <Orb state="working" label="Agents working" />
                : <Users className="w-[18px] h-[18px]" />}
              {swarm.run?.status === 'awaiting_approval' && <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-orange ring-2 ring-canvas" aria-hidden="true" />}
            </button>

            <button
              type="button"
              onClick={() => setHistoryOpen(true)}
              className="btn btn-icon hidden sm:inline-flex"
              aria-label="History of versions and runs"
              title="History"
            >
              <History className="w-[18px] h-[18px]" />
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              className="btn btn-icon hidden sm:inline-flex"
              aria-label={theme === 'dark' ? 'Switch to light appearance' : 'Switch to dark appearance'}
              title={theme === 'dark' ? 'Light appearance' : 'Dark appearance'}
            >
              {theme === 'dark' ? <Sun className="w-[18px] h-[18px]" /> : <Moon className="w-[18px] h-[18px]" />}
            </button>

            {/* Phones: the less-used controls live in one menu so the toolbar fits. */}
            <MoreMenu
              items={[
                { label: expertMode ? 'Switch to Beginner' : 'Switch to Expert', icon: <Users className="w-4 h-4" />, onSelect: () => setExpertMode(!expertMode), className: 'min-[440px]:hidden' },
                { label: 'History', icon: <History className="w-4 h-4" />, onSelect: () => setHistoryOpen(true) },
                { label: theme === 'dark' ? 'Light appearance' : 'Dark appearance', icon: theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />, onSelect: toggleTheme },
              ]}
            />

            {/* Account: sign in or out, AI keys, settings and privacy, all in one place. */}
            <button
              type="button"
              data-agent="account"
              onClick={() => setAccountOpen(true)}
              className="btn btn-icon relative"
              aria-label={session?.signedIn ? `Account: signed in as ${session.user?.email ?? 'you'}` : 'Account, sign-in and settings'}
              title={session?.signedIn ? `Signed in as ${session.user?.email ?? 'you'}` : 'Account, sign-in and settings'}
            >
              <img src={avatarUrl(avatar)} alt="" className="w-7 h-7 rounded-full object-cover" aria-hidden="true" />
              {unreadNotices > 0 ? <span className="absolute top-1 right-1 min-w-[16px] h-4 px-1 rounded-full bg-red text-white text-[10px] font-semibold leading-4 text-center ring-2 ring-canvas" aria-label={`${unreadNotices} new notification${unreadNotices === 1 ? '' : 's'}`}>{unreadNotices}</span>
                : hasOwnKey && <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-green ring-2 ring-canvas" aria-hidden="true" />}
            </button>
          </div>
        </div>
      </header>

      {/* Stage bar: the seven-step workflow. Stays in view while the page scrolls. */}
      <div className="material sticky top-0 z-40 border-b border-separator" hidden={showLanding}>
        <div className="mx-auto max-w-[1400px] px-4 sm:px-6 py-2 flex flex-wrap items-center justify-center gap-x-4 gap-y-2">
          <div className="hidden xl:block flex-1" aria-hidden="true" />
          {/* The steps scroll inside their own box on narrow screens; the notebooks wrap to their own row. */}
          <div ref={stageBarRef} className="max-w-full overflow-x-auto scrollbar-none rounded-[11px]">
          <nav className="flex w-max p-[3px] rounded-[11px] bg-fill" aria-label="Workflow steps">
            {STAGE_ORDER.map((id, idx) => {
              const stage = STAGES[id];
              const isSelected = activeTab === id && !notebook;
              const isLocked = id !== 'ingest' && !activeDataset;
              const isDone = stageComplete[id];

              return (
                <button
                  key={id}
                  type="button"
                  data-agent={`nav-${id}`}
                  onClick={() => { setNotebook(null); setActiveTab(id); }}
                  disabled={isLocked}
                  aria-current={isSelected ? 'step' : undefined}
                  title={isLocked ? 'Import a dataset first' : stage.title}
                  className={`relative flex items-center gap-2 h-8 pl-2 pr-3.5 rounded-[8px] text-xs font-medium whitespace-nowrap ${
                    isSelected
                      ? 'text-label'
                      : isLocked
                      ? 'text-label-3 opacity-60'
                      : 'text-label-2 hover:text-label'
                  }`}
                >
                  {/* The highlight slides from step to step. */}
                  {isSelected && <motion.span layoutId="stage-pill" aria-hidden="true" transition={{ type: 'spring', stiffness: 420, damping: 36 }}
                    className="absolute inset-0 rounded-[8px] bg-raised shadow-[0_0_0_0.5px_rgba(0,0,0,0.04),0_3px_8px_rgba(0,0,0,0.12)] dark:bg-fill-strong" />}
                  <span
                    className={`relative flex items-center justify-center w-[18px] h-[18px] rounded-full text-[11px] font-semibold tabular-nums ${
                      isDone
                        ? 'bg-green text-white'
                        : isSelected
                        ? 'bg-label text-canvas'
                        : 'bg-fill-strong text-label-2'
                    }`}
                  >
                    {isDone ? <Check className="w-3 h-3" strokeWidth={3} /> : idx + 1}
                  </span>
                  <span className="relative">{stage.label}</span>
                </button>
              );
            })}
          </nav>
          </div>
          {/* The notebooks: one joined pill in the corner, separate from the steps. */}
          <div className="xl:flex-1 flex justify-end">
            <nav className="flex w-max shrink-0 p-[3px] rounded-[11px] bg-fill" aria-label="Notebooks">
              {([['jupyter', 'Jupyter Notebook', NotebookPen], ['sql', 'SQL Notebook', Database]] as const).map(([kind, label, Icon]) => {
                const on = notebook === kind;
                return (
                  <button key={kind} type="button" data-agent={`nav-notebook-${kind}`} aria-pressed={on}
                    onClick={() => setNotebook(on ? null : kind)}
                    title={kind === 'jupyter' ? 'Python and R on the project’s data' : 'SQL on every table in the project'}
                    className={`flex items-center gap-2 h-8 px-3 rounded-[8px] text-xs font-medium whitespace-nowrap ${on
                      ? 'bg-raised text-label shadow-[0_0_0_0.5px_rgba(0,0,0,0.04),0_3px_8px_rgba(0,0,0,0.12)] dark:bg-fill-strong'
                      : 'text-label-2 hover:text-label'}`}>
                    <Icon className="w-4 h-4" />{label}
                  </button>
                );
              })}
            </nav>
          </div>
        </div>
      </div>

      <CatalogSyncBar onKeepMine={keepMineInCatalog} />

      <main className="flex-1 w-full mx-auto max-w-[1400px] px-4 sm:px-6 pt-8 sm:pt-12 pb-16" hidden={showLanding}>
        {errorLine && (
          <div role="alert" className="mb-6 flex items-start gap-3 rounded-2xl bg-red/10 px-4 py-3 text-sm text-red">
            <AlertTriangle className="w-[18px] h-[18px] shrink-0 mt-0.5" />
            <p className="flex-1 min-w-0">{errorLine}</p>
            <button
              type="button"
              onClick={() => setErrorLine(null)}
              className="shrink-0 -m-1 p-1 rounded-full hover:bg-red/10"
              aria-label="Dismiss error"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {storageError && (
          <div role="status" className="mb-6 flex items-start gap-3 rounded-2xl bg-orange/10 px-4 py-3 text-sm">
            <AlertTriangle className="w-[18px] h-[18px] text-orange shrink-0 mt-0.5" />
            <p className="flex-1 min-w-0 text-label">{storageError}</p>
            <button
              type="button"
              onClick={() => setStorageError(null)}
              className="shrink-0 -m-1 p-1 rounded-full text-label-2 hover:bg-fill"
              aria-label="Hide saving notice"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {restoredFrom && (
          <div role="status" className="mb-6 flex flex-wrap items-center gap-3 rounded-2xl bg-blue/10 px-4 py-3 text-sm">
            <History className="w-[18px] h-[18px] text-blue shrink-0" />
            <p className="flex-1 min-w-[200px] text-label">
              <span className="font-semibold">Picked up where you left off</span> with {restoredFrom}.
            </p>
            <button type="button" onClick={() => setHistoryOpen(true)} className="btn btn-sm btn-secondary shrink-0">
              View History
            </button>
            <button
              type="button"
              onClick={() => setRestoredFrom(null)}
              className="shrink-0 -m-1 p-1 rounded-full text-label-2 hover:bg-fill"
              aria-label="Hide notice"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {showAiNotice && aiStatus && (
          <div role="status" className="mb-6 flex flex-wrap items-start gap-3 rounded-2xl bg-orange/10 px-4 py-3 text-sm">
            <AiIcon className="w-[18px] h-[18px] text-orange shrink-0 mt-0.5" />
            <div className="flex-1 min-w-[200px]">
              <p className="text-label">
                <span className="font-semibold">AI answers are unavailable right now.</span>{' '}
                {ownKeyFailed
                  ? 'Your own key didn’t work either, so AI features are using built-in answers.'
                  : 'AI features are using built-in answers. You can add your own ARC key (or a free Gemini key as a backup) to keep them working.'}
              </p>
              <details className="mt-1 text-xs text-label-2">
                <summary className="cursor-pointer w-max">Why?</summary>
                <p className="mt-1 leading-relaxed">{aiStatus.message}</p>
                {aiStatus.detail && <p className="mt-1 text-label-3 break-words">The provider said: “{aiStatus.detail}”</p>}
                {ownKeyFailed && aiStatus.visitorKeyMessage && (
                  <p className="mt-1 leading-relaxed">Your key: {aiStatus.visitorKeyMessage}</p>
                )}
              </details>
            </div>
            <button
              type="button"
              onClick={() => setAiKeySheetOpen(true)}
              className="btn btn-sm btn-primary shrink-0"
            >
              {ownKeyFailed ? 'Check Your Key' : 'Use Your Own Key'}
            </button>
            <AiModelUpdate compact models={aiStatus.models} onUpdated={() => refreshAiStatus()} />
            <button
              type="button"
              onClick={recheckAi}
              disabled={aiChecking}
              className="btn btn-sm btn-secondary shrink-0"
            >
              {aiChecking ? <><Orb state="listening" label="Checking the AI" /> Checking…</> : 'Check Again'}
            </button>
            <button
              type="button"
              onClick={() => setAiNoticeDismissedFor(`${aiStatus.reason}:${ownKeyFailed}`)}
              className="shrink-0 -m-1 p-1 rounded-full text-label-2 hover:bg-fill"
              aria-label="Hide AI notice"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {businessProblem && !bannerDismissed && (
          <div className="mb-6 flex items-start gap-3 rounded-2xl bg-blue/10 px-4 py-3 text-sm">
            <Target className="w-[18px] h-[18px] text-blue shrink-0 mt-0.5" />
            <p className="flex-1 min-w-0 text-label">
              <span className="font-semibold">Your goal: </span>
              {businessProblem}
            </p>
            <button
              type="button"
              onClick={() => setBannerDismissed(true)}
              className="shrink-0 -m-1 p-1 rounded-full text-label-2 hover:bg-fill"
              aria-label="Hide goal"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {notebooksVisited.jupyter && <div hidden={notebook !== 'jupyter'} className={notebook === 'jupyter' ? 'stage-title-in' : undefined}><JupyterNotebookView dataset={activeDataset} active={notebook === 'jupyter'} /></div>}
        {notebooksVisited.sql && <div hidden={notebook !== 'sql'} className={notebook === 'sql' ? 'stage-title-in' : undefined}><NotebookView dataset={activeDataset} active={notebook === 'sql'} /></div>}

        <div hidden={!!notebook}>
        <AnimatePresence mode="wait">
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, x: stageDirection(activeTab) * 28, filter: 'blur(6px)' }}
            animate={{ opacity: 1, x: 0, filter: 'blur(0px)' }}
            exit={{ opacity: 0, x: stageDirection(activeTab) * -16, filter: 'blur(4px)', transition: { duration: 0.12 } }}
            transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
          >
            <StageHeader activeTab={activeTab} action={activeTab === 'ingest' && activeDataset && !notebook
              ? <RemoveDatasetButton filename={activeDataset.filename} onRemove={handleClearSavedWork} /> : undefined} />
          </motion.div>
        </AnimatePresence>

        {/* Each step stays mounted once opened (hidden while you're elsewhere), so its
            results are still there when you come back. A new dataset starts them afresh. */}
        <StageKeep tab="ingest" active={activeTab} visited={visitedTabs}>
          <DataUploader
            onDatasetLoaded={handleDatasetLoaded}
            currentDataset={activeDataset}
            onProceed={() => setActiveTab('clean')}
          />
        </StageKeep>
        <div key={datasetId ?? 'none'}>

            {activeDataset && (
            <StageKeep tab="clean" active={activeTab} visited={visitedTabs}>
              <DataCleaning
                dataset={activeDataset}
                onUpdateDataset={handleUpdateDataset}
                onResetOriginal={handleResetOriginal}
                datasetId={datasetId}
                activeVersionId={activeVersionId}
                onUndo={handleUndo}
                canUndo={!!activeParentId}
              />
            </StageKeep>
            )}

            {activeDataset && (
            <StageKeep tab="eda" active={activeTab} visited={visitedTabs}>
              <EDAReport
                dataset={activeDataset}
                aiAnalysis={aiAnalysis}
                loadingAI={loadingAI}
                onTriggerAI={triggerAIScan}
                onUseQueryResult={(ds, summary) => handleUpdateDataset(ds, undefined, summary)}
              />
            </StageKeep>
            )}

            {activeDataset && (
            <StageKeep tab="stats" active={activeTab} visited={visitedTabs}>
              <StatisticsStage dataset={activeDataset} />
            </StageKeep>
            )}

            {activeDataset && (
            <StageKeep tab="ml" active={activeTab} visited={visitedTabs}>
              <ModelStage
                dataset={activeDataset}
                onUseDataset={(ds, summary) => handleUpdateDataset(ds, undefined, summary)}
                train={
                  <div className="space-y-10">
                    <MLPipeline
                      dataset={activeDataset}
                      aiSuggestedTarget={aiAnalysis?.recommendedTarget}
                      aiSuggestedType={aiAnalysis?.modelType}
                      aiSuggestedFeatures={aiAnalysis?.suggestedFeatures}
                      onTriggerPrediction={triggerPrediction}
                      mlResult={mlResult}
                      loadingML={loadingML}
                    />
                    <div className="space-y-8">
                      <ExperimentsPanel
                        datasetId={datasetId}
                        activeVersionId={activeVersionId}
                        refreshKey={mlResult}
                        onRerun={p => { triggerPrediction(p.target, p.features, p.modelType, p.hyperparameters).catch(() => {}); }}
                        onOpenVersion={handleUseVersion}
                      />
                      <DeployPanel dataset={activeDataset} datasetId={datasetId} activeVersionId={activeVersionId} mlResult={mlResult} />
                    </div>
                  </div>
                }
              />
            </StageKeep>
            )}

            {activeTab === 'dashboard' && activeDataset && loadingML && (
              <div role="status" className="card mb-6 p-4 sm:p-4 flex items-center gap-4 animate-fade-in">
                <Orb state="solving" size={64} label="Training a model" />
                <div className="min-w-0">
                  <p className="card-title">Training a model…</p>
                  <p className="mt-0.5 text-sm text-label-2">
                    Model results on this dashboard will update as soon as training finishes.
                  </p>
                </div>
              </div>
            )}

            {activeDataset && (
            <StageKeep tab="dashboard" active={activeTab} visited={visitedTabs}>
              <StakeholderDashboard
                dataset={activeDataset}
                strategicSlicer={aiAnalysis?.strategicSlicer}
                mlResult={mlResult}
                aiAnalysis={aiAnalysis}
                datasetId={datasetId}
              />
            </StageKeep>
            )}

            {activeDataset && (
            <StageKeep tab="reports" active={activeTab} visited={visitedTabs}>
              <ReportsHub
                dataset={activeDataset}
                mlResult={mlResult}
                aiAnalysis={aiAnalysis}
                datasetId={datasetId}
                activeVersionId={activeVersionId}
              />
            </StageKeep>
            )}
        </div>

            <StageNavigation
              activeTab={activeTab}
              setActiveTab={setActiveTab}
              canContinue={!!activeDataset}
              stageComplete={stageComplete[activeTab]}
            />
        </div>
      </main>

      <footer className="border-t border-separator" hidden={showLanding}>
        <div className="mx-auto max-w-[1400px] px-4 sm:px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-label-3">
          <span className="font-brand text-label-2">Data Science Studio</span>
          <a
            href="https://www.linkedin.com/company/ai-datasciencestudio"
            target="_blank"
            rel="noopener noreferrer"
            aria-label="Data Science Studio on LinkedIn"
            className="text-blue hover:underline rounded"
          >
            <Linkedin className="w-4 h-4" aria-hidden="true" />
          </a>
        </div>
      </footer>

      {/* Assistive Touch Dynamic Gemini Co-pilot (Drag and move anywhere, controls all pipeline stages & data) */}
      {/* The agents at work on this page, and the user's way to take over. */}
      <AgentCursorLayer />
      {showLanding && <Landing onStart={closeLanding} session={sessionLoaded ? session : undefined} />}
      <SwarmTakeover status={swarm.run?.status ?? null} onPause={swarm.pause} onResume={swarm.resume} onCancel={swarm.cancel} />

      <AssistiveTouchBot
        swarm={swarm}
        onUndoAll={undoSwarmRun}
        onOpenDetails={() => setSwarmOpen(true)}
      />

      <AnimatePresence>
        {swarmOpen && (
          <SwarmPanel
            onClose={() => setSwarmOpen(false)}
            run={swarm.run}
            history={swarm.history}
            onApproveAndRun={swarm.approveAndRun}
            onApproveTask={swarm.approveTask}
            onPause={swarm.pause}
            onResume={swarm.resume}
            onCancel={swarm.cancel}
            onCancelTask={swarm.cancelTask}
            onDiscard={swarm.discard}
            onUndoAll={undoSwarmRun}
            approvalMode={swarm.approvalMode}
            onApprovalMode={swarm.setApprovalMode}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {historyOpen && (
          <HistorySheet
            onClose={() => setHistoryOpen(false)}
            datasetId={datasetId}
            activeVersionId={activeVersionId}
            onUseVersion={handleUseVersion}
            onClear={handleClearSavedWork}
            onExport={handleExportWorkspace}
            onImport={handleImportWorkspace}
            storageError={storageError}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {aiKeySheetOpen && (
          <AiKeySheet onClose={() => setAiKeySheetOpen(false)} onChanged={() => refreshAiStatus()} models={aiStatus?.models} />
        )}
      </AnimatePresence>

      {/* After the first sign-in: "A little about you" (date of birth for the age check, phone), once. */}
      <AnimatePresence>
        {aboutYou && session?.signedIn && (
          <AboutYouPanel profile={aboutYou} onDone={p => setAboutYou(p.ageConfirmed === false ? p : null)}
            onSignOut={() => { void fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' }).catch(() => null).then(() => fetchSession().then(setSession)); setAboutYou(null); }} />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {accountOpen && (
          <AccountSheet session={session} onClose={() => setAccountOpen(false)}
            onSignedOut={() => { setAccountOpen(false); void fetchSession().then(setSession); }}
            settings={{ theme, onToggleTheme: toggleTheme, expertMode, onExpertMode: setExpertMode, hasOwnKey,
              onOpenAiKeys: () => { setAccountOpen(false); setAiKeySheetOpen(true); } }} />
        )}
      </AnimatePresence>

      <UsageAlerts onOpenAccount={() => setAccountOpen(true)} />
      <NewVersionBanner />

      {signInProblem && (
        <div role="alert" className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 w-[calc(100%-32px)] sm:w-auto max-w-md rounded-2xl bg-raised shadow-xl px-4 py-3 text-sm text-label flex items-start gap-3">
          <span>{signInProblem}</span>
          <button type="button" className="btn btn-plain btn-sm" onClick={() => setSignInProblem(null)}>OK</button>
        </div>
      )}

      {/* About the creator — presented as a sheet. */}
      <AnimatePresence>
        {isAboutModalOpen && <AboutCreator onClose={() => setIsAboutModalOpen(false)} />}
      </AnimatePresence>
    </div>
    </StudioDataContext.Provider>
    </PinTargetContext.Provider>
    </WorkspaceContext.Provider>
  );
}
