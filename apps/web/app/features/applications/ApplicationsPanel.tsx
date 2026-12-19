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
import { Badge, Button, Empty, Field } from "../../ui/primitives";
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

type AppliedRange = "any" | "today" | "yesterday" | "7d" | "30d" | "custom";
type SortOrder = "newest" | "oldest" | "company";

function activityAt(app: Application) {
  return app.appliedAt || app.createdAt || "";
}

function localDay(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

function formatWhen(value?: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function inAppliedRange(
  app: Application,
  range: AppliedRange,
  day: string,
  from: string,
  to: string,
) {
  if (range === "any" && !day) return true;
  const stamp = app.appliedAt || (range === "any" ? "" : activityAt(app));
  if (!stamp) return false;
  const valueDay = localDay(stamp);
  if (day) return valueDay === day;
  const today = localDay(new Date().toISOString());
  if (range === "today") return valueDay === today;
  if (range === "yesterday") {
    const y = new Date();
    y.setDate(y.getDate() - 1);
    return valueDay === localDay(y.toISOString());
  }
  if (range === "7d" || range === "30d") {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - (range === "7d" ? 6 : 29));
    return new Date(stamp).getTime() >= start.getTime();
  }
  if (range === "custom") {
    if (from && valueDay < from) return false;
    if (to && valueDay > to) return false;
    return true;
  }
  return true;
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

export function ApplicationsPanel({
  s,
  onOpenApplication,
  onFindJob,
  onStartAiApply,
  onLogApplication,
  aiApplyBusy,
}: {
  s: AppState;
  onOpenApplication: (job: Job) => void;
  onFindJob: () => void;
  onStartAiApply?: () => void | Promise<void>;
  onLogApplication?: (data: {
    company: string;
    title: string;
    url: string;
    location: string;
    appliedAt: string;
  }) => Promise<boolean>;
  aiApplyBusy?: boolean;
}) {
  const [hubStage, setHubStage] = useState<Stage | null>(null);
  const [stageFilter, setStageFilter] = useState<Stage | "All">("All");
  const [query, setQuery] = useState("");
  const [companyFilter, setCompanyFilter] = useState("All");
  const [locationFilter, setLocationFilter] = useState("All");
  const [rangeFilter, setRangeFilter] = useState<AppliedRange>("any");
  const [dayFilter, setDayFilter] = useState("");
  const [fromDay, setFromDay] = useState("");
  const [toDay, setToDay] = useState("");
  const [followFilter, setFollowFilter] = useState<"any" | "scheduled" | "due">(
    "any",
  );
  const [sortOrder, setSortOrder] = useState<SortOrder>("newest");
  const [logOpen, setLogOpen] = useState(false);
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

  const companies = useMemo(
    () => [...new Set(rows.map(({ job }) => job.company))].sort(),
    [rows],
  );
  const locations = useMemo(
    () =>
      [...new Set(rows.map(({ job }) => job.location).filter(Boolean))].sort(),
    [rows],
  );

  const listRows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const today = localDay(new Date().toISOString());
    const filtered = rows.filter(({ app, job }) => {
      if (stageFilter !== "All" && app.stage !== stageFilter) return false;
      if (companyFilter !== "All" && job.company !== companyFilter) return false;
      if (locationFilter !== "All" && job.location !== locationFilter)
        return false;
      if (!inAppliedRange(app, rangeFilter, dayFilter, fromDay, toDay))
        return false;
      if (followFilter === "scheduled" && !app.followUp) return false;
      if (
        followFilter === "due" &&
        (!app.followUp || localDay(app.followUp) > today)
      )
        return false;
      if (!q) return true;
      return `${job.title} ${job.company} ${job.location}`
        .toLowerCase()
        .includes(q);
    });
    return filtered.sort((a, b) => {
      if (sortOrder === "company")
        return a.job.company.localeCompare(b.job.company);
      const delta =
        new Date(activityAt(b.app)).getTime() -
        new Date(activityAt(a.app)).getTime();
      return sortOrder === "oldest" ? -delta : delta;
    });
  }, [
    rows,
    stageFilter,
    query,
    companyFilter,
    locationFilter,
    rangeFilter,
    dayFilter,
    fromDay,
    toDay,
    followFilter,
    sortOrder,
  ]);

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
    setCompanyFilter("All");
    setLocationFilter("All");
    setRangeFilter("any");
    setDayFilter("");
    setFromDay("");
    setToDay("");
    setFollowFilter("any");
    setSortOrder("newest");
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
              {onLogApplication && (
                <Button secondary onClick={() => setLogOpen((open) => !open)}>
                  Log application
                </Button>
              )}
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
        {logOpen && onLogApplication && (
          <form
            className="app-log-form"
            onSubmit={async (event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              const appliedLocal = String(form.get("appliedAt") || "");
              const ok = await onLogApplication({
                company: String(form.get("company") || ""),
                title: String(form.get("title") || ""),
                url: String(form.get("url") || ""),
                location: String(form.get("location") || "Not specified"),
                appliedAt: appliedLocal
                  ? new Date(appliedLocal).toISOString()
                  : new Date().toISOString(),
              });
              if (ok) setLogOpen(false);
            }}
          >
            <Field label="Company">
              <input name="company" required maxLength={150} />
            </Field>
            <Field label="Job title">
              <input name="title" required maxLength={200} />
            </Field>
            <Field label="Application URL">
              <input name="url" type="url" required placeholder="https://" />
            </Field>
            <Field label="Location">
              <input name="location" maxLength={200} placeholder="Remote" />
            </Field>
            <Field label="Applied date and time">
              <input
                name="appliedAt"
                type="datetime-local"
                required
                defaultValue={(() => {
                  const now = new Date();
                  const pad = (n: number) => String(n).padStart(2, "0");
                  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T${pad(now.getHours())}:${pad(now.getMinutes())}`;
                })()}
              />
            </Field>
            <Button type="submit">Save applied job</Button>
          </form>
        )}
        <p className="app-list-count muted">
          {rows.filter(({ app }) => app.appliedAt).length} applied
          {rows.filter(({ app }) => app.appliedAt).length === 1 ? "" : "s"}
        </p>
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
        description="Newest applications first. Filter by the day you applied, company, location, and follow-up."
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
      <div className="app-filter-grid">
        <label>
          Applied day
          <input
            type="date"
            value={dayFilter}
            onChange={(e) => {
              setDayFilter(e.target.value);
              if (e.target.value) setRangeFilter("any");
            }}
          />
        </label>
        <label>
          Applied range
          <select
            value={rangeFilter}
            onChange={(e) => {
              setRangeFilter(e.target.value as AppliedRange);
              setDayFilter("");
            }}
          >
            <option value="any">Any day</option>
            <option value="today">Today</option>
            <option value="yesterday">Yesterday</option>
            <option value="7d">Last 7 days</option>
            <option value="30d">Last 30 days</option>
            <option value="custom">Custom range</option>
          </select>
        </label>
        {rangeFilter === "custom" && (
          <>
            <label>
              From
              <input
                type="date"
                value={fromDay}
                onChange={(e) => setFromDay(e.target.value)}
              />
            </label>
            <label>
              To
              <input
                type="date"
                value={toDay}
                onChange={(e) => setToDay(e.target.value)}
              />
            </label>
          </>
        )}
        <label>
          Company
          <select
            value={companyFilter}
            onChange={(e) => setCompanyFilter(e.target.value)}
          >
            <option value="All">All companies</option>
            {companies.map((company) => (
              <option key={company} value={company}>
                {company}
              </option>
            ))}
          </select>
        </label>
        <label>
          Location
          <select
            value={locationFilter}
            onChange={(e) => setLocationFilter(e.target.value)}
          >
            <option value="All">All locations</option>
            {locations.map((location) => (
              <option key={location} value={location}>
                {location}
              </option>
            ))}
          </select>
        </label>
        <label>
          Follow-up
          <select
            value={followFilter}
            onChange={(e) =>
              setFollowFilter(e.target.value as "any" | "scheduled" | "due")
            }
          >
            <option value="any">Any follow-up</option>
            <option value="scheduled">Has follow-up</option>
            <option value="due">Follow-up due</option>
          </select>
        </label>
        <label>
          Sort
          <select
            value={sortOrder}
            onChange={(e) => setSortOrder(e.target.value as SortOrder)}
          >
            <option value="newest">Newest applied or added</option>
            <option value="oldest">Oldest applied or added</option>
            <option value="company">Company A–Z</option>
          </select>
        </label>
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
                  {app.appliedAt ? (
                    <span>Applied {formatWhen(app.appliedAt)}</span>
                  ) : app.createdAt ? (
                    <span>Added {formatWhen(app.createdAt)}</span>
                  ) : null}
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
