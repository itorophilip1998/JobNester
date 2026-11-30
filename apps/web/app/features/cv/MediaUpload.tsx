"use client";
import { useState } from "react";
import { Upload } from "lucide-react";
import { apiFetch } from "../../api-client";

const API = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, "") || "";
const DEMO = !API;

export function MediaUpload({
  label,
  accept,
  onUploaded,
}: {
  label: string;
  accept: string;
  onUploaded: (url: string, mime?: string) => void;
}) {
  const [status, setStatus] = useState("");
  return (
    <div className="media-upload">
      <label className="btn secondary small">
        <Upload size={13} />
        {label}
        <input
          type="file"
          accept={accept}
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            if (DEMO) {
              setStatus(
                "Uploads require live API. You can paste a hosted media URL in demo.",
              );
              return;
            }
            if (file.size > 20 * 1024 * 1024) {
              setStatus("Maximum upload size is 20 MB.");
              return;
            }
            setStatus("Uploading…");
            try {
              const f = new FormData();
              f.append("file", file);
              const r = await apiFetch(`${API}/api/assets/upload`, {
                method: "POST",
                credentials: "include",
                body: f,
              });
              const body = await r.json();
              if (!r.ok) throw Error(body.message || "Upload failed");
              onUploaded(body.url, body.mime);
              setStatus("Uploaded. Save the draft, then publish to make media public.");
            } catch (error) {
              setStatus((error as Error).message);
            }
          }}
        />
      </label>
      {status && <small role="status">{status}</small>}
    </div>
  );
}
