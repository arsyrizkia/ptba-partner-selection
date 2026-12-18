"use client";

import { useState } from "react";
import { Trophy, Upload, X, Loader2, FileText, AlertTriangle, ArrowLeft, Send } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { api, fetchWithAuth, ApiClientError } from "@/lib/api/client";

export const WINNER_DOC_CATEGORIES = [
  { value: "bast", label: "BAST" },
  { value: "bukti_pendukung", label: "Bukti Pendukung" },
  { value: "lainnya", label: "Lainnya" },
] as const;

export type WinnerDocCategory = (typeof WINNER_DOC_CATEGORIES)[number]["value"];

export interface WinnerCandidate {
  partnerId: string;
  name: string;
  phase2SubmittedAt?: string | null;
}

interface PendingDoc {
  key: string;
  file: File;
  name: string;
  category: WinnerDocCategory;
}

const ACCEPT = ".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png,.webp";
const MAX_SIZE = 50 * 1024 * 1024;

export async function uploadWinnerDocument(
  projectId: string,
  token: string,
  doc: { file: File; name: string; category: WinnerDocCategory },
) {
  const formData = new FormData();
  formData.append("file", doc.file);
  formData.append("name", doc.name.trim() || doc.file.name);
  formData.append("category", doc.category);
  const res = await fetchWithAuth(`/projects/${projectId}/winner-documents`, { method: "POST", token, body: formData });
  if (!res.ok) {
    const d = await res.json().catch(() => ({}));
    throw new Error((d as any).error || `Gagal mengunggah ${doc.file.name}`);
  }
  return res.json();
}

// Default email text, matching the Indonesian part of the API's default
// bilingual email. Left unchanged, the API sends that bilingual email;
// edited, it sends exactly this text (Indonesian only).
export const DEFAULT_WINNER_EMAIL = `Halo {nama_penerima},

Kami dengan senang hati memberitahukan bahwa {nama_perusahaan} terpilih sebagai pemenang seleksi mitra untuk proyek {nama_proyek}.

Tim PTBA akan menghubungi Anda terkait tahapan selanjutnya. Hasil ini juga dapat dilihat melalui portal PRIMA PTBA.`;

export const DEFAULT_NOT_SELECTED_EMAIL = `Halo {nama_penerima},

Terima kasih atas partisipasi {nama_perusahaan} dalam proses seleksi mitra untuk proyek {nama_proyek}.

Setelah melalui pertimbangan yang menyeluruh, dengan berat hati kami sampaikan bahwa {nama_perusahaan} belum terpilih sebagai pemenang pada proyek ini.

Kami sangat menghargai waktu dan usaha yang telah Anda berikan dalam proses ini. Kami berharap dapat bekerja sama dengan perusahaan Anda di kesempatan lain.`;

const PLACEHOLDERS = ["{nama_penerima}", "{nama_perusahaan}", "{nama_proyek}"];

/** Sends the text only when EBD changed it; otherwise the default email goes out */
const customOrNull = (text: string, def: string) =>
  text.trim() && text.trim() !== def.trim() ? text.trim() : null;

function EmailTextField({
  id,
  label,
  hint,
  value,
  defaultValue,
  onChange,
}: {
  id: string;
  label: string;
  hint: string;
  value: string;
  defaultValue: string;
  onChange: (v: string) => void;
}) {
  const edited = value.trim() !== defaultValue.trim();
  return (
    <div>
      <div className="mb-1 flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-xs font-semibold text-ptba-charcoal">{label}</label>
        {edited && (
          <button
            type="button"
            onClick={() => onChange(defaultValue)}
            className="text-[11px] font-medium text-ptba-steel-blue hover:underline"
          >
            Kembalikan teks bawaan
          </button>
        )}
      </div>
      <p className="mb-1.5 text-[11px] text-ptba-gray">{hint}</p>
      <textarea
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        rows={7}
        maxLength={10000}
        className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm leading-relaxed outline-none focus:border-ptba-steel-blue focus:ring-2 focus:ring-ptba-steel-blue/20"
      />
      <p className="mt-1 text-[11px] text-ptba-gray">
        {edited ? "Teks ini dikirim apa adanya (Bahasa Indonesia)." : "Teks bawaan: email dikirim dwibahasa (Inggris dan Indonesia)."}
      </p>
    </div>
  );
}

export function WinnerSelectionModal({
  projectId,
  projectName,
  candidates,
  notSelectedCount,
  accessToken,
  onClose,
  onAnnounced,
}: {
  projectId: string;
  projectName: string;
  candidates: WinnerCandidate[];
  /** Mitra that will be marked "Tidak Terpilih" (shortlisted, minus the winner) */
  notSelectedCount: number;
  accessToken: string;
  onClose: () => void;
  onAnnounced: (project: any) => void;
}) {
  const [step, setStep] = useState<"form" | "confirm">("form");
  const [winnerId, setWinnerId] = useState<string | null>(candidates.length === 1 ? candidates[0].partnerId : null);
  const [docs, setDocs] = useState<PendingDoc[]>([]);
  const [notes, setNotes] = useState("");
  const [winnerEmail, setWinnerEmail] = useState(DEFAULT_WINNER_EMAIL);
  const [notSelectedEmail, setNotSelectedEmail] = useState(DEFAULT_NOT_SELECTED_EMAIL);
  const [submitting, setSubmitting] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState<string | null>(null);

  const winner = candidates.find((c) => c.partnerId === winnerId);

  const addFiles = (files: FileList | null) => {
    if (!files) return;
    const tooBig = Array.from(files).filter((f) => f.size > MAX_SIZE);
    if (tooBig.length) setError(`Ukuran file maksimal 50 MB: ${tooBig.map((f) => f.name).join(", ")}`);
    const ok = Array.from(files).filter((f) => f.size <= MAX_SIZE);
    setDocs((prev) => [
      ...prev,
      ...ok.map((file) => ({
        key: `${file.name}-${file.size}-${Math.random().toString(36).slice(2)}`,
        file,
        name: file.name.replace(/\.[^.]+$/, ""),
        category: (/bast|serah terima/i.test(file.name) ? "bast" : "bukti_pendukung") as WinnerDocCategory,
      })),
    ]);
  };

  const updateDoc = (key: string, patch: Partial<PendingDoc>) =>
    setDocs((prev) => prev.map((d) => (d.key === key ? { ...d, ...patch } : d)));

  const submit = async () => {
    if (!winnerId) return;
    setSubmitting(true);
    setError(null);
    try {
      // Documents first: they attach while the project is still at step 9
      // Each uploaded doc leaves the list right away, so a retry after a
      // failure does not upload it twice
      const pending = [...docs];
      for (let i = 0; i < pending.length; i++) {
        setProgress(`Mengunggah dokumen ${i + 1} dari ${pending.length}...`);
        await uploadWinnerDocument(projectId, accessToken, pending[i]);
        setDocs((prev) => prev.filter((x) => x.key !== pending[i].key));
      }
      setProgress("Menetapkan pemenang dan mengirim email...");
      const res = await api<{ data: any }>(`/projects/${projectId}/announce-winner`, {
        method: "POST",
        token: accessToken,
        body: {
          winnerPartnerId: winnerId,
          notes: notes.trim() || null,
          winnerEmailBody: customOrNull(winnerEmail, DEFAULT_WINNER_EMAIL),
          notSelectedEmailBody: notSelectedCount > 0 ? customOrNull(notSelectedEmail, DEFAULT_NOT_SELECTED_EMAIL) : null,
        },
      });
      onAnnounced(res.data);
    } catch (err) {
      const msg = err instanceof ApiClientError || err instanceof Error ? err.message : "Gagal menetapkan pemenang";
      setError(msg);
      setStep("form");
    } finally {
      setSubmitting(false);
      setProgress("");
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl bg-white shadow-2xl">
        <div className="flex items-start justify-between gap-4 border-b border-ptba-light-gray px-6 py-4">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-bold text-ptba-charcoal">
              <Trophy className="h-5 w-5 text-ptba-gold" />
              {step === "form" ? "Tetapkan Pemenang" : "Konfirmasi Pemenang"}
            </h2>
            <p className="text-sm text-ptba-gray">{projectName}</p>
          </div>
          <button
            onClick={onClose}
            disabled={submitting}
            aria-label="Tutup"
            className="rounded-lg p-1.5 text-ptba-gray hover:bg-ptba-section-bg hover:text-ptba-charcoal disabled:opacity-50"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {step === "form" ? (
          <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
            {/* 1. Pick the winner */}
            <section>
              <h3 className="mb-1 text-sm font-semibold text-ptba-charcoal">1. Pilih mitra pemenang</h3>
              <p className="mb-3 text-xs text-ptba-gray">Hanya mitra shortlist yang telah mengirim dokumen Fase 2.</p>
              {candidates.length === 0 ? (
                <p className="rounded-lg bg-ptba-section-bg px-4 py-3 text-sm text-ptba-gray">
                  Belum ada mitra yang mengirim dokumen Fase 2.
                </p>
              ) : (
                <div className="space-y-2">
                  {candidates.map((c) => (
                    <label
                      key={c.partnerId}
                      className={cn(
                        "flex cursor-pointer items-center gap-3 rounded-xl border-2 px-4 py-3 transition-colors",
                        winnerId === c.partnerId
                          ? "border-ptba-gold bg-ptba-gold/5"
                          : "border-ptba-light-gray hover:border-ptba-steel-blue/40",
                      )}
                    >
                      <input
                        type="radio"
                        name="winner"
                        value={c.partnerId}
                        checked={winnerId === c.partnerId}
                        onChange={() => setWinnerId(c.partnerId)}
                        className="h-4 w-4 accent-ptba-navy"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-ptba-charcoal">{c.name}</p>
                        {c.phase2SubmittedAt && (
                          <p className="text-xs text-ptba-gray">
                            Dokumen Fase 2 dikirim {new Date(c.phase2SubmittedAt).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" })}
                          </p>
                        )}
                      </div>
                      {winnerId === c.partnerId && <Trophy className="h-4 w-4 text-ptba-gold" />}
                    </label>
                  ))}
                </div>
              )}
            </section>

            {/* 2. Supporting documents */}
            <section>
              <h3 className="mb-1 text-sm font-semibold text-ptba-charcoal">2. Dokumen pendukung (opsional)</h3>
              <p className="mb-3 text-xs text-ptba-gray">
                BAST, bukti pendukung, atau dokumen lain. Hanya dapat dilihat tim internal PTBA, tidak oleh mitra. Dokumen juga bisa ditambahkan setelah pengumuman.
              </p>
              {docs.length > 0 && (
                <div className="mb-3 space-y-2">
                  {docs.map((d) => (
                    <div key={d.key} className="flex flex-wrap items-center gap-2 rounded-lg border border-ptba-light-gray px-3 py-2">
                      <FileText className="h-4 w-4 shrink-0 text-ptba-steel-blue" />
                      <input
                        aria-label="Nama dokumen"
                        value={d.name}
                        onChange={(e) => updateDoc(d.key, { name: e.target.value })}
                        className="min-w-0 flex-1 rounded-md border border-gray-200 px-2 py-1 text-sm outline-none focus:border-ptba-steel-blue"
                      />
                      <select
                        aria-label="Kategori dokumen"
                        value={d.category}
                        onChange={(e) => updateDoc(d.key, { category: e.target.value as WinnerDocCategory })}
                        className="rounded-md border border-gray-200 px-2 py-1 text-sm outline-none focus:border-ptba-steel-blue"
                      >
                        {WINNER_DOC_CATEGORIES.map((c) => (
                          <option key={c.value} value={c.value}>{c.label}</option>
                        ))}
                      </select>
                      <button
                        onClick={() => setDocs((prev) => prev.filter((x) => x.key !== d.key))}
                        aria-label={`Hapus ${d.file.name}`}
                        className="rounded-md p-1 text-ptba-gray hover:bg-red-50 hover:text-ptba-red"
                      >
                        <X className="h-4 w-4" />
                      </button>
                      <p className="w-full truncate pl-6 text-[11px] text-ptba-gray">{d.file.name}</p>
                    </div>
                  ))}
                </div>
              )}
              <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border-2 border-dashed border-ptba-light-gray px-4 py-4 text-sm text-ptba-steel-blue hover:border-ptba-steel-blue/50 hover:bg-ptba-section-bg">
                <Upload className="h-4 w-4" />
                Pilih file (PDF, Word, Excel, gambar — maks. 50 MB)
                <input
                  type="file"
                  multiple
                  accept={ACCEPT}
                  className="sr-only"
                  onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }}
                />
              </label>
            </section>

            {/* 3. Notes */}
            <section>
              <label htmlFor="winner-notes" className="mb-1 block text-sm font-semibold text-ptba-charcoal">
                3. Catatan internal (opsional)
              </label>
              <textarea
                id="winner-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={3}
                placeholder="Dasar penetapan pemenang, nomor nota dinas, dll."
                className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm outline-none focus:border-ptba-steel-blue focus:ring-2 focus:ring-ptba-steel-blue/20"
              />
            </section>

            {/* 4. Email text */}
            <section className="space-y-4">
              <div>
                <h3 className="mb-1 text-sm font-semibold text-ptba-charcoal">4. Isi email</h3>
                <p className="text-xs text-ptba-gray">
                  Ubah teks sesuai kebutuhan. Kode berikut diganti otomatis untuk tiap penerima:{" "}
                  {PLACEHOLDERS.map((ph, i) => (
                    <span key={ph}>
                      <code className="rounded bg-ptba-section-bg px-1 py-0.5 text-[11px] text-ptba-navy">{ph}</code>
                      {i < PLACEHOLDERS.length - 1 ? " " : ""}
                    </span>
                  ))}
                </p>
              </div>
              <EmailTextField
                id="winner-email"
                label="Email untuk pemenang"
                hint="Dikirim ke mitra pemenang, bersama tombol Lihat Proyek."
                value={winnerEmail}
                defaultValue={DEFAULT_WINNER_EMAIL}
                onChange={setWinnerEmail}
              />
              {notSelectedCount > 0 && (
                <EmailTextField
                  id="not-selected-email"
                  label="Email untuk mitra tidak terpilih"
                  hint={`Dikirim ke ${notSelectedCount} mitra yang tidak terpilih.`}
                  value={notSelectedEmail}
                  defaultValue={DEFAULT_NOT_SELECTED_EMAIL}
                  onChange={setNotSelectedEmail}
                />
              )}
            </section>

            {error && (
              <p className="rounded-lg bg-red-50 px-4 py-2.5 text-sm text-ptba-red">{error}</p>
            )}
          </div>
        ) : (
          <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
            <div className="rounded-xl border border-ptba-gold/40 bg-ptba-gold/5 p-4 text-center">
              <p className="text-xs font-medium uppercase tracking-wide text-ptba-gray">Pemenang</p>
              <p className="mt-1 text-lg font-bold text-ptba-navy">{winner?.name}</p>
            </div>
            <ul className="space-y-2 text-sm text-ptba-charcoal">
              <li className="flex gap-2"><span aria-hidden="true">•</span>Mitra pemenang menerima email ucapan selamat dan statusnya berubah menjadi <strong>Pemenang</strong>.</li>
              <li className="flex gap-2">
                <span aria-hidden="true">•</span>
                {notSelectedCount > 0
                  ? <span><strong>{notSelectedCount} mitra lain</strong> diberi status <strong>Tidak Terpilih</strong> dan menerima email pemberitahuan.</span>
                  : <span>Tidak ada mitra lain yang akan diberi status Tidak Terpilih.</span>}
              </li>
              <li className="flex gap-2"><span aria-hidden="true">•</span>{docs.length > 0 ? `${docs.length} dokumen pendukung akan diunggah.` : "Tidak ada dokumen pendukung yang diunggah."}</li>
              <li className="flex gap-2"><span aria-hidden="true">•</span>Proyek berstatus <strong>Selesai</strong>.</li>
            </ul>
            <details className="rounded-lg border border-ptba-light-gray">
              <summary className="cursor-pointer px-4 py-2.5 text-sm font-medium text-ptba-steel-blue">
                Pratinjau email untuk pemenang
              </summary>
              <p className="whitespace-pre-wrap border-t border-ptba-light-gray px-4 py-3 text-sm leading-relaxed text-ptba-charcoal">
                {winnerEmail
                  .replaceAll("{nama_perusahaan}", winner?.name ?? "")
                  .replaceAll("{nama_proyek}", projectName)
                  .replaceAll("{nama_penerima}", "[nama kontak mitra]")}
              </p>
            </details>
            <div className="flex gap-2 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              Tindakan ini tidak dapat dibatalkan. Email langsung terkirim ke mitra.
            </div>
            {submitting && (
              <p className="flex items-center gap-2 text-sm text-ptba-steel-blue">
                <Loader2 className="h-4 w-4 animate-spin" /> {progress}
              </p>
            )}
          </div>
        )}

        <div className="flex items-center justify-between gap-3 border-t border-ptba-light-gray px-6 py-4">
          {step === "form" ? (
            <>
              <button
                onClick={onClose}
                className="rounded-lg border border-ptba-light-gray px-4 py-2.5 text-sm font-medium text-ptba-gray hover:bg-ptba-section-bg"
              >
                Batal
              </button>
              <button
                onClick={() => { setError(null); setStep("confirm"); }}
                disabled={!winnerId || !winnerEmail.trim() || (notSelectedCount > 0 && !notSelectedEmail.trim())}
                className="inline-flex items-center gap-2 rounded-lg bg-ptba-navy px-5 py-2.5 text-sm font-semibold text-white hover:bg-ptba-navy/90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Lanjut
              </button>
            </>
          ) : (
            <>
              <button
                onClick={() => setStep("form")}
                disabled={submitting}
                className="inline-flex items-center gap-1.5 rounded-lg border border-ptba-light-gray px-4 py-2.5 text-sm font-medium text-ptba-gray hover:bg-ptba-section-bg disabled:opacity-50"
              >
                <ArrowLeft className="h-4 w-4" /> Kembali
              </button>
              <button
                onClick={submit}
                disabled={submitting || !winnerId}
                className="inline-flex items-center gap-2 rounded-lg bg-ptba-gold px-5 py-2.5 text-sm font-bold text-ptba-charcoal hover:bg-ptba-gold-light disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                Tetapkan &amp; Umumkan Pemenang
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
