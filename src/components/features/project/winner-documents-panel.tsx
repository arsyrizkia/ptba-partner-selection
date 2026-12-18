"use client";

import { useCallback, useEffect, useState } from "react";
import { FileText, Download, Trash2, Upload, Loader2, Lock, Paperclip } from "lucide-react";
import { api } from "@/lib/api/client";
import { WINNER_DOC_CATEGORIES, WinnerDocCategory, uploadWinnerDocument } from "./winner-selection-modal";

interface WinnerDoc {
  id: string;
  category: WinnerDocCategory;
  name: string;
  fileName: string;
  uploadedBy: string | null;
  createdAt: string;
  url: string | null;
}

interface SentLetter {
  id: string;
  partnerName: string;
  fileName: string;
  emailedAt: string | null;
  url: string | null;
}

interface DisqualifiedPartner {
  partnerId: string;
  partnerName: string;
  reason: string;
}

const MAX_SEND_CHECKS = 4;

const categoryLabel = (c: string) => WINNER_DOC_CATEGORIES.find((x) => x.value === c)?.label ?? "Lainnya";

export function WinnerDocumentsPanel({
  projectId,
  accessToken,
  canManage,
}: {
  projectId: string;
  accessToken: string;
  canManage: boolean;
}) {
  const [docs, setDocs] = useState<WinnerDoc[]>([]);
  const [letters, setLetters] = useState<SentLetter[]>([]);
  const [disqualified, setDisqualified] = useState<DisqualifiedPartner[]>([]);
  const [notes, setNotes] = useState<string | null>(null);
  const [emailBodies, setEmailBodies] = useState<{ title: string; en: string | null; id: string | null }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [newCategory, setNewCategory] = useState<WinnerDocCategory>("bast");
  const [newName, setNewName] = useState("");

  const load = useCallback(async () => {
    try {
      const res = await api<{ notes: string | null; winnerEmailBody: string | null; winnerEmailBodyEn?: string | null; notSelectedEmailBody: string | null; notSelectedEmailBodyEn?: string | null; documents: WinnerDoc[]; letters?: SentLetter[]; disqualified?: DisqualifiedPartner[] }>(`/projects/${projectId}/winner-documents`, { token: accessToken });
      setDocs(res.documents || []);
      setLetters(res.letters || []);
      setDisqualified(res.disqualified || []);
      setNotes(res.notes);
      setEmailBodies([
        { title: "Untuk pemenang", en: res.winnerEmailBodyEn ?? null, id: res.winnerEmailBody },
        { title: "Untuk mitra tidak terpilih", en: res.notSelectedEmailBodyEn ?? null, id: res.notSelectedEmailBody },
      ].filter((b) => b.en || b.id));
      setError(null);
    } catch (err: any) {
      setError(err?.message || "Gagal memuat dokumen pendukung");
    } finally {
      setLoading(false);
    }
  }, [projectId, accessToken]);

  useEffect(() => { load(); }, [load]);

  // Emails go out in the background right after the announcement, so check
  // again a few times before reporting a letter as not sent
  const [sendChecks, setSendChecks] = useState(0);
  const hasUnsent = letters.some((l) => !l.emailedAt);
  useEffect(() => {
    if (!hasUnsent || sendChecks >= MAX_SEND_CHECKS) return;
    const timer = setTimeout(() => { load().finally(() => setSendChecks((n) => n + 1)); }, 5000);
    return () => clearTimeout(timer);
  }, [hasUnsent, sendChecks, load]);

  const handleUpload = async (file: File | undefined) => {
    if (!file) return;
    if (file.size > 50 * 1024 * 1024) { setError("Ukuran file maksimal 50 MB"); return; }
    setUploading(true);
    setError(null);
    try {
      await uploadWinnerDocument(projectId, accessToken, { file, name: newName || file.name.replace(/\.[^.]+$/, ""), category: newCategory });
      setNewName("");
      await load();
    } catch (err: any) {
      setError(err?.message || "Gagal mengunggah dokumen");
    } finally {
      setUploading(false);
    }
  };

  const handleDelete = async (doc: WinnerDoc) => {
    if (!confirm(`Hapus dokumen "${doc.name}"?`)) return;
    try {
      await api(`/projects/${projectId}/winner-documents/${doc.id}`, { method: "DELETE", token: accessToken });
      setDocs((prev) => prev.filter((d) => d.id !== doc.id));
    } catch (err: any) {
      setError(err?.message || "Gagal menghapus dokumen");
    }
  };

  return (
    <div className="rounded-xl border border-ptba-light-gray bg-white p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-ptba-charcoal">Dokumen Pendukung Penetapan Pemenang</h3>
        <span className="inline-flex items-center gap-1 rounded-full bg-ptba-section-bg px-2.5 py-0.5 text-[11px] font-medium text-ptba-gray">
          <Lock className="h-3 w-3" /> Internal PTBA
        </span>
      </div>

      {notes && (
        <div className="mb-4 rounded-lg bg-ptba-section-bg px-4 py-3">
          <p className="text-[11px] font-semibold uppercase text-ptba-gray">Catatan</p>
          <p className="mt-1 whitespace-pre-line text-sm text-ptba-charcoal">{notes}</p>
        </div>
      )}

      {emailBodies.length > 0 && (
        <details className="mb-4 rounded-lg border border-ptba-light-gray">
          <summary className="cursor-pointer px-4 py-2.5 text-sm font-medium text-ptba-steel-blue">
            Isi email yang dikirim (teks khusus)
          </summary>
          <div className="space-y-3 border-t border-ptba-light-gray px-4 py-3">
            {emailBodies.map((b) => (
              <div key={b.title} className="space-y-2">
                <p className="text-[11px] font-semibold uppercase text-ptba-gray">{b.title}</p>
                {[{ label: "English", text: b.en }, { label: "Indonesia", text: b.id }].map((v) => v.text && (
                  <div key={v.label}>
                    <p className="text-xs font-medium text-ptba-steel-blue">{v.label}</p>
                    <p className="mt-0.5 whitespace-pre-wrap text-sm text-ptba-charcoal">{v.text}</p>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </details>
      )}

      {disqualified.length > 0 && (
        <div className="mb-4 rounded-lg border border-ptba-light-gray">
          <p className="px-4 py-2.5 text-sm font-medium text-ptba-charcoal">Mitra gugur (tidak menerima email)</p>
          <ul className="divide-y divide-ptba-light-gray/70 border-t border-ptba-light-gray">
            {disqualified.map((d) => (
              <li key={d.partnerId} className="px-4 py-2.5">
                <p className="text-sm font-medium text-ptba-charcoal">{d.partnerName}</p>
                <p className="text-xs text-ptba-gray">Alasan: {d.reason}</p>
              </li>
            ))}
          </ul>
        </div>
      )}

      {letters.length > 0 && (
        <div className="mb-4 rounded-lg border border-ptba-light-gray">
          <p className="px-4 py-2.5 text-sm font-medium text-ptba-charcoal">Surat yang dilampirkan di email</p>
          <ul className="divide-y divide-ptba-light-gray/70 border-t border-ptba-light-gray">
            {letters.map((l) => (
              <li key={l.id} className="flex items-center gap-3 px-4 py-2.5">
                <Paperclip className="h-4 w-4 shrink-0 text-ptba-steel-blue" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-ptba-charcoal">{l.partnerName}</p>
                  <p className="truncate text-[11px] text-ptba-gray">{l.fileName}</p>
                </div>
                <span className={`shrink-0 text-[11px] font-medium ${l.emailedAt ? "text-green-700" : "text-amber-700"}`}>
                  {l.emailedAt ? "Email terkirim" : sendChecks < MAX_SEND_CHECKS ? "Sedang dikirim..." : "Email belum terkirim"}
                </span>
                {l.url && (
                  <a
                    href={l.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Unduh surat ${l.partnerName}`}
                    className="rounded-md p-1.5 text-ptba-steel-blue hover:bg-ptba-section-bg"
                  >
                    <Download className="h-4 w-4" />
                  </a>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {loading ? (
        <p className="flex items-center gap-2 py-4 text-sm text-ptba-gray"><Loader2 className="h-4 w-4 animate-spin" /> Memuat dokumen...</p>
      ) : docs.length === 0 ? (
        <p className="py-3 text-sm text-ptba-gray">Belum ada dokumen pendukung.</p>
      ) : (
        <ul className="divide-y divide-ptba-light-gray/70">
          {docs.map((d) => (
            <li key={d.id} className="flex items-center gap-3 py-2.5">
              <FileText className="h-4 w-4 shrink-0 text-ptba-steel-blue" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-ptba-charcoal">{d.name}</p>
                <p className="truncate text-[11px] text-ptba-gray">
                  {categoryLabel(d.category)} · {d.fileName}
                  {d.uploadedBy ? ` · ${d.uploadedBy}` : ""} · {new Date(d.createdAt).toLocaleDateString("id-ID")}
                </p>
              </div>
              {d.url && (
                <a
                  href={d.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Unduh ${d.name}`}
                  className="rounded-md p-1.5 text-ptba-steel-blue hover:bg-ptba-section-bg"
                >
                  <Download className="h-4 w-4" />
                </a>
              )}
              {canManage && (
                <button
                  onClick={() => handleDelete(d)}
                  aria-label={`Hapus ${d.name}`}
                  className="rounded-md p-1.5 text-ptba-gray hover:bg-red-50 hover:text-ptba-red"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {canManage && (
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-ptba-light-gray pt-4">
          <select
            aria-label="Kategori dokumen"
            value={newCategory}
            onChange={(e) => setNewCategory(e.target.value as WinnerDocCategory)}
            className="rounded-lg border border-gray-200 px-2 py-2 text-sm outline-none focus:border-ptba-steel-blue"
          >
            {WINNER_DOC_CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>{c.label}</option>
            ))}
          </select>
          <input
            aria-label="Nama dokumen"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Nama dokumen (opsional)"
            className="min-w-[160px] flex-1 rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-ptba-steel-blue"
          />
          <label className={`inline-flex cursor-pointer items-center gap-2 rounded-lg bg-ptba-navy px-4 py-2 text-sm font-medium text-white hover:bg-ptba-navy/90 ${uploading ? "pointer-events-none opacity-60" : ""}`}>
            {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
            {uploading ? "Mengunggah..." : "Unggah Dokumen"}
            <input
              type="file"
              accept=".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png,.webp"
              className="sr-only"
              disabled={uploading}
              onChange={(e) => { handleUpload(e.target.files?.[0]); e.target.value = ""; }}
            />
          </label>
        </div>
      )}

      {error && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-ptba-red">{error}</p>}
    </div>
  );
}
