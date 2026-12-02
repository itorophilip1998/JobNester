"use client";
import { useEffect, useRef, useState } from "react";
import {
  ExternalLink,
  FileText,
  ScanLine,
  Upload,
  Search,
  Check,
  Link2,
  Mail,
  Mic,
  MicOff,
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

type SpeechRec = {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  start: () => void;
  stop: () => void;
  onresult: ((ev: any) => void) | null;
  onerror: ((ev: any) => void) | null;
  onend: (() => void) | null;
};

function initialSearchNotes(saved: string) {
  const lines = saved
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const examples = [
    "senior ic, hybrid, strong typescript",
    "remote full stack react + node",
  ];
  return lines.every((line) =>
    examples.includes(line.replace(/\\$/, "").trimEnd().toLowerCase()),
  )
    ? ""
    : saved;
}

function searchNoteLinks(notes: string) {
  const candidates = notes.matchAll(
    /(?:^|[\s(<\["'])((?:https?:\/\/|www\.)[^\s<>"']+)/gi,
  );
  const links = new Map<string, URL>();
  for (const [, candidate] of candidates) {
    let address = candidate.replace(/[.,;!?\]}]+$/, "");
    let extraClosers = address.split(")").length - address.split("(").length;
    while (address.endsWith(")") && extraClosers > 0) {
      address = address.slice(0, -1).replace(/[.,;!?\]}]+$/, "");
      extraClosers -= 1;
    }
    try {
      const url = new URL(
        /^www\./i.test(address) ? `https://${address}` : address,
      );
      if (url.username || url.password) continue;
      links.set(url.href, url);
    } catch {
      // Incomplete URLs stay as plain text while the user is typing.
    }
  }
  return [...links.values()];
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
  const defaultTitle =
    settings.discoveryDefaultTitle ||
    settings.discoveryTitle ||
    DISCOVER_TITLE_PRESETS[0];
  const [title, setTitle] = useState(defaultTitle);
  const [workplace, setWorkplace] = useState<WorkplaceType>(
    settings.discoveryDefaultWorkplace ||
      settings.discoveryWorkplace ||
      "remote",
  );
  const [postedWithin, setPostedWithin] = useState<PostedWithin>(
    settings.discoveryPostedWithin || "7d",
  );
  const [prompt, setPrompt] = useState(() =>
    initialSearchNotes(settings.discoveryPrompt || ""),
  );
  const resumeInput = useRef<HTMLInputElement>(null);
  const recognitionRef = useRef<SpeechRec | null>(null);
  const [uploading, setUploading] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [saving, setSaving] = useState(false);
  const [listening, setListening] = useState(false);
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
  const resumeName = masterResume?.name || "Master Resume";
  const links = searchNoteLinks(prompt);

  useEffect(() => {
    if (!scanning) return;
    const id = window.setInterval(() => {
      setLoadStep((step) => Math.min(step + 1, LOADING_STEPS.length - 1));
    }, 1400);
    return () => window.clearInterval(id);
  }, [scanning]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        /* ignore */
      }
    };
  }, []);

  function toggleVoice() {
    const SR =
      typeof window !== "undefined"
        ? (window as any).SpeechRecognition ||
          (window as any).webkitSpeechRecognition
        : null;
    if (!SR) {
      notify("Voice isn’t supported in this browser.");
      return;
    }
    if (listening) {
      try {
        recognitionRef.current?.stop();
      } catch {
        /* ignore */
      }
      setListening(false);
      return;
    }
    const rec: SpeechRec = new SR();
    recognitionRef.current = rec;
    rec.continuous = false;
    rec.interimResults = true;
    rec.lang = "en-US";
    rec.onresult = (ev: any) => {
      let transcript = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++)
        transcript += ev.results[i][0]?.transcript || "";
      if (transcript.trim())
        setPrompt((prev) => `${prev} ${transcript}`.trim());
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    try {
      rec.start();
      setListening(true);
    } catch {
      notify("Could not start the microphone.");
      setListening(false);
    }
  }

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
        const text =
          String(extractedText || result.extractedText || "").trim() ||
          [portfolio.name, portfolio.headline, portfolio.bio]
            .filter(Boolean)
            .join("\n");
        if (text.length >= 40) {
          await act("resumeLibrary.create", {
            name: portfolio.resume?.name || file.name,
            sourceUrl: portfolio.resume?.url || "",
            plainText: text,
            makeDefault: true,
          });
        }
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
      setTitle(nextTitle);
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
                {[...new Set([...DISCOVER_TITLE_PRESETS, defaultTitle, title])].map(
                  (t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ),
                )}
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

          <div className="discover-search-options">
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
                  aria-pressed={workplace === w}
                  disabled={locked}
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
            <div className="discover-resume-card" aria-busy={uploading}>
              <span className="discover-resume-icon" aria-hidden="true">
                <FileText size={17} />
              </span>
              <div className="discover-resume-details">
                <strong>Matching resume</strong>
                <span title={hasResume ? resumeName : undefined}>
                  {hasResume ? resumeName : DEMO ? "TXT" : "PDF, DOCX, or TXT"}
                </span>
              </div>
              <Button
                small
                secondary
                disabled={locked}
                onClick={() => resumeInput.current?.click()}
              >
                <Upload size={14} aria-hidden="true" />
                {uploading
                  ? "Uploading…"
                  : hasResume
                    ? "Replace resume"
                    : "Upload resume"}
              </Button>
              <input
                ref={resumeInput}
                type="file"
                accept={DEMO ? ".txt" : ".pdf,.docx,.txt"}
                hidden
                disabled={locked}
                onChange={(e) => {
                  const file = e.currentTarget.files?.[0];
                  e.currentTarget.value = "";
                  if (file) void uploadResume(file);
                }}
              />
            </div>
          </div>

          <section className="discover-chatbot-hero">
            <div className="discover-chat-input">
              <textarea
                rows={5}
                aria-label="Search notes"
                value={prompt}
                disabled={locked}
                maxLength={4000}
                placeholder="Add search notes, paste a link, or tap the mic to speak"
                onChange={(e) => setPrompt(e.target.value)}
                onKeyDown={(e) => {
                  if (
                    e.key === "Enter" &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing
                  ) {
                    e.preventDefault();
                    if (!locked) void scan();
                  }
                }}
              />
              <div className="discover-chat-footer">
                {links.length > 0 && (
                  <ul
                    className="discover-prompt-links"
                    aria-label="Links in search notes"
                  >
                    {links.map((link) => (
                      <li key={link.href}>
                        <a
                          href={link.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          title={link.href}
                        >
                          <Link2 size={14} aria-hidden="true" />
                          <span>
                            {link.host}
                            {link.pathname === "/" ? "" : link.pathname}
                          </span>
                        </a>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="discover-chat-search">
                  <button
                    type="button"
                    className={`discover-chat-mic${listening ? " hot" : ""}`}
                    aria-label={listening ? "Stop voice" : "Voice input"}
                    disabled={locked}
                    onClick={toggleVoice}
                  >
                    {listening ? (
                      <MicOff size={15} aria-hidden="true" />
                    ) : (
                      <Mic size={15} aria-hidden="true" />
                    )}
                  </button>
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
