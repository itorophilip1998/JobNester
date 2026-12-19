"use client";
import { useMemo, useState } from "react";
import {
  ArrowLeft,
  ArrowUpRight,
  BriefcaseBusiness,
  CalendarDays,
  CheckCircle2,
  ExternalLink,
  MapPin,
  MessageSquare,
  Plus,
  Search,
  Sparkles,
} from "lucide-react";
import {
  stages,
  type AppState,
  type Application,
  type Job,
  type Stage,
} from "@jobnester/core";
import { Badge, Button, Empty } from "../../ui/primitives";
import {
  applyLinkDataAttrs,
  applyQueueFrom,
  handoffApplyToExtension,
  type ApplyHandoff,
} from "../../extension-detect";

export { ApplicationForm } from "./ApplicationForm";

/** Primary pipeline buckets shown as hub cards. */
export const APPLICATION_HUB_STAGES = [
  "Saved",
  "Applied",
  "Interviewing",
  "Offer",
] as const satisfies readonly Stage[];

type HubStage = (typeof APPLICATION_HUB_STAGES)[number];

const HUB_META: Record<
  HubStage,
  { blurb: string; icon: typeof BriefcaseBusiness }
> = {
  Saved: {
    blurb: "Roles you’ve bookmarked and are getting ready to apply.",
    icon: BriefcaseBusiness,
  },
  Applied: {
    blurb: "Applications already submitted — skip these when applying again.",
    icon: CheckCircle2,
  },
  Interviewing: {
    blurb: "Active conversations and interview loops in progress.",
    icon: MessageSquare,
  },
  Offer: {
    blurb: "Offers on the table — compare and decide.",
    icon: Sparkles,
  },
};

function initials(company: string) {
  return company
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || "")
    .join("");
}

type Row = { app: Application; job: Job };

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

export function ApplicationsPanel({
  s,
  onOpenApplication,
  onFindJob,
  onStartAiApply,
  aiApplyBusy,
}: {
  s: AppState;
  onOpenApplication: (job: Job) => void;
  onFindJob: () => void;
  onStartAiApply?: () => void | Promise<void>;
  aiApplyBusy?: boolean;
}) {
  const [hubStage, setHubStage] = useState<Stage | null>(null);
  const [stageFilter, setStageFilter] = useState<Stage | "All">("All");
  const [query, setQuery] = useState("");
  const autoMode = s.settings.autoApplyMode || "off";
  const today = new Date().toISOString().slice(0, 10);
  const usedToday =
    s.settings.autoApplyCountDate === today
      ? s.settings.autoApplyCountToday || 0
      : 0;
  const dailyCap = Math.min(
    10,
    Math.max(1, s.settings.autoApplyDailyCap || s.settings.dailyTarget || 10),
  );

  const rows: Row[] = useMemo(() => {
    return s.applications
      .map((app) => {
        const job = s.jobs.find((j) => j.id === app.jobId);
        return job ? { app, job } : null;
      })
      .filter((row): row is Row => !!row);
  }, [s.applications, s.jobs]);

  const hubCounts = useMemo(() => {
    const counts = Object.fromEntries(
      APPLICATION_HUB_STAGES.map((stage) => [stage, 0]),
    ) as Record<HubStage, number>;
    for (const { app } of rows) {
      if ((APPLICATION_HUB_STAGES as readonly string[]).includes(app.stage))
        counts[app.stage as HubStage] += 1;
    }
    return counts;
  }, [rows]);

  const listRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter(({ app, job }) => {
      if (stageFilter !== "All" && app.stage !== stageFilter) return false;
      if (!q) return true;
      return `${job.title} ${job.company} ${job.location}`
        .toLowerCase()
        .includes(q);
    });
  }, [rows, stageFilter, query]);

  const applyReady: ApplyHandoff[] = useMemo(
    () =>
      listRows
        .filter(({ app }) => app.studioDraftId && app.stage === "Saved")
        .map(({ app, job }) => ({
          url: job.url,
          draftId: app.studioDraftId,
          jobId: job.id,
          title: job.title,
          company: job.company,
        })),
    [listRows],
  );
  const nextApply = applyReady[0];

  function openHub(stage: Stage) {
    setHubStage(stage);
    setStageFilter(stage);
    setQuery("");
  }

  function backToHub() {
    setHubStage(null);
    setStageFilter("All");
    setQuery("");
  }

  if (!hubStage) {
    return (
      <>
        <PageTitle
          eyebrow="EVERY STEP, IN ONE PLACE"
          title="From first click to offer."
          description="Pick a stage to see those applications — then filter and open any role."
          action={
            <>
              {autoMode !== "off" && onStartAiApply && (
                <Button onClick={() => void onStartAiApply()} disabled={aiApplyBusy}>
                  <Sparkles size={15} />
                  {aiApplyBusy
                    ? "Building queue…"
                    : autoMode === "autonomous"
                      ? "Start AI apply"
                      : "Start AI assist"}
                </Button>
              )}
              <Button secondary onClick={onFindJob}>
                <Plus size={15} />
                Find a job
              </Button>
            </>
          }
        />
        {autoMode !== "off" && (
          <p className="fine-print" style={{ marginTop: -8 }}>
            AI apply is <strong>{autoMode}</strong> · {usedToday}/{dailyCap}{" "}
            used today · min score {s.settings.autoApplyMinScore ?? 70}. Configure
            under Settings.
          </p>
        )}
        <div className="app-hub-grid" role="list">
          {APPLICATION_HUB_STAGES.map((stage) => {
            const meta = HUB_META[stage];
            const Icon = meta.icon;
            const count = hubCounts[stage];
            return (
              <button
                type="button"
                key={stage}
                role="listitem"
                className={`app-hub-card app-hub-card--${stage.toLowerCase()}`}
                onClick={() => openHub(stage)}
              >
                <div className="app-hub-card-top">
                  <span className={`stage-dot ${stage.toLowerCase()}`} />
                  <span className="app-hub-icon" aria-hidden="true">
                    <Icon size={18} />
                  </span>
                </div>
                <h2>{stage}</h2>
                <p>{meta.blurb}</p>
                <div className="app-hub-card-foot">
                  <strong>{count}</strong>
                  <span>
                    {count === 1 ? "application" : "applications"}
                  </span>
                  <ArrowUpRight size={16} aria-hidden="true" />
                </div>
              </button>
            );
          })}
        </div>
        {!rows.length && (
          <Empty
            title="Your pipeline starts with one role"
            description="Save a job from Discover to begin tracking it."
          />
        )}
      </>
    );
  }

  return (
    <>
      <PageTitle
        eyebrow={hubStage.toUpperCase()}
        title={`${hubStage} applications`}
        description="Filter by stage or search — click a card to update status, notes, and next steps."
        action={
          <Button secondary onClick={backToHub}>
            <ArrowLeft size={15} />
            All stages
          </Button>
        }
      />
      <div className="toolbar app-list-toolbar">
        <div className="search-input">
          <Search size={16} />
          <input
            placeholder="Search title or company…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Search applications"
          />
        </div>
        <div
          className="segmented app-stage-filters"
          role="group"
          aria-label="Filter by stage"
        >
          <button
            type="button"
            className={stageFilter === "All" ? "selected" : ""}
            onClick={() => setStageFilter("All")}
          >
            All
          </button>
          {stages.map((stage) => (
            <button
              type="button"
              key={stage}
              className={stageFilter === stage ? "selected" : ""}
              onClick={() => setStageFilter(stage)}
            >
              {stage}
            </button>
          ))}
        </div>
      </div>
      <p className="app-list-count muted">
        {listRows.length} role{listRows.length === 1 ? "" : "s"}
        {stageFilter === "All" ? "" : ` · ${stageFilter}`}
      </p>
      {nextApply && (hubStage === "Saved" || stageFilter === "Saved") && (
        <div className="app-apply-queue">
          <div>
            <strong>
              Apply queue · {applyReady.length} resume
              {applyReady.length === 1 ? "" : "s"} ready
            </strong>
            <p>
              {nextApply.title} · {nextApply.company}.{" "}
              {autoMode === "autonomous"
                ? "AI will fill and submit when the form is complete."
                : autoMode === "assist"
                  ? "AI fills; you submit; it opens the next job."
                  : "Click Apply, submit, then Next."}
            </p>
          </div>
          <div className="app-apply-queue-actions">
            {autoMode !== "off" && onStartAiApply && (
              <Button
                small
                onClick={() => void onStartAiApply()}
                disabled={aiApplyBusy}
              >
                <Sparkles size={12} />
                {autoMode === "autonomous" ? "AI apply" : "AI assist"}
              </Button>
            )}
            <a
              className="app-job-card-apply"
              href={nextApply.url}
              target="_blank"
              rel="noopener noreferrer"
              {...applyLinkDataAttrs(nextApply)}
              onClick={() =>
                handoffApplyToExtension({
                  ...nextApply,
                  autoFill: true,
                  autoApplyMode: autoMode === "off" ? "off" : autoMode,
                  queue: applyQueueFrom(applyReady, nextApply.url),
                })
              }
            >
              <ExternalLink size={12} aria-hidden="true" /> Apply next
            </a>
          </div>
        </div>
      )}
      {listRows.length ? (
        <div className="app-job-grid">
          {listRows.map(({ app, job }) => (
            <article key={app.id} className="app-job-card">
              <button
                type="button"
                className="app-job-card-main"
                onClick={() => onOpenApplication(job)}
              >
                <div className="app-job-card-head">
                  <span className="mini-company">{initials(job.company)}</span>
                  <div>
                    <span className="company-label">{job.company}</span>
                    <h3>{job.title}</h3>
                  </div>
                  <Badge tone="purple">{app.stage}</Badge>
                </div>
                <div className="app-job-card-meta">
                  <span>
                    <MapPin size={12} aria-hidden="true" />
                    {job.location}
                  </span>
                  {app.followUp && (
                    <span>
                      <CalendarDays size={12} aria-hidden="true" />
                      Follow up {new Date(app.followUp).toLocaleDateString()}
                    </span>
                  )}
                  {app.appliedAt && (
                    <span>
                      Applied {new Date(app.appliedAt).toLocaleDateString()}
                    </span>
                  )}
                </div>
                <div className="app-job-card-foot">
                  <span>Open application</span>
                  <ArrowUpRight size={14} aria-hidden="true" />
                </div>
              </button>
              <div className="app-job-card-links">
                <a
                  className={
                    app.stage === "Applied"
                      ? "app-job-card-resume"
                      : app.studioDraftId
                        ? "app-job-card-apply"
                        : "app-job-card-resume"
                  }
                  href={job.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  {...applyLinkDataAttrs({
                    url: job.url,
                    draftId: app.studioDraftId,
                    jobId: job.id,
                    title: job.title,
                    company: job.company,
                    autoFill: !!app.studioDraftId && app.stage !== "Applied",
                  })}
                  onClick={(event) => {
                    if (app.stage === "Applied") {
                      const ok = window.confirm(
                        `You already applied to ${job.title} at ${job.company}. Open the apply page again anyway?`,
                      );
                      if (!ok) {
                        event.preventDefault();
                        return;
                      }
                    }
                    handoffApplyToExtension({
                      url: job.url,
                      draftId: app.studioDraftId,
                      jobId: job.id,
                      title: job.title,
                      company: job.company,
                      autoFill: !!app.studioDraftId && app.stage !== "Applied",
                      queue: applyQueueFrom(applyReady, job.url),
                    });
                  }}
                >
                  <ExternalLink size={12} aria-hidden="true" />{" "}
                  {app.stage === "Applied"
                    ? "Applied · open again"
                    : app.studioDraftId
                      ? "Apply"
                      : "Open apply"}
                </a>
                {app.studioDraftId ? (
                  <a
                    className="app-job-card-resume"
                    href={`/studio?draft=${encodeURIComponent(app.studioDraftId)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <ExternalLink size={12} aria-hidden="true" /> View resume
                  </a>
                ) : null}
              </div>
            </article>
          ))}
        </div>
      ) : (
        <Empty
          title="No applications here"
          description={
            query
              ? "Try a different search or stage filter."
              : `Nothing in ${stageFilter === "All" ? hubStage : stageFilter} yet. Save a role from Discover or move one here.`
          }
        />
      )}
    </>
  );
}
