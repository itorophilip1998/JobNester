"use client";
import { useEffect, useState } from "react";
import {
  ExternalLink,
  FileText,
  ScanLine,
  Upload,
  Search,
  Check,
  Mail,
} from "lucide-react";
import {
  DISCOVER_TITLE_PRESETS,
  masterCvText,
  portfolioDefaults,
  type AppState,
  type Job,
  type PostedWithin,
  type WorkplaceType,
} from "@jobnester/core";
import { Badge, Button } from "../../ui/primitives";
import { apiFetch } from "../../api-client";

const API = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "";
const DEMO = !API;

const POSTED_OPTIONS: { value: PostedWithin; label: string }[] = [
  { value: "any", label: "Any time" },
  { value: "24h", label: "Past 24 hours" },
  { value: "3d", label: "Past 3 days" },
  { value: "7d", label: "Past week" },
  { value: "30d", label: "Past month" },
];

const LOADING_STEPS = [
  "Reading search intent",
  "Crawling job boards",
  "Cleaning listings",
  "Preparing preview",
] as const;

type CrawlJob = Job & { crawlKey?: string; alreadySaved?: boolean };

function resolveTitlePreset(title: string) {
  return (DISCOVER_TITLE_PRESETS as readonly string[]).includes(title)
    ? title
    : DISCOVER_TITLE_PRESETS[0];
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
  const initialTitle = settings.discoveryTitle || "Fullstack Engineer";
  const [title, setTitle] = useState(() => resolveTitlePreset(initialTitle));
  const [workplace, setWorkplace] = useState<WorkplaceType>(
    settings.discoveryWorkplace || "remote",
  );
  const [postedWithin, setPostedWithin] = useState<PostedWithin>(
    settings.discoveryPostedWithin || "7d",
  );
  const [prompt, setPrompt] = useState(settings.discoveryPrompt || "");
  const [uploading, setUploading] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadStep, setLoadStep] = useState(0);
  const [loadLabel, setLoadLabel] = useState("Preparing search…");
  const [showResults, setShowResults] = useState(false);
  const [crawlJobs, setCrawlJobs] = useState<CrawlJob[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [crawlStats, setCrawlStats] = useState<{
    crawled: number;
    cleaned: number;
  } | null>(null);
  const [error, setError] = useState("");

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

  useEffect(() => {
    if (!scanning) return;
    const id = window.setInterval(() => {
      setLoadStep((step) => Math.min(step + 1, LOADING_STEPS.length - 1));
    }, 1400);
    return () => window.clearInterval(id);
  }, [scanning]);

  async function uploadResume(file: File) {
    setUploading(true);
    setError("");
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
          headline: lines[1] || s.portfolio.headline || "Fullstack Engineer",
          bio: text.slice(0, 2000),
          resume: { url: "demo://resume", name: file.name },
        });
        await act("portfolio.save", portfolio);
        await act("discovery.save", {
          title,
          workplace,
          prompt,
          postedWithin,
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
          postedWithin,
          masterResume: {
            url: portfolio.resume?.url || "",
            name: portfolio.resume?.name || file.name,
            uploadedAt: new Date().toISOString(),
          },
        });
      }
      notify("Master Resume saved");
    } catch (e) {
      setError((e as Error).message);
      notify((e as Error).message);
    } finally {
      setUploading(false);
    }
  }

  async function scan() {
    setError("");
    setScanning(true);
    setShowResults(false);
    setCrawlJobs([]);
    setSelected(new Set());
    setCrawlStats(null);
    setLoadStep(0);
    setLoadLabel("Reading your search intent…");
    try {
      setLoadStep(1);
      setLoadLabel("Crawling Greenhouse, Lever, and Ashby boards…");
      const crawled = await act("discovery.crawl", {
        title,
        workplace,
        prompt,
        postedWithin,
        modeId,
      });
      if (!crawled) throw Error("Could not crawl job boards.");
      setLoadStep(2);
      setLoadLabel("Cleaning and deduping listings…");
      await new Promise((r) => setTimeout(r, DEMO ? 500 : 200));
      const nextTitle = crawled.title || title;
      const nextWorkplace = (crawled.workplace || workplace) as WorkplaceType;
      setTitle(resolveTitlePreset(nextTitle));
      setWorkplace(nextWorkplace);
      setLoadStep(3);
      setLoadLabel("Preparing your preview list…");
      const jobs: CrawlJob[] = Array.isArray(crawled.jobs) ? crawled.jobs : [];
      setCrawlJobs(jobs);
      setCrawlStats({
        crawled: Number(crawled.crawled || jobs.length),
        cleaned: Number(crawled.cleaned || jobs.length),
      });
      setSelected(
        new Set(
          jobs
            .filter((j) => !j.alreadySaved)
            .slice(0, 10)
            .map((j) => j.crawlKey || j.url),
        ),
      );
      setShowResults(true);
      if (jobs.length) {
        setError("");
        notify(`Crawled ${jobs.length} cleaned roles — select to save`);
      } else {
        const errors = Array.isArray(crawled.sourceErrors)
          ? crawled.sourceErrors
              .map((e: { company: string; message: string }) => e.company)
              .join(", ")
          : "";
        setError(
          errors
            ? `No cleaned matches from live boards (${errors} failed). Try another title or Posted = Any time.`
            : "No cleaned matches from live boards for this title/workplace/date window.",
        );
        notify("No crawl matches");
      }
      if (onReload) await onReload();
    } catch (e) {
      setError((e as Error).message);
      setShowResults(false);
      notify((e as Error).message);
    } finally {
      setScanning(false);
      setLoadStep(0);
    }
  }

  function toggleSelect(key: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleSelectAll() {
    const keys = crawlJobs
      .filter((j) => !j.alreadySaved)
      .map((j) => j.crawlKey || j.url);
    setSelected((prev) =>
      prev.size === keys.length ? new Set() : new Set(keys),
    );
  }

  async function saveSelected() {
    const picks = crawlJobs.filter((j) =>
      selected.has(j.crawlKey || j.url),
    );
    if (!picks.length) {
      setError("Select at least one job to save.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const body = await act(
        "discovery.keep",
        {
          jobs: picks.map((j) => ({
            company: j.company,
            title: j.title,
            location: j.location,
            url: j.url,
            description: j.description,
            remote: j.remote,
            workplaceType: j.workplaceType,
            countries: j.countries,
            worldwide: j.worldwide,
            salary: j.salary,
            salaryMin: j.salaryMin,
            employment: j.employment,
            technologies: j.technologies,
            contactEmail: j.contactEmail || "",
            source: j.source,
            sourceId: j.sourceId,
            postedAt: j.postedAt,
          })),
        },
        `Saved ${picks.length} jobs to Applications`,
      );
      if (!body) throw Error("Could not save selected jobs.");
      const saved = Array.isArray(body.savedIds) ? body.savedIds.length : picks.length;
      setCrawlJobs((jobs) =>
        jobs.map((j) =>
          selected.has(j.crawlKey || j.url)
            ? { ...j, alreadySaved: true }
            : j,
        ),
      );
      setSelected(new Set());
      notify(`Saved ${saved} jobs — open Applications to review`);
      if (onReload) await onReload();
    } catch (e) {
      setError((e as Error).message);
      notify((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  function fitOf(job: Job) {
    const m = job.matches[modeId];
    return m?.cvFit?.score ?? m?.score ?? 0;
  }

  const locked = scanning || uploading || busy || saving;
  const hasMatches = showResults && !scanning && crawlJobs.length > 0;

  return (
    <div className="discover-jobs discover-fill">
      {scanning && (
        <div className="discover-loading" role="status" aria-live="polite">
          <div className="discover-loading-card">
            <img src="/logo.png" alt="" width={48} height={48} />
            <h2>{loadLabel}</h2>
            <p>This can take a moment while boards and ranking finish.</p>
            <div className="discover-loading-bar" aria-hidden>
              <span
                style={{
                  width: `${((loadStep + 1) / LOADING_STEPS.length) * 100}%`,
                }}
              />
            </div>
            <ol className="discover-loading-steps">
              {LOADING_STEPS.map((step, i) => (
                <li
                  key={step}
                  className={
                    i < loadStep
                      ? "done"
                      : i === loadStep
                        ? "active"
                        : undefined
                  }
                >
                  {i < loadStep ? <Check size={14} /> : <span>{i + 1}</span>}
                  {step}
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}

      {!hasMatches && (
        <div className="discover-stage">
          <div className="discover-filter-row">
            <label className="discover-filter-box">
              <span>Job Title</span>
              <select
                value={title}
                disabled={locked}
                aria-label="Job title"
                onChange={(e) => setTitle(e.target.value)}
              >
                {DISCOVER_TITLE_PRESETS.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </label>
            <label className="discover-filter-box">
              <span>Date</span>
              <select
                value={postedWithin}
                disabled={locked}
                aria-label="Posted date"
                onChange={(e) => setPostedWithin(e.target.value as PostedWithin)}
              >
                {POSTED_OPTIONS.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div
            className="workplace-toggle discover-workplace-row"
            role="group"
            aria-label="Job type"
          >
            {(["remote", "hybrid", "onsite"] as const).map((w) => (
              <button
                key={w}
                type="button"
                className={workplace === w ? "active" : ""}
                disabled={locked}
                onClick={() => setWorkplace(w)}
              >
                {w === "remote" ? "Remote" : w === "hybrid" ? "Hybrid" : "Onsite"}
              </button>
            ))}
            <div className="discover-resume-inline">
              {hasResume ? (
                <>
                  <FileText size={11} />
                  <span title={masterResume?.name || "Master Resume"}>
                    {masterResume?.name || "Master Resume"}
                  </span>
                  <label className="text-button">
                    Replace
                    <input
                      type="file"
                      accept=".pdf,.docx,.txt"
                      hidden
                      disabled={locked}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        if (file) void uploadResume(file);
                      }}
                    />
                  </label>
                </>
              ) : (
                <label className="text-button">
                  <Upload size={11} />
                  Upload
                  <input
                    type="file"
                    accept=".pdf,.docx,.txt"
                    hidden
                    disabled={uploading}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void uploadResume(file);
                    }}
                  />
                </label>
              )}
            </div>
          </div>

          <section className="discover-chatbot-hero">
            <div className="discover-chat-input">
              <textarea
                rows={8}
                value={prompt}
                disabled={locked}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Message Discover — seniority, stack, constraints, must-haves…"
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void scan();
                  }
                }}
              />
              <div className="discover-chat-search">
                <Button disabled={locked} onClick={() => void scan()}>
                  {scanning ? (
                    <>
                      <ScanLine size={15} className="spin" />
                      Crawling…
                    </>
                  ) : (
                    <>
                      <Search size={15} />
                      Search
                    </>
                  )}
                </Button>
              </div>
            </div>
          </section>

          {error && <p className="error-text discover-error">{error}</p>}
        </div>
      )}

      {hasMatches && (
        <section className="panel discover-results">
          <div className="panel-header">
            <div>
              <h2>Crawled listings</h2>
              <p>
                {crawlStats
                  ? `Fetched ${crawlStats.crawled} · cleaned ${crawlStats.cleaned} · showing ${crawlJobs.length}`
                  : `${crawlJobs.length} cleaned roles`}
                . Select jobs to save into Applications.
              </p>
            </div>
            <div className="discover-results-actions">
              <Badge tone="purple">{selected.size} selected</Badge>
              <Button
                small
                secondary
                disabled={locked}
                onClick={() => {
                  setCrawlJobs([]);
                  setSelected(new Set());
                  setCrawlStats(null);
                  setShowResults(false);
                }}
              >
                New search
              </Button>
              <Button
                small
                secondary
                disabled={locked}
                onClick={toggleSelectAll}
              >
                Select all
              </Button>
              <Button
                small
                disabled={locked || selected.size === 0}
                onClick={() => void saveSelected()}
              >
                {saving ? "Saving…" : `Save ${selected.size || ""}`.trim()}
              </Button>
            </div>
          </div>
          <div className="discover-table-wrap">
            <table className="discover-table">
              <thead>
                <tr>
                  <th>
                    <span className="sr-only">Select</span>
                  </th>
                  <th>Job title</th>
                  <th>Company</th>
                  <th>JD</th>
                  <th>Email</th>
                  <th>Apply link</th>
                  <th>Fit</th>
                </tr>
              </thead>
              <tbody>
                {crawlJobs.map((job) => {
                  const key = job.crawlKey || job.url;
                  const fit = fitOf(job);
                  const email = job.contactEmail?.trim() || "";
                  return (
                    <tr key={key}>
                      <td>
                        <input
                          type="checkbox"
                          checked={selected.has(key)}
                          disabled={!!job.alreadySaved || locked}
                          aria-label={`Select ${job.title}`}
                          onChange={() => toggleSelect(key)}
                        />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="text-button discover-table-title"
                          onClick={() => onOpenJob(job)}
                        >
                          {job.title}
                        </button>
                        {job.alreadySaved && (
                          <Badge tone="green">Saved</Badge>
                        )}
                      </td>
                      <td>{job.company}</td>
                      <td>
                        <a
                          href={job.url}
                          target="_blank"
                          rel="noreferrer"
                          className="discover-table-link"
                        >
                          <ExternalLink size={13} />
                          View JD
                        </a>
                      </td>
                      <td>
                        {email ? (
                          <a
                            href={`mailto:${email}`}
                            className="discover-table-link"
                          >
                            <Mail size={13} />
                            {email}
                          </a>
                        ) : (
                          <span className="discover-table-muted">—</span>
                        )}
                      </td>
                      <td>
                        <a
                          href={job.url}
                          target="_blank"
                          rel="noreferrer"
                          className="discover-table-link"
                        >
                          <ExternalLink size={13} />
                          Open apply
                        </a>
                      </td>
                      <td>
                        <Badge tone={fit >= 80 ? "green" : "purple"}>
                          {fit}%
                        </Badge>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
