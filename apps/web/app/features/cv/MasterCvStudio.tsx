"use client";
import { useMemo, useState } from "react";
import {
  Check,
  Download,
  Eye,
  FileText,
  Globe,
  GraduationCap,
  Link2,
  Mail,
  MessageSquare,
  Plus,
  Trash2,
  Upload,
} from "lucide-react";
import {
  masterCvText,
  portfolioDefaults,
  type Portfolio,
  type Resume,
} from "@jobnester/core";
import { PortfolioDesigner } from "../../portfolio-designer";
import { Badge, Button, Field } from "../../ui/primitives";
import { apiFetch } from "../../api-client";
import { RichText } from "./RichText";
import { MediaUpload } from "./MediaUpload";
import { CvChatDrawer } from "./CvChatDrawer";

const API = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "";
const DEMO = !API;

type Section =
  | "identity"
  | "summary"
  | "experience"
  | "education"
  | "projects"
  | "certifications"
  | "skills"
  | "design";

const NAV: { id: Section; label: string }[] = [
  { id: "identity", label: "Identity" },
  { id: "summary", label: "Summary" },
  { id: "experience", label: "Experience" },
  { id: "education", label: "Education" },
  { id: "projects", label: "Projects" },
  { id: "certifications", label: "Certifications" },
  { id: "skills", label: "Skills" },
  { id: "design", label: "Portfolio look" },
];

export function MasterCvStudio({
  portfolio,
  resumes,
  onSave,
  onPublish,
  onUnpublish,
  contactRecipient,
  deliveryConfigured,
  onContactSave,
}: {
  portfolio: Portfolio;
  contactRecipient: string;
  deliveryConfigured: boolean;
  onContactSave: (email: string) => Promise<boolean>;
  onPublish: () => Promise<boolean>;
  onUnpublish: () => Promise<boolean>;
  resumes: Resume[];
  onSave: (p: Portfolio) => Promise<boolean>;
}) {
  const [p, setP] = useState(portfolioDefaults(structuredClone(portfolio)));
  const [recipient, setRecipient] = useState(contactRecipient);
  const [importStatus, setImportStatus] = useState("");
  const [extracted, setExtracted] = useState("");
  const [saving, setSaving] = useState(false);
  const [section, setSection] = useState<Section>("identity");
  const [chatOpen, setChatOpen] = useState(false);
  const [clipStatus, setClipStatus] = useState<Record<string, string>>({});
  const preview = useMemo(() => masterCvText(p), [p]);

  async function save() {
    setSaving(true);
    try {
      if (!(await onContactSave(recipient))) return false;
      return await onSave(portfolioDefaults(p));
    } finally {
      setSaving(false);
    }
  }

  async function importCv(file: File) {
    setImportStatus("Reading your CV and preparing an editable Master CV…");
    try {
      if (DEMO) {
        if (!/\.txt$/i.test(file.name))
          throw Error(
            "Use a TXT CV in demo mode. PDF and DOCX import are available in the live app.",
          );
        const text = await file.text();
        const lines = text
          .split(/\n/)
          .map((x) => x.trim())
          .filter(Boolean);
        setP((prev) =>
          portfolioDefaults({
            ...prev,
            name: lines[0] || prev.name,
            headline: lines[1] || prev.headline,
            bio: text.slice(0, 1000),
            resume: { url: "", name: file.name },
          }),
        );
        setExtracted(text);
      } else {
        const form = new FormData();
        form.append("file", file);
        const response = await apiFetch(`${API}/api/portfolio/from-cv`, {
          method: "POST",
          body: form,
        });
        const result = await response.json();
        if (!response.ok)
          throw Error(result.message || "Could not import this CV.");
        const { reviewRequired, extractedText, ...fields } = result;
        setExtracted(extractedText);
        setP((prev) => portfolioDefaults({ ...prev, ...fields }));
      }
      setImportStatus(
        "Master CV drafted from your upload. Review education, projects, and certifications, then save.",
      );
      setSection("identity");
    } catch (error) {
      setImportStatus((error as Error).message);
    }
  }

  async function clipProject(projectId: string, url: string) {
    if (!url) return;
    setClipStatus((s) => ({ ...s, [projectId]: "Clipping…" }));
    try {
      if (DEMO) {
        setClipStatus((s) => ({
          ...s,
          [projectId]: "URL clip requires the live API.",
        }));
        return;
      }
      const r = await apiFetch(`${API}/api/projects/clip`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url }),
      });
      const body = await r.json();
      if (!r.ok) throw Error(body.message || "Could not clip URL.");
      setP((prev) => ({
        ...prev,
        projects: prev.projects.map((x) =>
          x.id === projectId
            ? {
                ...x,
                title: body.title || x.title,
                description: body.description || x.description,
                image: body.image || x.image,
                url: body.url || x.url,
                repositoryUrl: body.repositoryUrl || x.repositoryUrl,
              }
            : x,
        ),
      }));
      setClipStatus((s) => ({ ...s, [projectId]: "Clipped — review fields." }));
    } catch (e) {
      setClipStatus((s) => ({ ...s, [projectId]: (e as Error).message }));
    }
  }

  async function downloadMasterCv() {
    if (DEMO) {
      const blob = new Blob([preview], { type: "text/plain" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "master-cv.txt";
      a.click();
      return;
    }
    const r = await apiFetch(`${API}/api/portfolio/master-cv`);
    if (!r.ok) {
      const body = await r.json().catch(() => ({}));
      setImportStatus(body.message || "Could not export Master CV.");
      return;
    }
    const blob = URL.createObjectURL(await r.blob());
    const a = document.createElement("a");
    a.href = blob;
    a.download = `${p.name || "Master"}-CV.pdf`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(blob), 1000);
  }

  return (
    <div className={`master-cv-studio ${chatOpen ? "with-chat" : ""}`}>
      <div className="master-cv-layout">
        <nav className="master-cv-nav" aria-label="Master CV sections">
          {NAV.map((item) => (
            <button
              key={item.id}
              type="button"
              className={section === item.id ? "active" : ""}
              onClick={() => setSection(item.id)}
            >
              {item.label}
            </button>
          ))}
          <Button secondary small onClick={() => setChatOpen(true)}>
            <MessageSquare size={13} />
            Chat fill
          </Button>
        </nav>

        <div className="master-cv-editor form-stack">
          <section className="panel settings-section cv-portfolio-start">
            <div className="panel-header">
              <div>
                <h2>Start with your CV</h2>
                <p>
                  Upload once — we set up your Master CV template so you barely
                  type.
                </p>
              </div>
              <FileText size={22} />
            </div>
            <label className="upload-zone">
              <Upload size={23} />
              <div>
                <strong>Upload CV & bootstrap Master CV</strong>
                <p>PDF, DOCX, or TXT · up to 5 MB · always starts as a draft</p>
              </div>
              <input
                type="file"
                accept=".pdf,.docx,.txt"
                aria-label="Create Master CV from file"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void importCv(file);
                }}
              />
            </label>
            {importStatus && (
              <p className="fine-print" role="status">
                {importStatus}
              </p>
            )}
            {extracted && (
              <details>
                <summary>Review extracted CV text</summary>
                <pre className="cv-extracted">{extracted}</pre>
              </details>
            )}
          </section>

          {section === "design" && (
            <PortfolioDesigner value={p} onChange={setP} />
          )}

          {section === "identity" && (
            <section className="panel settings-section">
              <div className="panel-header">
                <div>
                  <h2>Identity</h2>
                  <p>Name, headline, and how people reach you.</p>
                </div>
                <Badge tone={portfolio.published ? "green" : "amber"}>
                  {portfolio.published ? "Published · editing draft" : "Draft"}
                </Badge>
              </div>
              <div className="form-grid">
                <Field label="Display name">
                  <input
                    required
                    value={p.name}
                    onChange={(e) => setP({ ...p, name: e.target.value })}
                  />
                </Field>
                <Field label="Headline">
                  <input
                    required
                    value={p.headline}
                    onChange={(e) => setP({ ...p, headline: e.target.value })}
                  />
                </Field>
                <Field label="Location / availability">
                  <input
                    value={p.location}
                    onChange={(e) => setP({ ...p, location: e.target.value })}
                  />
                </Field>
                <Field label="Public contact email">
                  <input
                    type="email"
                    value={p.email}
                    onChange={(e) => setP({ ...p, email: e.target.value })}
                  />
                </Field>
                <Field label="GitHub URL">
                  <input
                    type="url"
                    value={p.github}
                    onChange={(e) => setP({ ...p, github: e.target.value })}
                  />
                </Field>
                <Field label="Profile image URL">
                  <input
                    type="url"
                    value={p.avatar || ""}
                    onChange={(e) => setP({ ...p, avatar: e.target.value })}
                  />
                </Field>
                <MediaUpload
                  label="Upload profile image"
                  accept="image/png,image/jpeg,image/webp"
                  onUploaded={(url) => setP((prev) => ({ ...prev, avatar: url }))}
                />
                <Field label="Public tailored CV (optional)">
                  <select
                    value={p.publicResumeId || ""}
                    onChange={(e) =>
                      setP({ ...p, publicResumeId: e.target.value || null })
                    }
                  >
                    <option value="">No public download</option>
                    {resumes
                      .filter((r) => r.ready)
                      .map((r) => (
                        <option value={r.id} key={r.id}>
                          {r.name}
                        </option>
                      ))}
                  </select>
                </Field>
              </div>
            </section>
          )}

          {section === "summary" && (
            <section className="panel settings-section">
              <div className="panel-header">
                <h2>Professional summary</h2>
              </div>
              <Field label="About you">
                <RichText
                  rows={6}
                  value={p.bio}
                  onChange={(bio) => setP({ ...p, bio })}
                  placeholder="A short professional summary…"
                />
              </Field>
            </section>
          )}

          {section === "skills" && (
            <section className="panel settings-section">
              <div className="panel-header">
                <h2>Skills</h2>
              </div>
              <Field label="Skills (comma separated)">
                <input
                  value={p.skills.join(", ")}
                  onChange={(e) =>
                    setP({
                      ...p,
                      skills: e.target.value
                        .split(",")
                        .map((t) => t.trim())
                        .filter(Boolean),
                    })
                  }
                />
              </Field>
            </section>
          )}

          {section === "experience" && (
            <section className="panel settings-section">
              <div className="panel-header">
                <h2>Experience</h2>
                <Button
                  small
                  secondary
                  onClick={() =>
                    setP({
                      ...p,
                      experience: [
                        ...p.experience,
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
                  Add
                </Button>
              </div>
              {p.experience.map((x) => (
                <div key={x.id} className="evidence-card">
                  <div className="form-grid">
                    {(["company", "role", "start", "end"] as const).map((k) => (
                      <Field key={k} label={k}>
                        <input
                          required
                          value={x[k]}
                          onChange={(e) =>
                            setP({
                              ...p,
                              experience: p.experience.map((y) =>
                                y.id === x.id
                                  ? { ...y, [k]: e.target.value }
                                  : y,
                              ),
                            })
                          }
                        />
                      </Field>
                    ))}
                  </div>
                  <Field label="Description">
                    <RichText
                      rows={4}
                      value={x.text}
                      onChange={(text) =>
                        setP({
                          ...p,
                          experience: p.experience.map((y) =>
                            y.id === x.id ? { ...y, text } : y,
                          ),
                        })
                      }
                    />
                  </Field>
                  <Button
                    small
                    secondary
                    onClick={() =>
                      setP({
                        ...p,
                        experience: p.experience.filter((y) => y.id !== x.id),
                      })
                    }
                  >
                    <Trash2 size={13} />
                    Remove
                  </Button>
                </div>
              ))}
            </section>
          )}

          {section === "education" && (
            <section className="panel settings-section">
              <div className="panel-header">
                <div>
                  <h2>Education</h2>
                  <p>Schools, degrees, and academic highlights.</p>
                </div>
                <Button
                  small
                  secondary
                  onClick={() =>
                    setP({
                      ...p,
                      education: [
                        ...(p.education || []),
                        {
                          id: crypto.randomUUID(),
                          school: "",
                          degree: "",
                          field: "",
                          start: "",
                          end: "",
                          location: "",
                          highlights: "",
                        },
                      ],
                    })
                  }
                >
                  <Plus size={14} />
                  Add education
                </Button>
              </div>
              {(p.education || []).map((ed) => (
                <div className="evidence-card" key={ed.id}>
                  <div className="evidence-top">
                    <span>
                      <GraduationCap size={14} /> EDUCATION
                    </span>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label="Remove education"
                      onClick={() =>
                        setP({
                          ...p,
                          education: p.education?.filter((x) => x.id !== ed.id),
                        })
                      }
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                  <div className="form-grid">
                    {(
                      [
                        "school",
                        "degree",
                        "field",
                        "start",
                        "end",
                        "location",
                      ] as const
                    ).map((k) => (
                      <Field key={k} label={k}>
                        <input
                          required={k === "school"}
                          value={ed[k]}
                          onChange={(e) =>
                            setP({
                              ...p,
                              education: p.education?.map((x) =>
                                x.id === ed.id
                                  ? { ...x, [k]: e.target.value }
                                  : x,
                              ),
                            })
                          }
                        />
                      </Field>
                    ))}
                  </div>
                  <Field label="Highlights">
                    <RichText
                      rows={3}
                      value={ed.highlights}
                      onChange={(highlights) =>
                        setP({
                          ...p,
                          education: p.education?.map((x) =>
                            x.id === ed.id ? { ...x, highlights } : x,
                          ),
                        })
                      }
                    />
                  </Field>
                </div>
              ))}
            </section>
          )}

          {section === "projects" && (
            <section className="panel settings-section">
              <div className="panel-header">
                <div>
                  <h2>Projects</h2>
                  <p>Paste a URL and clip title, description, and image.</p>
                </div>
                <Button
                  secondary
                  small
                  onClick={() =>
                    setP({
                      ...p,
                      projects: [
                        ...p.projects,
                        {
                          id: crypto.randomUUID(),
                          title: "",
                          description: "",
                          tags: [],
                          url: "",
                          image: "",
                        },
                      ],
                    })
                  }
                >
                  <Plus size={14} />
                  Add project
                </Button>
              </div>
              {p.projects.map((project, i) => (
                <div className="evidence-card" key={project.id}>
                  <div className="evidence-top">
                    <span>PROJECT {i + 1}</span>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label="Remove project"
                      onClick={() =>
                        setP({
                          ...p,
                          projects: p.projects.filter((x) => x.id !== project.id),
                        })
                      }
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                  <div className="form-grid">
                    <Field label="Live / project URL">
                      <div className="clip-row">
                        <input
                          type="url"
                          value={project.url}
                          onChange={(e) =>
                            setP({
                              ...p,
                              projects: p.projects.map((x) =>
                                x.id === project.id
                                  ? { ...x, url: e.target.value }
                                  : x,
                              ),
                            })
                          }
                        />
                        <Button
                          small
                          secondary
                          onClick={() =>
                            void clipProject(
                              project.id,
                              project.url || project.repositoryUrl || "",
                            )
                          }
                        >
                          <Link2 size={13} />
                          Clip
                        </Button>
                      </div>
                      {clipStatus[project.id] && (
                        <small role="status">{clipStatus[project.id]}</small>
                      )}
                    </Field>
                    <Field label="Repository URL">
                      <input
                        type="url"
                        value={project.repositoryUrl || ""}
                        onChange={(e) =>
                          setP({
                            ...p,
                            projects: p.projects.map((x) =>
                              x.id === project.id
                                ? { ...x, repositoryUrl: e.target.value }
                                : x,
                            ),
                          })
                        }
                      />
                    </Field>
                    <Field label="Project name">
                      <input
                        required
                        value={project.title}
                        onChange={(e) =>
                          setP({
                            ...p,
                            projects: p.projects.map((x) =>
                              x.id === project.id
                                ? { ...x, title: e.target.value }
                                : x,
                            ),
                          })
                        }
                      />
                    </Field>
                    <Field label="Technologies">
                      <input
                        value={project.tags.join(", ")}
                        onChange={(e) =>
                          setP({
                            ...p,
                            projects: p.projects.map((x) =>
                              x.id === project.id
                                ? {
                                    ...x,
                                    tags: e.target.value
                                      .split(",")
                                      .map((s) => s.trim())
                                      .filter(Boolean),
                                  }
                                : x,
                            ),
                          })
                        }
                      />
                    </Field>
                  </div>
                  <div className="media-upload-row">
                    <MediaUpload
                      label="Upload screenshot"
                      accept="image/png,image/jpeg,image/webp"
                      onUploaded={(url) =>
                        setP({
                          ...p,
                          projects: p.projects.map((x) =>
                            x.id === project.id ? { ...x, image: url } : x,
                          ),
                        })
                      }
                    />
                  </div>
                  <Field label="Case study">
                    <RichText
                      rows={4}
                      value={project.description}
                      onChange={(description) =>
                        setP({
                          ...p,
                          projects: p.projects.map((x) =>
                            x.id === project.id ? { ...x, description } : x,
                          ),
                        })
                      }
                    />
                  </Field>
                </div>
              ))}
            </section>
          )}

          {section === "certifications" && (
            <section className="panel settings-section">
              <div className="panel-header">
                <div>
                  <h2>Certifications</h2>
                  <p>Credentials and professional learning.</p>
                </div>
                <Button
                  secondary
                  small
                  onClick={() =>
                    setP({
                      ...p,
                      certifications: [
                        ...(p.certifications || []),
                        {
                          id: crypto.randomUUID(),
                          name: "",
                          issuer: "",
                          issuedAt: "",
                          credentialUrl: "",
                          image: "",
                          description: "",
                        },
                      ],
                    })
                  }
                >
                  <Plus size={14} />
                  Add certification
                </Button>
              </div>
              {(p.certifications || []).map((cert) => (
                <div className="evidence-card" key={cert.id}>
                  <div className="evidence-top">
                    <span>CERTIFICATION</span>
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label="Remove certification"
                      onClick={() =>
                        setP({
                          ...p,
                          certifications: p.certifications?.filter(
                            (x) => x.id !== cert.id,
                          ),
                        })
                      }
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                  <div className="form-grid">
                    {(
                      [
                        "name",
                        "issuer",
                        "issuedAt",
                        "credentialUrl",
                        "image",
                      ] as const
                    ).map((key) => (
                      <Field
                        key={key}
                        label={
                          {
                            name: "Certification name",
                            issuer: "Issued by",
                            issuedAt: "Date awarded",
                            credentialUrl: "Credential URL",
                            image: "Certificate image / PDF URL",
                          }[key]
                        }
                      >
                        <input
                          required={key === "name"}
                          type={
                            key === "credentialUrl" || key === "image"
                              ? "url"
                              : "text"
                          }
                          value={cert[key]}
                          onChange={(e) =>
                            setP({
                              ...p,
                              certifications: p.certifications?.map((x) =>
                                x.id === cert.id
                                  ? { ...x, [key]: e.target.value }
                                  : x,
                              ),
                            })
                          }
                        />
                      </Field>
                    ))}
                  </div>
                  <Field label="Description">
                    <RichText
                      rows={2}
                      value={cert.description}
                      onChange={(description) =>
                        setP({
                          ...p,
                          certifications: p.certifications?.map((x) =>
                            x.id === cert.id ? { ...x, description } : x,
                          ),
                        })
                      }
                    />
                  </Field>
                  <MediaUpload
                    label="Upload certificate"
                    accept="image/png,image/jpeg,image/webp,application/pdf"
                    onUploaded={(url, mime) =>
                      setP((prev) => ({
                        ...prev,
                        certifications: prev.certifications?.map((x) =>
                          x.id === cert.id
                            ? {
                                ...x,
                                image: url,
                                documentType:
                                  mime === "application/pdf" ? "pdf" : "image",
                              }
                            : x,
                        ),
                      }))
                    }
                  />
                </div>
              ))}
            </section>
          )}

          <section className="panel settings-section">
            <div className="panel-header">
              <div>
                <h2>Contact delivery</h2>
                <p>Private inbox for portfolio inquiries.</p>
              </div>
              <Mail size={20} />
            </div>
            <Field label="Personal email — private destination">
              <input
                type="email"
                value={recipient}
                onChange={(e) => setRecipient(e.target.value)}
                placeholder="you@example.com"
              />
            </Field>
            <p className="fine-print">
              {deliveryConfigured
                ? "Email delivery is configured."
                : "Configure SMTP or Resend to activate inquiry delivery."}
            </p>
          </section>

          <div className="save-bar">
            <span>
              {portfolio.published
                ? "Published version stays live while you edit this draft."
                : "Private until you publish. Saving syncs skills & experience to job matching."}
            </span>
            <div className="portfolio-save-actions">
              <Button disabled={saving} onClick={() => void downloadMasterCv()}>
                <Download size={15} />
                Export Master CV
              </Button>
              <Button disabled={saving} onClick={() => void save()}>
                <Check size={15} />
                Save Master CV
              </Button>
              <Button
                secondary
                disabled={saving}
                onClick={async () => {
                  const tab = window.open("about:blank", "_blank");
                  if (await save()) {
                    if (tab) tab.location.href = "/portfolio/preview";
                  } else tab?.close();
                }}
              >
                <Eye size={15} />
                Preview
              </Button>
              <Button
                disabled={saving}
                onClick={async () => {
                  if (await save()) await onPublish();
                }}
              >
                <Globe size={15} />
                Publish
              </Button>
              {portfolio.published && (
                <Button secondary onClick={onUnpublish}>
                  Unpublish
                </Button>
              )}
            </div>
          </div>
        </div>

        <aside className="master-cv-preview panel">
          <div className="panel-header">
            <div>
              <h2>Live CV preview</h2>
              <p>Standard CV generator output</p>
            </div>
          </div>
          <pre className="master-cv-preview-body">{preview}</pre>
        </aside>
      </div>

      <CvChatDrawer
        open={chatOpen}
        onClose={() => setChatOpen(false)}
        onPatched={(draft) => {
          setP(portfolioDefaults(draft));
          setChatOpen(false);
        }}
      />
    </div>
  );
}
