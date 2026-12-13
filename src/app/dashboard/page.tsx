'use client';

import React, { useEffect, useState, useMemo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Send,
  Bell,
  Search,
  Sliders,
  LayoutDashboard,
  Layers,
  Briefcase,
  FileText,
  Clock,
  CheckCircle2,
  AlertTriangle,
  ChevronDown,
  Menu,
  X,
  Filter,
  DollarSign,
  MapPin,
  Building2,
  ExternalLink,
  ShieldCheck,
  Eye,
  Trash2,
  TrendingUp,
  User,
  LogOut,
  HelpCircle,
  Check,
  FileCheck,
  Target,
  RefreshCw,
  Info,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { apiFetch } from '@/lib/api-fetch';
import { sounds } from '@/utils/sound';
import type { JoinedJobMatch } from '@/lib/scout-agent';

interface ToastState {
  show: boolean;
  message: string;
  type: 'success' | 'info' | 'error';
}

interface TailoredModalState {
  open: boolean;
  job: JoinedJobMatch | null;
  versionId: string;
  pdfUrl: string;
  tailoredMarkdown: string;
  changeLog: Array<{ section: string; before: string; after: string; why: string }>;
  coverLetter: string;
  summary: string;
  atsScore?: number;
  atsBreakdown?: {
    keyword_coverage: number;
    skill_coverage: number;
    final_score: number;
  };
  submitting: boolean;
  submitted: boolean;
}

interface ViewJdModalState {
  open: boolean;
  job: JoinedJobMatch | null;
}

interface GapPlanModalState {
  open: boolean;
  job: JoinedJobMatch | null;
}

export default function DashboardPage() {
  const router = useRouter();

  // Navigation & UI Layout state
  const [activeTab, setActiveTab] = useState<'dashboard' | 'queue' | 'studio' | 'applications' | 'warroom' | 'settings'>('dashboard');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);

  // Core Data state
  const [loading, setLoading] = useState(true);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const [data, setData] = useState<{
    profile: any;
    preferences: any;
    screeningAnswers: any;
  } | null>(null);

  // Jobs state
  const [jobs, setJobs] = useState<JoinedJobMatch[]>([]);
  const [loadingJobs, setLoadingJobs] = useState(false);
  const [interviews, setInterviews] = useState<any[]>([]);
  const [isScanning, setIsScanning] = useState(false);
  const [isSyncingPool, setIsSyncingPool] = useState(false);
  const [isDeepScanning, setIsDeepScanning] = useState(false);
  const [deepScanQuery, setDeepScanQuery] = useState('');
  const [freshBoost, setFreshBoost] = useState(false);
  const [poolStats, setPoolStats] = useState<{ totalOpen: number | null; lastSync: string | null }>({ totalOpen: null, lastSync: null });
  const [applications, setApplications] = useState<any[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);
  const [scanStats, setScanStats] = useState<{
    found: number;
    matched: number;
    auto_eligible: number;
    duration_ms: number;
    source: string;
  } | null>(null);

  // Filters state
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedRole, setSelectedRole] = useState('all');
  const [remoteOnly, setRemoteOnly] = useState(false);
  const [minMatchScore, setMinMatchScore] = useState(60);

  // System Health & Market Stats State
  const [marketStats, setMarketStats] = useState<any>(null);
  const [systemHealth, setSystemHealth] = useState<any>(null);
  const [healthPopoverOpen, setHealthPopoverOpen] = useState(false);

  // Actions & feedback state
  const [toast, setToast] = useState<ToastState>({ show: false, message: '', type: 'info' });
  const [skippingJobId, setSkippingJobId] = useState<string | null>(null);
  const [tailoringJobId, setTailoringJobId] = useState<string | null>(null);
  const [tailoredModal, setTailoredModal] = useState<TailoredModalState>({
    open: false,
    job: null,
    versionId: '',
    pdfUrl: '',
    tailoredMarkdown: '',
    changeLog: [],
    coverLetter: '',
    summary: '',
    submitting: false,
    submitted: false,
  });
  const [viewJdModal, setViewJdModal] = useState<ViewJdModalState>({ open: false, job: null });
  const [gapPlanModal, setGapPlanModal] = useState<GapPlanModalState>({ open: false, job: null });

  // Initial Data Fetch
  useEffect(() => {
    async function initData() {
      setLoading(true);
      setFetchError(null);
      try {
        const res = await apiFetch('/api/profile');
        if (!res.ok) throw new Error('Could not load user profile');
        const json = await res.json();
        if (json.success) {
          setData(json);
        }
      } catch (err: any) {
        console.warn('Dashboard profile error:', err);
        setFetchError(err.message || 'Error connecting to profile');
      } finally {
        setLoading(false);
      }

      try {
        const healthRes = await apiFetch('/api/system/health');
        if (healthRes.ok) {
          const healthJson = await healthRes.json();
          setSystemHealth(healthJson);
          const poolCount = healthJson?.pool?.open_jobs ?? healthJson?.pool?.total_open;
          if (typeof poolCount === 'number') {
            setPoolStats((prev) => ({
              ...prev,
              totalOpen: poolCount,
              lastSync: healthJson?.last_ingestion?.started_at || prev.lastSync,
            }));
          }
        }
      } catch {
        // Ignore health fetch failure
      }

      try {
        const intRes = await apiFetch('/api/interviews');
        if (intRes.ok) {
          const intJson = await intRes.json();
          if (intJson.interviews && Array.isArray(intJson.interviews)) {
            setInterviews(intJson.interviews);
          }
        }
      } catch {
        // Ignore
      }

      try {
        const applicationsRes = await apiFetch('/api/applications');
        if (applicationsRes.ok) {
          const applicationsJson = await applicationsRes.json();
          if (Array.isArray(applicationsJson.applications)) setApplications(applicationsJson.applications);
        }
      } catch {
        // Application counts stay unavailable when the request fails.
      }

      try {
        const notificationsRes = await apiFetch('/api/notifications');
        if (notificationsRes.ok) {
          const notificationsJson = await notificationsRes.json();
          if (Array.isArray(notificationsJson.notifications)) setNotifications(notificationsJson.notifications);
        }
      } catch {
        // Keep the notification panel empty when activity is unavailable.
      }
    }
    initData();
    fetchJobList();
  }, []);

  // Fetch jobs; prioritizing recent postings changes only their order, never their match score.
  async function fetchJobList(prioritizeRecent = freshBoost) {
    setLoadingJobs(true);
    try {
      const res = await apiFetch(`/api/jobs?limit=40${prioritizeRecent ? '&fresh_boost=true' : ''}`);
      if (!res.ok) throw new Error('Failed to retrieve job queue');
      const json = await res.json();
      if (json.jobs) {
        setJobs(json.jobs);
      }
      if (json.market_stats !== undefined) {
        setMarketStats(json.market_stats);
      }
      if (typeof json.pool_open_count === 'number') {
        setPoolStats((prev) => ({ ...prev, totalOpen: json.pool_open_count }));
      }
    } catch (err: any) {
      console.error('Job fetch error:', err);
    } finally {
      setLoadingJobs(false);
    }
  }

  // Trigger Toast helper
  const showToast = (message: string, type: 'success' | 'info' | 'error' = 'success') => {
    setToast({ show: true, message, type });
    setTimeout(() => {
      setToast((prev) => ({ ...prev, show: false }));
    }, 4500);
  };

  
  // Sync now action calling GET /api/cron/ingest?dev=true
  const handleSyncPool = async () => {
    sounds.playClick();
    setIsSyncingPool(true);
    try {
      const res = await apiFetch('/api/cron/ingest?dev=true', {
        headers: { 'x-dev-sync': 'true' }
      });
      const result = await res.json();
      if (res.ok) {
        sounds.playSuccess();
        setPoolStats((prev) => ({
          ...prev,
          lastSync: new Date().toISOString(),
        }));
        showToast(`Pool refreshed! ${result.jobs_found || 0} jobs scanned, ${result.jobs_new || 0} new added.`, 'success');
        await fetchJobList();
      } else {
        showToast(result.error || 'Pool sync failed', 'error');
      }
    } catch {
      showToast('Pool sync could not connect', 'error');
    } finally {
      setIsSyncingPool(false);
    }
  };

  // Deep scan action calling POST /api/jobs/deep-scan
  const handleDeepScan = async () => {
    if (!deepScanQuery.trim()) return;
    sounds.playClick();
    setIsDeepScanning(true);
    try {
      const res = await apiFetch('/api/jobs/deep-scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: deepScanQuery.trim() }),
      });
      const result = await res.json();
      if (res.ok) {
        sounds.playSuccess();
        showToast('Deep-scan request queued for the next configured ingestion run.', 'success');
        setDeepScanQuery('');
      } else {
        showToast(result.error || 'Deep scan request failed', 'error');
      }
    } catch {
      showToast('Could not reach deep scan worker', 'error');
    } finally {
      setIsDeepScanning(false);
    }
  };

  // Run new scan calling POST /api/jobs/scan
  const handleRunScan = async () => {
    sounds.playClick();
    setIsScanning(true);
    try {
      const res = await apiFetch('/api/jobs/scan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const result = await res.json();
      if (res.ok) {
        setScanStats({
          found: result.found,
          matched: result.matched,
          auto_eligible: result.auto_eligible,
          duration_ms: result.duration_ms,
          source: result.scraped_live ? 'TinyFish result' : 'development fixtures',
        });
        sounds.playSuccess();
        const sourceLabel = result.scraped_live ? 'TinyFish results' : 'development fixtures';
        showToast(
          `Scan completed using ${sourceLabel}: ${result.found} listings found, ${result.matched} matched, ${result.auto_eligible} at or above the configured score threshold.`,
          'success'
        );
        await fetchJobList();
      } else {
        showToast(result.error || 'Scan failed to complete', 'error');
      }
    } catch (err: any) {
      console.error('Scan error:', err);
      showToast('Scan could not connect to market agents', 'error');
    } finally {
      setIsScanning(false);
    }
  };

  // Skip job action calling PATCH /api/jobs/:id
  const handleSkipJob = async (jobId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    sounds.playClick();
    setSkippingJobId(jobId);
    try {
      const res = await apiFetch(`/api/jobs/${jobId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'skipped' }),
      });
      if (res.ok) {
        // Remove locally from state immediately
        setJobs((prev) => prev.filter((j) => j.id !== jobId));
        showToast('Job opportunity dismissed from your board', 'info');
      }
    } catch (err) {
      console.error('Failed to skip job:', err);
    } finally {
      setSkippingJobId(null);
    }
  };

  // Tailor a resume and open a reviewable local application draft.
  const handleTailorAndDraft = async (job: JoinedJobMatch) => {
    sounds.playClick();
    setTailoringJobId(job.id);
    try {
      const res = await apiFetch(`/api/jobs/${job.id}/tailor`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
      });
      const result = await res.json();
      if (result.ok) {
        sounds.playSuccess();
        setTailoredModal({
          open: true,
          job,
          versionId: result.version_id || '',
          pdfUrl: result.pdf_url || '',
          tailoredMarkdown: result.tailored_markdown || '',
          changeLog: result.change_log || [],
          coverLetter: result.cover_letter || '',
          summary: typeof result.tailored_summary === 'string' ? result.tailored_summary : '',
          atsScore: result.ats_score,
          atsBreakdown: result.ats_breakdown,
          submitting: false,
          submitted: false,
        });
      } else {
        showToast(result.error || 'Failed to tailor application', 'error');
      }
    } catch (err: any) {
      console.error('Tailor error:', err);
      showToast('Error generating tailored pitch', 'error');
    } finally {
      setTailoringJobId(null);
    }
  };

  // Saves a reviewable application draft; it does not submit to an employer.
  const handleApproveAndDraft = async () => {
    if (!tailoredModal.job) return;
    sounds.playClick();
    setTailoredModal((prev) => ({ ...prev, submitting: true }));
    try {
      const res = await apiFetch('/api/applications/draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          job_id: tailoredModal.job.id,
          version_id: tailoredModal.versionId,
        }),
      });
      const result = await res.json();
      if (result.ok) {
        sounds.playSuccess();
        setTailoredModal((prev) => ({ ...prev, submitting: false, submitted: true, open: false }));
        const localWorkflowCompleted = result.application?.status === 'demo_completed' || result.status === 'demo_completed';
        showToast(
          localWorkflowCompleted
            ? 'Application preparation completed. No employer was contacted or application submitted.'
            : 'Application draft saved for review. Nothing was sent to an employer.',
          'success'
        );
        router.push(localWorkflowCompleted ? '/applications' : '/approvals');
      } else {
        showToast(result.error || 'Failed to draft application', 'error');
        setTailoredModal((prev) => ({ ...prev, submitting: false }));
      }
    } catch (err: any) {
      showToast(err.message || 'Draft error', 'error');
      setTailoredModal((prev) => ({ ...prev, submitting: false }));
    }
  };

  const handleRegenerateTailor = async () => {
    if (!tailoredModal.job) return;
    sounds.playClick();
    await handleTailorAndDraft(tailoredModal.job);
  };

  const handleSignOut = async () => {
    sounds.playClick();
    try {
      await supabase.auth.signOut();
    } catch {
      // Continue clearing the server-side workspace cookie even if Supabase signout fails.
    }
    try {
      await fetch('/api/auth/demo-login', { method: 'DELETE' });
    } catch {
      // Ignore network failures during signout.
    }
    router.push('/');
  };

  // Profile data shortcuts
  const profile = data?.profile || {};
  const preferences = data?.preferences || {};
  const firstName = profile.full_name ? profile.full_name.trim().split(' ')[0] : 'Candidate';
  const profileSkills = Array.isArray(profile.resume_skills)
    ? profile.resume_skills.filter((skill: unknown): skill is string => typeof skill === 'string' && skill.trim().length > 0)
    : [];
  const pendingApprovalApplications = applications.filter((application) => application.status === 'awaiting_approval');
  const matchThreshold = typeof preferences.auto_apply_threshold === 'number' && Number.isFinite(preferences.auto_apply_threshold)
    ? preferences.auto_apply_threshold
    : 80;
  const listingsAtThreshold = jobs.filter((job) => typeof job.score === 'number' && job.score >= matchThreshold).length;

  // Client-side filtering
  const filteredJobs = useMemo(() => {
    return (jobs || []).filter((job) => {
      // Min match score filter
      if ((job.score ?? 0) < minMatchScore) return false;

      // Remote only filter
      if (remoteOnly) {
        const loc = job.location || '';
        const title = job.title || '';
        const isRemote = loc.toLowerCase().includes('remote') || title.toLowerCase().includes('remote');
        if (!isRemote) return false;
      }

      // Role filter
      if (selectedRole !== 'all') {
        const titleMatch = (job.title || '').toLowerCase().includes(selectedRole.toLowerCase());
        if (!titleMatch) return false;
      }

      // Search Query filter
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesTitle = (job.title || '').toLowerCase().includes(q);
        const matchesCompany = (job.company || '').toLowerCase().includes(q);
        const matchesSkills = (job.matched_skills || []).some((s) => s.toLowerCase().includes(q));
        if (!matchesTitle && !matchesCompany && !matchesSkills) return false;
      }

      return true;
    });
  }, [jobs, minMatchScore, remoteOnly, selectedRole, searchQuery]);

  // Derived metrics use only current API data; missing values remain unavailable.
  const stats = useMemo(() => {
    const scoredJobs = (jobs || []).filter((job) => typeof job.score === 'number' && Number.isFinite(job.score));
    const avgScore = scoredJobs.length > 0
      ? Math.round(scoredJobs.reduce((acc, job) => acc + job.score, 0) / scoredJobs.length)
      : null;
    const interviewCount = (interviews || []).length;
    const firstInterview = (interviews || [])[0];
    const countdown = firstInterview?.countdown_chip || (interviewCount > 0 ? 'Date unavailable' : 'None upcoming');
    const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const workflowStatuses = new Set(['demo_running', 'demo_paused', 'demo_completed', 'demo_failed']);
    const workflowRunsThisWeek = applications.filter((application) => {
      const updatedAt = Date.parse(application.updated_at || application.created_at || '');
      return workflowStatuses.has(application.status) && Number.isFinite(updatedAt) && updatedAt >= weekAgo;
    }).length;

    return {
      matchesShown: (jobs || []).length,
      workflowRunsThisWeek,
      upcomingInterviews: interviewCount,
      countdownLabel: countdown,
      avgScore: avgScore === null ? '—' : `${avgScore}%`,
    };
  }, [jobs, interviews, applications]);

  // Helper for date formatting
  const getDaysAgo = (dateStr?: string | null) => {
    const timestamp = Date.parse(dateStr || '');
    if (!Number.isFinite(timestamp) || timestamp > Date.now()) return 'date unavailable';
    const days = Math.floor((Date.now() - timestamp) / 86400000);
    if (days === 0) return 'today';
    if (days === 1) return '1 day ago';
    return `${days} days ago`;
  };

  // Helper for salary formatting
  const formatSalary = (min?: number | null, max?: number | null) => {
    if (min == null && max == null) return 'Salary not provided';
    if (min != null && max != null) {
      if (max >= 100000) return `₹${(min / 100000).toFixed(0)}L - ₹${(max / 100000).toFixed(0)}L`;
      return `$${(min / 1000).toFixed(0)}k - $${(max / 1000).toFixed(0)}k`;
    }
    if (min != null) return `From ₹${(min / 100000).toFixed(0)}L`;
    if (max != null) return `Up to ₹${(max / 100000).toFixed(0)}L`;
    return 'Salary not provided';
  };

  const formatPercent = (value?: number) =>
    typeof value === 'number' && Number.isFinite(value) ? `${Math.round(value)}%` : 'Unavailable';

  // Helper for company monogram
  const getMonogram = (name: string) => {
    const cleaned = (name || '').trim().replace(/[^a-zA-Z0-9 ]/g, '');
    const parts = cleaned.split(' ').filter(Boolean);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return (cleaned.slice(0, 2) || 'CP').toUpperCase();
  };

  // Dynamic role options for select
  const roleOptions = useMemo(() => {
    const set = new Set<string>();
    if (profile?.target_roles && Array.isArray(profile.target_roles)) {
      profile.target_roles.forEach((r: string) => set.add(r));
    }
    (jobs || []).forEach((j) => {
      if (j.title) {
        const shortTitle = j.title.split('-')[0].trim();
        set.add(shortTitle);
      }
    });
    return Array.from(set).slice(0, 8);
  }, [profile?.target_roles, jobs]);

  // Crash-proof derivations before return
  const primaryRole = profile?.target_roles?.[0] || profile?.current_title ||
                      preferences?.target_roles?.[0] || "Your target role";
  const marketStatsSafe = marketStats ?? null;
  const medianSalary  = marketStatsSafe?.median_salary ?? null;
  const trendSeries   = Array.isArray(marketStatsSafe?.trend) ? marketStatsSafe.trend : [];
  const hotSkills     = Array.isArray(marketStatsSafe?.hot_skills)
                  ? marketStatsSafe.hot_skills.slice(0, 5) : [];

  return (
    <div className="min-h-screen bg-[#FCF8F6] text-[#6F5D59] flex flex-col font-sans">
      {/* Toast Notification */}
      {toast.show && (
        <div className="fixed bottom-6 right-6 z-50 bg-[#342725] text-white px-5 py-3.5 rounded-2xl shadow-xl flex items-center gap-3 animate-in fade-in slide-in-from-bottom-4 duration-300 border border-slate-700 max-w-md">
          <div className="w-2.5 h-2.5 rounded-full bg-cyan-400 animate-pulse" />
          <p className="text-xs font-medium leading-relaxed">{toast.message}</p>
          <button
            type="button"
            onClick={() => setToast((prev) => ({ ...prev, show: false }))}
            className="text-slate-400 hover:text-white ml-2 text-xs cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* TOP BAR */}
      <header className="sticky top-0 z-40 bg-white border-b border-[#EFDFDB] h-16 px-4 sm:px-6 flex items-center justify-between shadow-xs">
        {/* Left: Mobile hamburger & Logo */}
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="md:hidden p-2 rounded-xl text-[#6F5D59] hover:bg-slate-100 transition-colors"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>

          <Link href="/dashboard" className="flex items-center gap-2.5 group">
            <div className="w-9 h-9 rounded-xl bg-cyan-600 flex items-center justify-center text-white shadow-sm transition-transform group-hover:scale-105">
              <Briefcase className="w-5 h-5" strokeWidth={1.9} />
            </div>
            <span className="hidden sm:flex sm:flex-col sm:leading-tight">
              <span className="text-base font-bold tracking-tight text-[#342725] font-heading">CareerPilot</span>
              <span className="mt-0.5 text-[9px] font-semibold uppercase tracking-[0.16em] text-[#9B8782]">Career workspace</span>
            </span>
          </Link>
        </div>

        {/* Center: Global Search Input */}
        <div className="flex-1 max-w-md mx-4 hidden md:block">
          <div className="relative">
            <Search className="w-4 h-4 text-[#9B8782] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search roles, companies, or skills..."
              className="w-full h-10 pl-10 pr-4 text-xs bg-[#FBF8F7] border border-[#EFDFDB] rounded-xl text-[#342725] placeholder-[#9B8782] focus:bg-white focus:outline-none focus:ring-2 focus:ring-cyan-500/20 focus:border-cyan-600 transition-all"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-xs text-[#9B8782] hover:text-[#342725]"
              >
                ✕
              </button>
            )}
          </div>
        </div>

        {/* Right: Notifications & User Avatar */}
        <div className="flex items-center gap-3">
          {/* Notifications from the signed-in user's activity feed */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setNotificationsOpen(!notificationsOpen)}
              aria-label={`Notifications${notifications.filter((item) => !item.read).length ? `, ${notifications.filter((item) => !item.read).length} unread` : ''}`}
              className="relative p-2 rounded-xl text-[#6F5D59] hover:bg-slate-100 hover:text-[#342725] transition-colors cursor-pointer"
            >
              <Bell className="w-5 h-5" />
              {notifications.filter((item) => !item.read).length > 0 && (
                <span className="absolute top-1 right-1 min-w-4 h-4 px-1 rounded-full bg-cyan-600 text-white text-[10px] font-black flex items-center justify-center border-2 border-white">
                  {notifications.filter((item) => !item.read).length}
                </span>
              )}
            </button>

            {notificationsOpen && (
              <div className="absolute right-0 mt-2 w-80 bg-white border border-[#EFDFDB] rounded-2xl shadow-xl p-4 z-50 animate-in fade-in duration-200">
                <div className="flex items-center justify-between pb-2 border-b border-[#EFDFDB] mb-3">
                  <span className="text-xs font-bold text-[#342725] font-heading">Recent activity</span>
                  <span className="text-[10px] font-semibold text-[#6B5B57]">
                    {notifications.filter((item) => !item.read).length} unread
                  </span>
                </div>
                {notifications.length > 0 ? (
                  <div className="space-y-2.5 text-xs max-h-80 overflow-y-auto">
                    {notifications.slice(0, 6).map((notification) => (
                      <div key={notification.id} className="p-2.5 rounded-xl bg-[#FBF8F7] border border-[#EFDFDB]">
                        <div className="font-bold text-[#342725] text-[11px]">{notification.title || 'Activity update'}</div>
                        <p className="text-[11px] text-[#6F5D59] mt-0.5">{notification.message || 'No message details were provided.'}</p>
                        {notification.meta?.external_email_sent === false && (
                          <span className="text-[10px] font-semibold text-amber-700 mt-1 block">No external email sent</span>
                        )}
                        <span className="text-[10px] text-[#9B8782] mt-1 block">
                          {notification.created_at && Number.isFinite(Date.parse(notification.created_at))
                            ? new Date(notification.created_at).toLocaleString()
                            : 'Date unavailable'}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-[#6B5B57] py-3">No recorded notifications yet.</p>
                )}
              </div>
            )}
          </div>

          {/* User Avatar Menu */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setUserMenuOpen(!userMenuOpen)}
              className="flex items-center gap-2 p-1.5 rounded-xl hover:bg-slate-100 transition-colors cursor-pointer"
            >
              <div className="w-8 h-8 rounded-full bg-cyan-100 border border-cyan-300 text-cyan-800 flex items-center justify-center font-bold text-xs font-heading">
                {firstName.slice(0, 2).toUpperCase()}
              </div>
              <ChevronDown className="w-3.5 h-3.5 text-[#9B8782]" />
            </button>

            {userMenuOpen && (
              <div className="absolute right-0 mt-2 w-56 bg-white border border-[#EFDFDB] rounded-2xl shadow-xl p-2 z-50 animate-in fade-in duration-200">
                <div className="px-3 py-2 border-b border-[#EFDFDB] mb-1">
                  <p className="text-xs font-bold text-[#342725] truncate">{profile.full_name || 'Candidate'}</p>
                  <p className="text-[10px] text-[#9B8782] truncate">{profile.user_id || 'candidate@careerpilot.ai'}</p>
                </div>
                <Link
                  href="/onboarding"
                  onClick={() => setUserMenuOpen(false)}
                  className="flex items-center gap-2 px-3 py-2 text-xs text-[#6F5D59] hover:text-[#342725] hover:bg-slate-50 rounded-xl"
                >
                  <Sliders className="w-3.5 h-3.5 text-cyan-600" />
                  <span>Preferences & Setup</span>
                </Link>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="w-full flex items-center gap-2 px-3 py-2 text-xs text-rose-600 hover:bg-rose-50 rounded-xl cursor-pointer text-left"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>Sign Out</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* BODY WITH SIDEBAR + MAIN COLUMN + RIGHT RAIL */}
      <div className="flex-1 flex overflow-hidden">
        {/* LEFT SIDEBAR */}
        <aside
          className={`${
            sidebarCollapsed ? 'w-20' : 'w-64'
          } bg-white border-r border-[#EFDFDB] transition-all duration-300 hidden md:flex flex-col justify-between p-4 shrink-0`}
        >
          <div className="space-y-6">
            {/* Sidebar Collapse Toggle */}
            <div className="flex items-center justify-between pb-2 border-b border-[#EFDFDB]">
              <span
                className={`text-[10px] font-bold uppercase tracking-wider text-[#9B8782] ${
                  sidebarCollapsed ? 'hidden' : 'block'
                }`}
              >
                Platform Suite
              </span>
              <button
                type="button"
                onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
                className="p-1 rounded-lg text-[#9B8782] hover:text-[#342725] hover:bg-slate-100 transition-colors"
                title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              >
                <ChevronDown className={`w-4 h-4 transform ${sidebarCollapsed ? '-rotate-90' : 'rotate-90'}`} />
              </button>
            </div>

            {/* Navigation Items */}
            <nav className="space-y-1.5">
              {[
                { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
                { id: 'queue', label: 'Job Queue', icon: Layers, badge: jobs.length },
                { id: 'studio', label: 'Resume Studio', icon: FileText },
                { id: 'applications', label: 'Applications', icon: Send },
                { id: 'warroom', label: 'Interview prep', icon: FileText },
                { id: 'settings', label: 'Settings', icon: Sliders },
              ].map((item) => {
                const IconComponent = item.icon;
                const isActive = activeTab === item.id;

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      sounds.playClick();
                      if (item.id === 'warroom') {
                        router.push('/interviews');
                        return;
                      }
                      if (item.id === 'applications') {
                        router.push('/approvals');
                        return;
                      }
                      if (item.id === 'studio' || item.id === 'settings') {
                        router.push('/onboarding');
                        return;
                      }
                      setActiveTab(item.id as any);
                    }}
                    className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-xs transition-all cursor-pointer ${
                      isActive
                        ? 'bg-[#FDEDE9] text-cyan-900 font-bold border-l-4 border-cyan-600 shadow-xs'
                        : 'text-[#6F5D59] hover:bg-slate-50 hover:text-[#342725] font-medium'
                    }`}
                  >
                    <IconComponent className={`w-4 h-4 shrink-0 ${isActive ? 'text-cyan-600' : 'text-[#9B8782]'}`} />
                    {!sidebarCollapsed && <span className="flex-1 text-left">{item.label}</span>}
                    {!sidebarCollapsed && item.badge !== undefined && (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-white border border-[#D9C9C5] text-[#342725]">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Sidebar Footer Card */}
          {!sidebarCollapsed && (
            <div className="p-3.5 rounded-2xl bg-[#FBF8F7] border border-[#EFDFDB] space-y-2">
              <div className="flex items-center gap-2 text-xs font-bold text-[#342725]">
                <Briefcase className="w-4 h-4 text-cyan-600" />
                <span>CareerPilot workspace</span>
              </div>
              <p className="text-[11px] text-[#6F5D59] leading-snug">
                Listing sources and match details are shown where available. Sample listings are identified; employer submission and email are not enabled.
              </p>
            </div>
          )}
        </aside>

        {/* MOBILE SLIDE-OUT MENU */}
        {mobileMenuOpen && (
          <div className="fixed inset-0 z-50 bg-black/30 backdrop-blur-xs md:hidden flex">
            <div className="w-64 bg-white h-full p-4 flex flex-col justify-between shadow-2xl">
              <div className="space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-[#EFDFDB]">
                  <span className="font-black text-[#342725] font-heading">Navigation</span>
                  <button type="button" onClick={() => setMobileMenuOpen(false)} className="p-1 text-[#9B8782]">
                    <X className="w-5 h-5" />
                  </button>
                </div>
                <nav className="space-y-1">
                  {[
                    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
                    { id: 'queue', label: 'Job Queue', icon: Layers },
                    { id: 'studio', label: 'Resume Studio', icon: FileText },
                    { id: 'applications', label: 'Applications', icon: Send },
                    { id: 'warroom', label: 'Interview prep', icon: FileText },
                    { id: 'settings', label: 'Settings', icon: Sliders },
                  ].map((item) => {
                    const IconComp = item.icon;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          if (item.id === 'warroom') {
                            router.push('/interviews');
                            setMobileMenuOpen(false);
                            return;
                          }
                          if (item.id === 'applications') {
                            router.push('/approvals');
                            setMobileMenuOpen(false);
                            return;
                          }
                          if (item.id === 'studio' || item.id === 'settings') {
                            router.push('/onboarding');
                            setMobileMenuOpen(false);
                            return;
                          }
                          setActiveTab(item.id as any);
                          setMobileMenuOpen(false);
                        }}
                        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-bold ${
                          activeTab === item.id ? 'bg-[#FDEDE9] text-cyan-900 border-l-4 border-cyan-600' : 'text-[#6F5D59]'
                        }`}
                      >
                        <IconComp className="w-4 h-4 text-cyan-600" />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </nav>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl bg-rose-50 text-rose-700 text-xs font-bold border border-rose-200"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign Out</span>
              </button>
            </div>
          </div>
        )}

        {/* MAIN COLUMN */}
        <main className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-8 space-y-8">
          <div className="max-w-5xl mx-auto space-y-8">
            {/* POOL STATUS HERO CARD */}
            <div className="bg-white border border-[#EFDFDB] rounded-2xl p-5 sm:p-6 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div>
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-2">
                    <h1 className="text-xl sm:text-2xl font-black text-[#342725] font-heading tracking-tight">
                      Good morning, {firstName}
                    </h1>
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
                  </div>

                  {/* Recorded data provenance; a configured API key alone is not a live data claim. */}
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setHealthPopoverOpen(!healthPopoverOpen)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                        systemHealth?.mode === 'live'
                          ? 'bg-cyan-50 text-cyan-800 border border-cyan-300 hover:bg-cyan-100'
                          : systemHealth?.mode === 'fixtures'
                            ? 'bg-amber-50 text-amber-800 border border-amber-300 hover:bg-amber-100'
                            : 'bg-slate-100 text-slate-700 border border-slate-300 hover:bg-slate-200'
                      }`}
                      title="Click to view the last recorded job data source"
                    >
                      <span className="w-2 h-2 rounded-full bg-current" />
                      <span>{systemHealth?.mode === 'live'
                        ? 'TinyFish scan recorded'
                        : systemHealth?.mode === 'fixtures'
                          ? 'Development fixtures'
                          : 'Data source unknown'}</span>
                    </button>

                    {healthPopoverOpen && (
                      <div className="absolute left-0 mt-2 w-80 bg-white border border-[#EFDFDB] rounded-2xl shadow-xl p-4 z-50 text-left text-xs space-y-3">
                        <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                          <span className="font-bold text-[#342725]">Recorded Data Provenance</span>
                          <button
                            type="button"
                            onClick={() => setHealthPopoverOpen(false)}
                            className="text-slate-400 hover:text-slate-600 p-0.5 rounded cursor-pointer"
                            aria-label="Close data provenance"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        <div className="space-y-1.5">
                          <span className="text-[10px] font-bold uppercase text-[#9B8782] block">Last ingestion run</span>
                          {systemHealth?.last_ingestion ? (
                            <div className="text-[11px] text-[#342725]">
                              <span className="font-semibold">{systemHealth.last_ingestion.jobs_found} listings found</span>
                              <span className="text-slate-500"> via {systemHealth.last_ingestion.method === 'tinyfish_live'
                                ? 'recorded TinyFish request'
                                : systemHealth.last_ingestion.method === 'fixture'
                                  ? 'development fixture data'
                                  : systemHealth.last_ingestion.method || 'unknown source'}</span>
                              <div className="text-[10px] text-slate-500">
                                {systemHealth.last_ingestion.started_at && Number.isFinite(Date.parse(systemHealth.last_ingestion.started_at))
                                  ? new Date(systemHealth.last_ingestion.started_at).toLocaleString()
                                  : 'Run time unavailable'}
                                {' · '}{systemHealth.last_ingestion.status}
                              </div>
                            </div>
                          ) : (
                            <span className="text-slate-500">No ingestion run is recorded.</span>
                          )}
                        </div>

                        <div className="pt-2 border-t border-slate-100 space-y-1">
                          <span className="text-[10px] font-bold uppercase text-[#9B8782] block">Prep-room research</span>
                          <span className="text-[11px] text-[#6F5D59]">{systemHealth?.last_research_method === 'mock_fixture'
                            ? 'Illustrative templates; no live research call was made.'
                            : 'No verified research run is recorded.'}</span>
                        </div>

                        <div className="pt-2 border-t border-slate-100 flex items-center justify-between">
                          <span className="text-[#6F5D59]">Open listings in pool:</span>
                          <span className="font-black text-[#342725]">{systemHealth?.pool?.open_jobs ?? poolStats.totalOpen ?? 'Unavailable'}</span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
                <p className="text-xs sm:text-sm text-[#6F5D59] mt-0.5">
                  Job pool: <span className="font-bold text-[#342725]">{poolStats.totalOpen == null ? 'count unavailable' : `${poolStats.totalOpen.toLocaleString()} open jobs`}</span> &bull; Last recorded sync {poolStats.lastSync ? new Date(poolStats.lastSync).toLocaleString() : 'unavailable'}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {/* Deep scan input */}
                <div className="flex items-center gap-1.5 bg-[#FBF8F7] border border-[#EFDFDB] rounded-xl px-2.5 py-1.5 focus-within:ring-2 focus-within:ring-cyan-500/20 focus-within:border-cyan-600">
                  <Search className="w-3.5 h-3.5 text-slate-400" />
                  <input
                    type="text"
                    placeholder="Deep scan role/company..."
                    value={deepScanQuery}
                    onChange={(e) => setDeepScanQuery(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleDeepScan()}
                    className="text-xs bg-transparent border-none outline-none w-36 sm:w-44 text-[#342725] placeholder:text-slate-400 font-medium"
                  />
                  <button
                    type="button"
                    onClick={handleDeepScan}
                    disabled={isDeepScanning || !deepScanQuery.trim()}
                    className="px-2.5 py-1 rounded-lg bg-slate-200 hover:bg-slate-300 disabled:opacity-40 text-[11px] font-bold text-slate-700 transition cursor-pointer"
                  >
                    {isDeepScanning ? 'Queueing...' : 'Scan'}
                  </button>
                </div>

                {/* Sync Now button */}
                <button
                  type="button"
                  onClick={handleSyncPool}
                  disabled={isSyncingPool}
                  className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-bold transition-all shadow-sm flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isSyncingPool ? 'animate-spin' : ''}`} />
                  <span>{isSyncingPool ? 'Syncing...' : 'Sync now'}</span>
                </button>
              </div>
            </div>

            {/* MARKET INTELLIGENCE WIDGET */}
            {marketStatsSafe && (
              <div className="bg-white border border-[#EFDFDB] rounded-2xl p-4 sm:p-5 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <TrendingUp className="w-4 h-4 text-cyan-600" />
                    <span className="text-xs font-bold text-[#342725]">Market context</span>
                  </div>
                  <span className="text-[11px] font-medium text-[#9B8782]">Observed job-pool data</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/60">
                    <span className="text-[10px] font-bold uppercase text-[#9B8782] block">Median Salary in Pool</span>
                    <span className="text-sm font-black text-[#342725]">{medianSalary || 'Not available'}</span>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/60">
                    <span className="text-[10px] font-bold uppercase text-[#9B8782] block">8-Week Hiring Trend</span>
                    <div className="h-4 flex items-end gap-1 pt-0.5">
                      {trendSeries.some((value: number) => Number.isFinite(value) && value > 0)
                        ? trendSeries.map((h: number, i: number) => {
                            const maxH = Math.max(...trendSeries, 1);
                            return <div key={i} className="flex-1 bg-cyan-600 rounded-t-xs" style={{ height: `${(h / maxH) * 100}%` }} />;
                          })
                        : <span className="text-[10px] text-slate-500">No dated listings</span>}
                    </div>
                  </div>
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/60">
                    <span className="text-[10px] font-bold uppercase text-[#9B8782] block mb-1">Hot Skills</span>
                    <div className="flex flex-wrap gap-1">
                      {hotSkills.length > 0
                        ? hotSkills.map((sk: string) => (
                            <span key={sk} className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-cyan-50 text-cyan-800 border border-cyan-100">{sk}</span>
                          ))
                        : <span className="text-[10px] text-slate-500">No skill data</span>}
                    </div>
                  </div>
                </div>
                <p className="text-[10px] text-slate-500">
                  Based on {Number.isFinite(marketStatsSafe?.sample_size) ? marketStatsSafe.sample_size : 0} observed listings
                  {marketStatsSafe?.includes_fixtures ? ' (development fixtures included)' : ''}.
                </p>
              </div>
            )}

            {/* STATS STRIP */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              {/* Card 1: Current matches shown */}
              <div className="bg-white border border-[#EFDFDB] rounded-2xl p-5 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#6F5D59]">Matches shown</span>
                  <div className="w-9 h-9 rounded-xl bg-cyan-50 border border-cyan-100 text-cyan-600 flex items-center justify-center shadow-xs">
                    <Target className="w-4 h-4" />
                  </div>
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl sm:text-3xl font-black text-[#342725] font-heading">
                    {stats.matchesShown}
                  </span>
                </div>
              </div>

              {/* Card 2: Preparation runs this week */}
              <div className="bg-white border border-[#EFDFDB] rounded-2xl p-5 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#6F5D59]">Preparation runs this week</span>
                  <div className="w-9 h-9 rounded-xl bg-emerald-50 border border-emerald-100 text-emerald-600 flex items-center justify-center shadow-xs">
                    <Send className="w-4 h-4" />
                  </div>
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl sm:text-3xl font-black text-[#342725] font-heading">
                    {stats.workflowRunsThisWeek}
                  </span>
                  <span className="text-[11px] font-medium text-[#9B8782]">
                    daily cap: {preferences.daily_cap ?? 'not set'}
                  </span>
                </div>
              </div>

              {/* Card 3: Upcoming interviews */}
              <Link
                href="/interviews"
                className="bg-white border border-[#EFDFDB] rounded-2xl p-5 shadow-sm space-y-3 hover:border-purple-300 hover:shadow-md transition-all group block cursor-pointer"
              >
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#6F5D59] group-hover:text-purple-700 transition-colors">
                    Upcoming interviews
                  </span>
                  <div className="w-9 h-9 rounded-xl bg-purple-50 border border-purple-100 text-purple-600 flex items-center justify-center shadow-xs">
                    <Clock className="w-4 h-4" />
                  </div>
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl sm:text-3xl font-black text-[#342725] font-heading">
                    {stats.upcomingInterviews}
                  </span>
                  <span className="text-[11px] font-bold text-purple-700 bg-purple-50 px-2 py-0.5 rounded-full border border-purple-200">
                    {stats.countdownLabel} &rarr;
                  </span>
                </div>
              </Link>

              {/* Card 4: Avg match score */}
              <div className="bg-white border border-[#EFDFDB] rounded-2xl p-5 shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[#6F5D59]">Avg match score</span>
                  <div className="w-9 h-9 rounded-xl bg-amber-50 border border-amber-100 text-amber-600 flex items-center justify-center shadow-xs">
                    <Target className="w-4 h-4" />
                  </div>
                </div>
                <div className="flex items-baseline gap-2">
                  <span className="text-2xl sm:text-3xl font-black text-[#342725] font-heading">
                    {stats.avgScore}
                  </span>
                  <span className="text-[11px] font-medium text-cyan-800">
                    {jobs.some((job) => typeof job.score === 'number') ? 'Source-grounded' : 'No scores'}
                  </span>
                </div>
              </div>
            </div>

            {/* TODAY'S MATCHES SECTION */}
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-xl font-black text-[#342725] font-heading">Job Matches</h2>
                  <p className="text-xs text-[#6F5D59]">
                    Match scores use recognized skills from your parsed resume and saved target roles. Unavailable source fields are left blank.
                  </p>
                </div>
                <span className="text-xs font-bold text-cyan-800 bg-[#FDEDE9] px-3 py-1 rounded-full border border-cyan-200 shrink-0 self-start sm:self-auto">
                  Showing {filteredJobs.length} opportunities
                </span>
              </div>

              {/* FILTER ROW: Role select, Remote-only toggle, Min-match slider */}
              <div className="bg-white border border-[#EFDFDB] rounded-2xl p-4 sm:p-5 shadow-sm flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
                {/* 1. Role Select */}
                <div className="flex items-center gap-2 min-w-[200px]">
                  <Briefcase className="w-4 h-4 text-cyan-600 shrink-0" />
                  <select
                    value={selectedRole}
                    onChange={(e) => setSelectedRole(e.target.value)}
                    className="w-full text-xs font-bold text-[#342725] bg-[#FBF8F7] border border-[#EFDFDB] rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-cyan-500/20 focus:border-cyan-600 cursor-pointer"
                  >
                    <option value="all">All Target Roles</option>
                    {roleOptions.map((role) => (
                      <option key={role} value={role}>
                        {role}
                      </option>
                    ))}
                  </select>
                </div>

                {/* 2. Remote-only toggle */}
                <button
                  type="button"
                  onClick={() => {
                    sounds.playClick();
                    setRemoteOnly(!remoteOnly);
                  }}
                  className={`flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                    remoteOnly
                      ? 'bg-cyan-50 border-cyan-300 text-cyan-800 shadow-xs'
                      : 'bg-[#FBF8F7] border-[#EFDFDB] text-[#6F5D59] hover:bg-slate-100'
                  }`}
                >
                  <MapPin className="w-3.5 h-3.5 text-cyan-600" />
                  <span>Remote Only</span>
                  <span
                    className={`w-4 h-4 rounded-md flex items-center justify-center text-[10px] ${
                      remoteOnly ? 'bg-cyan-600 text-white' : 'bg-slate-200 text-transparent'
                    }`}
                  >
                    ✓
                  </span>
                </button>

                
                {/* 2b. Fresh Boost Toggle */}
                <button
                  type="button"
                  onClick={() => {
                    sounds.playClick();
                    const prioritizeRecent = !freshBoost;
                    setFreshBoost(prioritizeRecent);
                    void fetchJobList(prioritizeRecent);
                  }}
                  className={`flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                    freshBoost
                      ? 'bg-emerald-50 border-emerald-300 text-emerald-800 shadow-xs'
                      : 'bg-[#FBF8F7] border-[#EFDFDB] text-[#6F5D59] hover:bg-slate-100'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Prioritize recent postings</span>
                  <span
                    className={`w-4 h-4 rounded-md flex items-center justify-center text-[10px] ${
                      freshBoost ? 'bg-emerald-600 text-white' : 'bg-slate-200 text-transparent'
                    }`}
                  >
                    ✓
                  </span>
                </button>

                {/* 3. Min-match slider default 60 */}
                <div className="flex items-center gap-3 flex-1 max-w-xs">
                  <div className="flex flex-col w-full">
                    <div className="flex justify-between items-center text-[11px] font-bold text-[#342725] mb-1">
                      <span>Min Match</span>
                      <span className="text-cyan-800 bg-[#FDEDE9] px-2 py-0.5 rounded-md border border-cyan-200">
                        {minMatchScore}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min="40"
                      max="95"
                      step="5"
                      value={minMatchScore}
                      onChange={(e) => setMinMatchScore(parseInt(e.target.value, 10))}
                      className="w-full accent-cyan-600 cursor-pointer h-1.5 bg-slate-200 rounded-lg"
                    />
                  </div>
                </div>
              </div>

              {/* VERTICAL LIST OF JOB CARDS */}
              {loadingJobs ? (
                /* Skeleton Loaders */
                <div className="space-y-4">
                  {[1, 2, 3].map((n) => (
                    <div
                      key={n}
                      className="bg-white border border-[#EFDFDB] rounded-2xl p-6 shadow-sm space-y-4 animate-pulse"
                    >
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <div className="w-12 h-12 rounded-full bg-slate-200" />
                          <div className="space-y-2">
                            <div className="w-48 h-4 bg-slate-200 rounded-md" />
                            <div className="w-32 h-3 bg-slate-100 rounded-md" />
                          </div>
                        </div>
                        <div className="w-24 h-8 bg-slate-200 rounded-full" />
                      </div>
                      <div className="flex gap-2">
                        <div className="w-16 h-5 bg-slate-100 rounded-md" />
                        <div className="w-16 h-5 bg-slate-100 rounded-md" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : fetchError ? (
                /* Error State with Retry */
                <div className="bg-white border border-rose-200 rounded-2xl p-8 text-center space-y-4 shadow-sm">
                  <AlertTriangle className="w-10 h-10 text-rose-500 mx-auto" />
                  <h3 className="text-base font-bold text-[#342725] font-heading">
                    Unable to retrieve job opportunities
                  </h3>
                  <p className="text-xs text-[#6F5D59] max-w-md mx-auto">{fetchError}</p>
                  <button
                    type="button"
                    onClick={() => {
                      sounds.playClick();
                      fetchJobList();
                    }}
                    className="px-4 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-bold shadow-sm cursor-pointer"
                  >
                    Retry Connection
                  </button>
                </div>
              ) : filteredJobs.length === 0 ? (
                /* Empty State with Illustration & CTA */
                <div className="bg-white border border-dashed border-[#D9C9C5] rounded-2xl p-10 text-center space-y-4">
                  <div className="w-16 h-16 rounded-2xl bg-[#FDEDE9] border border-cyan-200 text-cyan-600 mx-auto flex items-center justify-center">
                    <Search className="w-8 h-8" />
                  </div>
                  <div>
                    <h3 className="text-lg font-black text-[#342725] font-heading">
                      No jobs matched your current criteria
                    </h3>
                    <p className="text-xs text-[#6F5D59] max-w-md mx-auto mt-1">
                      Try lowering your minimum match threshold or clearing role filters to see more opportunities.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleRunScan}
                    disabled={isScanning}
                    className="px-5 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-bold shadow-sm transition-all cursor-pointer"
                  >
                    Run your first scan
                  </button>
                </div>
              ) : (
                /* Job Cards List */
                <div className="space-y-4">
                  {(filteredJobs || []).map((job) => {
                    const hasScore = typeof job.score === 'number' && Number.isFinite(job.score);
                    const isAuto = hasScore && job.band === 'auto';
                    const isGap = hasScore && job.band === 'gap';
                    const isStretch = hasScore && job.band === 'stretch';
                    const isSkipping = skippingJobId === job.id;
                    const isTailoring = tailoringJobId === job.id;
                    const isCooldown = Boolean(
                      job.is_blocked || (job.reapply_after && new Date(job.reapply_after).getTime() > Date.now())
                    );

                    const matchedSkillsDisplay = (job.matched_skills || []).slice(0, 4);
                    const extraMatchedCount = Math.max(0, (job.matched_skills || []).length - 4);
                    const missingSkillsDisplay = (job.missing_skills || []).slice(0, 3);
                    const firstReason = job.reasons && job.reasons.length > 0 ? job.reasons[0] : null;

                    return (
                      <div
                        key={job.id}
                        className={`bg-white border rounded-2xl p-6 shadow-sm hover:border-cyan-300 hover:shadow-md transition-all space-y-4 ${
                          isSkipping ? 'opacity-40 pointer-events-none' : 'border-[#EFDFDB]'
                        }`}
                      >
                        {/* Header Row */}
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                          <div className="flex items-start gap-3.5">
                            {/* Company Monogram Circle */}
                            <div className="w-12 h-12 rounded-full bg-slate-100 border border-slate-200 text-[#342725] flex items-center justify-center font-black text-sm font-heading shrink-0 shadow-xs">
                              {getMonogram(job.company)}
                            </div>

                            <div className="space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <h3 className="text-base font-bold text-[#342725] font-heading leading-tight">
                                  {job.title}
                                </h3>

                                {/* Provenance Tag: src: tinyfish or src: fixture */}
                                <span
                                  className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                    job.ingestion_method === 'tinyfish'
                                      ? 'bg-slate-100 text-slate-700 border border-slate-200'
                                      : job.ingestion_method === 'fixture'
                                        ? 'bg-amber-50 text-amber-700 border border-amber-200'
                                        : 'bg-slate-50 text-slate-600 border border-slate-200'
                                  }`}
                                >
                                  {job.ingestion_method === 'tinyfish'
                                    ? 'Source: TinyFish observation'
                                    : job.ingestion_method === 'fixture'
                                      ? 'Sample listing'
                                      : 'Source unknown'}
                                </span>

                                {/* Small grey tag if ghost_flag */}
                                {job.ghost_flag && (
                                  <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-[#9B8782] text-[10px] font-semibold flex items-center gap-1">
                                    <Info className="w-3 h-3" />
                                    <span>possibly stale</span>
                                  </span>
                                )}

                                {/* Grey tag if reapply cooldown is active */}
                                {isCooldown && (
                                  <span className="px-2 py-0.5 rounded-md bg-slate-100 border border-slate-200 text-slate-600 text-[10px] font-semibold flex items-center gap-1">
                                    <Clock className="w-3 h-3 text-slate-400" />
                                    <span>
                                      re-apply opens{' '}
                                      {job.reapply_after
                                        ? new Date(job.reapply_after).toLocaleDateString()
                                        : 'in 90 days'}
                                    </span>
                                  </span>
                                )}
                              </div>

                              <p className="text-xs text-[#6F5D59] flex flex-wrap items-center gap-1.5">
                                <span className="font-semibold text-[#342725]">{job.company}</span>
                                <span className="text-[#D9C9C5]">•</span>
                                <span>{job.location}</span>
                                <span className="text-[#D9C9C5]">•</span>
                                <span className="text-[#9B8782]">posted {getDaysAgo(job.posted_at)}</span>
                              </p>
                            </div>
                          </div>

                          {/* Colored Match-Score Ring / Badge */}
                          <div className="flex items-center gap-3 shrink-0 self-start sm:self-auto">
                            <span className="text-xs font-bold text-cyan-800 bg-[#FDEDE9] px-2.5 py-1 rounded-lg border border-cyan-200">
                              {formatSalary(job.salary_min, job.salary_max)}
                            </span>

                            {isAuto && (
                              <div className="px-3 py-1 rounded-full bg-emerald-50 border border-emerald-300 text-emerald-800 text-xs font-black flex items-center gap-1.5 font-heading shadow-xs">
                                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                                <span>{job.score}% Strong fit</span>
                              </div>
                            )}

                            {isGap && (
                              <div className="px-3 py-1 rounded-full bg-amber-50 border border-amber-300 text-amber-800 text-xs font-bold flex items-center gap-1.5 font-heading shadow-xs">
                                <span className="w-2 h-2 rounded-full bg-amber-500" />
                                <span>{job.score}% Gap role</span>
                              </div>
                            )}

                            {isStretch && (
                              <div className="px-3 py-1 rounded-full bg-rose-50 border border-rose-300 text-rose-800 text-xs font-semibold flex items-center gap-1.5 font-heading shadow-xs">
                                <span className="w-2 h-2 rounded-full bg-rose-400" />
                                <span>{job.score}% Stretch</span>
                              </div>
                            )}
                            {!hasScore && (
                              <div className="px-3 py-1 rounded-full bg-slate-50 border border-slate-200 text-slate-700 text-xs font-semibold">
                                Match score unavailable
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Middle Skills Chips Row */}
                        <div className="space-y-2 pt-2 border-t border-slate-100">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {/* Matched skills chips (up to 4 green + n more) */}
                            {(matchedSkillsDisplay || []).map((skill) => (
                              <span
                                key={skill}
                                className="px-2.5 py-0.5 rounded-md bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] font-medium flex items-center gap-1"
                              >
                                <Check className="w-3 h-3 text-emerald-600" />
                                <span>{skill}</span>
                              </span>
                            ))}

                            {extraMatchedCount > 0 && (
                              <span className="px-2 py-0.5 rounded-md bg-slate-100 text-[#6F5D59] text-[10px] font-bold">
                                +{extraMatchedCount} more
                              </span>
                            )}

                            {/* Missing skills chips (up to 3 amber) */}
                            {(missingSkillsDisplay || []).map((skill) => (
                              <span
                                key={skill}
                                className="px-2.5 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800 text-[11px] font-medium"
                              >
                                + {skill}
                              </span>
                            ))}
                          </div>

                          {/* First reasons string in slate-500 one-liner */}
                          {firstReason && (
                            <p className="text-xs text-slate-500 line-clamp-1 italic pt-0.5">
                              &ldquo;{firstReason}&rdquo;
                            </p>
                          )}
                        </div>

                        {/* Footer Actions Row */}
                        <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-2">
                          <div className="flex items-center gap-2">
                            {/* [View JD] ghost button */}
                            <button
                              type="button"
                              onClick={() => setViewJdModal({ open: true, job })}
                              className="px-3.5 py-2 rounded-xl border border-[#D9C9C5] bg-white hover:bg-slate-50 text-[#6F5D59] text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5 text-cyan-600" />
                              <span>View JD</span>
                            </button>

                            {/* [Skip] icon button on all cards */}
                            <button
                              type="button"
                              onClick={(e) => handleSkipJob(job.id, e)}
                              disabled={isSkipping}
                              title="Skip and dismiss opportunity"
                              className="p-2 rounded-xl border border-transparent hover:border-slate-200 hover:bg-slate-100 text-[#9B8782] hover:text-rose-600 transition-colors cursor-pointer"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>

                          {/* Primary Decision Action */}
                          <div className="flex items-center gap-2">
                            {isCooldown ? (
                              <div className="px-4 py-2 rounded-xl bg-slate-100 border border-slate-200 text-slate-500 text-xs font-semibold flex items-center gap-1.5 shadow-xs">
                                <Clock className="w-3.5 h-3.5 text-slate-400" />
                                <span>Cooldown active</span>
                              </div>
                            ) : (
                              <>
                                {(isAuto || isGap) && (
                                  <button
                                    type="button"
                                    onClick={() => handleTailorAndDraft(job)}
                                    disabled={isTailoring}
                                    className={`px-4 py-2 rounded-xl text-xs font-bold transition-all shadow-sm flex items-center gap-1.5 cursor-pointer ${isGap ? 'bg-amber-50 hover:bg-amber-100 border border-amber-300 text-amber-900' : 'bg-cyan-600 hover:bg-cyan-700 text-white'}`}
                                  >
                                    {isGap ? <AlertTriangle className="w-3.5 h-3.5 text-amber-600" /> : <FileText className="w-3.5 h-3.5" />}
                                    <span>{isTailoring ? 'Preparing draft...' : isGap ? 'Tailor & Draft (review gap)' : 'Tailor & Draft'}</span>
                                  </button>
                                )}

                                {isStretch && (
                                  <div className="flex items-center gap-2">
                                    <button
                                      type="button"
                                      onClick={() => handleTailorAndDraft(job)}
                                      disabled={isTailoring}
                                      className="px-3.5 py-2 rounded-xl bg-slate-100 border border-slate-300 text-slate-700 text-xs font-bold cursor-pointer hover:bg-slate-200"
                                    >
                                      {isTailoring ? 'Preparing draft...' : 'Tailor & Draft'}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setGapPlanModal({ open: true, job })}
                                      className="text-xs font-bold text-cyan-700 hover:text-cyan-800 underline underline-offset-2 cursor-pointer"
                                    >
                                      Review skill gaps
                                    </button>
                                  </div>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </main>

        {/* RIGHT RAIL (hidden below 1024px) */}
        <aside className="w-80 border-l border-[#EFDFDB] bg-white p-6 hidden lg:flex flex-col gap-6 shrink-0 overflow-y-auto">
          <div className="bg-[#FBF8F7] border border-[#EFDFDB] rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between pb-2 border-b border-[#EFDFDB]">
              <span className="text-xs font-black text-[#342725] font-heading flex items-center gap-1.5">
                <RefreshCw className="w-3.5 h-3.5 text-cyan-600" />
                <span>Recorded scan activity</span>
              </span>
            </div>
            {scanStats ? (
              <div className="space-y-2 text-xs">
                <p className="font-semibold text-[#342725]">Latest scan: {scanStats.found} listings found, {scanStats.matched} matched to the saved profile.</p>
                <p className="text-[11px] text-[#6F5D59]">Source: {scanStats.source}. {scanStats.duration_ms} ms recorded.</p>
                <p className="text-[11px] text-[#6F5D59]">{scanStats.auto_eligible} results met the configured match threshold; this does not submit applications.</p>
              </div>
            ) : (
              <p className="text-[11px] text-[#6F5D59]">No scan has been run in this session. {jobs.length} listings are currently loaded from the job API.</p>
            )}
            <div className="pt-2 border-t border-slate-200 text-[11px] text-[#6F5D59]">
              {listingsAtThreshold} of {jobs.length} loaded listings meet the {matchThreshold}% match threshold.
            </div>
          </div>

          <div className="bg-white border border-[#EFDFDB] rounded-2xl p-5 space-y-4 shadow-xs">
            <div className="flex items-center justify-between pb-2 border-b border-[#EFDFDB]">
              <span className="text-xs font-black text-[#342725] font-heading flex items-center gap-1.5">
                <ShieldCheck className="w-3.5 h-3.5 text-cyan-600" />
                <span>Drafts awaiting review</span>
              </span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold text-cyan-800 bg-cyan-50 border border-cyan-200">
                {pendingApprovalApplications.length}
              </span>
            </div>

            {pendingApprovalApplications.length > 0 ? (
              <div className="space-y-3">
                {pendingApprovalApplications.slice(0, 4).map((application) => {
                  const formData = application.form_data_json || {};
                  const roleTitle = application.job?.title || formData.title || 'Role details unavailable';
                  const companyName = application.job?.company || formData.company || 'Company not provided';
                  return (
                    <div key={application.id} className="p-3 rounded-xl bg-[#FBF8F7] border border-[#EFDFDB] space-y-2">
                      <div>
                        <p className="text-xs font-bold text-[#342725]">{roleTitle}</p>
                        <p className="text-[11px] text-[#6F5D59]">{companyName}</p>
                      </div>
                      {typeof application.job?.score === 'number' && (
                        <span className="text-[10px] font-semibold text-slate-600">Profile match: {application.job.score}%</span>
                      )}
                      <p className="text-[10px] text-amber-800">Saved draft — not submitted to an employer.</p>
                      <button
                        type="button"
                        onClick={() => router.push('/approvals')}
                        className="w-full py-1.5 rounded-lg bg-cyan-50 hover:bg-cyan-100 text-cyan-900 border border-cyan-200 text-[11px] font-bold transition-all cursor-pointer"
                      >
                        Review draft
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <p className="text-[11px] text-[#6F5D59]">No drafts are currently waiting for review.</p>
            )}
          </div>

          <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-[11px] text-amber-950 leading-relaxed">
            Tailored files and application records are kept in your workspace. Employer portals and email are not contacted.
          </div>
        </aside>
      </div>

      {/* TAILORED DIFF MODAL */}
      {tailoredModal.open && tailoredModal.job && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white border border-[#EFDFDB] rounded-2xl max-w-4xl w-full p-6 sm:p-8 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto">
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-[#EFDFDB]">
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-cyan-600" />
                <div>
                  <h3 className="text-base font-black text-[#342725] font-heading">
                    Tailored Resume Diff • {tailoredModal.job.company}
                  </h3>
                  <p className="text-xs text-[#6F5D59]">
                    Review every change against your source resume. Saving may run local draft preparation when Automatic Preparation is enabled; no employer portal or email is contacted.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTailoredModal((prev) => ({ ...prev, open: false }))}
                className="text-[#9B8782] hover:text-[#342725]"
              >
                ✕
              </button>
            </div>

            {/* Side-by-Side Diff Comparison */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              {/* Left Column: Original Profile */}
              <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-center justify-between pb-1.5 border-b border-slate-200">
                  <span className="font-bold text-[#342725] text-xs">Original Profile Data</span>
                  <span className="text-[10px] text-[#9B8782]">Base Profile</span>
                </div>
                <div className="space-y-2 text-[11px] text-[#6F5D59]">
                  <p><strong className="text-[#342725]">Candidate:</strong> {profile.full_name || 'Name not provided'}</p>
                  <p><strong className="text-[#342725]">Current Title:</strong> {profile.current_title || 'Not provided'}</p>
                  <div>
                    <strong className="text-[#342725] block mb-1">Base Skills:</strong>
                    <div className="flex flex-wrap gap-1">
                      {profileSkills.length > 0
                        ? profileSkills.map((skill: string) => (
                            <span key={skill} className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[#342725] text-[10px]">
                              {skill}
                            </span>
                          ))
                        : <span className="text-[10px] text-slate-500">No parsed skills are available in this profile response.</span>}
                    </div>
                  </div>
                  <div>
                    <strong className="text-[#342725] block mb-1">Original Summary:</strong>
                    <p className="italic text-slate-500 bg-white p-2.5 rounded-lg border border-slate-200 leading-relaxed">
                      {typeof profile.summary === 'string' && profile.summary.trim() ? profile.summary : 'No saved summary is available in this profile response.'}
                    </p>
                  </div>
                </div>
              </div>

              {/* Right Column: Tailored Resume Markdown */}
              <div className="p-4 rounded-xl bg-[#FDEDE9]/40 border border-cyan-200 space-y-2">
                <div className="flex items-center justify-between pb-1.5 border-b border-cyan-200">
                  <span className="font-bold text-cyan-950 text-xs flex items-center gap-1.5">
                    <CheckCircle2 className="w-3.5 h-3.5 text-cyan-600" />
                    <span>Tailored Resume Draft — Review Before Use</span>
                  </span>
                  <span className="text-[10px] font-bold text-cyan-800 bg-white px-2 py-0.5 rounded-full border border-cyan-200">
                    ATS estimate: {formatPercent(tailoredModal.atsBreakdown?.final_score ?? tailoredModal.atsScore)}
                  </span>
                </div>
                <div className="space-y-2 text-[11px] text-[#6F5D59]">
                  <p><strong className="text-[#342725]">Target Role:</strong> {tailoredModal.job?.title}</p>
                  <p><strong className="text-[#342725]">Target Company:</strong> {tailoredModal.job?.company}</p>
                  <div>
                    <strong className="text-[#342725] block mb-1">ATS Matched Skills:</strong>
                    <div className="flex flex-wrap gap-1">
                      {(tailoredModal.job?.matched_skills || []).map((s) => (
                        <span key={s} className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-300 text-emerald-800 text-[10px] font-bold">
                          ✓ {s}
                        </span>
                      ))}
                    </div>
                  </div>
                  <div>
                    <strong className="text-[#342725] block mb-1">Tailored resume text:</strong>
                    <pre className="text-cyan-900 bg-white p-2.5 rounded-lg border border-cyan-200 leading-relaxed font-medium whitespace-pre-wrap max-h-56 overflow-y-auto">
                      {tailoredModal.tailoredMarkdown || 'Tailored resume text is unavailable; review the generated PDF before saving.'}
                    </pre>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs">
              <span className="font-bold text-slate-700 mr-1 text-[11px]">Calculated ATS estimate (not an employer score):</span>
              <span className="px-2.5 py-1 rounded-md bg-white border border-slate-200 text-slate-700 font-semibold text-[11px] shadow-2xs">
                Keyword coverage: {formatPercent(tailoredModal.atsBreakdown?.keyword_coverage)}
              </span>
              <span className="px-2.5 py-1 rounded-md bg-white border border-cyan-200 text-cyan-800 font-semibold text-[11px] shadow-2xs">
                Skill coverage: {formatPercent(tailoredModal.atsBreakdown?.skill_coverage)}
              </span>
              <span className="px-2.5 py-1 rounded-md bg-white border border-emerald-200 text-emerald-800 font-bold text-[11px] shadow-2xs">
                Final estimate: {formatPercent(tailoredModal.atsBreakdown?.final_score ?? tailoredModal.atsScore)}
              </span>
            </div>

            {/* Change Log with Cyan Highlights */}
            <div className="space-y-2">
              <span className="text-xs font-bold text-[#342725] block">
                TailorAgent Change Log ({tailoredModal.changeLog.length} sections modified)
              </span>
              <div className="space-y-2">
                {(tailoredModal.changeLog || []).map((log, i) => (
                  <div key={i} className="p-3 rounded-xl bg-[#FBF8F7] border border-[#EFDFDB] space-y-1.5 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-cyan-800 bg-[#FDEDE9] px-2 py-0.5 rounded-md border border-cyan-200 text-[10px]">
                        {log.section}
                      </span>
                      <span className="text-[10px] text-[#9B8782]">{log.why}</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] pt-1">
                      <div className="p-2 rounded bg-rose-50/60 border border-rose-200 text-rose-800 line-through">
                        {log.before}
                      </div>
                      <div className="p-2 rounded bg-cyan-50/80 border border-cyan-200 text-cyan-900 font-medium">
                        {log.after}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Cover Letter (~120 words) */}
            <div className="space-y-1 text-xs">
              <label className="font-bold text-[#342725] block">Cover Letter Draft</label>
              <pre className="p-3.5 rounded-xl bg-[#FBF8F7] border border-[#EFDFDB] text-[#6F5D59] font-sans whitespace-pre-wrap leading-relaxed text-[11px]">
                {tailoredModal.coverLetter}
              </pre>
            </div>

            {/* Action Buttons */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-3 border-t border-[#EFDFDB]">
              <div className="flex items-center gap-2">
                {tailoredModal.pdfUrl && (
                  <a
                    href={tailoredModal.pdfUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="px-3 py-2 rounded-xl border border-[#D9C9C5] bg-white hover:bg-slate-50 text-[#342725] text-xs font-bold flex items-center gap-1.5"
                  >
                    <FileText className="w-3.5 h-3.5 text-cyan-600" />
                    <span>Download 1-Page PDF</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={handleRegenerateTailor}
                  className="px-3.5 py-2 rounded-xl border border-[#D9C9C5] bg-white hover:bg-slate-50 text-[#6F5D59] text-xs font-bold cursor-pointer"
                >
                  Regenerate
                </button>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTailoredModal((prev) => ({ ...prev, open: false }))}
                  className="px-4 py-2 rounded-xl border border-[#D9C9C5] text-[#6F5D59] text-xs font-bold hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>

                <button
                  type="button"
                  onClick={handleApproveAndDraft}
                  disabled={tailoredModal.submitting}
                  className="px-5 py-2 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-bold shadow-sm transition-all cursor-pointer flex items-center gap-1.5 active:scale-95"
                >
                  <ShieldCheck className="w-4 h-4" />
                  <span>{tailoredModal.submitting
                    ? 'Saving Draft...'
                    : preferences.mode === 'autopilot' ? 'Save Draft & Prepare' : 'Save Application Draft'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* VIEW JD MODAL */}
      {viewJdModal.open && viewJdModal.job && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white border border-[#EFDFDB] rounded-2xl max-w-xl w-full p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-[#EFDFDB]">
              <div>
                <h3 className="text-base font-black text-[#342725] font-heading">
                  {viewJdModal.job.title}
                </h3>
                <p className="text-xs text-[#6F5D59]">{viewJdModal.job.company} • {viewJdModal.job.location}</p>
              </div>
              <button
                type="button"
                onClick={() => setViewJdModal({ open: false, job: null })}
                className="text-[#9B8782] hover:text-[#342725]"
              >
                ✕
              </button>
            </div>

            <div className="space-y-4 text-xs">
              <div>
                <h4 className="font-bold text-[#342725] mb-1">Resume-skill Match Breakdown</h4>
                <div className="flex items-center gap-2">
                  <span className="px-3 py-1 rounded-full bg-cyan-50 border border-cyan-200 text-cyan-800 font-bold">
                    Score: {typeof viewJdModal.job.score === 'number' ? `${viewJdModal.job.score}%` : 'not available'}
                  </span>
                  <span className="text-[#9B8782]">Portal: {viewJdModal.job.portal_type}</span>
                </div>
              </div>

              <div>
                <h4 className="font-bold text-[#342725] mb-1">Job Description & Requirements</h4>
                <div className="p-3.5 rounded-xl bg-[#FBF8F7] border border-[#EFDFDB] text-[#6F5D59] leading-relaxed text-xs max-h-56 overflow-y-auto whitespace-pre-wrap">
                  {viewJdModal.job.reasons.join('\n\n')}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between pt-3 border-t border-[#EFDFDB]">
              <span className="text-[11px] text-[#9B8782]">Posted: {new Date(viewJdModal.job.posted_at).toLocaleDateString()}</span>
              <button
                type="button"
                onClick={() => setViewJdModal({ open: false, job: null })}
                className="px-4 py-2 rounded-xl bg-cyan-600 text-white text-xs font-bold cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* GAP PLAN MODAL */}
      {gapPlanModal.open && gapPlanModal.job && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200">
          <div className="bg-white border border-[#EFDFDB] rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-[#EFDFDB]">
              <div className="flex items-center gap-2">
                <Target className="w-4 h-4 text-amber-600" />
                <h3 className="text-base font-black text-[#342725] font-heading">
                  Skill Gap Strategic Plan
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setGapPlanModal({ open: false, job: null })}
                className="text-[#9B8782] hover:text-[#342725]"
              >
                ✕
              </button>
            </div>

            <p className="text-xs text-[#6F5D59]">
              This role for <strong className="text-[#342725]">{gapPlanModal.job?.title || 'this role'}</strong> is currently a stretch role ({gapPlanModal.job?.score || 0}%). Here are recommended action steps:
            </p>

            <div className="space-y-2 text-xs">
              {(gapPlanModal.job?.missing_skills || []).map((skill, idx) => (
                <div key={skill} className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 flex items-center justify-between text-amber-900">
                  <span className="font-bold">{idx + 1}. Acquire {skill}</span>
                  <span className="text-[10px] bg-white px-2 py-0.5 rounded-md border border-amber-200 font-semibold">Priority High</span>
                </div>
              ))}
            </div>

            <div className="pt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setGapPlanModal({ open: false, job: null })}
                className="px-4 py-2 rounded-xl bg-cyan-600 text-white text-xs font-bold cursor-pointer"
              >
                Acknowledge Plan
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
