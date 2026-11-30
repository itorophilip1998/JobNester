"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ExternalLink,
  FileText,
  MapPin,
  ScanLine,
  Upload,
  Bookmark,
  EyeOff,
  Send,
} from "lucide-react";
import {
  jobWorkplace,
  masterCvText,
  portfolioDefaults,
  rankDiscoverJobs,
  type AppState,
  type Job,
  type WorkplaceType,
} from "@jobnester/core";
import { Badge, Button } from "../../ui/primitives";
import { apiFetch } from "../../api-client";

const API = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "";
const DEMO = !API;

type ChatMsg = {
  id: string;
  role: "assistant" | "user" | "system";
  text: string;
};

const QUICK_OPTIONS: {
  label: string;
  title?: string;
  workplace?: WorkplaceType;
  prompt?: string;
}[] = [
  {
    label: "Remote Full Stack",
    title: "Full Stack Engineer",
    workplace: "remote",
    prompt: "Remote full stack React + Node",
  },
  {
    label: "Hybrid senior",
    title: "Senior Full Stack Engineer",
    workplace: "hybrid",
    prompt: "Senior IC, hybrid, strong TypeScript",
  },
  {
    label: "Onsite backend",
    title: "Backend Engineer",
    workplace: "onsite",
    prompt: "Backend APIs, PostgreSQL, onsite",
  },
  {
    label: "React + Node",
    prompt: "Must have React and Node.js",
  },
  {
    label: "$140k+",
    prompt: "Target compensation $140k+ USD",
  },
  {
    label: "Async culture",
    prompt: "Prefer async remote-friendly teams",
  },
];

function uid() {
  return crypto.randomUUID();
}

export function DiscoverJobs({
  s,
  modeId,
  busy,
  notify,
  act,
  onOpenJob,
  onReload,
}: {
  s: AppState;
  modeId: string;
  busy: boolean;
  notify: (msg: string) => void;
  act: (action: string, data?: any, success?: string) => Promise<any>;
  onOpenJob: (job: Job) => void;
  onReload?: () => Promise<void>;
}) {
  const settings = s.settings;
  const [title, setTitle] = useState(
    settings.discoveryTitle || "Full Stack Engineer",
  );
  const [workplace, setWorkplace] = useState<WorkplaceType>(
    settings.discoveryWorkplace || "remote",
  );
  const [prompt, setPrompt] = useState(settings.discoveryPrompt || "");
  const [uploading, setUploading] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [showResults, setShowResults] = useState(false);
  const [resultIds, setResultIds] = useState<string[]>([]);
  const [messages, setMessages] = useState<ChatMsg[]>([
    {
      id: uid(),
      role: "assistant",
      text: "Upload your resume, pick a role, then hit Scan. I’ll return your top 10 closest jobs when the scan finishes.",
    },
  ]);
  const threadRef = useRef<HTMLDivElement>(null);

  const masterResume =
    settings.masterResume ||
    (s.portfolio.resume
      ? {
          url: s.portfolio.resume.url,
          name: s.portfolio.resume.name,
          uploadedAt: "",
        }
      : null);
  const hasResume =
    !!masterResume?.url ||
    masterCvText(portfolioDefaults(s.portfolio)).trim().length >= 40;

  const appliedIds = useMemo(
    () =>
      new Set(s.applications.filter((a) => a.appliedAt).map((a) => a.jobId)),
    [s.applications],
  );

  const ranked = useMemo(() => {
    if (!showResults) return [];
    const fromIds = resultIds
      .map((id) => s.jobs.find((j) => j.id === id))
      .filter((j): j is Job => !!j && !appliedIds.has(j.id));
    if (fromIds.length) return fromIds.slice(0, 10);
    return rankDiscoverJobs(s.jobs, {
      modeId,
      workplace,
      title,
      appliedJobIds: appliedIds,
      limit: 10,
    });
  }, [
    showResults,
    resultIds,
    s.jobs,
    modeId,
    workplace,
    title,
    appliedIds,
  ]);

  useEffect(() => {
    threadRef.current?.scrollTo({
      top: threadRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages, scanning, showResults, ranked.length]);

  function push(role: ChatMsg["role"], text: string) {
    setMessages((m) => [...m, { id: uid(), role, text }]);
  }

  async function pollTask(taskId: string) {
    const started = Date.now();
    while (Date.now() - started < 120000) {
      if (DEMO) {
        await new Promise((r) => setTimeout(r, 800));
        return "completed";
      }
      const r = await apiFetch(`${API}/api/tasks/${taskId}`, {
        credentials: "include",
      });
      if (!r.ok) throw Error("Could not check scan progress.");
      const task = await r.json();
      if (task.status === "completed") return "completed";
      if (task.status === "failed")
        throw Error(task.message || "Scan failed. Try again.");
      await new Promise((r) => setTimeout(r, 1500));
      if (onReload) await onReload();
    }
    throw Error("Scan is taking too long. Check sources and try again.");
  }

  async function uploadResume(file: File) {
    setUploading(true);
    push("user", `Uploaded resume: ${file.name}`);
    push("assistant", "Saving this as your Master Resume…");
    try {
      if (DEMO) {
        if (!/\.txt$/i.test(file.name))
          throw Error("Use a TXT resume in demo mode.");
        const text = await file.text();
        const lines = text
          .split(/\n/)
          .map((x) => x.trim())
          .filter(Boolean);
        const portfolio = portfolioDefaults({
          ...s.portfolio,
          name: lines[0] || s.portfolio.name || "Your name",
          headline: lines[1] || s.portfolio.headline || "Full Stack Engineer",
          bio: text.slice(0, 2000),
          resume: { url: "demo://resume", name: file.name },
        });
        await act("portfolio.save", portfolio);
        await act("discovery.save", {
          title,
          workplace,
          prompt,
          masterResume: {
            url: "demo://resume",
            name: file.name,
            uploadedAt: new Date().toISOString(),
          },
        });
      } else {
        const form = new FormData();
        form.append("file", file);
        const response = await apiFetch(`${API}/api/portfolio/from-cv`, {
          method: "POST",
          body: form,
        });
        const result = await response.json();
        if (!response.ok)
          throw Error(result.message || "Could not import this resume.");
        const { reviewRequired, extractedText, ...fields } = result;
        const portfolio = portfolioDefaults({
          ...s.portfolio,
          ...fields,
          resume: fields.resume || {
            url: result.resume?.url,
            name: file.name,
          },
        });
        await act("portfolio.save", portfolio);
        await act("discovery.save", {
          title,
          workplace,
          prompt,
          masterResume: {
            url: portfolio.resume?.url || "",
            name: portfolio.resume?.name || file.name,
            uploadedAt: new Date().toISOString(),
          },
        });
      }
      push(
        "assistant",
        "Resume saved to your profile. Pick options below or type what you want, then hit Scan.",
      );
      notify("Master Resume saved");
    } catch (e) {
      push("assistant", (e as Error).message);
    } finally {
      setUploading(false);
    }
  }

  function applyOption(opt: (typeof QUICK_OPTIONS)[number]) {
    if (opt.title) setTitle(opt.title);
    if (opt.workplace) setWorkplace(opt.workplace);
    if (opt.prompt)
      setPrompt((p) => (p.trim() ? `${p.trim()}\n${opt.prompt}` : opt.prompt!));
    push("user", opt.label);
    push(
      "assistant",
      `Got it — ${opt.title || title} · ${(opt.workplace || workplace).replace(/^./, (c) => c.toUpperCase())}. Add more detail or hit Scan.`,
    );
  }

  async function scan() {
    if (!hasResume) {
      push("assistant", "Upload your Master Resume before scanning.");
      return;
    }
    setScanning(true);
    setShowResults(false);
    setResultIds([]);
    const summary = `${title} · ${workplace} · ${prompt.trim() || "no extra notes"}`;
    push("user", summary);
    push("assistant", "Scanning job boards for your closest matches…");
    try {
      const started = await act("discovery.search", {
        title,
        workplace,
        prompt,
        modeId,
      });
      if (!started) throw Error("Could not start scan.");
      const nextTitle = started.title || title;
      const nextWorkplace = (started.workplace || workplace) as WorkplaceType;
      setTitle(nextTitle);
      setWorkplace(nextWorkplace);

      if (started.taskId || started.pending) {
        if (started.taskId) await pollTask(started.taskId);
        else if (DEMO) await new Promise((r) => setTimeout(r, 900));
        push("assistant", "Scan finished. Ranking your top 10…");
      } else {
        push(
          "assistant",
          "No board scan needed right now. Ranking roles already in your workspace…",
        );
        if (DEMO) await new Promise((r) => setTimeout(r, 600));
      }

      if (onReload) await onReload();
      const rankedBody = await act("discovery.rank", {
        title: nextTitle,
        workplace: nextWorkplace,
        modeId,
      });
      if (!rankedBody) throw Error("Could not rank matches.");
      const ids: string[] = Array.isArray(rankedBody.jobIds)
        ? rankedBody.jobIds
        : [];
      setResultIds(ids);
      setShowResults(true);
      push(
        "assistant",
        ids.length
          ? `Here are your top ${ids.length} closest jobs. Apply opens the listing and hides it from Discover.`
          : "Scan finished, but I couldn’t find close matches yet. Add employer sources in Settings or broaden your prompt.",
      );
      notify(ids.length ? `Found ${ids.length} matches` : "No matches yet");
    } catch (e) {
      push("assistant", (e as Error).message);
      setShowResults(false);
    } finally {
      setScanning(false);
    }
  }

  async function apply(job: Job) {
    window.open(job.url, "_blank", "noopener,noreferrer");
    const ok = await act(
      "job.apply",
      { id: job.id },
      "Marked applied — removed from Discover",
    );
    if (ok) {
      setResultIds((ids) => ids.filter((id) => id !== job.id));
      push("assistant", `Marked applied at ${job.company}. It’s off Discover now.`);
    }
  }

  function fitOf(job: Job) {
    const m = job.matches[modeId];
    return m?.cvFit?.score ?? m?.score ?? 0;
  }

  function reasonOf(job: Job) {
    return job.matches[modeId]?.cvFit?.reasons?.[0] || "";
  }

  return (
    <div className="discover-jobs discover-chat">
      <div className="page-title">
        <div className="eyebrow">
          <span className="status-dot" />
          DISCOVER JOBS
        </div>
        <h1>
          Chat your search. Scan for the closest fits.
          <span className="heading-dot">.</span>
        </h1>
      </div>

      <section className="panel discover-chat-shell">
        <div className="discover-resume-bar">
          {hasResume ? (
            <div className="discover-resume-selected">
              <FileText size={16} />
              <div>
                <strong>{masterResume?.name || "Master Resume"}</strong>
                <p>On your profile · used for every scan</p>
              </div>
              <label className="btn secondary small">
                <Upload size={13} />
                Replace
                <input
                  type="file"
                  accept=".pdf,.docx,.txt"
                  hidden
                  disabled={uploading || scanning}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void uploadResume(file);
                  }}
                />
              </label>
            </div>
          ) : (
            <label className="upload-zone">
              <Upload size={22} />
              <div>
                <strong>Upload Master Resume to start</strong>
                <p>Required · PDF, DOCX, or TXT</p>
              </div>
              <input
                type="file"
                accept=".pdf,.docx,.txt"
                aria-label="Upload Master Resume"
                disabled={uploading}
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void uploadResume(file);
                }}
              />
            </label>
          )}
        </div>

        <div className="discover-chat-thread" ref={threadRef}>
          {messages.map((m) => (
            <div key={m.id} className={`discover-bubble ${m.role}`}>
              <p>{m.text}</p>
            </div>
          ))}
          {scanning && (
            <div className="discover-bubble assistant scanning">
              <span className="discover-scan-dot" />
              <span className="discover-scan-dot" />
              <span className="discover-scan-dot" />
              <p>Scanning… results appear when this finishes.</p>
            </div>
          )}
        </div>

        <div className="discover-quick-options" aria-label="Quick options">
          {QUICK_OPTIONS.map((opt) => (
            <button
              key={opt.label}
              type="button"
              className="discover-chip"
              disabled={scanning || uploading}
              onClick={() => applyOption(opt)}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="discover-chat-controls">
          <div className="discover-pref-row">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Full Stack Engineer"
              aria-label="Job title"
              disabled={scanning}
            />
            <div className="workplace-toggle" role="group" aria-label="Job type">
              {(["remote", "hybrid", "onsite"] as const).map((w) => (
                <button
                  key={w}
                  type="button"
                  className={workplace === w ? "active" : ""}
                  disabled={scanning}
                  onClick={() => setWorkplace(w)}
                >
                  {w === "remote"
                    ? "Remote"
                    : w === "hybrid"
                      ? "Hybrid"
                      : "Onsite"}
                </button>
              ))}
            </div>
          </div>
          <div className="discover-compose-row">
            <textarea
              rows={3}
              value={prompt}
              disabled={scanning}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="Tell me what you want in the role…"
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void scan();
                }
              }}
            />
            <Button
              disabled={!hasResume || scanning || busy || uploading}
              onClick={() => void scan()}
            >
              {scanning ? (
                <>
                  <ScanLine size={15} className="spin" />
                  Scanning…
                </>
              ) : (
                <>
                  <Send size={15} />
                  Scan
                </>
              )}
            </Button>
          </div>
        </div>
      </section>

      {showResults && (
        <section className="panel job-list discover-results">
          <div className="panel-header">
            <div>
              <h2>Scan results</h2>
              <p>Top {ranked.length} closest unapplied roles</p>
            </div>
            <Badge tone="purple">{ranked.length}/10</Badge>
          </div>
          {ranked.length ? (
            ranked.map((job) => {
              const fit = fitOf(job);
              const reason = reasonOf(job);
              return (
                <article className="job-card discover-card" key={job.id}>
                  <div className="job-main">
                    <div className="job-heading">
                      <button
                        className="text-button job-title"
                        onClick={() => onOpenJob(job)}
                      >
                        {job.title}
                      </button>
                      <Badge tone={fit >= 80 ? "green" : "purple"}>
                        {fit}% fit
                      </Badge>
                    </div>
                    <div className="job-meta">
                      <span className="company-name">{job.company}</span>
                      <span>·</span>
                      <span>
                        <MapPin size={12} />
                        {job.location}
                      </span>
                      <span>·</span>
                      <Badge>
                        {jobWorkplace(job) === "remote"
                          ? "Remote"
                          : jobWorkplace(job) === "hybrid"
                            ? "Hybrid"
                            : "Onsite"}
                      </Badge>
                    </div>
                    {reason && <p className="cv-fit-reason">{reason}</p>}
                    <div className="job-tags">
                      {job.technologies.slice(0, 5).map((t) => (
                        <span key={t}>{t}</span>
                      ))}
                    </div>
                    <a
                      className="discover-apply-link"
                      href={job.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {job.url}
                    </a>
                  </div>
                  <div className="job-right discover-card-actions">
                    <Button onClick={() => void apply(job)}>
                      <ExternalLink size={14} />
                      Apply
                    </Button>
                    <button
                      className="icon-btn"
                      aria-label="Save job"
                      onClick={() =>
                        void act("job.save", { id: job.id }, "Job saved")
                      }
                    >
                      <Bookmark size={16} />
                    </button>
                    <button
                      className="icon-btn"
                      aria-label="Hide job"
                      onClick={() =>
                        void act("job.hide", { id: job.id }, "Job hidden")
                      }
                    >
                      <EyeOff size={16} />
                    </button>
                  </div>
                </article>
              );
            })
          ) : (
            <div className="empty">
              <h3>No close matches</h3>
              <p>
                Try another option chip, broaden your notes, or add sources in
                Settings.
              </p>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
