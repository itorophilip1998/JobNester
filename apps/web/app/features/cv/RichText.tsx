"use client";
import { useEditor, EditorContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Link from "@tiptap/extension-link";
import { useEffect } from "react";
import { Bold, Italic, List, ListOrdered, Link2 } from "lucide-react";

function toHtml(value: string) {
  if (!value.trim()) return "<p></p>";
  if (/<[a-z][\s\S]*>/i.test(value)) return value;
  return value
    .split(/\n+/)
    .map((line) => `<p>${line.replace(/</g, "&lt;")}</p>`)
    .join("");
}

function fromHtml(html: string) {
  if (typeof document === "undefined") {
    return html
      .replace(/<\/p>/gi, "\n")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, "")
      .trim();
  }
  const el = document.createElement("div");
  el.innerHTML = html;
  return (el.innerText || "").replace(/\n{3,}/g, "\n\n").trim();
}

export function RichText({
  value,
  onChange,
  placeholder = "Write here…",
  rows = 4,
}: {
  value: string;
  onChange: (plain: string) => void;
  placeholder?: string;
  rows?: number;
}) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: false }),
      Link.configure({ openOnClick: false, autolink: true }),
    ],
    content: toHtml(value),
    immediatelyRender: false,
    editorProps: {
      attributes: {
        class: "rich-text-editor",
        "data-placeholder": placeholder,
        style: `min-height:${rows * 1.4}em`,
      },
    },
    onUpdate: ({ editor: ed }) => onChange(fromHtml(ed.getHTML())),
  });

  useEffect(() => {
    if (!editor) return;
    const current = fromHtml(editor.getHTML());
    if (current !== value.trim() && fromHtml(toHtml(value)) !== current) {
      editor.commands.setContent(toHtml(value), { emitUpdate: false });
    }
  }, [value, editor]);

  if (!editor) return null;

  return (
    <div className="rich-text">
      <div className="rich-text-toolbar" role="toolbar">
        <button
          type="button"
          className={editor.isActive("bold") ? "active" : ""}
          aria-label="Bold"
          onClick={() => editor.chain().focus().toggleBold().run()}
        >
          <Bold size={14} />
        </button>
        <button
          type="button"
          className={editor.isActive("italic") ? "active" : ""}
          aria-label="Italic"
          onClick={() => editor.chain().focus().toggleItalic().run()}
        >
          <Italic size={14} />
        </button>
        <button
          type="button"
          className={editor.isActive("bulletList") ? "active" : ""}
          aria-label="Bullet list"
          onClick={() => editor.chain().focus().toggleBulletList().run()}
        >
          <List size={14} />
        </button>
        <button
          type="button"
          className={editor.isActive("orderedList") ? "active" : ""}
          aria-label="Ordered list"
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
        >
          <ListOrdered size={14} />
        </button>
        <button
          type="button"
          aria-label="Add link"
          onClick={() => {
            const prev = editor.getAttributes("link").href as string | undefined;
            const url = window.prompt("Link URL", prev || "https://");
            if (url === null) return;
            if (!url) editor.chain().focus().unsetLink().run();
            else editor.chain().focus().extendMarkRange("link").setLink({ href: url }).run();
          }}
        >
          <Link2 size={14} />
        </button>
      </div>
      <EditorContent editor={editor} />
    </div>
  );
}
