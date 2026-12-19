"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Download,
  Eye,
  FileText,
  MessageSquare,
  Mic,
  MicOff,
  Pencil,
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

function previewHtml(md: string) {
  const lines = md.split("\n");
  let headerDone = false;
  let subtitleDone = false;
  return lines
    .map((line) => {
      const trimmed = line.trim();
      const escaped = line
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;");
      const withBold = escaped.replace(
        /\*\*([^*]+)\*\*/g,
        '<mark class="ats-kw">$1</mark>',
      );
      if (!trimmed) return `<div class="studio-preview-gap"></div>`;
      if (/^(\u2022|-|\*|·)\s+/.test(trimmed)) {
        headerDone = true;
        return `<div class="studio-preview-bullet">${withBold.replace(
          /^(\u2022|-|\*|·)\s+/,
          "",
        )}</div>`;
      }
      if (
        /^(?:(?:professional |career )?(?:summary|experience)|work experience|(?:technical |core )?(?:skills|expertise)|(?:selected )?projects|education(?:\s*&\s*professional development)?|professional development|certifications)$/i.test(
          trimmed,
        )
      ) {
        headerDone = true;
        return `<h3 class="studio-preview-h">${withBold.toUpperCase()}</h3>`;
      }
      const dateSplit = trimmed.match(
        /\|\s*((?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+)?(?:19|20)\d{2}\s*[–\-—to]+.+|(?:19|20)\d{2}(?:\s*[–\-—].*)?)\s*$/i,
      );
      if (dateSplit && trimmed.length < 180) {
        headerDone = true;
        const left = withBold
          .replace(
            /\|\s*((?:(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+)?(?:19|20)\d{2}\s*[–\-—to]+.+|(?:19|20)\d{2}(?:\s*[–\-—].*)?)\s*$/i,
            "",
          )
          .replace(/\s*\|\s*$/, "");
        return `<div class="studio-preview-role"><strong>${left}</strong><span>${dateSplit[1]}</span></div>`;
      }
      if (!headerDone) {
        if (
          /@|linkedin\.com|github\.com|\+\d/i.test(trimmed) &&
          trimmed.length < 200
        )
          return `<p class="studio-preview-contact">${withBold}</p>`;
        if (!subtitleDone && trimmed.length < 140) {
          subtitleDone = true;
          return `<p class="studio-preview-subtitle">${withBold.toUpperCase()}</p>`;
        }
        return `<h2 class="studio-preview-name">${withBold.toUpperCase()}</h2>`;
      }
      return `<p class="studio-preview-p">${withBold || "&nbsp;"}</p>`;
    })
    .join("");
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
  const [downloading, setDownloading] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewPdfUrl, setPreviewPdfUrl] = useState<string | null>(null);
  const [previewHtmlDoc, setPreviewHtmlDoc] = useState<string | null>(null);
  const [showResults, setShowResults] = useState(false);
  const [error, setError] = useState("");
  const [loadStep, setLoadStep] = useState(0);
  const [loadLabel, setLoadLabel] = useState("Preparing resume…");
  const [activeDraft, setActiveDraft] = useState<StudioDraft | null>(null);
  const [versions, setVersions] = useState<{ id: string; createdAt: string }[]>([]);
  const [atsFit, setAtsFit] = useState<AtsFit | null>(null);
  const [editMode, setEditMode] = useState<"choose" | "manual" | "chat" | null>(
    null,
  );
  const [manualText, setManualText] = useState("");
  const [editSaving, setEditSaving] = useState(false);
  const [chatInput, setChatInput] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  const [chatLog, setChatLog] = useState<
    { role: "user" | "assistant"; text: string }[]
  >([]);
  const [previewNonce, setPreviewNonce] = useState(0);
  const recognitionRef = useRef<SpeechRec | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const previewUrlRef = useRef<string | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const openAction = useRef(act);
  openAction.current = act;

  useEffect(() => {
    const draftId = new URLSearchParams(window.location.search).get("draft");
    if (!draftId) return;
    let cancelled = false;
    setScanning(true);
    setLoadLabel("Opening resume draft…");
    void openAction.current("studio.draft.open", { draftId }).then((result) => {
      if (cancelled) return;
      if (result?.draft) {
        setActiveDraft(result.draft);
        setVersions(result.versions || []);
        setAtsFit(result.atsFit || null);
        setShowResults(true);
      } else {
        setError("Could not open this resume draft.");
      }
      setScanning(false);
    });
    return () => { cancelled = true; };
  }, []);

  function applyAtsFit(fit: any) {
    if (fit && typeof fit.score === "number") {
      setAtsFit({
        score: Math.round(fit.score),
        matched: fit.matched || [],
        missing: fit.missing || [],
        keywords: fit.keywords || [],
      });
    }
  }

  function openEditChooser() {
    if (!activeDraft) return;
    setEditMode("choose");
    setManualText(activeDraft.plainText || "");
    setChatInput("");
    setChatLog([]);
    setError("");
  }

  function startManualEdit() {
    if (!activeDraft) return;
    setManualText(activeDraft.plainText || "");
    setEditMode("manual");
  }

  function startChatEdit() {
    setChatInput("");
    setChatLog([
      {
        role: "assistant",
        text: "Tell me what to change — shorten bullets, emphasize keywords, rewrite the summary, tweak tone, etc.",
      },
    ]);
    setEditMode("chat");
  }

  function closeEdit() {
    setEditMode(null);
    setChatInput("");
    setEditSaving(false);
    setChatBusy(false);
  }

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
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = null;
      }
    };
  }, []);

  const selected: ResumeLibraryItem | undefined = useMemo(
    () => library.find((r) => r.id === resumeId),
    [library, resumeId],
  );

  const locked = busy || scanning || uploading;
  const hasResult = showResults && !scanning && !!activeDraft;
  const previewText = activeDraft
    ? markdownFromStructured(activeDraft.structured)
    : "";

  useEffect(() => {
    if (!hasResult || !activeDraft) {
      setPreviewPdfUrl(null);
      setPreviewHtmlDoc(null);
      setPreviewLoading(false);
      return;
    }

    let cancelled = false;
    setPreviewLoading(true);
    setPreviewPdfUrl(null);
    setPreviewHtmlDoc(null);

    void (async () => {
      try {
        if (DEMO) {
          if (cancelled) return;
          setPreviewHtmlDoc(
            `<!doctype html><html><head><meta charset="utf-8"/><style>
              body{margin:0;padding:28px 32px;font:12.5px/1.45 Helvetica,Arial,sans-serif;color:#0f172a;background:#fff}
            </style></head><body>${previewHtml(previewText)}</body></html>`,
          );
          return;
        }

        const [htmlRes, pdfRes] = await Promise.all([
          apiFetch(
            `${API}/api/studio/drafts/${encodeURIComponent(activeDraft.id)}/preview`,
          ),
          apiFetch(
            `${API}/api/studio/drafts/${encodeURIComponent(activeDraft.id)}/download?format=pdf`,
          ),
        ]);

        if (cancelled) return;

        if (htmlRes.ok) {
          setPreviewHtmlDoc(await htmlRes.text());
        }

        if (pdfRes.ok) {
          const blob = await pdfRes.blob();
          if (cancelled) return;
          if (previewUrlRef.current) URL.revokeObjectURL(previewUrlRef.current);
          const url = URL.createObjectURL(blob);
          previewUrlRef.current = url;
          setPreviewPdfUrl(url);
        }
      } catch {
        if (!cancelled) {
          setPreviewHtmlDoc(
            `<!doctype html><html><body style="font:14px sans-serif;padding:24px">Could not load preview.</body></html>`,
          );
        }
      } finally {
        if (!cancelled) setPreviewLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [hasResult, activeDraft?.id, activeDraft?.updatedAt, previewNonce]);

  useEffect(() => {
    if (editMode !== "chat") return;
    chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [editMode, chatLog.length]);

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
          const scrapedText = String(scraped?.description || "").trim();
          jdUrl = scraped?.url || jdUrl;
          // Prefer a pasted full JD over a short LinkedIn teaser.
          if (notes.length >= 180 && notes.length >= scrapedText.length * 0.5) {
            jdText = notes;
          } else if (scrapedText.length >= 300) {
            jdText = notes
              ? `${scrapedText}\n\nNotes:\n${notes}`
              : scrapedText;
          } else if (notes.length >= 80) {
            jdText = notes;
          } else {
            throw Error(
              "LinkedIn only shared a short teaser. Paste the full “About the job” text with the link, then Generate.",
            );
          }
        } catch (e) {
          if (notes.length >= 80) {
            jdText = notes;
          } else {
            throw e;
          }
        }
      }

      if (jdText.trim().length < 80) {
        throw Error(
          "Paste the full job description (not just the LinkedIn link) so we can make the resume ATS-rich.",
        );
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
      const draft = result.draft as StudioDraft;
      if (result.atsFit) applyAtsFit(result.atsFit);
      else setAtsFit(null);
      setLoadStep(LOADING_STEPS.length - 1);
      setLoadLabel(LOADING_STEPS[LOADING_STEPS.length - 1]);
      setActiveDraft(draft);
      setEditMode(null);
      setChatLog([]);
      setShowResults(true);
      setPreviewNonce((n) => n + 1);
    } catch (e) {
      setError((e as Error).message);
      setShowResults(false);
    } finally {
      setScanning(false);
    }
  }

  async function downloadResume(draft: StudioDraft) {
    setDownloading(true);
    try {
      let blob: Blob;
      if (DEMO) {
        blob = new Blob([draft.plainText], { type: "text/plain;charset=utf-8" });
      } else {
        const response = await apiFetch(
          `${API}/api/studio/drafts/${encodeURIComponent(draft.id)}/download?format=pdf`,
        );
        if (!response.ok) throw Error("Could not download this resume.");
        blob = await response.blob();
      }

      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${draft.name || "enriched-resume"}.${DEMO ? "txt" : "pdf"}`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      notify("Could not download this resume.");
    } finally {
      setDownloading(false);
    }
  }

  function resetToCompose() {
    if (new URLSearchParams(window.location.search).has("draft"))
      window.history.replaceState(null, "", window.location.pathname);
    setVersions([]);
    setShowResults(false);
    setPreviewLoading(false);
    setPreviewHtmlDoc(null);
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setPreviewPdfUrl(null);
    setActiveDraft(null);
    setAtsFit(null);
    setEditMode(null);
    setManualText("");
    setChatInput("");
    setChatLog([]);
    setInput("");
    setError("");
  }

  async function saveManualEdit() {
    if (!activeDraft) return;
    const plainText = manualText.trim();
    if (plainText.length < 40) {
      setError("Resume text is too short to save.");
      return;
    }
    setEditSaving(true);
    setError("");
    try {
      const result = await act("studio.updateDraft", {
        draftId: activeDraft.id,
        plainText,
      });
      if (!result?.draft) throw Error("Could not save edits.");
      setActiveDraft(result.draft as StudioDraft);
      applyAtsFit(result.atsFit);
      setPreviewNonce((n) => n + 1);
      closeEdit();
      notify("Resume updated.");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setEditSaving(false);
    }
  }

  async function sendChatEdit(override?: string) {
    if (!activeDraft) return;
    const message = (override ?? chatInput).trim();
    if (message.length < 2) {
      setError("Enter an edit instruction.");
      return;
    }
    setChatBusy(true);
    setError("");
    setChatLog((log) => [...log, { role: "user", text: message }]);
    if (!override) setChatInput("");
    try {
      const result = await act("studio.editChat", {
        draftId: activeDraft.id,
        message,
      });
      if (!result?.draft) throw Error("Could not apply that edit.");
      setActiveDraft(result.draft as StudioDraft);
      applyAtsFit(result.atsFit);
      setPreviewNonce((n) => n + 1);
      setChatLog((log) => [
        ...log,
        {
          role: "assistant",
          text: String(result.reply || "Updated the resume."),
        },
      ]);
      notify("Resume updated.");
    } catch (e) {
      const msg = (e as Error).message;
      setError(msg);
      setChatLog((log) => [
        ...log,
        {
          role: "assistant",
          text: msg || "Could not apply that edit. Try again or use Manual.",
        },
      ]);
    } finally {
      setChatBusy(false);
    }
  }

  function expandInBrowser() {
    if (previewPdfUrl) {
      window.open(previewPdfUrl, "_blank", "noopener,noreferrer");
      return;
    }
    if (previewHtmlDoc) {
      const blob = new Blob([previewHtmlDoc], { type: "text/html;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      window.open(url, "_blank", "noopener,noreferrer");
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      return;
    }
    notify("Preview is still rendering — try Expand again in a moment.");
  }

  function renderLivePreview(expanded = false) {
    if (previewLoading && !previewPdfUrl && !previewHtmlDoc) {
      return (
        <div className="studio-live-preview-empty" role="status">
          Rendering real resume preview…
        </div>
      );
    }
    if (previewPdfUrl) {
      return (
        <iframe
          className={`studio-live-preview-frame${expanded ? " expanded" : ""}`}
          title="Resume PDF preview"
          src={`${previewPdfUrl}#toolbar=0&navpanes=0&scrollbar=1`}
        />
      );
    }
    if (previewHtmlDoc) {
      return (
        <iframe
          className={`studio-live-preview-frame${expanded ? " expanded" : ""}`}
          title="Resume preview"
          srcDoc={previewHtmlDoc}
          sandbox="allow-same-origin"
        />
      );
    }
    return (
      <div className="studio-live-preview-empty">Preview unavailable.</div>
    );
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
                placeholder="Paste the LinkedIn job link AND the full “About the job” text (LinkedIn often hides the body behind a teaser)…"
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
          <div className="studio-results-header">
            <div className="studio-results-title">
              <div>
                <h2>Enriched resume</h2>
                {activeDraft.jobId && (
                  <p className="studio-results-job">{activeDraft.name}</p>
                )}
                <p className="studio-results-meta">
                  Live preview matches the downloadable PDF.
                </p>
              </div>
              {activeDraft.jobId && (
                <a href="/jobs" className="btn secondary small">
                  Back to Discover
                </a>
              )}
            </div>
            <div className="studio-results-toolbar">
              {versions.length > 1 && (
                <label className="studio-results-version">
                  <span>Version</span>
                  <select
                    aria-label="Resume version"
                    value={activeDraft.id}
                    onChange={(e) =>
                      window.location.assign(
                        `/studio?draft=${encodeURIComponent(e.target.value)}`,
                      )
                    }
                  >
                    {versions.map((version, index) => (
                      <option key={version.id} value={version.id}>
                        {index === 0
                          ? "Latest"
                          : `Version ${versions.length - index}`}{" "}
                        · {new Date(version.createdAt).toLocaleString()}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="studio-results-actions">
                <Button
                  small
                  secondary
                  disabled={editSaving || chatBusy}
                  onClick={openEditChooser}
                >
                  <Pencil size={14} aria-hidden="true" />
                  Re-edit
                </Button>
                <Button
                  small
                  secondary
                  disabled={previewLoading && !previewPdfUrl && !previewHtmlDoc}
                  onClick={expandInBrowser}
                >
                  <Eye size={14} aria-hidden="true" />
                  Expand
                </Button>
                <Button
                  small
                  disabled={downloading}
                  onClick={() => void downloadResume(activeDraft)}
                >
                  <Download size={14} aria-hidden="true" />
                  {downloading ? "Downloading…" : "Download PDF"}
                </Button>
                <Button small secondary onClick={resetToCompose}>
                  New resume
                </Button>
              </div>
            </div>
          </div>

          {editMode === "choose" && (
            <div className="studio-edit-choice">
              <p>How do you want to re-edit this resume?</p>
              <div className="studio-edit-choice-actions">
                <Button small onClick={startManualEdit}>
                  <Pencil size={14} aria-hidden="true" />
                  Manual edit
                </Button>
                <Button small secondary onClick={startChatEdit}>
                  <MessageSquare size={14} aria-hidden="true" />
                  Chatbot edit
                </Button>
                <Button small secondary onClick={closeEdit}>
                  Cancel
                </Button>
              </div>
            </div>
          )}

          {editMode === "manual" && (
            <div className="studio-edit-panel">
              <div className="studio-edit-panel-header">
                <div>
                  <h3>Manual edit</h3>
                  <p>Edit the resume text, then save to refresh the preview.</p>
                </div>
                <Button small secondary disabled={editSaving} onClick={closeEdit}>
                  Close
                </Button>
              </div>
              <textarea
                className="studio-edit-textarea"
                value={manualText}
                onChange={(e) => setManualText(e.target.value)}
                disabled={editSaving}
                spellCheck
              />
              <div className="studio-edit-actions">
                <Button
                  small
                  secondary
                  disabled={editSaving}
                  onClick={() => {
                    setManualText(activeDraft.plainText || "");
                  }}
                >
                  Reset
                </Button>
                <Button
                  small
                  disabled={editSaving || manualText.trim().length < 40}
                  onClick={() => void saveManualEdit()}
                >
                  {editSaving ? "Saving…" : "Save changes"}
                </Button>
              </div>
            </div>
          )}

          {editMode === "chat" && (
            <div className="studio-edit-panel">
              <div className="studio-edit-panel-header">
                <div>
                  <h3>Chatbot edit</h3>
                  <p>
                    Describe changes in plain language. Each reply updates the
                    live preview.
                  </p>
                </div>
                <div className="studio-edit-choice-actions">
                  <Button
                    small
                    secondary
                    disabled={chatBusy}
                    onClick={startManualEdit}
                  >
                    Switch to manual
                  </Button>
                  <Button small secondary disabled={chatBusy} onClick={closeEdit}>
                    Done
                  </Button>
                </div>
              </div>
              <div className="studio-edit-chat-log" aria-live="polite">
                {chatLog.map((m, i) => (
                  <div
                    key={`${m.role}-${i}`}
                    className={`studio-edit-chat-bubble ${m.role}`}
                  >
                    {m.text}
                  </div>
                ))}
                <div ref={chatEndRef} />
              </div>
              <div className="studio-edit-chat-compose">
                <textarea
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  placeholder="e.g. Make the summary stronger for React + TypeScript, and bold ‘system design’."
                  disabled={chatBusy}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
                      e.preventDefault();
                      void sendChatEdit();
                    }
                  }}
                />
                <div className="studio-edit-actions">
                  <Button
                    small
                    disabled={chatBusy || chatInput.trim().length < 2}
                    onClick={() => void sendChatEdit()}
                  >
                    <MessageSquare size={14} aria-hidden="true" />
                    {chatBusy ? "Editing…" : "Apply edit"}
                  </Button>
                </div>
              </div>
            </div>
          )}

          {error && hasResult && (
            <p className="error-text discover-error" style={{ margin: "0 18px" }}>
              {error}
            </p>
          )}

          {atsFit && (
            <div className="studio-ats-panel">
              <div className="studio-ats-score-wrap">
                <div
                  className={`studio-ats-score${atsFit.score >= 90 ? " hot" : ""}`}
                  aria-label={`ATS match ${atsFit.score} percent`}
                >
                  <strong>{atsFit.score}%</strong>
                  <span>ATS match vs JD</span>
                </div>
                {activeDraft && atsFit.score < 90 && (
                  <Button
                    small
                    disabled={chatBusy}
                    onClick={() =>
                      void sendChatEdit(
                        "Regenerate this tailored resume for the job description. Strengthen ATS keyword coverage in skills and recent experience without inventing employers, titles, or dates. Keep the same overall structure.",
                      )
                    }
                  >
                    <Wand2 size={14} aria-hidden="true" />
                    {chatBusy ? "Revamping…" : "Revamp for ATS"}
                  </Button>
                )}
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

          <div className="studio-live-preview">
            <div className="studio-live-preview-chrome">
              <span>Resume preview</span>
              <span>{previewPdfUrl ? "PDF" : previewHtmlDoc ? "Document" : "…"}</span>
            </div>
            <div className="studio-live-preview-stage">{renderLivePreview()}</div>
          </div>
        </section>
      )}
    </div>
  );
}
