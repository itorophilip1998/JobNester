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
  Wand2,
  RefreshCw,
  Loader2,
  Building2,
  Plus,
} from "lucide-react";
import {
  DISCOVER_TITLE_PRESETS,
  DISCOVER_STUDIO_BATCH_LIMIT,
  clampDailyTarget,
  canonicalUrl,
  type StudioBatch,
  type StudioBatchItem,
  masterCvText,
  portfolioDefaults,
  type AppState,
  type Job,
  type PostedWithin,
  type WorkplaceType,
} from "@jobnester/core";
import { Badge, Button, Modal } from "../../ui/primitives";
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
  "Reading your title, notes, and filters",
  "Crawling employer boards",
  "Matching workplace & keywords",
  "Ranking & preparing results",
] as const;

type CrawlJob = Job & {
  crawlKey?: string;
  alreadySaved?: boolean;
  studioDraftId?: string;
};

const jobKey = (job: Job) => canonicalUrl(job.url);

function posting(job: Job) {
  return {
    company: job.company,
    title: job.title,
    location: job.location,
    url: job.url,
    description: job.description,
    remote: job.remote,
    workplaceType: job.workplaceType,
    countries: job.countries,
    worldwide: job.worldwide,
    salary: job.salary,
    salaryMin: job.salaryMin,
    employment: job.employment,
    technologies: job.technologies,
    contactEmail: job.contactEmail || "",
    source: job.source,
    sourceId: job.sourceId,
    postedAt: job.postedAt,
  };
}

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
  const [liveBatch, setLiveBatch] = useState<StudioBatch | null>(null);
  const [showBatchRows, setShowBatchRows] = useState(true);
  const [sourceResumeId, setSourceResumeId] = useState("");
  const [descriptionItem, setDescriptionItem] =
    useState<StudioBatchItem | null>(null);
  const [description, setDescription] = useState("");
  const [batchAction, setBatchAction] = useState(false);
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [pendingGenerate, setPendingGenerate] = useState<CrawlJob[] | null>(
    null,
  );
  const [selectedSourceIds, setSelectedSourceIds] = useState<Set<string>>(
    () =>
      new Set(
        (s.sources || []).filter((source) => source.enabled).map((x) => x.id),
      ),
  );
  const [sourceUrl, setSourceUrl] = useState("");
  const [addingSource, setAddingSource] = useState(false);
  const [showAllSources, setShowAllSources] = useState(false);
  const request = useRef<{ key: string; id: string } | null>(null);
  const knownSourceIds = useRef<Set<string>>(new Set());
  const sources = s.sources || [];
  const visibleSources = showAllSources ? sources : sources.slice(0, 8);
  const allSourcesSelected =
    sources.length > 0 && selectedSourceIds.size === sources.length;
  const batch = DEMO ? s.studioBatch : liveBatch;
  const batchActive = !!batch?.items.some(
    (item) => item.status === "queued" || item.status === "running",
  );
  const batchItems = new Map(
    batch?.items.map((item) => [jobKey(item.job), item]),
  );
  const library = s.resumeLibrary || [];
  const sourceId =
    sourceResumeId ||
    library.find((resume) => resume.isDefault)?.id ||
    library[0]?.id ||
    "";
  const displayJobs: CrawlJob[] =
    showResults && crawlJobs.length
      ? crawlJobs
      : showBatchRows
        ? batch?.items.map((item) => ({
            ...item.job,
            alreadySaved: item.saved,
            studioDraftId: item.draftId || undefined,
          })) || []
        : [];
  const batchLimit = clampDailyTarget(
    s.settings.dailyTarget ?? DISCOVER_STUDIO_BATCH_LIMIT,
  );
  const selectedJobs = displayJobs.filter((job) => selected.has(jobKey(job)));
  const unsavedSelected = selectedJobs.filter(
    (job) => !job.alreadySaved && !batchItems.get(jobKey(job))?.saved,
  );
  const savedSelected = selectedJobs.filter(
    (job) => job.alreadySaved || !!batchItems.get(jobKey(job))?.saved,
  );
  const regenerableSelected = selectedJobs.filter((job) => {
    const item = batchItems.get(jobKey(job));
    return !!(item?.draftId || job.studioDraftId);
  });
  const batchReady = batch?.items.filter((i) => i.status === "ready").length ?? 0;
  const batchWorking =
    batch?.items.filter(
      (i) => i.status === "queued" || i.status === "running",
    ).length ?? 0;
  const batchAttention =
    batch?.items.filter(
      (i) => i.status === "failed" || i.status === "needs-description",
    ).length ?? 0;
  const batchTotal = batch?.items.length ?? 0;
  const batchPct = batchTotal
    ? Math.round((batchReady / batchTotal) * 100)
    : 0;
  const allSelected =
    displayJobs.length > 0 &&
    displayJobs.every((job) => selected.has(jobKey(job)));

  useEffect(() => {
    if (DEMO) return;
    let cancelled = false;
    const read = async () => {
      try {
        const response = await apiFetch(
          `${API}/api/actions/studio.batch.status`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: "{}",
          },
        );
        if (response.ok) {
          const data = await response.json();
          if (!cancelled) setLiveBatch(data.batch);
        }
      } catch {
        // The next poll can recover an interrupted connection.
      }
    };
    void read();
    const timer = window.setInterval(read, batchActive ? 1500 : 15000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [batch?.id, batchActive]);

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

  // Drop removed sources; auto-select newly added boards (do not undo Unselect all).
  useEffect(() => {
    const ids = sources.map((source) => source.id);
    const known = new Set(ids);
    setSelectedSourceIds((prev) => {
      const next = new Set([...prev].filter((id) => known.has(id)));
      const firstLoad = knownSourceIds.current.size === 0;
      for (const source of sources) {
        if (knownSourceIds.current.has(source.id)) continue;
        if (firstLoad) {
          if (source.enabled) next.add(source.id);
        } else {
          next.add(source.id);
        }
      }
      return next;
    });
    knownSourceIds.current = known;
  }, [sources]);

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

  function toggleSource(id: string) {
    setSelectedSourceIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function selectAllSources() {
    setSelectedSourceIds(new Set(sources.map((source) => source.id)));
  }

  function unselectAllSources() {
    setSelectedSourceIds(new Set());
  }

  async function addSourceFromUrl() {
    const url = sourceUrl.trim();
    if (!url) {
      notify("Paste a careers or job board URL first.");
      return;
    }
    setAddingSource(true);
    setError("");
    try {
      const result = await act("source.add", { url });
      // act() already toasted transport/API failures when result is null.
      if (!result) {
        setError(
          "Could not reach the API to add that source. Try again in a moment.",
        );
        return;
      }
      const added = Array.isArray(result.sources) ? result.sources : [];
      if (!added.length && !(result.count > 0)) {
        const reason =
          result.note ||
          "Could not create a source from that URL. Try a Greenhouse, Lever, or Ashby board link.";
        setError(reason);
        notify(reason);
        return;
      }
      if (added.length) {
        setSelectedSourceIds((prev) => {
          const next = new Set(prev);
          for (const source of added) if (source?.id) next.add(source.id);
          return next;
        });
      }
      setSourceUrl("");
      notify(
        result.note ||
          `Added ${added[0]?.company || "employer source"} — selected for search`,
      );
      if (onReload) await onReload();
    } catch (e) {
      setError((e as Error).message);
      notify((e as Error).message);
    } finally {
      setAddingSource(false);
    }
  }

  async function scan() {
    setError("");
    if (!selectedSourceIds.size) {
      setError("Select at least one employer source before searching.");
      notify("Select at least one employer source before searching.");
      return;
    }
    setScanning(true);
    setShowResults(false);
    setShowBatchRows(false);
    setCrawlJobs([]);
    setSelected(new Set());
    setCrawlStats(null);
    setLoadStep(0);
    setLoadLabel("Reading your search intent…");
    try {
      setLoadStep(1);
      setLoadLabel(
        `Crawling ${selectedSourceIds.size} selected employer board${
          selectedSourceIds.size === 1 ? "" : "s"
        }…`,
      );
      const crawled = await act("discovery.crawl", {
        title,
        workplace,
        prompt,
        postedWithin,
        modeId,
        sourceIds: [...selectedSourceIds],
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
      const jobs: CrawlJob[] = Array.isArray(crawled.jobs)
        ? [
            ...new Map<string, CrawlJob>(
              crawled.jobs.map((job: CrawlJob) => [jobKey(job), job]),
            ).values(),
          ]
        : [];
      setCrawlJobs(jobs);
      setCrawlStats({
        crawled: Number(crawled.crawled || jobs.length),
        cleaned: Number(crawled.cleaned || jobs.length),
      });
      const limit = clampDailyTarget(
        s.settings.dailyTarget ?? DISCOVER_STUDIO_BATCH_LIMIT,
      );
      setSelected(
        new Set(
          jobs
            .filter((j) => !j.alreadySaved)
            .slice(0, limit)
            .map(jobKey),
        ),
      );
      setShowResults(true);
      if (jobs.length) {
        setError("");
        const unsavedCount = jobs.filter((j) => !j.alreadySaved).length;
        if (unsavedCount > 0) setShowSaveModal(true);
        notify(
          `Found ${jobs.length} role${jobs.length === 1 ? "" : "s"} — save before generating resumes`,
        );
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
      if (next.has(key)) {
        next.delete(key);
        return next;
      }
      if (next.size >= batchLimit) {
        notify(`Select up to ${batchLimit} jobs at a time (Settings).`);
        return prev;
      }
      next.add(key);
      return next;
    });
  }

  function toggleSelectAll() {
    if (allSelected) {
      setSelected(new Set());
      return;
    }
    setSelected(
      new Set(displayJobs.slice(0, batchLimit).map(jobKey)),
    );
    if (displayJobs.length > batchLimit) {
      notify(`Selected the top ${batchLimit} jobs (Settings limit).`);
    }
  }

  async function saveSelected(opts?: { promptGenerate?: boolean }) {
    if (!unsavedSelected.length) return;
    setSaving(true);
    setError("");
    const toSave = [...unsavedSelected];
    try {
      const result = await act("discovery.keep", {
        jobs: toSave.map(posting),
      });
      if (!result) throw Error("Could not save selected jobs.");
      const saved = new Set(toSave.map(jobKey));
      const justSaved = toSave.map((job) => ({
        ...job,
        alreadySaved: true,
      }));
      setCrawlJobs((jobs) =>
        jobs.map((job) =>
          saved.has(jobKey(job)) ? { ...job, alreadySaved: true } : job,
        ),
      );
      setLiveBatch(
        (current) =>
          current && {
            ...current,
            items: current.items.map((item) =>
              saved.has(jobKey(item.job)) ? { ...item, saved: true } : item,
            ),
          },
      );
      setSelected(new Set());
      setShowSaveModal(false);
      notify(
        `Saved ${result.savedIds?.length ?? saved.size} jobs to Applications`,
      );
      if (opts?.promptGenerate !== false && justSaved.length && sourceId) {
        setPendingGenerate(justSaved.slice(0, batchLimit));
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }

  async function startBatch(jobs: CrawlJob[], regenerate = false) {
    if (!sourceId || !jobs.length || batchAction || batchActive) return;
    const eligible = jobs
      .filter(
        (job) =>
          regenerate ||
          job.alreadySaved ||
          !!batchItems.get(jobKey(job))?.saved,
      )
      .slice(0, batchLimit);
    if (!eligible.length) {
      setError("Save selected jobs first, then generate resumes.");
      notify("Save selected jobs first, then generate resumes.");
      return;
    }
    if (eligible.length < jobs.length && !regenerate) {
      notify(
        `Generating ${eligible.length} saved job${eligible.length === 1 ? "" : "s"} (limit ${batchLimit}).`,
      );
    }
    setBatchAction(true);
    setError("");
    const key = JSON.stringify([
      sourceId,
      regenerate,
      ...eligible.map(jobKey).sort(),
    ]);
    if (request.current?.key !== key)
      request.current = { key, id: crypto.randomUUID() };
    try {
      const result = await act("studio.batch.start", {
        requestId: request.current.id,
        libraryResumeId: sourceId,
        jobs: eligible.map(posting),
        regenerate,
      });
      if (!result?.batch) throw Error("Could not start resume generation.");
      request.current = null;
      setLiveBatch(result.batch);
      setShowBatchRows(true);
      setShowResults(true);
      notify(
        regenerate
          ? `Regenerating ${eligible.length} resume${eligible.length === 1 ? "" : "s"}…`
          : "Resume batch started",
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBatchAction(false);
    }
  }

  async function retryBatchItem(
    item: StudioBatchItem,
    jd?: string,
    regenerate = false,
  ) {
    setBatchAction(true);
    setError("");
    // Optimistic: show this row as queued immediately.
    setLiveBatch((current) =>
      current
        ? {
            ...current,
            items: current.items.map((entry) =>
              entry.id === item.id
                ? {
                    ...entry,
                    status: "queued",
                    message: regenerate
                      ? "Regenerating resume…"
                      : "Queued for generation…",
                  }
                : entry,
            ),
          }
        : current,
    );
    setShowBatchRows(true);
    try {
      const result = await act("studio.batch.retry", {
        itemId: item.id,
        regenerate,
        ...(jd ? { description: jd.trim() } : {}),
      });
      if (!result?.batch) throw Error("Could not retry resume generation.");
      setLiveBatch(result.batch);
      setDescriptionItem(null);
      notify(regenerate ? "Regenerating resume…" : "Resume generation restarted");
    } catch (e) {
      setError((e as Error).message);
      notify((e as Error).message);
    } finally {
      setBatchAction(false);
    }
  }

  function fitOf(job: Job) {
    const m = job.matches[modeId];
    return m?.cvFit?.score ?? m?.score ?? 0;
  }

  const locked =
    scanning || uploading || busy || saving || batchAction || addingSource;
  const hasMatches = !scanning && displayJobs.length > 0;

  return (
    <div className="discover-jobs discover-fill">
      {scanning && (
        <div className="discover-loading" role="status" aria-live="polite">
          <div className="discover-loading-card">
            <div className="discover-loading-orb" aria-hidden>
              <span className="discover-loading-ring" />
              <span className="discover-loading-ring delay" />
              <img src="/logo.png" alt="" width={48} height={48} />
            </div>
            <h2>{loadLabel}</h2>
            <p>
              Searching with your title, workplace, date window, and notes —
              hang tight while boards are crawled and ranked.
            </p>
            <div className="discover-loading-bar" aria-hidden>
              <span
                className="discover-loading-bar-fill"
                style={{
                  width: `${((loadStep + 1) / LOADING_STEPS.length) * 100}%`,
                }}
              />
              <span className="discover-loading-bar-shine" />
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
                  {i < loadStep ? (
                    <Check size={14} />
                  ) : i === loadStep ? (
                    <span className="discover-loading-dot" />
                  ) : (
                    <span>{i + 1}</span>
                  )}
                  {step}
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}

      {!hasMatches && (
        <div className="discover-stage">
          {batch?.items.length && !scanning ? (
            <Button small secondary onClick={() => setShowBatchRows(true)}>
              View last resume batch
            </Button>
          ) : null}
          <div className="discover-filter-row">
            <label className="discover-filter-box">
              <span>Job Title</span>
              <select
                value={title}
                disabled={locked}
                aria-label="Job title"
                onChange={(e) => setTitle(e.target.value)}
              >
                {[
                  ...new Set([...DISCOVER_TITLE_PRESETS, defaultTitle, title]),
                ].map((t) => (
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
                onChange={(e) =>
                  setPostedWithin(e.target.value as PostedWithin)
                }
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

          <section
            className="discover-sources-panel"
            aria-label="Employer sources"
          >
            <div className="discover-sources-head">
              <div>
                <strong>
                  <Building2 size={15} aria-hidden="true" /> Employer sources
                </strong>
                <p>
                  {selectedSourceIds.size} of {sources.length} selected — search
                  crawls only what you pick.
                </p>
              </div>
              <div className="discover-sources-actions">
                <button
                  type="button"
                  className="text-button"
                  disabled={locked || !sources.length || allSourcesSelected}
                  onClick={selectAllSources}
                >
                  Select all
                </button>
                <button
                  type="button"
                  className="text-button"
                  disabled={locked || !selectedSourceIds.size}
                  onClick={unselectAllSources}
                >
                  Unselect all
                </button>
              </div>
            </div>
            {sources.length ? (
              <ul className="discover-source-list">
                {visibleSources.map((source) => {
                  const checked = selectedSourceIds.has(source.id);
                  return (
                    <li key={source.id}>
                      <button
                        type="button"
                        className={`discover-source-chip${checked ? " is-selected" : ""}`}
                        disabled={locked}
                        aria-pressed={checked}
                        onClick={() => toggleSource(source.id)}
                      >
                        <span
                          className={`discover-source-check${checked ? " on" : ""}`}
                          aria-hidden="true"
                        />
                        <span className="discover-source-chip-body">
                          <span className="discover-source-name">
                            {source.company}
                          </span>
                          <small>
                            {source.provider} · {source.board}
                          </small>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="muted discover-sources-empty">
                No boards yet — paste a careers URL below to add one.
              </p>
            )}
            {sources.length > 8 && (
              <button
                type="button"
                className="text-button"
                disabled={locked}
                onClick={() => setShowAllSources((v) => !v)}
              >
                {showAllSources
                  ? "Show less"
                  : `View more (+${sources.length - 8})`}
              </button>
            )}
            <div className="discover-source-add">
              <label className="discover-source-url-label" htmlFor="discover-source-url">
                Add source by URL
              </label>
              <div className="discover-source-url-row">
                <input
                  id="discover-source-url"
                  className="discover-source-url-input"
                  value={sourceUrl}
                  disabled={locked}
                  placeholder="https://job-boards.greenhouse.io/… or jobs.ashbyhq.com/…"
                  onChange={(e) => setSourceUrl(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      if (!locked) void addSourceFromUrl();
                    }
                  }}
                />
                <Button
                  secondary
                  disabled={locked || !sourceUrl.trim()}
                  onClick={() => void addSourceFromUrl()}
                >
                  {addingSource ? (
                    <>
                      <Loader2
                        className="studio-batch-spin"
                        size={14}
                        aria-hidden="true"
                      />
                      Saving…
                    </>
                  ) : (
                    <>
                      <Plus size={14} aria-hidden="true" />
                      Save
                    </>
                  )}
                </Button>
              </div>
              <p className="discover-source-url-hint">
                Use a Greenhouse, Lever, or Ashby board URL. Aggregators like
                Jobright/LinkedIn aren’t crawlable — paste the company apply
                link from a listing instead.
              </p>
            </div>
          </section>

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
              <h2>{showResults ? "Crawled listings" : "Resume batch"}</h2>
              <p>
                {crawlStats
                  ? `Fetched ${crawlStats.crawled} · cleaned ${crawlStats.cleaned} · showing ${crawlJobs.length}`
                  : `${displayJobs.length} jobs`}
                . Save to Applications first, then generate up to {batchLimit}{" "}
                resumes per batch.
              </p>
            </div>
            <div className="discover-results-actions">
              <Button
                small
                secondary
                disabled={locked}
                onClick={() => {
                  setCrawlJobs([]);
                  setSelected(new Set());
                  setCrawlStats(null);
                  setShowResults(false);
                  setShowBatchRows(false);
                }}
              >
                New search
              </Button>
            </div>
          </div>
          {error && <p className="error-text studio-batch-progress">{error}</p>}
          {batch && batchTotal > 0 && (
            <div
              className={`studio-batch-status${batchActive ? " is-active" : ""}`}
              role="status"
              aria-live="polite"
            >
              <div className="studio-batch-status-head">
                <div>
                  <strong>
                    {batchActive
                      ? "Generating resumes…"
                      : batchReady === batchTotal
                        ? "All resumes ready"
                        : "Resume batch"}
                  </strong>
                  <p>
                    {batchReady} of {batchTotal} ready
                    {batchWorking
                      ? ` · ${batchWorking} in progress`
                      : ""}
                    {batchAttention
                      ? ` · ${batchAttention} need attention`
                      : ""}
                  </p>
                </div>
                {batchActive && (
                  <Loader2
                    className="studio-batch-spin"
                    size={18}
                    aria-hidden="true"
                  />
                )}
              </div>
              <div
                className="studio-batch-meter"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={batchPct}
                role="progressbar"
              >
                <span style={{ width: `${batchPct}%` }} />
              </div>
              {batchActive && (
                <ul className="studio-batch-status-list">
                  {batch.items.map((item) => (
                    <li key={item.id} data-status={item.status}>
                      <span className="studio-batch-status-job">
                        {item.job.company} — {item.job.title}
                      </span>
                      <span className="studio-batch-status-state">
                        {(item.status === "queued" ||
                          item.status === "running") && (
                          <Loader2
                            className="studio-batch-spin"
                            size={12}
                            aria-hidden="true"
                          />
                        )}
                        {item.status === "queued"
                          ? "Queued"
                          : item.status === "running"
                            ? "Generating"
                            : item.status === "ready"
                              ? "Ready"
                              : item.status === "needs-description"
                                ? "Needs JD"
                                : "Failed"}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <div className="discover-table-wrap">
            <table className="discover-table">
              <thead>
                <tr>
                  <th>
                    <input
                      type="checkbox"
                      aria-label="Select all jobs"
                      checked={allSelected}
                      ref={(input) => {
                        if (input)
                          input.indeterminate =
                            !allSelected && selectedJobs.length > 0;
                      }}
                      disabled={locked}
                      onChange={toggleSelectAll}
                    />
                  </th>
                  <th>Job title</th>
                  <th>Company</th>
                  <th>JD</th>
                  <th>Email</th>
                  <th>Apply link</th>
                  <th>Fit</th>
                  <th>Resume</th>
                </tr>
              </thead>
              <tbody>
                {displayJobs.map((job) => {
                  const key = jobKey(job);
                  const item = batchItems.get(key);
                  const draftId =
                    item?.draftId || (!item ? job.studioDraftId : undefined);
                  const isSaved = item?.saved || job.alreadySaved;
                  const fit = fitOf(job);
                  const email = job.contactEmail?.trim() || "";
                  return (
                    <tr key={key}>
                      <td>
                        <input
                          type="checkbox"
                          checked={selected.has(key)}
                          disabled={locked}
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
                        {isSaved && <Badge tone="green">Saved</Badge>}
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
                      <td className="studio-batch-cell">
                        {item?.status === "queued" ||
                        item?.status === "running" ? (
                          <div className="studio-batch-row-progress">
                            <Loader2
                              className="studio-batch-spin"
                              size={14}
                              aria-hidden="true"
                            />
                            <div>
                              <Badge tone="purple">
                                {item.status === "queued"
                                  ? "Queued"
                                  : "Generating"}
                              </Badge>
                              {item.message ? (
                                <small>{item.message}</small>
                              ) : (
                                <small>
                                  {item.status === "queued"
                                    ? "Waiting in queue…"
                                    : "Tailoring resume to JD…"}
                                </small>
                              )}
                            </div>
                          </div>
                        ) : item?.status === "failed" ? (
                          <>
                            <span title={item.message}>Failed</span>
                            <Button
                              small
                              secondary
                              disabled={locked || batchActive}
                              onClick={() => void retryBatchItem(item)}
                            >
                              <RefreshCw size={12} aria-hidden="true" /> Retry
                            </Button>
                            {draftId && (
                              <a
                                className="btn secondary small"
                                href={`/studio?draft=${encodeURIComponent(draftId)}`}
                                target="_blank"
                                rel="noopener noreferrer"
                              >
                                <ExternalLink size={12} aria-hidden="true" />{" "}
                                View previous
                              </a>
                            )}
                          </>
                        ) : draftId ? (
                          <div className="studio-batch-ready-actions">
                            <a
                              className="btn small"
                              href={`/studio?draft=${encodeURIComponent(draftId)}`}
                              target="_blank"
                              rel="noopener noreferrer"
                            >
                              <ExternalLink size={12} aria-hidden="true" /> View
                              resume
                            </a>
                            <Button
                              small
                              secondary
                              disabled={locked || batchActive || !sourceId}
                              onClick={() =>
                                item
                                  ? void retryBatchItem(item, undefined, true)
                                  : void startBatch([job], true)
                              }
                            >
                              <RefreshCw size={12} aria-hidden="true" />{" "}
                              Regenerate
                            </Button>
                          </div>
                        ) : item?.status === "needs-description" ? (
                          <button
                            type="button"
                            className="text-button"
                            disabled={locked}
                            onClick={() => {
                              setDescription("");
                              setDescriptionItem(item);
                            }}
                          >
                            Add job description
                          </button>
                        ) : (
                          <span className="discover-table-muted">
                            No resume
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {selectedJobs.length > 0 && (
            <div
              className="studio-batch-bar"
              aria-label="Selected jobs actions"
            >
              <Badge tone="purple">
                {selectedJobs.length}/{batchLimit} selected
              </Badge>
              <select
                aria-label="Source resume"
                value={sourceId}
                disabled={locked}
                onChange={(e) => setSourceResumeId(e.target.value)}
              >
                {!library.length && (
                  <option value="">Upload a source resume in Studio</option>
                )}
                {library.map((resume) => (
                  <option value={resume.id} key={resume.id}>
                    {resume.name}
                  </option>
                ))}
              </select>
              <Button
                secondary
                small
                disabled={locked || !unsavedSelected.length}
                onClick={() => void saveSelected()}
              >
                {saving ? "Saving…" : "Save selected"}
              </Button>
              <Button
                small
                disabled={
                  locked ||
                  batchActive ||
                  !sourceId ||
                  !savedSelected.length ||
                  unsavedSelected.length > 0
                }
                onClick={() => void startBatch(savedSelected)}
              >
                <Wand2 size={14} aria-hidden="true" /> Generate resumes
              </Button>
              <Button
                small
                secondary
                disabled={
                  locked ||
                  batchActive ||
                  !sourceId ||
                  !regenerableSelected.length
                }
                onClick={() => void startBatch(regenerableSelected, true)}
              >
                <RefreshCw size={14} aria-hidden="true" /> Regenerate
                {regenerableSelected.length
                  ? ` (${regenerableSelected.length})`
                  : ""}
              </Button>
              {unsavedSelected.length > 0 && (
                <span className="discover-table-muted">
                  Save {unsavedSelected.length} job
                  {unsavedSelected.length === 1 ? "" : "s"} before generating
                </span>
              )}
              {batchActive && (
                <span className="discover-table-muted studio-batch-bar-live">
                  <Loader2
                    className="studio-batch-spin"
                    size={12}
                    aria-hidden="true"
                  />
                  {batchWorking} working · {batchReady}/{batchTotal} ready
                </span>
              )}
            </div>
          )}
        </section>
      )}
      {descriptionItem && (
        <Modal
          title="Add job description"
          onClose={() => setDescriptionItem(null)}
        >
          <form
            className="form-stack"
            onSubmit={(event) => {
              event.preventDefault();
              void retryBatchItem(descriptionItem, description);
            }}
          >
            <textarea
              aria-label="Full job description"
              rows={8}
              maxLength={50000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
            {error && <p className="error-text">{error}</p>}
            <Button
              type="submit"
              disabled={locked || description.trim().length < 80}
            >
              Generate resume
            </Button>
          </form>
        </Modal>
      )}
      {showSaveModal && unsavedSelected.length > 0 && (
        <Modal
          title="Save jobs"
          description={`Save ${unsavedSelected.length} selected job${
            unsavedSelected.length === 1 ? "" : "s"
          } to Applications, then generate tailored resumes.`}
          onClose={() => setShowSaveModal(false)}
        >
          <div className="form-stack">
            <p className="muted">
              Up to {batchLimit} jobs per batch (Settings). You can adjust the
              selection in the table before saving.
            </p>
            {error && <p className="error-text">{error}</p>}
            <div className="form-actions-row">
              <Button
                secondary
                disabled={locked || saving}
                onClick={() => setShowSaveModal(false)}
              >
                Dismiss
              </Button>
              <Button
                disabled={locked || saving || !unsavedSelected.length}
                onClick={() => void saveSelected({ promptGenerate: true })}
              >
                {saving ? "Saving…" : "Save jobs"}
              </Button>
            </div>
          </div>
        </Modal>
      )}
      {pendingGenerate && pendingGenerate.length > 0 && (
        <Modal
          title="Generate resumes for all"
          description={`Create tailored resumes for ${pendingGenerate.length} saved job${
            pendingGenerate.length === 1 ? "" : "s"
          }.`}
          onClose={() => setPendingGenerate(null)}
        >
          <div className="form-stack">
            {!sourceId && (
              <p className="error-text">
                Upload or select a source resume in Studio before generating.
              </p>
            )}
            {error && <p className="error-text">{error}</p>}
            <div className="form-actions-row">
              <Button
                secondary
                disabled={locked || batchAction}
                onClick={() => setPendingGenerate(null)}
              >
                Later
              </Button>
              <Button
                disabled={
                  locked ||
                  batchAction ||
                  batchActive ||
                  !sourceId ||
                  !pendingGenerate.length
                }
                onClick={() => {
                  const jobs = pendingGenerate;
                  setPendingGenerate(null);
                  void startBatch(jobs);
                }}
              >
                <Wand2 size={14} aria-hidden="true" />{" "}
                {batchAction ? "Starting…" : "Generate resumes"}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
