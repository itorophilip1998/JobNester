"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Copy,
  ExternalLink,
  Eye,
  FileText,
  Mic,
  MicOff,
  Upload,
  Wand2,
} from "lucide-react";
import {
  markdownFromStructured,
  type AppState,
  type ResumeLibraryItem,
  type StudioDraft,
} from "@jobnester/core";
import { Button } from "../../ui/primitives";
import { apiFetch } from "../../api-client";

const API = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "";
const DEMO = !API;

const LOADING_STEPS = [
  "Reading job description",
  "Matching your resume structure",
  "Enriching experience & skills",
  "Scanning ATS keyword fit",
  "Preparing preview",
] as const;

type AtsFit = {
  score: number;
  matched: string[];
  missing: string[];
  keywords: string[];
};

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

function extractUrls(text: string) {
  return text.match(/https?:\/\/[^\s)]+/gi) || [];
}

function extractBoldTerms(text: string) {
  const terms: string[] = [];
  const boldCmd = text.match(/\bbold\s*:?\s*(.+)$/i);
  if (boldCmd?.[1]) {
    for (const part of boldCmd[1].split(/,|\band\b/i)) {
      const t = part.trim().replace(/^["']|["']$/g, "");
      if (t.length >= 2) terms.push(t);
    }
  }
  for (const m of text.matchAll(/"([^"]{2,80})"/g)) terms.push(m[1]);
  return [...new Set(terms)].slice(0, 40);
}

export function ResumeStudio({
  s,
  busy,
  notify,
  act,
  onReload,
}: {
  s: AppState;
  busy: boolean;
  notify: (msg: string) => void;
  act: (action: string, data?: any, success?: string) => Promise<any>;
  onReload?: () => Promise<void>;
}) {
  const library = s.resumeLibrary || [];
  const defaultId =
    library.find((r) => r.isDefault)?.id || library[0]?.id || "";
  const [resumeId, setResumeId] = useState(defaultId);
  const [input, setInput] = useState("");
  const [listening, setListening] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [showResults, setShowResults] = useState(false);
  const [error, setError] = useState("");
  const [loadStep, setLoadStep] = useState(0);
  const [loadLabel, setLoadLabel] = useState("Preparing resume…");
  const [activeDraft, setActiveDraft] = useState<StudioDraft | null>(null);
  const [atsFit, setAtsFit] = useState<AtsFit | null>(null);
  const recognitionRef = useRef<SpeechRec | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!resumeId && defaultId) setResumeId(defaultId);
  }, [defaultId, resumeId]);

  useEffect(() => {
    if (!scanning) return;
    const id = window.setInterval(() => {
      setLoadStep((step) => Math.min(step + 1, LOADING_STEPS.length - 1));
    }, 1200);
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

  const selected: ResumeLibraryItem | undefined = useMemo(
    () => library.find((r) => r.id === resumeId),
    [library, resumeId],
  );

  const locked = busy || scanning || uploading || publishing;
  const hasResult = showResults && !scanning && !!activeDraft;
  const previewText = activeDraft
    ? markdownFromStructured(activeDraft.structured)
    : "";
  const thinResume =
    !!selected &&
    (selected.plainText.trim().length < 80 ||
      /Imported master resume|Re-upload a TXT\/PDF|Resume on file:/i.test(
        selected.plainText,
      ));

  async function uploadResume(file: File, makeDefault = false) {
    setUploading(true);
    setError("");
    try {
      if (DEMO) {
        if (!/\.txt$/i.test(file.name))
          throw Error("Use a TXT resume in demo mode.");
        const text = await file.text();
        const result = await act("resumeLibrary.create", {
          name: file.name,
          sourceUrl: "demo://resume",
          plainText: text,
          makeDefault,
        });
        if (result?.item?.id) setResumeId(result.item.id);
        notify(`Loaded “${file.name}”`);
        return;
      }
      const form = new FormData();
      form.append("file", file);
      const q = makeDefault ? "?default=1" : "";
      const response = await apiFetch(`${API}/api/resume-library/upload${q}`, {
        method: "POST",
        body: form,
      });
      const body = await response.json();
      if (!response.ok)
        throw Error(body.message || "Could not upload this resume.");
      if (onReload) await onReload();
      const id = body?.item?.id || body?.id;
      if (id) setResumeId(id);
      notify(`Loaded “${file.name}”`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setUploading(false);
    }
  }

  async function generateResume() {
    if (!resumeId) {
      setError("Select or upload a resume first.");
      return;
    }
    const raw = input.trim();
    if (!raw) {
      setError("Paste a JD link or describe the role first.");
      return;
    }

    const urls = extractUrls(raw);
    const boldTerms = extractBoldTerms(raw);
    const notes = raw
      .replace(/https?:\/\/[^\s)]+/gi, " ")
      .replace(/\bbold\s*:?\s*.+$/i, " ")
      .trim();

    setError("");
    setScanning(true);
    setShowResults(false);
    setLoadStep(0);
    setLoadLabel(LOADING_STEPS[0]);

    let jdUrl = urls[0] || "";
    let jdText = notes;

    try {
      if (jdUrl) {
        setLoadLabel("Fetching job description…");
        try {
          const scraped = await act("studio.jd.scrape", { url: jdUrl });
          if (scraped?.description) {
            jdUrl = scraped.url || jdUrl;
            jdText = scraped.description;
            if (notes) jdText = `${scraped.description}\n\nNotes:\n${notes}`;
          } else if (!notes) {
            throw Error("Couldn’t read that link. Paste the JD text instead.");
          } else {
            jdUrl = "";
            jdText = notes;
          }
        } catch (e) {
          if (!notes) throw e;
          jdUrl = "";
          jdText = notes;
        }
      }

      if (!jdText.trim()) {
        throw Error("Paste a JD link or describe the role in more detail.");
      }

      setLoadLabel(LOADING_STEPS[1]);
      setLoadStep(1);

      const result = await act("studio.enrich", {
        libraryResumeId: resumeId,
        jdUrl: jdUrl.trim(),
        jdText: jdText.trim(),
        boldTerms,
        notes,
      });

      setLoadStep(3);
      setLoadLabel(LOADING_STEPS[3]);

      if (!result?.draft) throw Error("Generation didn’t return a draft.");
      let draft = result.draft as StudioDraft;
      if (result.atsFit && typeof result.atsFit.score === "number") {
        setAtsFit({
          score: Math.round(result.atsFit.score),
          matched: result.atsFit.matched || [],
          missing: result.atsFit.missing || [],
          keywords: result.atsFit.keywords || [],
        });
      } else {
        setAtsFit(null);
      }
      setLoadStep(LOADING_STEPS.length - 1);
      setLoadLabel(LOADING_STEPS[LOADING_STEPS.length - 1]);
      try {
        const published = await act("studio.publish", { draftId: draft.id });
        if (published?.draft) draft = published.draft;
      } catch {
        /* preview still works locally even if publish fails */
      }
      setActiveDraft(draft);
      setShowResults(true);
    } catch (e) {
      setError((e as Error).message);
      setShowResults(false);
    } finally {
      setScanning(false);
    }
  }

  async function publish() {
    if (!activeDraft) return;
    setPublishing(true);
    try {
      const result = await act("studio.publish", { draftId: activeDraft.id });
      if (result?.draft) setActiveDraft(result.draft);
    } finally {
      setPublishing(false);
    }
  }

  async function copyLink() {
    const url = activeDraft?.shareUrl;
    if (!url) {
      notify("Publish first to get a link.");
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      notify("Link copied");
    } catch {
      notify(url);
    }
  }

  function resetToCompose() {
    setShowResults(false);
    setActiveDraft(null);
    setAtsFit(null);
    setError("");
  }

  function previewHtml(md: string) {
    return md
      .split("\n")
      .map((line) => {
        const escaped = line
          .replace(/&/g, "&amp;")
          .replace(/</g, "&lt;")
          .replace(/>/g, "&gt;");
        const withBold = escaped.replace(
          /\*\*([^*]+)\*\*/g,
          '<mark class="ats-kw">$1</mark>',
        );
        if (/^(\u2022|-|\*|·)\s+/.test(line.trim()))
          return `<div class="studio-preview-bullet">${withBold.replace(
            /^(\u2022|-|\*|·)\s+/,
            "",
          )}</div>`;
        if (
          /^(SUMMARY|PROFESSIONAL SUMMARY|SKILLS|TECHNICAL EXPERTISE|TECHNICAL SKILLS|EXPERIENCE|PROFESSIONAL EXPERIENCE|EDUCATION|PROJECTS|CERTIFICATIONS)$/i.test(
            line.trim(),
          )
        )
          return `<h3 class="studio-preview-h">${withBold}</h3>`;
        if (!line.trim()) return `<div class="studio-preview-gap"></div>`;
        return `<p class="studio-preview-p">${withBold || "&nbsp;"}</p>`;
      })
      .join("");
  }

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
      if (transcript.trim()) setInput((prev) => `${prev} ${transcript}`.trim());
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

  return (
    <div className="discover-jobs discover-fill">
      {scanning && (
        <div className="discover-loading" role="status" aria-live="polite">
          <div className="discover-loading-card">
            <img src="/logo.png" alt="" width={48} height={48} />
            <h2>{loadLabel}</h2>
            <p>Keeping your structure while enriching for this role.</p>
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
                    i < loadStep ? "done" : i === loadStep ? "active" : undefined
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

      {!hasResult && (
        <div className="discover-stage">
          <div className="discover-filter-row">
            <label className="discover-filter-box">
              <span>Resume</span>
              <select
                aria-label="Resume"
                value={resumeId}
                disabled={locked || library.length === 0}
                onChange={(e) => setResumeId(e.target.value)}
              >
              {library.length === 0 && (
                <option value="">Upload a PDF/DOCX/TXT resume</option>
              )}
                {library.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                    {r.isDefault ? " (default)" : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="discover-filter-box">
              <span>Library</span>
              <div className="discover-workplace-row discover-filter-actions">
                <button
                  type="button"
                  className="text-button"
                  disabled={locked}
                  onClick={() => fileRef.current?.click()}
                >
                  <Upload size={12} /> Upload
                </button>
                {selected && !selected.isDefault && (
                  <button
                    type="button"
                    className="text-button"
                    disabled={locked}
                    onClick={() =>
                      void act("resumeLibrary.setDefault", {
                        id: selected.id,
                      })
                    }
                  >
                    Make default
                  </button>
                )}
                {selected && (
                  <span className="discover-resume-inline">
                    <FileText size={11} />
                    <span title={selected.name}>{selected.name}</span>
                  </span>
                )}
              </div>
            </label>
          </div>

          <input
            ref={fileRef}
            type="file"
            accept=".pdf,.docx,.txt"
            hidden
            disabled={locked}
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void uploadResume(file, library.length === 0);
              e.target.value = "";
            }}
          />

          <section className="discover-chatbot-hero">
            <div className="discover-chat-input">
              <textarea
                rows={8}
                value={input}
                disabled={locked}
                placeholder="Paste a JD link or describe the role — seniority, stack, must-haves, what to emphasize…"
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void generateResume();
                  }
                }}
              />
              <div className="discover-chat-footer">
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
                  <Button
                    disabled={locked || !resumeId}
                    onClick={() => void generateResume()}
                  >
                    <Wand2 size={15} aria-hidden="true" />
                    Generate
                  </Button>
                </div>
              </div>
            </div>
          </section>

          {thinResume && (
            <p className="error-text discover-error">
              This library resume has no readable text. Upload the PDF/DOCX/TXT
              again here before generating.
            </p>
          )}
          {error && <p className="error-text discover-error">{error}</p>}
        </div>
      )}

      {hasResult && activeDraft && (
        <section className="panel discover-results studio-results">
          <div className="panel-header">
            <div>
              <h2>Enriched resume</h2>
              <p>
                Structure preserved · ready to preview, publish, or download.
              </p>
            </div>
            <div className="discover-results-actions">
              <Button small secondary disabled={locked} onClick={resetToCompose}>
                New resume
              </Button>
              <Button
                small
                secondary
                disabled={locked}
                onClick={() => void publish()}
              >
                {publishing ? "Publishing…" : "Publish link"}
              </Button>
              <Button
                small
                secondary
                disabled={locked || !activeDraft.shareUrl}
                onClick={() => void copyLink()}
              >
                <Copy size={13} />
                Copy link
              </Button>
              {activeDraft.shareUrl && (
                <a
                  className="btn secondary small"
                  href={activeDraft.shareUrl}
                  target="_blank"
                  rel="noreferrer"
                >
                  <Eye size={13} />
                  Preview link
                  <ExternalLink size={12} />
                </a>
              )}
              {!DEMO && (
                <a
                  className="btn small"
                  href={`${API}/api/studio/drafts/${activeDraft.id}/download?format=pdf`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Download PDF
                </a>
              )}
            </div>
          </div>

          {atsFit && (
            <div className="studio-ats-panel">
              <div className="studio-ats-score">
                <strong>{atsFit.score}%</strong>
                <span>ATS match vs JD</span>
              </div>
              <div className="studio-ats-cols">
                <div>
                  <h3>Matched keywords</h3>
                  <div className="studio-ats-tags">
                    {atsFit.matched.length ? (
                      atsFit.matched.map((k) => (
                        <span key={k} className="ok">
                          {k}
                        </span>
                      ))
                    ) : (
                      <p>No strong keyword hits yet.</p>
                    )}
                  </div>
                </div>
                <div>
                  <h3>Still missing</h3>
                  <div className="studio-ats-tags">
                    {atsFit.missing.length ? (
                      atsFit.missing.map((k) => (
                        <span key={k} className="gap">
                          {k}
                        </span>
                      ))
                    ) : (
                      <p>Covered the extracted JD keywords.</p>
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}

          <div className="studio-results-preview">
            <div className="studio-preview-paper studio-results-paper">
              <div
                className="studio-preview-doc"
                dangerouslySetInnerHTML={{
                  __html: previewHtml(previewText),
                }}
              />
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
