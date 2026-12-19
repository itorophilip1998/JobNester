"use client";
import { apiFetch, connectIntegration } from "../api-client";
import { MasterCvStudio } from "../features/cv/MasterCvStudio";
import { DiscoverJobs } from "../features/jobs/DiscoverJobs";
import { MatchingSkills } from "./MatchingSkills";
import {
  useAppAuth,
  LoginControl,
  LogoutControl,
  AccountControl,
} from "../auth-provider";
import React, { useState, useEffect, useCallback } from "react";
import {
  Compass,
  BriefcaseBusiness,
  Mail,
  Users,
  Globe,
  Settings,
  Search,
  Bell,
  ArrowUpRight,
  ArrowRight,
  ChevronDown,
  ChevronRight,
  Plus,
  Bookmark,
  MapPin,
  Clock,
  Check,
  CheckCheck,
  X,
  ExternalLink,
  SlidersHorizontal,
  Sparkles,
  Wand2,
  ScanLine,
  RefreshCw,
  Download,
  Trash2,
  Menu,
  Sun,
  Monitor,
  Link2,
  ShieldCheck,
  TriangleAlert,
  CheckCircle2,
  LogOut,
  Eye,
  Send,
  Copy,
  Upload,
  Activity,
  Code2,
  Layers,
  Cloud,
  BrainCircuit,
  Command,
  ChevronLeft,
  PanelTop,
  CalendarDays,
  MoreHorizontal,
  Building2,
  type LucideIcon,
} from "lucide-react";
import {
  type AppState,
  type Job,
  type Application,
  type Resume,
  type Profile,
  type Portfolio,
  type CareerMode,
  type WorkplaceType,
  AI_PROVIDERS,
  DISCOVER_TITLE_PRESETS,
  modelsForProvider,
  defaultModelForProvider,
  isAiProvider,
  type AiProvider,
  emptyState,
  canConfirmProfile,
  matchAll,
  scoreAtsFit,
  composeResume,
  applyTransition,
  stages,
  canonicalUrl,
} from "@jobnester/core";
import { demoState } from "../demo";
import { demoAction } from "./demoActions";
import {
  ApplicationForm,
  ApplicationsPanel,
} from "../features/applications/ApplicationsPanel";
import { ResumeStudio } from "../features/resumes/ResumeStudio";
import {
  handoffApplyToExtension,
  isJobNesterExtensionInstalled,
  type ApplyHandoff,
} from "../extension-detect";
const API = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "";
const DEMO = !API;
const storageKey = "jobnester-demo-v1";
const pageRoutes: Record<string, string> = {
  "Discover Jobs": "/jobs",
  Applications: "/applications",
  "Resume Studio": "/studio",
  Settings: "/settings",
  Portfolio: "/portfolio/edit",
};
const navItems: [string, LucideIcon][] = [
  ["Discover Jobs", Compass],
  ["Resume Studio", Wand2],
  ["Portfolio", Globe],
  ["Inbox", Mail],
  ["Applications", BriefcaseBusiness],
  ["Settings", Settings],
];
const initials = (name: string) =>
  name
    .split(" ")
    .map((n) => n[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
const ago = (date: string) => {
  const h = Math.max(
    0,
    Math.floor((Date.now() - new Date(date).getTime()) / 3600000),
  );
  return h < 1
    ? "Just now"
    : h < 24
      ? `${h}h ago`
      : `${Math.floor(h / 24)}d ago`;
};
function Button({
  children,
  onClick,
  secondary = false,
  small = false,
  disabled = false,
  type = "button",
}: {
  children: React.ReactNode;
  onClick?: () => void;
  secondary?: boolean;
  small?: boolean;
  disabled?: boolean;
  type?: "button" | "submit";
}) {
  return (
    <button
      type={type}
      className={`btn ${secondary ? "secondary" : ""} ${small ? "small" : ""}`}
      onClick={onClick}
      disabled={disabled}
    >
      {children}
    </button>
  );
}
function Badge({
  children,
  tone = "neutral",
}: {
  children: React.ReactNode;
  tone?: string;
}) {
  return <span className={`badge ${tone}`}>{children}</span>;
}
function Empty({
  icon: Icon = Compass,
  title,
  description,
  action,
}: {
  icon?: LucideIcon;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <Icon size={27} />
      </div>
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
    </div>
  );
}
function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: React.ReactNode;
  hint?: string;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  );
}
function Modal({
  title,
  description,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  description?: string;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", handler);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", handler);
      document.body.style.overflow = previous;
    };
  }, [onClose]);
  const ref = React.useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prior = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    return () => prior?.focus();
  }, []);
  return (
    <div className="modal-scrim" onClick={onClose}>
      <div
        ref={ref}
        tabIndex={-1}
        className={`modal ${wide ? "wide" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          if (e.key === "Tab") {
            const els = ref.current?.querySelectorAll<HTMLElement>(
              "button,input,textarea,select,a[href]",
            );
            if (!els?.length) return;
            const first = els[0],
              last = els[els.length - 1];
            if (e.shiftKey && document.activeElement === first) {
              e.preventDefault();
              last.focus();
            } else if (!e.shiftKey && document.activeElement === last) {
              e.preventDefault();
              first.focus();
            }
          }
        }}
      >
        <div className="modal-head">
          <div>
            <h2>{title}</h2>
            {description && <p>{description}</p>}
          </div>
          <button
            aria-label="Close dialog"
            className="icon-btn"
            onClick={onClose}
          >
            <X size={20} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
export default function Workspace({
  initialPage = "Discover Jobs",
}: {
  initialPage?: string;
}) {
  const auth = useAppAuth();
  const [s, setS] = useState<AppState>(emptyState());
  const stateRef = React.useRef(s);
  stateRef.current = s;
  const [loaded, setLoaded] = useState(false);
  const [authenticated, setAuthenticated] = useState(DEMO);
  const authenticatedRef = React.useRef(authenticated);
  authenticatedRef.current = authenticated;
  /** Distinguishes true sign-in from session/API recovery so login glitches never dump users on the marketing gate. */
  const [authGate, setAuthGate] = useState<
    "ok" | "need-sign-in" | "session" | "offline"
  >(DEMO ? "ok" : "offline");
  const [loadError, setLoadError] = useState("");
  const [page, setPage] = useState(initialPage);
  const [mode, setMode] = useState("fullstack");
  const [query, setQuery] = useState("");
  const [mobile, setMobile] = useState(false);
  const [toast, setToast] = useState("");
  const [busy, setBusy] = useState(false);
  const [modal, setModal] = useState<string | null>(null);
  const [selected, setSelected] = useState<Job | null>(null);
  const [selectedResume, setSelectedResume] = useState<Resume | null>(null);
  const selectedStudioDraftId = selected
    ? s.applications.find((application) => application.jobId === selected.id)?.studioDraftId ||
      s.studioDrafts.find((draft) => draft.jobId === selected.id)?.id
    : undefined;
  const [selectedRecruiter, setSelectedRecruiter] = useState<
    AppState["recruiters"][number] | null
  >(null);
  const [selectedJobs, setSelectedJobs] = useState<string[]>([]);
  const [filter, setFilter] = useState("Unapplied");
  const [eligibility, setEligibility] = useState("All eligibility");
  const [minScore, setMinScore] = useState(50);
  const [remoteOnly, setRemoteOnly] = useState(true);
  const [company, setCompany] = useState("");
  const [salaryMin, setSalaryMin] = useState(0);
  const [employment, setEmployment] = useState("All types");
  const [showFilters, setShowFilters] = useState(false);
  const notify = useCallback((text: string) => {
    setToast(text);
  }, []);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(""), 6000);
    return () => clearTimeout(t);
  }, [toast]);
  const load = useCallback(async () => {
    if (DEMO) {
      try {
        const saved = localStorage.getItem(storageKey);
        const next = saved ? JSON.parse(saved) : demoState();
        next.resumeLibrary = next.resumeLibrary || [];
        next.studioDrafts = next.studioDrafts || [];
        next.aiConfigured =
          localStorage.getItem("jobnester-demo-ai-configured") === "1";
        setS(next);
      } catch {
        const next = demoState();
        next.resumeLibrary = next.resumeLibrary || [];
        next.studioDrafts = next.studioDrafts || [];
        next.aiConfigured =
          localStorage.getItem("jobnester-demo-ai-configured") === "1";
        setS(next);
      }
      setAuthGate("ok");
      setLoadError("");
      setLoaded(true);
      return;
    }
    if (!auth.ready) return;
    if (!auth.signedIn) {
      setAuthenticated(false);
      setAuthGate("need-sign-in");
      setLoadError("");
      setLoaded(true);
      return;
    }
    try {
      const r = await apiFetch(`${API}/api/state`, { credentials: "include" });
      if (r.status === 401) {
        setAuthenticated(false);
        setAuthGate("session");
        setLoadError(
          "Your session could not be verified with the API. Sign in again, or retry in a moment.",
        );
        setLoaded(true);
        return;
      }
      if (!r.ok)
        throw Error(
          "Could not load your workspace. Check that the API and database are running.",
        );
      setS(await r.json());
      setAuthenticated(true);
      setAuthGate("ok");
      setLoadError("");
    } catch (e) {
      const message =
        (e as Error).message || "Workspace temporarily unavailable.";
      setLoadError(message);
      if (authenticatedRef.current) {
        // Soft-fail: keep the workspace mounted; toast and retry in background.
        notify(message);
      } else {
        setAuthenticated(false);
        setAuthGate("offline");
      }
    } finally {
      setLoaded(true);
    }
  }, [notify, auth.ready, auth.signedIn]);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    if (DEMO || !loaded || authGate === "need-sign-in") return;
    if (authGate === "ok" && !loadError) return;
    const t = setTimeout(
      () => {
        void load();
      },
      authGate === "session" ? 8000 : 4000,
    );
    return () => clearTimeout(t);
  }, [authGate, loadError, loaded, load]);
  useEffect(() => {
    if (DEMO || !loaded || authGate !== "need-sign-in") return;
    const next = encodeURIComponent(
      `${window.location.pathname}${window.location.search}`,
    );
    window.location.replace(`/sign-in?redirect_url=${next}`);
  }, [authGate, loaded]);
  useEffect(() => {
    if (DEMO && loaded) {
      try {
        localStorage.setItem(storageKey, JSON.stringify(s));
      } catch {
        notify(
          "Browser storage is full or unavailable. Your changes may not persist.",
        );
      }
    }
  }, [s, loaded]);
  useEffect(() => {
    if (DEMO || !authenticated) return;
    const t = setInterval(() => {
      load();
    }, 15000);
    return () => clearInterval(t);
  }, [authenticated, load]);
  useEffect(() => {
    if (DEMO || !authenticated) return;
    function onMarked(event: MessageEvent) {
      const data = event.data;
      if (
        !data ||
        data.source !== "jobnester-extension" ||
        data.type !== "APPLICATION_MARKED_APPLIED"
      )
        return;
      void load();
    }
    function onVisible() {
      if (document.visibilityState === "visible") void load();
    }
    window.addEventListener("message", onMarked);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("message", onMarked);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [authenticated, load]);
  async function act(
    action: string,
    data: any = {},
    success?: string,
  ): Promise<any> {
    setBusy(true);
    try {
      if (DEMO) {
        if (action === "studio.draft.open") {
          const state = stateRef.current;
          const draft = state.studioDrafts.find((entry) => entry.id === data.draftId);
          if (!draft) throw Error("Resume draft not found.");
          return {
            draft,
            versions: draft.jobId ? state.studioDrafts
              .filter((entry) => entry.jobId === draft.jobId)
              .map(({ id, createdAt }) => ({ id, createdAt })) : [],
            atsFit: scoreAtsFit(draft.plainText, draft.jdText, draft.boldTerms),
          };
        }
        if (action === "studio.batch.status") return { batch: stateRef.current.studioBatch || null };
        if (action === "autoApply.buildQueue") {
          const state = stateRef.current;
          const applyMode = state.settings.autoApplyMode || "off";
          if (applyMode === "off") {
            return {
              ok: false,
              error: "Turn on AI apply in Settings first.",
              queue: [],
            };
          }
          const modeId = data.modeId || state.modes[0]?.id || "fullstack";
          const minScore = state.settings.autoApplyMinScore ?? 70;
          const todayKey = new Date().toISOString().slice(0, 10);
          const used =
            state.settings.autoApplyCountDate === todayKey
              ? state.settings.autoApplyCountToday || 0
              : 0;
          const cap = Math.min(
            10,
            Math.max(
              1,
              state.settings.autoApplyDailyCap || state.settings.dailyTarget || 10,
            ),
          );
          const remaining = Math.max(0, cap - used);
          type QueueRow = {
            url: string;
            draftId: string;
            jobId: string;
            title: string;
            company: string;
            score: number;
          };
          const ranked: QueueRow[] = [];
          for (const app of state.applications) {
            if (app.stage !== "Saved" || !app.studioDraftId || app.appliedAt)
              continue;
            const job = state.jobs.find((j) => j.id === app.jobId);
            if (!job) continue;
            const m = job.matches?.[modeId];
            const score = m?.cvFit?.score ?? m?.score ?? 0;
            if (score < minScore) continue;
            ranked.push({
              url: job.url,
              draftId: app.studioDraftId,
              jobId: job.id,
              title: job.title,
              company: job.company,
              score,
            });
          }
          ranked.sort((a, b) => b.score - a.score);
          const queue = ranked
            .slice(0, Math.min(remaining, data.limit || cap))
            .map(({ score: _s, ...item }) => item);
          return { ok: true, mode: applyMode, queue, used, cap, minScore };
        }
        const next = demoAction(stateRef.current, action, data);
        stateRef.current = next;
        localStorage.setItem(storageKey, JSON.stringify(next));
        setS(next);
        if (success) notify(success);
        if (action === "studio.batch.start" || action === "studio.batch.retry")
          return { batch: next.studioBatch };
        if (action === "discovery.crawl") {
          const { rankDiscoverJobs } = await import("@jobnester/core");
          const applied = new Set(
            next.applications.filter((a) => a.appliedAt).map((a) => a.jobId),
          );
          const sourceIds = Array.isArray(data.sourceIds)
            ? (data.sourceIds as string[])
            : null;
          if (sourceIds && !sourceIds.length)
            throw Error("Select at least one employer source before searching.");
          const selectedSources = sourceIds
            ? next.sources.filter((source) => sourceIds.includes(source.id))
            : next.sources.filter((source) => source.enabled);
          if (sourceIds && !selectedSources.length)
            throw Error("None of the selected sources were found. Refresh and try again.");
          const selectedCompanies = new Set(
            selectedSources.map((source) => source.company.toLowerCase()),
          );
          const selectedBoards = new Set(
            selectedSources.map(
              (source) => `${source.provider}:${source.board}`.toLowerCase(),
            ),
          );
          const pool =
            sourceIds && selectedSources.length
              ? next.jobs.filter((job) => {
                  const boardKey = `${job.source}:${job.sourceId}`.toLowerCase();
                  return (
                    selectedCompanies.has(job.company.toLowerCase()) ||
                    selectedBoards.has(boardKey) ||
                    selectedSources.some(
                      (source) =>
                        source.board.toLowerCase() ===
                        String(job.sourceId || "").toLowerCase(),
                    )
                  );
                })
              : next.jobs;
          const ranked = rankDiscoverJobs(pool.length ? pool : next.jobs, {
            modeId: data.modeId || next.modes[0]?.id || "fullstack",
            workplace: data.workplace || "remote",
            title: data.title || "Fullstack Engineer",
            postedWithin: data.postedWithin || "any",
            appliedJobIds: applied,
            limit: 20,
          }).filter((job) => !applied.has(job.id));
          const sourceStats = selectedSources.map((source) => {
            const fetched = (pool.length ? pool : next.jobs).filter((job) => {
              const boardKey = `${job.source}:${job.sourceId}`.toLowerCase();
              return (
                source.company.toLowerCase() === job.company.toLowerCase() ||
                boardKey === `${source.provider}:${source.board}`.toLowerCase()
              );
            }).length;
            return {
              id: source.id,
              company: source.company,
              provider: source.provider,
              fetched,
              total: fetched,
            };
          });
          return {
            ok: true,
            title: data.title || "Fullstack Engineer",
            workplace: data.workplace || "remote",
            crawled: pool.length || next.jobs.length,
            cleaned: ranked.length,
            siteTotal: pool.length || next.jobs.length,
            skippedApplied: applied.size,
            sourceStats,
            jobs: ranked.map((j) => ({
              ...j,
              crawlKey: `${j.source}:${j.sourceId}`,
              alreadySaved: next.applications.some((a) => a.jobId === j.id),
              studioDraftId: next.studioDrafts.find((draft) => draft.jobId === j.id)?.id,
            })),
            sourceErrors: [],
          };
        }
        if (action === "discovery.keep") {
          // demoAction already applied state mutations via discovery.keep handler
          return { ok: true, savedIds: (data.jobs || []).map(() => crypto.randomUUID()), skipped: [] };
        }
        if (action === "discovery.search") {
          return {
            ok: true,
            pending: true,
            taskId: "demo-scan",
            title: data.title || "Fullstack Engineer",
            workplace: data.workplace || "remote",
            postedWithin: data.postedWithin || "7d",
            jobIds: [],
          };
        }
        if (action === "discovery.rank") {
          const { rankDiscoverJobs } = await import("@jobnester/core");
          const applied = new Set(
            next.applications.filter((a) => a.appliedAt).map((a) => a.jobId),
          );
          const ranked = rankDiscoverJobs(next.jobs, {
            modeId: data.modeId || next.modes[0]?.id || "fullstack",
            workplace: data.workplace || "remote",
            title: data.title || "Fullstack Engineer",
            postedWithin: data.postedWithin || "7d",
            appliedJobIds: applied,
            limit: 10,
          });
          return {
            ok: true,
            jobIds: ranked.map((j) => j.id),
            postedWithin: data.postedWithin || "7d",
          };
        }
        if (action === "resumeLibrary.create")
          return { ok: true, item: (next as any).__lastLibraryItem };
        if (action === "studio.jd.scrape")
          return { ok: true, ...(next as any).__lastScrape };
        if (action === "studio.enrich")
          return {
            ok: true,
            draft: (next as any).__lastStudioDraft,
            atsFit: (next as any).__lastStudioAtsFit,
          };
        if (action === "studio.publish")
          return { ok: true, draft: (next as any).__lastStudioDraft };
        if (action === "studio.updateDraft")
          return {
            ok: true,
            draft: (next as any).__lastStudioDraft,
            atsFit: (next as any).__lastStudioAtsFit,
          };
        if (action === "studio.editChat")
          return {
            ok: true,
            draft: (next as any).__lastStudioDraft,
            reply: (next as any).__lastStudioEditReply,
            atsFit: (next as any).__lastStudioAtsFit,
          };
        if (action === "source.suggest")
          return {
            ok: true,
            ...((next as any).__lastSourceSuggest || { added: [], count: 0 }),
          };
        if (action === "source.resolve")
          return {
            ok: true,
            ...((next as any).__lastSourceResolve || {
              sources: [],
              note: "",
              method: "error",
            }),
          };
        if (action === "source.add")
          return {
            ok: true,
            ...((next as any).__lastSourceAdd || { added: [], count: 0 }),
          };
        return { ok: true };
      }
      const r = await apiFetch(`${API}/api/actions/${action}`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      const body = await r.json();
      if (!r.ok) throw Error(body.message || "Request failed");
      await load();
      if (success) notify(success);
      return body;
    } catch (e) {
      notify((e as Error).message);
      return null;
    } finally {
      setBusy(false);
    }
  }
  const go = (p: string) => {
    setPage(p);
    setQuery("");
    setMobile(false);
    const route = pageRoutes[p];
    if (route && typeof window !== "undefined" && window.location.pathname !== route)
      window.history.replaceState(null, "", route);
  };
  const activeMode = s.modes.find((m) => m.id === mode) || s.modes[0];
  const matches = (j: Job) =>
    j.matches[mode] || {
      score: 0,
      eligibility: "Needs verification" as const,
      reasons: [],
      gaps: [],
    };
  const fitScore = (j: Job) => matches(j).cvFit?.score ?? matches(j).score;
  const jobs = s.jobs
    .filter(
      (j) => (filter === "Hidden jobs" ? j.hidden : !j.hidden) && j.active,
    )
    .filter((j) =>
      `${j.title} ${j.company} ${j.description}`
        .toLowerCase()
        .includes(query.toLowerCase()),
    )
    .filter(
      (j) =>
        filter !== "Saved jobs" ||
        s.applications.some((a) => a.jobId === j.id && a.stage === "Saved"),
    )
    .filter(
      (j) =>
        filter !== "Unapplied" ||
        !s.applications.some((a) => a.jobId === j.id && a.appliedAt),
    )
    .filter(
      (j) =>
        eligibility === "All eligibility" ||
        matches(j).eligibility === eligibility,
    )
    .filter((j) => fitScore(j) >= minScore)
    .filter((j) => !remoteOnly || j.remote)
    .filter(
      (j) =>
        !company || j.company.toLowerCase().includes(company.toLowerCase()),
    )
    .filter((j) => !salaryMin || (!!j.salaryMin && j.salaryMin >= salaryMin))
    .filter((j) => employment === "All types" || j.employment === employment)
    .sort((a, b) => fitScore(b) - fitScore(a));
  const submitted = s.applications.filter((a) => a.appliedAt);
  const interviews = s.applications.filter((a) =>
    ["Interviewing", "Assessment"].includes(a.stage),
  );
  const offers = s.applications.filter((a) => a.stage === "Offer");
  const save = (j: Job) =>
    act("job.save", { id: j.id }, "Job saved to your applications");
  const open = (j: Job) => {
    const app = s.applications.find((item) => item.jobId === j.id);
    handoffApplyToExtension({
      url: j.url,
      draftId: app?.studioDraftId,
      jobId: j.id,
      title: j.title,
      company: j.company,
      autoFill: !!app?.studioDraftId,
    });
    window.open(j.url, "_blank", "noopener,noreferrer");
    void act("job.view", { id: j.id });
  };
  const generate = (j: Job) => {
    setSelected(j);
    setModal("generate");
  };
  const jobCard = (j: Job, compact = false) => {
    const m = matches(j);
    const a = s.applications.find((a) => a.jobId === j.id);
    return (
      <article className={`job-card ${compact ? "compact" : ""}`} key={j.id}>
        {!compact && (
          <input
            className="job-select"
            type="checkbox"
            aria-label={`Select ${j.company} ${j.title}`}
            checked={selectedJobs.includes(j.id)}
            onChange={(e) =>
              setSelectedJobs(
                e.target.checked
                  ? [...selectedJobs, j.id].slice(0, 20)
                  : selectedJobs.filter((id) => id !== j.id),
              )
            }
          />
        )}
        <button
          className={`company-logo logo-${j.company.toLowerCase().replace(/\s/g, "")}`}
          onClick={() => {
            setSelected(j);
            setModal("job");
          }}
          aria-label={`View ${j.company} job`}
        >
          {j.company === "Vercel" ? (
            <span className="vercel-triangle" />
          ) : j.company === "Linear" ? (
            <span className="linear-orb" />
          ) : j.company === "Supabase" ? (
            <span className="supabase-bolt">ϟ</span>
          ) : (
            initials(j.company)
          )}
        </button>
        <div className="job-main">
          <div className="job-heading">
            <button
              className="text-button job-title"
              onClick={() => {
                setSelected(j);
                setModal("job");
              }}
            >
              {j.title}
            </button>
            {!compact && (
              <Badge tone="purple">
                {fitScore(j) >= 80 ? "Strong CV fit" : "Review fit"}
              </Badge>
            )}
          </div>
          <div className="job-meta">
            <span className="company-name">{j.company}</span>
            <span>·</span>
            <span>
              <MapPin size={12} />
              {j.location}
            </span>
            <span className="desktop-meta">·</span>
            <span className="desktop-meta">{j.employment}</span>
          </div>
          <div className="job-tags">
            {j.technologies.slice(0, compact ? 3 : 5).map((t) => (
              <span key={t}>{t}</span>
            ))}
            {!compact && <span className="salary-tag">{j.salary}</span>}
          </div>
          {!compact && m.cvFit?.reasons?.[0] && (
            <p className="cv-fit-reason">{m.cvFit.reasons[0]}</p>
          )}
          <div className="job-bottom">
            <span
              className={`eligibility-dot ${m.eligibility === "Eligible" ? "green" : m.eligibility === "Ineligible" ? "red" : "amber"}`}
            />
            <span>{m.eligibility}</span>
            <span>·</span>
            <span>{ago(j.discoveredAt)}</span>
            {a && <Badge tone="purple">{a.stage}</Badge>}
          </div>
        </div>
        <div className="job-right">
          <div className="match-score">
            <span>
              {fitScore(j)}
              <small>%</small>
            </span>
            <small>{m.cvFit ? "CV fit" : "skill match"}</small>
          </div>
          <button
            className={`icon-btn save-btn ${a ? "saved" : ""}`}
            aria-label={a ? "Job saved" : "Save job"}
            onClick={() => save(j)}
            disabled={!!a}
          >
            <Bookmark size={17} fill={a ? "currentColor" : "none"} />
          </button>
          {!compact && (
            <Button secondary small onClick={() => generate(j)}>
              <Sparkles size={14} />
              Tailor CV
            </Button>
          )}
        </div>
      </article>
    );
  };
  if (!loaded || authGate === "need-sign-in")
    return (
      <div className="loading">
        <div className="brand-mark">
          <img src="/logo.png" alt="JobNester" width={32} height={32} />
        </div>
        <span>
          {authGate === "need-sign-in"
            ? "Redirecting to sign in…"
            : "Preparing your workspace…"}
        </span>
      </div>
    );
  if (!authenticated)
    return (
      <main className="auth-recover">
        <div className="auth-recover-card">
          <div className="brand">
            <span className="brand-mark">
              <img src="/logo.png" alt="" width={32} height={32} />
            </span>
            JobNester<span className="ai-tag">AI</span>
          </div>
          <h1>
            {authGate === "session"
              ? "Session needs a refresh"
              : "Reconnecting your workspace"}
          </h1>
          <p>
            {loadError ||
              (authGate === "session"
                ? "Clerk is signed in, but the API rejected the session. Retry or sign in again."
                : "The API is temporarily unreachable. Retrying automatically.")}
          </p>
          <div className="auth-recover-actions">
            <Button onClick={() => void load()}>
              <RefreshCw size={15} />
              Try again
            </Button>
            {authGate === "session" ? (
              <LoginControl label="Sign in again" />
            ) : (
              <a className="btn secondary" href="/sign-in">
                Open sign-in
              </a>
            )}
            <LogoutControl />
          </div>
          <AccountControl />
          <p className="fine-print">Retrying automatically in a few seconds.</p>
        </div>
      </main>
    );
  return (
    <div className="app-shell">
      <aside className={`sidebar ${mobile ? "is-open" : ""}`}>
        <a
          href="#"
          className="brand"
          onClick={(e) => {
            e.preventDefault();
            go("Discover Jobs");
          }}
        >
          <span className="brand-mark">
            <img src="/logo.png" alt="" width={32} height={32} />
          </span>
          JobNester<span className="ai-tag">AI</span>
        </a>
        <button
          className="workspace-switch"
          onClick={() => {
            setModal("profile");
            setMobile(false);
          }}
        >
          <span className="workspace-avatar">
            {initials(s.profile.name) || "ME"}
          </span>
          <span>
            Personal workspace<small>Just for you</small>
          </span>
          <ChevronDown size={14} />
        </button>
        <nav aria-label="Main navigation">
          <div className="nav-group">
            {navItems.map(([label, Icon]) => (
              <button
                key={label}
                className={`nav-item ${page === label ? "active" : ""}`}
                onClick={() => go(label)}
              >
                <Icon size={18} />
                <span>{label}</span>
                {label === "Discover Jobs" && s.jobs.length > 0 && (
                  <small>{s.jobs.filter((j) => !j.hidden).length}</small>
                )}
                {label === "Inbox" && s.threads.length > 0 && <i />}
              </button>
            ))}
          </div>
        </nav>
        <div className="sidebar-footer">
          <button className="user-profile" onClick={() => setModal("profile")}>
            <span className="avatar">{initials(s.profile.name) || "ME"}</span>
            <span>
              {s.profile.name || "Your profile"}
              <small>Open profile</small>
            </span>
            <MoreHorizontal size={18} />
          </button>
        </div>
      </aside>
      {mobile && (
        <div className="mobile-overlay" onClick={() => setMobile(false)} />
      )}
      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumbs">
            <button
              className="icon-btn mobile-menu"
              onClick={() => setMobile(true)}
              aria-label="Open navigation"
            >
              <Menu size={20} />
            </button>
            <span>Workspace</span>
            <ChevronRight size={14} />
            <b>{page}</b>
          </div>
          <div className="topbar-right">
            <span className="private-indicator">
              <span />
              Private workspace
            </span>
            <button
              aria-label="View notifications"
              className="icon-btn notification-btn"
              onClick={() => setModal("notifications")}
            >
              <Bell size={18} />
              {s.tasks.length > 0 && <i />}
            </button>
            <button
              className="avatar small-avatar"
              onClick={() => setModal("profile")}
            >
              {initials(s.profile.name) || "ME"}
            </button>
          </div>
        </header>
        <main
          className={
            page === "Resume Studio" ? "content content-chat" : "content"
          }
        >
          {page !== "Resume Studio" && (
            <div className="demo-banner">
              <span>
                {DEMO ? (
                  <>
                    <Monitor size={13} />
                    <b>Interactive demo</b>
                    <span className="banner-extra">
                      Illustrative jobs and experience · changes stay in this
                      browser
                    </span>
                  </>
                ) : (
                  <>
                    <ShieldCheck size={13} />
                    <b>Live workspace</b>
                    <span className="banner-extra">
                      Your private career workspace
                    </span>
                  </>
                )}
              </span>
              {DEMO ? (
                <button
                  onClick={() => {
                    setS(demoState());
                    localStorage.removeItem("jobnester-published-demo");
                    notify("Demo workspace reset");
                  }}
                >
                  Reset demo <RefreshCw size={11} />
                </button>
              ) : (
                <button onClick={() => setModal("profile")}>
                  Edit profile <ArrowUpRight size={12} />
                </button>
              )}
            </div>
          )}
          {page === "Discover Jobs" && (
            <DiscoverJobs
              s={s}
              modeId={mode}
              busy={busy}
              notify={notify}
              act={act}
              onReload={load}
              onOpenJob={(j) => {
                setSelected(j);
                setModal("job");
              }}
            />
          )}
          {page === "Resume Studio" && (
            <ResumeStudio
              s={s}
              busy={busy}
              notify={notify}
              act={act}
              onReload={load}
            />
          )}
          {page === "Applications" && (
            <ApplicationsPanel
              s={s}
              onFindJob={() => go("Discover Jobs")}
              onOpenApplication={(job) => {
                setSelected(job);
                setModal("application");
              }}
              onLogApplication={async (data) =>
                !!(await act(
                  "application.log",
                  data,
                  "Manual application saved",
                ))
              }
              aiApplyBusy={busy}
              onStartAiApply={async () => {
                const applyMode = s.settings.autoApplyMode || "off";
                if (applyMode === "off") {
                  notify("Turn on AI apply under Settings first.");
                  return;
                }
                if (!isJobNesterExtensionInstalled()) {
                  notify(
                    "Install/reload the JobNester Chrome extension, then try again.",
                  );
                  return;
                }
                const res = await act("autoApply.buildQueue", {
                  modeId: mode,
                  limit:
                    s.settings.autoApplyDailyCap || s.settings.dailyTarget,
                });
                if (!res?.ok || !res.queue?.length) {
                  notify(
                    res?.error ||
                      "No Saved jobs with resumes meet your AI apply score/cap.",
                  );
                  return;
                }
                const [first, ...rest] = res.queue as ApplyHandoff[];
                handoffApplyToExtension({
                  ...first,
                  autoFill: true,
                  autoApplyMode: applyMode,
                  queue: rest,
                });
                window.open(first.url, "_blank", "noopener,noreferrer");
                notify(
                  applyMode === "autonomous"
                    ? `AI apply started · ${res.queue.length} job${res.queue.length === 1 ? "" : "s"} queued.`
                    : `AI assist started · ${res.queue.length} job${res.queue.length === 1 ? "" : "s"} queued.`,
                );
              }}
            />
          )}
          {page === "Inbox" && (
            <>
              <PageTitle
                eyebrow="KEEP THE CONVERSATION MOVING"
                title="Your career conversations."
                description="Recruitment messages, connected to the opportunities behind them."
                action={
                  <Button
                    secondary
                    onClick={() => act("gmail.sync", {}, "Gmail sync queued")}
                    disabled={!s.gmailConnected || busy}
                  >
                    <RefreshCw size={15} />
                    Sync inbox
                  </Button>
                }
              />
              {!s.gmailConnected ? (
                <section className="panel">
                  <Empty
                    icon={Mail}
                    title="A little less inbox archaeology."
                    description="Connect Gmail to sync recruitment replies and send applications with résumé and cover letter attachments."
                    action={
                      <Button
                        onClick={() =>
                          DEMO
                            ? notify(
                                "Gmail OAuth is available in live mode after configuring Google credentials.",
                              )
                            : void connectIntegration("gmail").catch((e) =>
                                notify(e.message),
                              )
                        }
                      >
                        <Link2 size={15} />
                        Connect Gmail
                      </Button>
                    }
                  />
                  <div className="panel-callout">
                    <ShieldCheck size={16} />
                    Messages are read-only. Replies and application changes
                    remain yours to approve.
                  </div>
                </section>
              ) : (
                <section className="panel">
                  {s.threads.length ? (
                    s.threads.map((t) => (
                      <div className="mail-row" key={t.id}>
                        <span className="avatar">{initials(t.sender)}</span>
                        <div>
                          <h3>{t.subject}</h3>
                          <p>{t.sender}</p>
                          <p>{t.snippet}</p>
                          <div className="inline-fields">
                            <select
                              aria-label="Associate email with application"
                              value={t.jobId || ""}
                              onChange={(e) =>
                                act(
                                  "gmail.link",
                                  { id: t.id, jobId: e.target.value || null },
                                  "Conversation association updated",
                                )
                              }
                            >
                              <option value="">
                                Unlinked — choose application
                              </option>
                              {s.applications.map((a) => {
                                const j = s.jobs.find((j) => j.id === a.jobId);
                                return (
                                  j && (
                                    <option key={j.id} value={j.id}>
                                      {j.company}: {j.title}
                                    </option>
                                  )
                                );
                              })}
                            </select>
                            <button
                              className="text-button"
                              onClick={() =>
                                notify(
                                  "Suggested reply: Thank you for getting in touch. I’m interested in learning more about the role. Could you share the next steps and available times?",
                                )
                              }
                            >
                              Suggest reply <Sparkles size={13} />
                            </button>
                          </div>
                        </div>
                        <Badge tone="purple">{t.category}</Badge>
                        <small>{ago(t.date)}</small>
                      </div>
                    ))
                  ) : (
                    <Empty
                      icon={Mail}
                      title="Your recruitment inbox is ready"
                      description="Sync Gmail to import recent recruiting conversations."
                    />
                  )}
                </section>
              )}
            </>
          )}
          {page === "Portfolio" && (
            <>
              <PageTitle
                eyebrow="LET YOUR WORK DO THE TALKING"
                title="Your work. Out in the world."
                description="A professional home for your skills, experience, and next opportunity."
                action={
                  <>
                    <a
                      className="btn secondary"
                      href="/portfolio/"
                      target="_blank"
                      rel="noreferrer"
                    >
                      <Eye size={15} />
                      View portfolio
                    </a>
                  </>
                }
              />
              <MasterCvStudio
                portfolio={s.portfolio}
                resumes={s.resumes}
                contactRecipient={s.contactRecipient || ""}
                deliveryConfigured={s.emailDeliveryConfigured || false}
                onContactSave={(email) =>
                  act("portfolio.contact-settings", { email })
                }
                onPublish={() =>
                  act(
                    "portfolio.publish",
                    {},
                    DEMO
                      ? "Portfolio published in this browser"
                      : "Portfolio published",
                  )
                }
                onUnpublish={() =>
                  act("portfolio.unpublish", {}, "Portfolio is now private")
                }
                onSave={(p) =>
                  act("portfolio.save", p, "Portfolio draft saved")
                }
              />
              <section className="panel inquiries">
                <div className="panel-header">
                  <h2>Employer inquiries</h2>
                  <Badge>{s.inquiries.length}</Badge>
                </div>
                {s.inquiries.length ? (
                  s.inquiries.map((i) => (
                    <div className="mail-row" key={i.id}>
                      <span className="avatar">{initials(i.name)}</span>
                      <div>
                        <h3>
                          {i.name} · {i.email}
                        </h3>
                        <p>{i.message}</p>
                        <small>{new Date(i.createdAt).toLocaleString()}</small>
                      </div>
                    </div>
                  ))
                ) : (
                  <Empty
                    icon={Mail}
                    title="Open to the right conversation."
                    description="Inquiries submitted through your published portfolio will appear here."
                  />
                )}
              </section>
            </>
          )}
          {page === "Settings" && (
            <>
              <PageTitle
                eyebrow="MAKE IT WORK FOR YOU"
                title="Your workspace, your way."
                description="Manage your sources, search preferences, and connected accounts."
              />
              <SettingsPanel
                s={s}
                act={act}
                busy={busy}
                notify={notify}
                onProfile={() => setModal("profile")}
              />
            </>
          )}
        </main>
      </div>
      {toast && (
        <div className="toast" role="status">
          <Sparkles size={17} />
          <span>{toast}</span>
          <button
            className="icon-btn"
            aria-label="Dismiss notification"
            onClick={() => setToast("")}
          >
            <X size={15} />
          </button>
        </div>
      )}
      {modal === "profile" && (
        <Modal
          wide
          title="Your professional profile"
          description="Only reviewed facts are used to build your documents."
          onClose={() => setModal(null)}
        >
          <ProfileForm
            profile={s.profile}
            onSave={async (p) => {
              if (
                await act(
                  "profile.save",
                  p,
                  "Profile saved and matches refreshed",
                )
              )
                setModal(null);
            }}
            notify={notify}
          />
        </Modal>
      )}
      {modal === "import" && (
        <Modal
          title="Bring an opportunity in"
          description="Paste the employer link and the job description. We’ll check for duplicates."
          onClose={() => setModal(null)}
        >
          <form
            className="form-stack"
            onSubmit={async (e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              if (
                await act("job.import", Object.fromEntries(f), "Job imported")
              ) {
                setModal(null);
                go("Discover Jobs");
              }
            }}
          >
            <Field label="Application URL">
              <input
                name="url"
                type="url"
                placeholder="https://company.com/careers/role"
                required
              />
            </Field>
            <div className="form-grid">
              <Field label="Company">
                <input name="company" required maxLength={150} />
              </Field>
              <Field label="Job title">
                <input name="title" required maxLength={200} />
              </Field>
            </div>
            <Field label="Location">
              <input name="location" placeholder="As stated in the listing" />
            </Field>
            <Field label="Full job description">
              <textarea
                name="description"
                rows={7}
                required
                maxLength={50000}
              />
            </Field>
            <Button type="submit" disabled={busy}>
              <Plus size={15} />
              Import job
            </Button>
          </form>
        </Modal>
      )}
      {modal === "job" && selected && (
        <Modal
          wide
          title={selected.title}
          description={`${selected.company} · ${selected.location}`}
          onClose={() => setModal(null)}
        >
          <div className="job-detail-metrics">
            <div className="detail-score">
              {matches(selected).score}
              <small>% skill fit</small>
            </div>
            <Badge
              tone={
                matches(selected).eligibility === "Eligible" ? "green" : "amber"
              }
            >
              {matches(selected).eligibility}
            </Badge>
            <Badge>{selected.salary}</Badge>
          </div>
          <div className="match-explanation">
            <h3>Why this match?</h3>
            {matches(selected).reasons.map((r) => (
              <p key={r}>
                <Check size={14} />
                {r}
              </p>
            ))}
            {matches(selected).gaps.length > 0 && (
              <p>
                <TriangleAlert size={14} />
                Skills to review: {matches(selected).gaps.join(", ")}
              </p>
            )}
          </div>
          <pre className="job-description">{selected.description}</pre>
          <div className="modal-actions">
            <Button secondary onClick={() => save(selected)}>
              <Bookmark size={15} />
              Save job
            </Button>
            <Button
              secondary
              onClick={() => {
                setModal("generate");
              }}
            >
              <Sparkles size={15} />
              Tailor CV
            </Button>
            <Button onClick={() => open(selected)}>
              Open application <ExternalLink size={15} />
            </Button>
            <button
              className="icon-btn"
              aria-label={
                selected.hidden ? "Restore this job" : "Hide this job"
              }
              onClick={() => {
                act(
                  "job.hide",
                  { id: selected.id },
                  selected.hidden ? "Job restored" : "Job hidden",
                );
                setModal(null);
              }}
            >
              <Trash2 size={16} />
            </button>
          </div>
          <p className="fine-print">
            Opening the employer page does not mark this job as applied.
          </p>
        </Modal>
      )}
      {modal === "generate" && selected && (
        <Modal
          title="Your experience, tailored"
          description={`${selected.company} · ${selected.title}`}
          onClose={() => setModal(null)}
        >
          <div className="generation-summary">
            <Sparkles size={26} />
            <h3>Make the relevant experience stand out.</h3>
            <p>
              We’ll prioritize your verified skills and experience for this role
              and create a CV plus cover letter.
            </p>
            <Badge tone="green">No invented achievements</Badge>
          </div>
          <Field label="Career mode">
            <select value={mode} onChange={(e) => setMode(e.target.value)}>
              {s.modes.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </Field>
          <div className="modal-actions">
            <Button
              disabled={busy || !s.profile.confirmed}
              onClick={async () => {
                if (
                  await act(
                    "resume.generate",
                    { jobId: selected.id, modeId: mode },
                    DEMO
                      ? "CV generated — review it under Applications"
                      : "Generation queued. Your documents will appear under Applications.",
                  )
                ) {
                  setModal(null);
                  go("Applications");
                }
              }}
            >
              <Sparkles size={15} />
              {busy ? "Preparing…" : "Generate CV & cover letter"}
            </Button>
            {!s.profile.confirmed && (
              <Button secondary onClick={() => setModal("profile")}>
                Review your experience first
              </Button>
            )}
          </div>
        </Modal>
      )}
      {modal === "resume" && selectedResume && (
        <Modal
          wide
          title={selectedResume.name}
          description="Review against your master profile before using this version."
          onClose={() => setModal(null)}
        >
          <ResumePreview
            resume={
              s.resumes.find((r) => r.id === selectedResume.id) ||
              selectedResume
            }
            profile={s.profile}
            onApprove={() =>
              act(
                "resume.ready",
                { id: selectedResume.id },
                "CV approved for use",
              )
            }
            notify={notify}
          />
        </Modal>
      )}
      {modal === "application" && selected && (
        <Modal
          wide
          title="Application details"
          description={`${selected.company} · ${selected.title}`}
          onClose={() => setModal(null)}
        >
          {selectedStudioDraftId && (
            <p className="studio-application-resume">
              <a
                className="btn secondary small"
                href={`/studio?draft=${encodeURIComponent(selectedStudioDraftId)}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink size={14} aria-hidden="true" /> View resume
              </a>
            </p>
          )}
          <ApplicationForm
            app={s.applications.find((a) => a.jobId === selected.id)}
            job={selected}
            gmailConnected={!!s.gmailConnected}
            resumes={s.resumes.filter(
              (r) => r.jobId === selected.id && r.ready,
            )}
            onSave={async (d) => {
              if (await act("application.update", d, "Application updated"))
                setModal(null);
            }}
            onCompose={async () => {
              await act(
                "application.compose",
                { jobIds: [selected.id], modeId: mode },
                "Application email queued",
              );
            }}
            onSend={async (applicationId, resumeId) => {
              await act(
                "application.send",
                { id: applicationId, resumeId },
                "Sending via Gmail…",
              );
            }}
            onOpen={() => open(selected)}
            onGenerate={() => setModal("generate")}
            onReapply={async () => {
              const a = s.applications.find((a) => a.jobId === selected.id);
              if (
                a &&
                (await act(
                  "application.reapply",
                  { id: a.id },
                  "Reapplication started; previous submission retained in the timeline",
                ))
              )
                setModal(null);
            }}
            busy={busy}
          />
        </Modal>
      )}
      {modal === "recruiter" && (
        <Modal
          title={selectedRecruiter ? "Update connection" : "A new connection"}
          description="Keep the context that makes following up easier."
          onClose={() => setModal(null)}
        >
          <form
            className="form-stack"
            onSubmit={async (e) => {
              e.preventDefault();
              if (
                await act(
                  "recruiter.save",
                  {
                    ...Object.fromEntries(new FormData(e.currentTarget)),
                    ...(selectedRecruiter ? { id: selectedRecruiter.id } : {}),
                  },
                  selectedRecruiter ? "Contact updated" : "Contact added",
                )
              )
                setModal(null);
            }}
          >
            <Field label="Full name">
              <input
                name="name"
                required
                defaultValue={selectedRecruiter?.name}
              />
            </Field>
            <Field label="Email address">
              <input
                name="email"
                type="email"
                required
                defaultValue={selectedRecruiter?.email}
              />
            </Field>
            <Field label="Company">
              <input
                name="company"
                required
                defaultValue={selectedRecruiter?.company}
              />
            </Field>
            <Field label="Notes">
              <textarea
                name="notes"
                rows={3}
                defaultValue={selectedRecruiter?.notes}
              />
            </Field>
            <Field label="Follow-up date">
              <input
                name="followUp"
                type="date"
                defaultValue={selectedRecruiter?.followUp}
              />
            </Field>
            <Button type="submit">
              Save contact <Check size={15} />
            </Button>
          </form>
        </Modal>
      )}
      {modal === "notifications" && (
        <Modal title="Your workspace updates" onClose={() => setModal(null)}>
          {s.tasks.length ? (
            s.tasks.map((t) => (
              <div className="task-row" key={t.id}>
                <Badge
                  tone={
                    t.status === "failed"
                      ? "red"
                      : t.status === "completed"
                        ? "green"
                        : "purple"
                  }
                >
                  {t.status}
                </Badge>
                <div>
                  <h4>{t.type}</h4>
                  <p>{t.message}</p>
                  <small>{ago(t.createdAt)}</small>
                </div>
              </div>
            ))
          ) : (
            <Empty
              icon={Bell}
              title="You’re all caught up."
              description="Scan progress, document generation, and reminders appear here."
            />
          )}
          {s.recruiters
            .filter(
              (r) =>
                r.followUp &&
                r.followUp <= new Date().toISOString().slice(0, 10),
            )
            .map((r) => (
              <div className="task-row" key={r.id}>
                <Clock size={18} />
                <p>
                  Follow up with {r.name} at {r.company}
                </p>
              </div>
            ))}
        </Modal>
      )}
    </div>
  );
}
function ArrowDownIcon() {
  return (
    <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
      <path
        d="M3 2v8m0 0L1 8m2 2 2-2M7 3h4M7 6h3M7 9h2"
        stroke="currentColor"
        strokeLinecap="round"
      />
    </svg>
  );
}
function pipelineGradient(apps: Application[]) {
  const colors = [
    "#a78bfa",
    "#6688ed",
    "#edb35a",
    "#e48cb6",
    "#57bca0",
    "#a66370",
    "#617084",
  ];
  if (!apps.length) return "#252633";
  let offset = 0;
  return `conic-gradient(${stages
    .map((stage, i) => {
      const start = offset;
      offset +=
        (apps.filter((a) => a.stage === stage).length / apps.length) * 100;
      return `${colors[i]} ${start}% ${offset}%`;
    })
    .join(",")})`;
}
function PageTitle({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow: string;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="page-title inner-page-title">
      <div className="eyebrow">{eyebrow}</div>
      <h1>{title}</h1>
      <p>{description}</p>
      {action && <div className="title-actions">{action}</div>}
    </div>
  );
}
function ProfileForm({
  profile,
  onSave,
  notify,
}: {
  profile: Profile;
  onSave: (p: Profile) => void;
  notify: (s: string) => void;
}) {
  const [p, setP] = useState(structuredClone(profile));
  const [raw, setRaw] = useState("");
  const [uploading, setUploading] = useState(false);
  const canConfirm = canConfirmProfile(p);
  async function upload(file: File) {
    if (DEMO) {
      notify(
        "In demo mode, paste experience below. PDF/DOCX import is available with the live API.",
      );
      return;
    }
    setUploading(true);
    try {
      const f = new FormData();
      f.append("file", file);
      const r = await apiFetch(`${API}/api/resume/import`, {
        method: "POST",
        credentials: "include",
        body: f,
      });
      const body = await r.json();
      if (!r.ok) throw Error(body.message);
      setRaw(body.text);
      notify(
        "Document text extracted. Review it and add verified experience records below.",
      );
    } catch (e) {
      notify((e as Error).message);
    } finally {
      setUploading(false);
    }
  }
  return (
    <form
      className="form-stack"
      onSubmit={(e) => {
        e.preventDefault();
        const timezone = p.timezone.trim() || "UTC";
        try {
          new Intl.DateTimeFormat("en", { timeZone: timezone });
        } catch {
          notify("Enter a valid timezone such as Europe/London.");
          return;
        }
        onSave({ ...p, timezone, confirmed: p.confirmed && canConfirm });
      }}
    >
      <div className="form-grid">
        <Field label="Full name">
          <input
            value={p.name}
            onChange={(e) => setP({ ...p, name: e.target.value })}
          />
        </Field>
        <Field label="Professional headline">
          <input
            value={p.headline}
            onChange={(e) => setP({ ...p, headline: e.target.value })}
          />
        </Field>
        <Field label="CV contact email">
          <input
            type="email"
            value={p.contactEmail || ""}
            onChange={(e) => setP({ ...p, contactEmail: e.target.value })}
          />
        </Field>
        <Field label="CV phone (optional)">
          <input
            type="tel"
            value={p.phone || ""}
            onChange={(e) => setP({ ...p, phone: e.target.value })}
          />
        </Field>
        <Field label="Portfolio URL (optional)">
          <input
            type="url"
            value={p.portfolioUrl || ""}
            onChange={(e) => setP({ ...p, portfolioUrl: e.target.value })}
          />
        </Field>
        <Field
          label="Actual work country"
          hint="Use your country of residence to check job eligibility."
        >
          <input
            placeholder="e.g. Canada"
            value={p.country}
            onChange={(e) => setP({ ...p, country: e.target.value })}
          />
        </Field>
        <Field label="Timezone" hint="Scheduled scans use UTC if left blank.">
          <input
            value={p.timezone}
            placeholder="Europe/London"
            onChange={(e) => setP({ ...p, timezone: e.target.value })}
          />
        </Field>
        <Field label="Annual salary preference (USD)">
          <input
            type="number"
            min="0"
            value={p.salaryMin || ""}
            onChange={(e) => setP({ ...p, salaryMin: +e.target.value })}
          />
        </Field>
        <Field label="Employment preference">
          <select
            value={p.employment}
            onChange={(e) => setP({ ...p, employment: e.target.value })}
          >
            <option>Full-time or contract</option>
            <option>Full-time</option>
            <option>Contract</option>
          </select>
        </Field>
      </div>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={p.usWorkAuthorized || false}
          onChange={(e) => setP({ ...p, usWorkAuthorized: e.target.checked })}
        />
        I have current US work authorization
      </label>
      <label className="checkbox">
        <input
          type="checkbox"
          checked={p.needsSponsorship || false}
          onChange={(e) => setP({ ...p, needsSponsorship: e.target.checked })}
        />
        I need visa sponsorship for relocation
      </label>
      <div className="section-heading">
        <h3>Remembered answers</h3>
        {(p.answerMemory?.length || 0) > 0 && (
          <button
            className="text-button"
            type="button"
            onClick={() => setP({ ...p, answerMemory: [] })}
          >
            Clear all
          </button>
        )}
      </div>
      <p className="fine-print">
        Indexed reply bank for autofill — including voluntary self-ID
        (Gender, Hispanic/Latino, etc.), visa, and custom questions. Saved
        locally in the extension and on your profile for fast lookup.
      </p>
      {(p.answerMemory?.length || 0) === 0 ? (
        <p className="fine-print">
          No remembered answers yet. Fill an apply form and mark it Applied (or
          submit) once to seed memory.
        </p>
      ) : (
        <ul className="remembered-answers">
          {(p.answerMemory || []).map((item) => (
            <li key={item.key} className="remembered-answer">
              <div>
                <strong>{item.label}</strong>
                <span>{item.value}</span>
              </div>
              <button
                className="text-button"
                type="button"
                aria-label={`Remove ${item.label}`}
                onClick={() =>
                  setP({
                    ...p,
                    answerMemory: (p.answerMemory || []).filter(
                      (x) => x.key !== item.key,
                    ),
                  })
                }
              >
                <X size={14} />
              </button>
            </li>
          ))}
        </ul>
      )}
      <Field
        label="Your skills"
        hint="Comma separated. Include only skills you can substantiate."
      >
        <textarea
          rows={2}
          value={p.skills.join(", ")}
          onChange={(e) =>
            setP({
              ...p,
              skills: e.target.value
                .split(",")
                .map((s) => s.trim())
                .filter(Boolean),
              confirmed: false,
            })
          }
        />
      </Field>
      <div className="upload-zone">
        <Upload size={21} />
        <div>
          <strong>Import your existing CV</strong>
          <p>
            {uploading
              ? "Extracting text…"
              : "PDF, DOCX, or TXT · maximum 5 MB · review before use"}
          </p>
        </div>
        <input
          type="file"
          accept=".pdf,.docx,.txt"
          aria-label="Import master resume"
          disabled={uploading}
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) upload(file);
          }}
        />
      </div>
      {raw && (
        <Field label="Extracted CV text — review and copy relevant facts below">
          <textarea
            rows={7}
            value={raw}
            onChange={(e) => setRaw(e.target.value)}
          />
        </Field>
      )}
      <div className="section-heading">
        <h3>Experience library</h3>
        <button
          className="text-button purple-text"
          type="button"
          onClick={() =>
            setP({
              ...p,
              confirmed: false,
              evidence: [
                ...p.evidence,
                {
                  id: crypto.randomUUID(),
                  company: "",
                  role: "",
                  start: "",
                  end: "",
                  text: "",
                },
              ],
            })
          }
        >
          <Plus size={14} />
          Add experience
        </button>
      </div>
      {p.evidence.map((record, i) => (
        <div className="evidence-card" key={record.id}>
          <div className="evidence-top">
            <span>EXPERIENCE {i + 1}</span>
            <button
              className="icon-btn"
              aria-label="Remove experience"
              onClick={() =>
                setP({
                  ...p,
                  confirmed: false,
                  evidence: p.evidence.filter((e) => e.id !== record.id),
                })
              }
              type="button"
            >
              <Trash2 size={14} />
            </button>
          </div>
          <div className="form-grid">
            {(["company", "role", "start", "end"] as const).map((key) => (
              <Field
                key={key}
                label={
                  key === "start"
                    ? "Start date"
                    : key === "end"
                      ? "End date / Present"
                      : key === "role"
                        ? "Job title"
                        : "Company"
                }
              >
                <input
                  value={record[key]}
                  onChange={(e) =>
                    setP({
                      ...p,
                      confirmed: false,
                      evidence: p.evidence.map((x) =>
                        x.id === record.id
                          ? { ...x, [key]: e.target.value }
                          : x,
                      ),
                    })
                  }
                />
              </Field>
            ))}
          </div>
          <Field label="Verified achievement or responsibility">
            <textarea
              rows={3}
              value={record.text}
              onChange={(e) =>
                setP({
                  ...p,
                  confirmed: false,
                  evidence: p.evidence.map((x) =>
                    x.id === record.id ? { ...x, text: e.target.value } : x,
                  ),
                })
              }
            />
          </Field>
        </div>
      ))}
      <label className="checkbox confirmation">
        <input
          type="checkbox"
          checked={p.confirmed && canConfirm}
          disabled={!canConfirm}
          onChange={(e) => setP({ ...p, confirmed: e.target.checked })}
        />
        I have reviewed these facts. They accurately represent my professional
        experience.
      </label>
      {!canConfirm && (
        <p className="fine-print">
          You can save now. To confirm your experience for CV generation, add
          your name and complete each experience’s company, job title, and
          achievement or responsibility.
        </p>
      )}
      <Button type="submit">
        <Check size={15} />
        Save profile & refresh matches
      </Button>
    </form>
  );
}
function ResumePreview({
  resume,
  profile,
  onApprove,
  notify,
}: {
  resume: Resume;
  profile: Profile;
  onApprove: () => void;
  notify: (s: string) => void;
}) {
  const [view, setView] = useState("CV");
  function download() {
    const blob = new Blob(
      [view === "CV" ? resume.content : resume.coverLetter],
      { type: "text/plain" },
    );
    const u = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = u;
    a.download = `${resume.name}-${view}.txt`;
    a.click();
    URL.revokeObjectURL(u);
  }
  return (
    <>
      <div className="resume-preview-toolbar">
        <div className="segmented">
          {["CV", "Cover letter", "Compare"].map((x) => (
            <button
              className={view === x ? "selected" : ""}
              key={x}
              onClick={() => setView(x)}
            >
              {x}
            </button>
          ))}
        </div>
        <Badge tone={resume.ready ? "green" : "amber"}>
          {resume.ready ? "Approved" : "Review required"}
        </Badge>
      </div>
      {view === "Compare" ? (
        <div className="comparison">
          <div>
            <h4>Master evidence</h4>
            {profile.evidence.map((e) => (
              <p key={e.id}>{e.text}</p>
            ))}
          </div>
          <div>
            <h4>Included in this version</h4>
            {resume.evidenceIds.map((id) => (
              <p key={id}>
                <Check size={13} />
                {profile.evidence.find((e) => e.id === id)?.text ||
                  "Original evidence retained in document"}
              </p>
            ))}
          </div>
        </div>
      ) : (
        <pre className="document-preview">
          {view === "CV" ? resume.content : resume.coverLetter}
        </pre>
      )}
      <div className="modal-actions">
        {!resume.ready && (
          <Button onClick={onApprove}>
            <CheckCheck size={15} />I reviewed this CV
          </Button>
        )}
        {DEMO ? (
          <Button secondary onClick={download}>
            <Download size={15} />
            Download TXT
          </Button>
        ) : (
          <>
            <a
              className="btn secondary"
              href={`${API}/api/resumes/${resume.id}/download?format=pdf&kind=${view === "Cover letter" ? "cover" : "cv"}`}
              target="_blank"
              rel="noreferrer"
            >
              <Download size={15} />
              PDF
            </a>
            <a
              className="btn secondary"
              href={`${API}/api/resumes/${resume.id}/download?format=docx&kind=${view === "Cover letter" ? "cover" : "cv"}`}
              target="_blank"
              rel="noreferrer"
            >
              <Download size={15} />
              DOCX
            </a>
          </>
        )}
        <Button
          secondary
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(
                view === "Cover letter" ? resume.coverLetter : resume.content,
              );
              notify("Copied to clipboard");
            } catch {
              notify(
                "Clipboard unavailable. Select and copy the document text.",
              );
            }
          }}
        >
          <Copy size={14} />
          Copy
        </Button>
      </div>
      {DEMO && (
        <p className="fine-print">
          Demo exports plain text. Live mode provides formatted PDF and DOCX
          files.
        </p>
      )}
    </>
  );
}
function SettingsPanel({
  s,
  act,
  busy,
  notify,
  onProfile,
}: {
  s: AppState;
  act: (a: string, d?: any, message?: string) => Promise<any>;
  busy: boolean;
  notify: (s: string) => void;
  onProfile: () => void;
}) {
  const SOURCE_PAGE = 10;
  const [settings, setSettings] = useState(s.settings);
  const [apiKey, setApiKey] = useState("");
  const [aiConfigured, setAiConfigured] = useState(!!s.aiConfigured);
  const [modeId, setModeId] = useState(s.modes[0]?.id || "fullstack");
  const m = s.modes.find((x) => x.id === modeId);
  const [editingMode, setEditingMode] = useState<CareerMode | null>(null);
  const [sourceVisible, setSourceVisible] = useState(SOURCE_PAGE);
  const [editedDefaultRole, setEditedDefaultRole] = useState<string>();
  const [editedDefaultType, setEditedDefaultType] = useState<WorkplaceType>();
  const defaultRole =
    editedDefaultRole ??
    (s.settings.discoveryDefaultTitle ||
      s.settings.discoveryTitle ||
      DISCOVER_TITLE_PRESETS[0]);
  const defaultType =
    editedDefaultType ??
    s.settings.discoveryDefaultWorkplace ??
    s.settings.discoveryWorkplace ??
    "remote";
  useEffect(() => {
    setSettings(s.settings);
    setAiConfigured(!!s.aiConfigured);
  }, [s.settings, s.aiConfigured]);

  useEffect(() => {
    setSourceVisible((n) => Math.min(Math.max(SOURCE_PAGE, n), s.sources.length || SOURCE_PAGE));
  }, [s.sources.length]);
  const aiProvider: AiProvider = isAiProvider(String(settings.aiProvider))
    ? (settings.aiProvider as AiProvider)
    : "gemini";
  const aiModel =
    settings.aiModel ||
    settings.geminiModel ||
    defaultModelForProvider(aiProvider);
  return (
    <div className="settings-grid">
      <div>
        <section className="panel settings-section">
          <div className="panel-header">
            <div>
              <h2>AI engine</h2>
              <p>
                Pick a provider, then a model, then paste your API key. Keys are
                encrypted server-side and never returned to the browser.
              </p>
            </div>
            <Sparkles size={19} />
          </div>
          <form
            className="form-stack"
            onSubmit={async (e) => {
              e.preventDefault();
              const model =
                settings.aiModel || defaultModelForProvider(aiProvider);
              await act(
                "settings.save",
                {
                  ...settings,
                  aiProvider,
                  aiModel: model,
                  ...(aiProvider === "gemini" ? { geminiModel: model } : {}),
                },
                "AI provider saved",
              );
              if (apiKey.trim()) {
                const ok = await act(
                  "ai.credentials.save",
                  { apiKey: apiKey.trim(), provider: aiProvider, model },
                  "API key saved",
                );
                if (ok) {
                  setApiKey("");
                  setAiConfigured(true);
                }
              }
            }}
          >
            <div className="form-grid">
              <Field label="Provider">
                <select
                  value={aiProvider}
                  onChange={(e) => {
                    const provider = e.target.value as AiProvider;
                    setSettings({
                      ...settings,
                      aiProvider: provider,
                      aiModel: defaultModelForProvider(provider),
                    });
                  }}
                >
                  {AI_PROVIDERS.map((provider) => (
                    <option key={provider} value={provider}>
                      {provider === "gemini"
                        ? "Google Gemini"
                        : provider === "openai"
                          ? "OpenAI"
                          : "Anthropic"}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Model">
                <select
                  value={aiModel}
                  onChange={(e) =>
                    setSettings({ ...settings, aiModel: e.target.value })
                  }
                >
                  {modelsForProvider(aiProvider).map((model) => (
                    <option key={model} value={model}>
                      {model}
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            <Field
              label="API key"
              hint={
                aiConfigured
                  ? "A key is already configured. Leave blank to keep it, or paste a new key to replace it."
                  : "Paste the provider API key. Env keys remain a fallback when empty."
              }
            >
              <input
                type="password"
                autoComplete="off"
                placeholder={aiConfigured ? "••••••••••••••••" : "sk-… / AIza…"}
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
              />
            </Field>
            <div className="form-actions-row">
              <Button type="submit" small disabled={busy}>
                Save AI settings
              </Button>
              {aiConfigured && (
                <Button
                  type="button"
                  secondary
                  small
                  disabled={busy}
                  onClick={async () => {
                    const ok = await act(
                      "ai.credentials.clear",
                      {},
                      "API key cleared",
                    );
                    if (ok) {
                      setApiKey("");
                      setAiConfigured(false);
                    }
                  }}
                >
                  Clear key
                </Button>
              )}
            </div>
            <p className="settings-ai-status">
              Status:{" "}
              <strong>
                {aiConfigured ? "Configured" : "Using env fallback / off"}
              </strong>
            </p>
          </form>
        </section>
        <section className="panel settings-section">
          <div className="panel-header">
            <div>
              <h2>Daily discovery</h2>
              <p>A collection target, across all four career modes.</p>
            </div>
            <ScanLine size={19} />
          </div>
          <form
            className="form-stack"
            onSubmit={async (e) => {
              e.preventDefault();
              const saved = await act(
                "settings.save",
                {
                  ...settings,
                  discoveryDefaultTitle:
                    defaultRole.trim() || DISCOVER_TITLE_PRESETS[0],
                  discoveryDefaultWorkplace: defaultType,
                },
                "Discovery preferences saved",
              );
              if (saved) {
                setEditedDefaultRole(undefined);
                setEditedDefaultType(undefined);
              }
            }}
          >
            <div className="form-grid">
              <Field label="Default job role">
                <input
                  list="discovery-role-options"
                  maxLength={200}
                  value={defaultRole}
                  onChange={(e) => setEditedDefaultRole(e.target.value)}
                />
              </Field>
              <datalist id="discovery-role-options">
                {DISCOVER_TITLE_PRESETS.map((role) => (
                  <option key={role} value={role} />
                ))}
              </datalist>
              <Field label="Default job type">
                <select
                  value={defaultType}
                  onChange={(e) =>
                    setEditedDefaultType(e.target.value as WorkplaceType)
                  }
                >
                  <option value="remote">Remote</option>
                  <option value="hybrid">Hybrid</option>
                  <option value="onsite">Onsite</option>
                </select>
              </Field>
            </div>
            <div className="form-grid">
              <Field
                label="Max jobs per search & resume batch"
                hint="1–10. Caps Discover crawl results and resume generation so batches stay fast."
              >
                <select
                  value={Math.min(10, Math.max(1, settings.dailyTarget || 10))}
                  onChange={(e) =>
                    setSettings({ ...settings, dailyTarget: +e.target.value })
                  }
                >
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                    <option key={n} value={n}>
                      {n} job{n === 1 ? "" : "s"}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label={`Scan time (${s.profile.timezone})`}>
                <input
                  type="time"
                  value={settings.scanTime}
                  onChange={(e) =>
                    setSettings({ ...settings, scanTime: e.target.value })
                  }
                />
              </Field>
            </div>
            <Field
              label="Monthly AI spending ceiling (USD)"
              hint="Workers reserve budget before external AI requests. Deterministic generation remains available."
            >
              <input
                type="number"
                min="0"
                max="1000"
                value={settings.aiBudget}
                onChange={(e) =>
                  setSettings({ ...settings, aiBudget: +e.target.value })
                }
              />
            </Field>
            <label className="checkbox">
              <input
                type="checkbox"
                checked={settings.scanEnabled}
                onChange={(e) =>
                  setSettings({ ...settings, scanEnabled: e.target.checked })
                }
              />
              Enable daily scheduled scans
            </label>
            <div className="section-heading">
              <h3>AI apply</h3>
            </div>
            <p className="fine-print">
              Assist fills forms and advances after you submit. Autonomous also
              clicks Submit when every required field is filled — captchas and
              leftover questions still pause for you. Default is off.
            </p>
            <div className="form-grid">
              <Field label="Mode">
                <select
                  value={settings.autoApplyMode || "off"}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      autoApplyMode: e.target.value as
                        | "off"
                        | "assist"
                        | "autonomous",
                    })
                  }
                >
                  <option value="off">Off (manual only)</option>
                  <option value="assist">Assist — fill &amp; advance</option>
                  <option value="autonomous">
                    Autonomous — fill &amp; submit when ready
                  </option>
                </select>
              </Field>
              <Field
                label="Minimum match score"
                hint="Only queue Saved jobs at or above this CV fit."
              >
                <input
                  type="number"
                  min="0"
                  max="100"
                  value={settings.autoApplyMinScore ?? 70}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      autoApplyMinScore: +e.target.value,
                    })
                  }
                />
              </Field>
              <Field
                label="Daily AI apply cap"
                hint="Counts autonomous/assist applications marked Applied today."
              >
                <select
                  value={Math.min(
                    10,
                    Math.max(1, settings.autoApplyDailyCap || settings.dailyTarget || 10),
                  )}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      autoApplyDailyCap: +e.target.value,
                    })
                  }
                >
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => (
                    <option key={n} value={n}>
                      {n} / day
                    </option>
                  ))}
                </select>
              </Field>
            </div>
            {(settings.autoApplyMode || "off") === "autonomous" && (
              <p className="fine-print">
                You are responsible for applications submitted in autonomous
                mode. Review ATS terms for each employer.
              </p>
            )}
            <Button type="submit" small disabled={busy}>
              Save preferences
            </Button>
          </form>
        </section>
        <section className="panel settings-section">
          <div className="panel-header">
            <div>
              <h2>Employer sources</h2>
              <p>
                Add boards by URL or slug — or generate the next 10 with AI.
                Discover also searches beyond your enabled list.
              </p>
            </div>
            <div className="discover-results-actions">
              <Button
                small
                secondary
                disabled={busy}
                onClick={async () => {
                  const result = await act("source.suggest", {
                    count: 10,
                    title: s.settings.discoveryTitle || "",
                    prompt: s.settings.discoveryPrompt || "",
                  });
                  if (result?.count)
                    notify(
                      `Added ${result.count} employer source${result.count === 1 ? "" : "s"}`,
                    );
                  else if (result)
                    notify("No new boards left to suggest — try pasting a URL.");
                }}
              >
                <Sparkles size={14} />
                Generate 10 with AI
              </Button>
              <Building2 size={19} />
            </div>
          </div>
          {s.sources.slice(0, sourceVisible).map((source) => (
            <div className="source-row" key={source.id}>
              <span className="mini-company">{initials(source.company)}</span>
              <div>
                <h4>{source.company}</h4>
                <small>
                  {source.provider} · {source.board}
                </small>
                {source.lastError && (
                  <p className="error-text">{source.lastError}</p>
                )}
                {source.lastRun && (
                  <small>Last scan {ago(source.lastRun)}</small>
                )}
              </div>
              <button
                className={`toggle ${source.enabled ? "on" : ""}`}
                aria-label={`${source.enabled ? "Disable" : "Enable"} ${source.company}`}
                aria-pressed={source.enabled}
                onClick={() => act("source.toggle", { id: source.id })}
              >
                <span />
              </button>
            </div>
          ))}
          {s.sources.length > SOURCE_PAGE && (
            <div className="source-pagination">
              <span>
                Showing {Math.min(sourceVisible, s.sources.length)} of{" "}
                {s.sources.length}
              </span>
              <div className="source-pagination-actions">
                {sourceVisible < s.sources.length && (
                  <button
                    type="button"
                    className="text-button"
                    onClick={() =>
                      setSourceVisible((n) =>
                        Math.min(n + SOURCE_PAGE, s.sources.length),
                      )
                    }
                  >
                    View more
                    {s.sources.length - sourceVisible > SOURCE_PAGE
                      ? ` (+${SOURCE_PAGE})`
                      : ` (+${s.sources.length - sourceVisible})`}
                  </button>
                )}
                {sourceVisible > SOURCE_PAGE && (
                  <button
                    type="button"
                    className="text-button"
                    onClick={() => setSourceVisible(SOURCE_PAGE)}
                  >
                    Show less
                  </button>
                )}
              </div>
            </div>
          )}
          <form
            id="source-add-form"
            className="form-stack source-form"
            onSubmit={async (e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const data = Object.fromEntries(new FormData(form));
              const result = await act("source.add", data);
              if (!result) return;
              const count = Number(result.count || 0);
              if (count > 0) {
                notify(
                  result.note
                    ? `${result.note} (${count} added)`
                    : `Added ${count} employer source${count === 1 ? "" : "s"}`,
                );
                form.reset();
              } else {
                notify(
                  result.note ||
                    "Could not create a source from that input.",
                );
              }
            }}
          >
            <Field
              label="Job or careers URL"
              hint="Paste Jobright, LinkedIn, Indeed, Greenhouse, or a company careers URL. We’ll add it and you can search jobs from that source."
            >
              <input
                name="url"
                placeholder="https://job-boards.greenhouse.io/… or linkedin.com/jobs/…"
              />
            </Field>
            <div className="source-form-actions">
              <Button
                type="button"
                small
                secondary
                disabled={busy}
                onClick={async () => {
                  const form = document.getElementById(
                    "source-add-form",
                  ) as HTMLFormElement | null;
                  if (!form) return;
                  const url = String(
                    new FormData(form).get("url") || "",
                  ).trim();
                  if (!url) {
                    notify("Paste a URL first, then Auto-pick.");
                    return;
                  }
                  const result = await act("source.resolve", {
                    url,
                    title: s.settings.discoveryTitle || "",
                  });
                  if (!result?.sources?.length) {
                    notify(
                      result?.note ||
                        "Couldn’t auto-pick from that URL.",
                    );
                    return;
                  }
                  const first = result.sources[0];
                  const company = form.elements.namedItem(
                    "company",
                  ) as HTMLInputElement | null;
                  const provider = form.elements.namedItem(
                    "provider",
                  ) as HTMLSelectElement | null;
                  const board = form.elements.namedItem(
                    "board",
                  ) as HTMLInputElement | null;
                  if (company) company.value = first.company || "";
                  if (provider) provider.value = first.provider || "";
                  if (board) board.value = first.board || "";
                  notify(
                    result.note ||
                      `Auto-picked ${first.company} (${first.provider}/${first.board})`,
                  );
                }}
              >
                <Wand2 size={14} />
                Auto-pick
              </Button>
              <Button secondary type="submit" small disabled={busy}>
                <Plus size={14} />
                Add source
              </Button>
            </div>
            <details className="source-advanced">
              <summary>Advanced (optional overrides)</summary>
              <div className="form-grid">
                <Field label="Company">
                  <input name="company" placeholder="Optional override" />
                </Field>
                <Field label="Provider">
                  <select name="provider" defaultValue="">
                    <option value="">Auto</option>
                    <option value="greenhouse">Greenhouse</option>
                    <option value="lever">Lever</option>
                    <option value="ashby">Ashby</option>
                  </select>
                </Field>
              </div>
              <Field
                label="Board identifier"
                hint="Only needed for manual adds — leave blank when using a URL."
              >
                <input
                  name="board"
                  pattern="[a-zA-Z0-9_-]*"
                  placeholder="optional"
                />
              </Field>
            </details>
          </form>
        </section>
        <section className="panel settings-section">
          <div className="panel-header">
            <h2>Career modes</h2>
            <Layers size={18} />
          </div>
          <select
            aria-label="Edit career mode"
            value={modeId}
            onChange={(e) => {
              setModeId(e.target.value);
              setEditingMode(null);
            }}
          >
            {s.modes.map((m) => (
              <option value={m.id} key={m.id}>
                {m.name}
              </option>
            ))}
          </select>
          {m && (
            <form
              className="form-stack source-form"
              onSubmit={(e) => {
                e.preventDefault();
                act(
                  "mode.save",
                  editingMode || m,
                  "Career mode saved and matches refreshed",
                );
              }}
            >
              <Field label="Target titles">
                <input
                  value={(editingMode || m).titles.join(", ")}
                  onChange={(e) =>
                    setEditingMode({
                      ...(editingMode || m),
                      titles: e.target.value
                        .split(",")
                        .map((t) => t.trim())
                        .filter(Boolean),
                    })
                  }
                />
              </Field>
              <MatchingSkills
                key={m.id}
                selected={(editingMode || m).keywords}
                suggestions={[
                  ...s.profile.skills,
                  ...s.modes.flatMap((mode) => mode.keywords),
                ]}
                disabled={busy}
                onChange={(keywords) =>
                  setEditingMode({ ...(editingMode || m), keywords })
                }
              />
              <div className="form-grid">
                {(["skills", "title", "evidence"] as const).map((k) => (
                  <Field key={k} label={`${k} weight (%)`}>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={
                        (editingMode || m).weights?.[k] ??
                        { skills: 60, title: 25, evidence: 15 }[k]
                      }
                      onChange={(e) =>
                        setEditingMode({
                          ...(editingMode || m),
                          weights: {
                            ...((editingMode || m).weights || {
                              skills: 60,
                              title: 25,
                              evidence: 15,
                            }),
                            [k]: +e.target.value,
                          },
                        })
                      }
                    />
                  </Field>
                ))}
              </div>
              <p className="fine-print">
                Weights must total 100. These affect fit scores, not
                eligibility.
              </p>
              <Button secondary type="submit" small disabled={busy}>
                Save career mode
              </Button>
            </form>
          )}
        </section>
      </div>
      <div>
        <section className="panel settings-section">
          <div className="panel-header">
            <h2>Connected accounts</h2>
            <Link2 size={18} />
          </div>
          {[
            ["Gmail", "Read-only recruitment inbox", s.gmailConnected],
            [
              "LinkedIn",
              "Basic identity & manual job imports",
              !!s.linkedinConnected,
            ],
            ["Indeed", "Job links & manual imports", false],
          ].map(([name, desc, connected]) => (
            <div className="integration-card" key={String(name)}>
              <div className={`integration-logo ${String(name).toLowerCase()}`}>
                {name === "Gmail" ? (
                  <Mail size={20} />
                ) : name === "LinkedIn" ? (
                  "in"
                ) : (
                  "i"
                )}
              </div>
              <div>
                <h4>{String(name)}</h4>
                <small>{String(desc)}</small>
              </div>
              {name === "Gmail" ? (
                <button
                  className="text-button purple-text"
                  onClick={() => {
                    if (DEMO)
                      notify("Connect Gmail after configuring the live API.");
                    else if (connected)
                      act("gmail.disconnect", {}, "Gmail disconnected");
                    else
                      void connectIntegration("gmail").catch((e) =>
                        notify(e.message),
                      );
                  }}
                >
                  {connected ? "Disconnect" : "Connect"}
                </button>
              ) : name === "LinkedIn" ? (
                <div className="linkedin-actions">
                  <button
                    className="text-button purple-text"
                    onClick={() => {
                      if (DEMO)
                        notify(
                          "Basic LinkedIn OAuth is available after configuring approved OpenID Connect credentials.",
                        );
                      else if (connected)
                        act("linkedin.disconnect", {}, "LinkedIn disconnected");
                      else
                        void connectIntegration("linkedin").catch((e) =>
                          notify(e.message),
                        );
                    }}
                  >
                    {connected ? "Disconnect" : "Connect"}
                  </button>
                  {connected && (
                    <button
                      className="text-button purple-text"
                      onClick={() =>
                        act(
                          "linkedin.import",
                          {},
                          "LinkedIn name and verified email imported. Work history remains reviewed separately.",
                        )
                      }
                    >
                      Import identity
                    </button>
                  )}
                </div>
              ) : (
                <Badge>Import</Badge>
              )}
            </div>
          ))}
          <p className="fine-print">
            Full LinkedIn and Indeed account sync depends on approved access.
            Import links without connecting an account.
          </p>
        </section>
        <section className="panel settings-section">
          <div className="panel-header">
            <h2>Your profile</h2>
            <ShieldCheck size={18} />
          </div>
          <p className="muted">{s.profile.country || "Work country not set"}</p>
          <p className="muted">{s.profile.timezone}</p>
          <Button secondary small onClick={onProfile}>
            Edit profile <ArrowUpRight size={13} />
          </Button>
        </section>
        <section className="panel settings-section">
          <div className="panel-header">
            <h2>Domains & email</h2>
            <Globe size={18} />
          </div>
          <p className="muted">
            Connect your portfolio domain and an app subdomain through your
            hosting provider. Professional inboxes require a separate email
            provider.
          </p>
          <div className="domain-example">
            <span>
              yourdomain.com <Globe size={13} />
            </span>
            <span>
              app.yourdomain.com <Monitor size={13} />
            </span>
          </div>
        </section>
        {!DEMO && <LogoutControl />}
      </div>
    </div>
  );
}
export { PublicPortfolio } from "../portfolio-view";

