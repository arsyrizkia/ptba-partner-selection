"use client";

import { useState } from "react";
import { Trophy, Upload, X, Loader2, FileText, AlertTriangle, ArrowLeft, Send, Paperclip } from "lucide-react";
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

/** Every mitra still in the running: the candidates plus shortlisted mitra without Phase 2 documents */
export interface RunningPartner {
  partnerId: string;
  name: string;
  submittedPhase2: boolean;
}

const NOT_SUBMITTED_REASON = "Tidak mengirim dokumen Fase 2";

interface PendingLetter {
  file: File;
  /** Set once uploaded, so a retry after a failure does not upload it again */
  uploadedId?: string;
}

interface PendingDoc {
  key: string;
  file: File;
  name: string;
  category: WinnerDocCategory;
}

const ACCEPT = ".pdf,.doc,.docx,.xls,.xlsx,.jpg,.jpeg,.png,.webp";
const MAX_SIZE = 50 * 1024 * 1024;
const MAX_LETTER_SIZE = 4 * 1024 * 1024;

async function uploadResultLetter(projectId: string, token: string, partnerId: string, file: File): Promise<string> {
  const formData = new FormData();
  formData.append("partnerId", partnerId);
  formData.append("file", file);
  const res = await fetchWithAuth(`/projects/${projectId}/result-letters`, { method: "POST", token, body: formData });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Gagal mengunggah ${file.name}`);
  return data.letter.id;
}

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

type EmailLang = "en" | "id";

/** Email text in both languages. An empty language is left out of the email. */
type EmailText = Record<EmailLang, string>;

// English first: that is the order inside the email
const EMAIL_LANGS: { value: EmailLang; label: string }[] = [
  { value: "en", label: "English" },
  { value: "id", label: "Indonesia" },
];

// Default email text, matching the API's default bilingual email. Left
// unchanged, the API sends that email; edited, it sends exactly these texts.
const DEFAULT_WINNER_EMAIL: EmailText = {
  en: `Hello {nama_penerima},

We are pleased to inform you that {nama_perusahaan} has been selected as the strategic partner for the project {nama_proyek}.

PTBA will contact your company regarding the next steps of the partnership process. You can also view the result on the PRIMA PTBA portal.`,
  id: `Halo {nama_penerima},

Kami dengan senang hati memberitahukan bahwa {nama_perusahaan} terpilih sebagai mitra strategis untuk proyek {nama_proyek}.

PTBA akan menghubungi perusahaan Anda terkait tahapan kemitraan selanjutnya. Hasil ini juga dapat dilihat melalui portal PRIMA PTBA.`,
};

const DEFAULT_NOT_SELECTED_EMAIL: EmailText = {
  en: `Hello {nama_penerima},

Thank you for the participation of {nama_perusahaan} in the strategic partner selection for the project {nama_proyek}.

After careful consideration, we regret to inform you that {nama_perusahaan} has not been selected as the strategic partner for this project.

We greatly appreciate the time and effort you have invested in this process. We hope to work with your company on future opportunities.`,
  id: `Halo {nama_penerima},

Terima kasih atas partisipasi {nama_perusahaan} dalam proses seleksi mitra strategis untuk proyek {nama_proyek}.

Setelah melalui pertimbangan yang menyeluruh, dengan berat hati kami sampaikan bahwa {nama_perusahaan} belum terpilih sebagai mitra strategis untuk proyek ini.

Kami sangat menghargai waktu dan usaha yang telah Anda berikan dalam proses ini. Kami berharap dapat bekerja sama dengan perusahaan Anda di kesempatan lain.`,
};

const PLACEHOLDERS = ["{nama_penerima}", "{nama_perusahaan}", "{nama_proyek}"];

const isEdited = (text: EmailText, def: EmailText, lang: EmailLang) => text[lang].trim() !== def[lang].trim();
const isEmptyEmail = (text: EmailText) => EMAIL_LANGS.every((l) => !text[l.value].trim());

/** Sends the texts only when EBD changed one; otherwise the default email goes out */
const customOrNull = (text: EmailText, def: EmailText): Record<EmailLang, string | null> =>
  EMAIL_LANGS.some((l) => isEdited(text, def, l.value))
    ? { en: text.en.trim() || null, id: text.id.trim() || null }
    : { en: null, id: null };

/** What will happen with the two languages, and whether it needs a second look */
function emailLangStatus(text: EmailText, def: EmailText): { text: string; warn: boolean } {
  if (isEmptyEmail(text)) return { text: "Isi minimal satu bahasa.", warn: true };
  const empty = EMAIL_LANGS.find((l) => !text[l.value].trim());
  if (empty) {
    const other = EMAIL_LANGS.find((l) => l.value !== empty.value)!;
    return { text: `Versi ${empty.label} kosong, jadi email hanya dikirim dalam versi ${other.label}.`, warn: true };
  }
  const edited = EMAIL_LANGS.filter((l) => isEdited(text, def, l.value));
  if (edited.length === 1) {
    const untouched = EMAIL_LANGS.find((l) => l.value !== edited[0].value)!;
    return {
      text: `Versi ${untouched.label} masih teks bawaan dan ikut terkirim. Sesuaikan isinya, atau kosongkan jika hanya mengirim versi ${edited[0].label}.`,
      warn: true,
    };
  }
  return { text: "Dikirim dua bahasa dalam satu email: English di atas, Indonesia di bawah.", warn: false };
}

function LangTabs({
  idPrefix,
  label,
  lang,
  onChange,
}: {
  idPrefix: string;
  label: string;
  lang: EmailLang;
  onChange: (lang: EmailLang) => void;
}) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex rounded-lg bg-ptba-section-bg p-0.5">
      {EMAIL_LANGS.map((l) => (
        <button
          key={l.value}
          type="button"
          role="tab"
          id={`${idPrefix}-tab-${l.value}`}
          aria-selected={lang === l.value}
          aria-controls={`${idPrefix}-panel`}
          tabIndex={lang === l.value ? 0 : -1}
          onClick={() => onChange(l.value)}
          onKeyDown={(e) => {
            if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
            e.preventDefault();
            const next = EMAIL_LANGS.find((x) => x.value !== lang)!.value;
            onChange(next);
            document.getElementById(`${idPrefix}-tab-${next}`)?.focus();
          }}
          className={cn(
            "rounded-md px-3 py-1 text-xs font-medium transition-colors",
            lang === l.value ? "bg-white text-ptba-navy shadow-sm" : "text-ptba-gray hover:text-ptba-charcoal",
          )}
        >
          {l.label}
        </button>
      ))}
    </div>
  );
}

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
  value: EmailText;
  defaultValue: EmailText;
  onChange: (v: EmailText) => void;
}) {
  const [lang, setLang] = useState<EmailLang>("en");
  const status = emailLangStatus(value, defaultValue);
  return (
    <div>
      <p className="text-xs font-semibold text-ptba-charcoal">{label}</p>
      <p className="mb-2 mt-1 text-[11px] text-ptba-gray">{hint}</p>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <LangTabs idPrefix={id} label={`Bahasa ${label}`} lang={lang} onChange={setLang} />
        {isEdited(value, defaultValue, lang) && (
          <button
            type="button"
            onClick={() => onChange({ ...value, [lang]: defaultValue[lang] })}
            className="text-[11px] font-medium text-ptba-steel-blue hover:underline"
          >
            Kembalikan teks bawaan
          </button>
        )}
      </div>
      <div role="tabpanel" id={`${id}-panel`} aria-labelledby={`${id}-tab-${lang}`}>
        <textarea
          key={lang}
          aria-label={`${label}, versi ${EMAIL_LANGS.find((l) => l.value === lang)!.label}`}
          value={value[lang]}
          onChange={(e) => onChange({ ...value, [lang]: e.target.value })}
          rows={7}
          maxLength={10000}
          className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm leading-relaxed outline-none focus:border-ptba-steel-blue focus:ring-2 focus:ring-ptba-steel-blue/20"
        />
      </div>
      <p className={cn("mt-1 text-[11px]", status.warn ? "text-amber-700" : "text-ptba-gray")}>{status.text}</p>
    </div>
  );
}

function EmailPreview({
  id,
  title,
  value,
  defaultValue,
  companyName,
  projectName,
}: {
  id: string;
  title: string;
  value: EmailText;
  defaultValue: EmailText;
  companyName: string;
  projectName: string;
}) {
  const [lang, setLang] = useState<EmailLang>(value.en.trim() ? "en" : "id");
  const status = emailLangStatus(value, defaultValue);
  return (
    <details className="rounded-lg border border-ptba-light-gray">
      <summary className="cursor-pointer px-4 py-2.5 text-sm font-medium text-ptba-steel-blue">
        {title}
        <span className={cn("mt-0.5 block text-xs font-normal", status.warn ? "text-amber-700" : "text-ptba-gray")}>{status.text}</span>
      </summary>
      <div className="border-t border-ptba-light-gray px-4 py-3">
        <LangTabs idPrefix={id} label={`Bahasa ${title}`} lang={lang} onChange={setLang} />
        <p
          role="tabpanel"
          id={`${id}-panel`}
          aria-labelledby={`${id}-tab-${lang}`}
          className="mt-3 whitespace-pre-wrap text-sm leading-relaxed text-ptba-charcoal"
        >
          {value[lang].trim()
            ? value[lang]
                .replaceAll("{nama_perusahaan}", companyName)
                .replaceAll("{nama_proyek}", projectName)
                .replaceAll("{nama_penerima}", "[nama kontak mitra]")
            : <span className="text-ptba-gray">Tidak dikirim (kosong).</span>}
        </p>
      </div>
    </details>
  );
}

export function WinnerSelectionModal({
  projectId,
  projectName,
  candidates,
  partners,
  accessToken,
  onClose,
  onAnnounced,
}: {
  projectId: string;
  projectName: string;
  candidates: WinnerCandidate[];
  /** Everyone but the winner ends up either "Tidak Terpilih" (emailed) or "Gugur" (not emailed) */
  partners: RunningPartner[];
  accessToken: string;
  onClose: () => void;
  onAnnounced: (project: any) => void;
}) {
  const [step, setStep] = useState<"form" | "confirm">("form");
  const [winnerId, setWinnerId] = useState<string | null>(candidates.length === 1 ? candidates[0].partnerId : null);
  const [docs, setDocs] = useState<PendingDoc[]>([]);
  const [letters, setLetters] = useState<Record<string, PendingLetter>>({});
  const [letterError, setLetterError] = useState<string | null>(null);
  // Ruled-out mitra with the internal reason. Mitra that never sent Phase 2
  // documents start here; EBD can still move them back
  const [disqualified, setDisqualified] = useState<Record<string, string>>(() =>
    Object.fromEntries(partners.filter((p) => !p.submittedPhase2).map((p) => [p.partnerId, NOT_SUBMITTED_REASON])),
  );
  const [notes, setNotes] = useState("");
  const [winnerEmail, setWinnerEmail] = useState(DEFAULT_WINNER_EMAIL);
  const [notSelectedEmail, setNotSelectedEmail] = useState(DEFAULT_NOT_SELECTED_EMAIL);
  const [submitting, setSubmitting] = useState(false);
  const [progress, setProgress] = useState("");
  const [error, setError] = useState<string | null>(null);

  const winner = candidates.find((c) => c.partnerId === winnerId);
  const isDisqualified = (partnerId: string) => partnerId !== winnerId && partnerId in disqualified;
  const others = partners.filter((p) => p.partnerId !== winnerId);
  const droppedPartners = partners.filter((p) => isDisqualified(p.partnerId));
  const recipients = partners.filter((p) => !isDisqualified(p.partnerId));
  const missingReason = droppedPartners.some((p) => !disqualified[p.partnerId].trim());
  const notSelectedCount = recipients.filter((p) => p.partnerId !== winnerId).length;

  const markDisqualified = (p: RunningPartner) =>
    setDisqualified((prev) => (p.partnerId in prev ? prev : { ...prev, [p.partnerId]: p.submittedPhase2 ? "" : NOT_SUBMITTED_REASON }));
  const unmarkDisqualified = (partnerId: string) =>
    setDisqualified((prev) => {
      const next = { ...prev };
      delete next[partnerId];
      return next;
    });
  const missingLetters = recipients.filter((r) => !letters[r.partnerId]).length;
  // Winner first, so the two kinds of email are easy to tell apart
  const sortedRecipients = [...recipients].sort((a, b) => Number(b.partnerId === winnerId) - Number(a.partnerId === winnerId));

  const pickLetter = (partnerId: string, file: File | undefined) => {
    if (!file) return;
    if (file.type !== "application/pdf") { setLetterError("Surat harus berupa file PDF."); return; }
    if (file.size > MAX_LETTER_SIZE) { setLetterError(`Ukuran surat maksimal 4 MB: ${file.name}`); return; }
    setLetterError(null);
    setLetters((prev) => ({ ...prev, [partnerId]: { file } }));
  };

  const removeLetter = (partnerId: string) =>
    setLetters((prev) => {
      const next = { ...prev };
      delete next[partnerId];
      return next;
    });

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
      const letterIds: string[] = [];
      const pendingLetters = Object.entries(letters).filter(([partnerId]) => recipients.some((r) => r.partnerId === partnerId));
      for (let i = 0; i < pendingLetters.length; i++) {
        const [partnerId, letter] = pendingLetters[i];
        let letterId = letter.uploadedId;
        if (!letterId) {
          setProgress(`Mengunggah surat ${i + 1} dari ${pendingLetters.length}...`);
          letterId = await uploadResultLetter(projectId, accessToken, partnerId, letter.file);
          const uploadedId = letterId;
          setLetters((prev) => ({ ...prev, [partnerId]: { ...letter, uploadedId } }));
        }
        letterIds.push(letterId);
      }
      setProgress("Menetapkan pemenang dan mengirim email...");
      const winnerBody = customOrNull(winnerEmail, DEFAULT_WINNER_EMAIL);
      const notSelectedBody = notSelectedCount > 0 ? customOrNull(notSelectedEmail, DEFAULT_NOT_SELECTED_EMAIL) : null;
      const res = await api<{ data: any }>(`/projects/${projectId}/announce-winner`, {
        method: "POST",
        token: accessToken,
        body: {
          winnerPartnerId: winnerId,
          notes: notes.trim() || null,
          winnerEmailBody: winnerBody.id,
          winnerEmailBodyEn: winnerBody.en,
          notSelectedEmailBody: notSelectedBody?.id ?? null,
          notSelectedEmailBodyEn: notSelectedBody?.en ?? null,
          letterIds,
          disqualified: droppedPartners.map((p) => ({ partnerId: p.partnerId, reason: disqualified[p.partnerId].trim() })),
          emailPartnerIds: recipients.map((r) => r.partnerId),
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
                        "flex items-center gap-3 rounded-xl border-2 px-4 py-3 transition-colors",
                        isDisqualified(c.partnerId) ? "cursor-not-allowed opacity-60" : "cursor-pointer",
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
                        disabled={isDisqualified(c.partnerId)}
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
                      {isDisqualified(c.partnerId) && <span className="text-xs font-medium text-[#9B4A4A]">Gugur</span>}
                    </label>
                  ))}
                </div>
              )}
            </section>

            {/* 2. Everyone else: not selected (emailed) or ruled out (not emailed) */}
            {winnerId && others.length > 0 && (
              <section>
                <h3 className="mb-1 text-sm font-semibold text-ptba-charcoal">2. Status mitra lain</h3>
                <p className="mb-3 text-xs text-ptba-gray">
                  <strong>Tidak Terpilih</strong> menerima email hasil. <strong>Gugur</strong> tidak menerima email, surat, atau popup, dan di portal tampil sebagai Tidak Lolos.
                </p>
                <ul className="space-y-2">
                  {others.map((p) => {
                    const dropped = isDisqualified(p.partnerId);
                    return (
                      <li key={p.partnerId} className="rounded-lg border border-ptba-light-gray px-3 py-2.5">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                          <div className="min-w-0 flex-1 basis-48">
                            <p className="text-sm font-medium text-ptba-charcoal">{p.name}</p>
                            {!p.submittedPhase2 && <p className="text-[11px] text-ptba-gray">{NOT_SUBMITTED_REASON}</p>}
                          </div>
                          <div role="radiogroup" aria-label={`Status ${p.name}`} className="flex gap-4">
                            <label className="flex cursor-pointer items-center gap-1.5 text-xs text-ptba-charcoal">
                              <input
                                type="radio"
                                name={`status-${p.partnerId}`}
                                checked={!dropped}
                                onChange={() => unmarkDisqualified(p.partnerId)}
                                className="h-4 w-4 accent-ptba-navy"
                              />
                              Tidak Terpilih
                            </label>
                            <label className="flex cursor-pointer items-center gap-1.5 text-xs text-ptba-charcoal">
                              <input
                                type="radio"
                                name={`status-${p.partnerId}`}
                                checked={dropped}
                                onChange={() => markDisqualified(p)}
                                className="h-4 w-4 accent-ptba-navy"
                              />
                              Gugur
                            </label>
                          </div>
                        </div>
                        {dropped && (
                          <input
                            aria-label={`Alasan ${p.name} gugur`}
                            value={disqualified[p.partnerId]}
                            onChange={(e) => setDisqualified((prev) => ({ ...prev, [p.partnerId]: e.target.value }))}
                            maxLength={2000}
                            placeholder="Alasan gugur (wajib, hanya terlihat internal PTBA)"
                            className="mt-2 w-full rounded-md border border-gray-200 px-2.5 py-1.5 text-sm outline-none focus:border-ptba-steel-blue"
                          />
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}

            {/* 3. Supporting documents */}
            <section>
              <h3 className="mb-1 text-sm font-semibold text-ptba-charcoal">3. Dokumen pendukung (opsional)</h3>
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

            {/* 4. Notes */}
            <section>
              <label htmlFor="winner-notes" className="mb-1 block text-sm font-semibold text-ptba-charcoal">
                4. Catatan internal (opsional)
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

            {/* 5. Email text */}
            <section className="space-y-4">
              <div>
                <h3 className="mb-1 text-sm font-semibold text-ptba-charcoal">5. Isi email</h3>
                <p className="text-xs text-ptba-gray">
                  Email dikirim dua bahasa. Ganti tab untuk mengubah teks tiap bahasa. Kode berikut diganti otomatis untuk tiap penerima:{" "}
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
                  hint={winnerId ? `Dikirim ke ${notSelectedCount} mitra yang tidak terpilih.` : "Dikirim ke mitra yang tidak terpilih."}
                  value={notSelectedEmail}
                  defaultValue={DEFAULT_NOT_SELECTED_EMAIL}
                  onChange={setNotSelectedEmail}
                />
              )}
            </section>

            {/* 6. Official letter per mitra, attached to its email */}
            <section>
              <h3 className="mb-1 text-sm font-semibold text-ptba-charcoal">6. Lampiran surat per mitra (opsional)</h3>
              <p className="mb-3 text-xs text-ptba-gray">
                Setiap mitra hanya menerima surat yang dipilih di barisnya sendiri, sebagai lampiran email. PDF, maks. 4 MB.
              </p>
              <ul className="space-y-2">
                {sortedRecipients.map((r) => {
                  const letter = letters[r.partnerId];
                  const isWinner = r.partnerId === winnerId;
                  return (
                    <li key={r.partnerId} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-ptba-light-gray px-3 py-2.5">
                      <div className="min-w-0 flex-1 basis-48">
                        <p className="truncate text-sm font-medium text-ptba-charcoal">{r.name}</p>
                        {winnerId && (
                          <p className={cn("text-[11px] font-medium", isWinner ? "text-green-700" : "text-[#9B4A4A]")}>
                            {isWinner ? "Pemenang" : "Tidak Terpilih"}
                          </p>
                        )}
                      </div>
                      {letter ? (
                        <div className="flex min-w-0 max-w-full items-center gap-2 rounded-md bg-ptba-section-bg px-2.5 py-1.5 sm:max-w-[60%]">
                          <Paperclip className="h-3.5 w-3.5 shrink-0 text-ptba-steel-blue" />
                          <span className="truncate text-xs text-ptba-charcoal" title={letter.file.name}>{letter.file.name}</span>
                          <button
                            type="button"
                            onClick={() => removeLetter(r.partnerId)}
                            aria-label={`Hapus surat untuk ${r.name}`}
                            className="shrink-0 rounded p-0.5 text-ptba-gray hover:text-ptba-red"
                          >
                            <X className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      ) : (
                        <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-ptba-light-gray px-3 py-1.5 text-xs font-medium text-ptba-steel-blue focus-within:ring-2 focus-within:ring-ptba-steel-blue/30 hover:bg-ptba-section-bg">
                          <Upload className="h-3.5 w-3.5" /> Pilih surat
                          <input
                            type="file"
                            accept="application/pdf,.pdf"
                            aria-label={`Pilih surat untuk ${r.name}`}
                            className="sr-only"
                            onChange={(e) => { pickLetter(r.partnerId, e.target.files?.[0]); e.target.value = ""; }}
                          />
                        </label>
                      )}
                    </li>
                  );
                })}
              </ul>
              {letterError && <p className="mt-2 text-xs text-ptba-red">{letterError}</p>}
            </section>

            {missingReason && (
              <p className="text-xs text-amber-700">Isi alasan untuk setiap mitra yang gugur sebelum melanjutkan.</p>
            )}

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
              {droppedPartners.length > 0 && (
                <li className="flex gap-2">
                  <span aria-hidden="true">•</span>
                  <span><strong>{droppedPartners.length} mitra</strong> dinyatakan <strong>Gugur</strong> dan <strong>tidak menerima email</strong>.</span>
                </li>
              )}
              <li className="flex gap-2"><span aria-hidden="true">•</span>{docs.length > 0 ? `${docs.length} dokumen pendukung akan diunggah.` : "Tidak ada dokumen pendukung yang diunggah."}</li>
              <li className="flex gap-2"><span aria-hidden="true">•</span>Proyek berstatus <strong>Selesai</strong>.</li>
            </ul>
            <div className="rounded-lg border border-ptba-light-gray">
              <p className="px-4 py-2.5 text-sm font-medium text-ptba-charcoal">Menerima email ({recipients.length})</p>
              <ul className="divide-y divide-ptba-light-gray/70 border-t border-ptba-light-gray">
                {sortedRecipients.map((r) => {
                  const letter = letters[r.partnerId];
                  return (
                    <li key={r.partnerId} className="px-4 py-2 text-sm">
                      <p className="font-medium text-ptba-charcoal">
                        {r.name}{" "}
                        <span className={cn("text-xs", r.partnerId === winnerId ? "text-green-700" : "text-[#9B4A4A]")}>
                          ({r.partnerId === winnerId ? "Pemenang" : "Tidak Terpilih"})
                        </span>
                      </p>
                      <p className={cn("flex items-start gap-1.5 text-xs", letter ? "text-ptba-gray" : "text-amber-700")}>
                        {letter && <Paperclip className="mt-0.5 h-3 w-3 shrink-0" />}
                        <span className="break-all">{letter ? letter.file.name : "Tanpa lampiran"}</span>
                      </p>
                    </li>
                  );
                })}
              </ul>
            </div>
            {droppedPartners.length > 0 && (
              <div className="rounded-lg border border-ptba-light-gray">
                <p className="px-4 py-2.5 text-sm font-medium text-ptba-charcoal">Gugur, tidak menerima email ({droppedPartners.length})</p>
                <ul className="divide-y divide-ptba-light-gray/70 border-t border-ptba-light-gray">
                  {droppedPartners.map((p) => (
                    <li key={p.partnerId} className="px-4 py-2 text-sm">
                      <p className="font-medium text-ptba-charcoal">{p.name}</p>
                      <p className="text-xs text-ptba-gray">Alasan: {disqualified[p.partnerId]}</p>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {missingLetters > 0 && missingLetters < recipients.length && (
              <div className="flex gap-2 rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                {missingLetters} mitra belum punya surat. Emailnya tetap terkirim tanpa lampiran, dan surat tidak bisa disusulkan lewat aplikasi.
              </div>
            )}
            <EmailPreview
              id="preview-winner"
              title="Pratinjau email untuk pemenang"
              value={winnerEmail}
              defaultValue={DEFAULT_WINNER_EMAIL}
              companyName={winner?.name ?? ""}
              projectName={projectName}
            />
            {notSelectedCount > 0 && (
              <EmailPreview
                id="preview-not-selected"
                title="Pratinjau email untuk mitra tidak terpilih"
                value={notSelectedEmail}
                defaultValue={DEFAULT_NOT_SELECTED_EMAIL}
                companyName="[nama perusahaan mitra]"
                projectName={projectName}
              />
            )}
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
                disabled={!winnerId || missingReason || isEmptyEmail(winnerEmail) || (notSelectedCount > 0 && isEmptyEmail(notSelectedEmail))}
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
