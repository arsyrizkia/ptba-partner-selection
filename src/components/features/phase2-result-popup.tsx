"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Trophy, Handshake, X } from "lucide-react";
import { useAuth } from "@/lib/auth/auth-context";
import { api } from "@/lib/api/client";

interface ResultApp {
  id: string;
  project_id: string;
  project_name: string;
  partner_name: string;
  phase2_result: "Pemenang" | "Tidak Terpilih";
}

const seenKey = (appId: string) => `phase2_result_seen_${appId}`;

/**
 * Shows the Phase 2 result (winner / not selected) once per application,
 * the first time the mitra opens the portal after the winner is announced.
 * `onDone` fires once there is nothing (left) to show, so the layout can
 * hold back other popups until then instead of stacking them.
 */
export default function Phase2ResultPopup({ onDone }: { onDone?: () => void } = {}) {
  const { accessToken, role } = useAuth();
  const router = useRouter();
  const t = useTranslations("phase2Result");
  const [queue, setQueue] = useState<ResultApp[] | null>(null);
  const doneRef = useRef(false);

  useEffect(() => {
    if (role && role !== "mitra") { setQueue([]); return; }
    if (!accessToken) return;
    api<{ applications: any[] }>("/applications", { token: accessToken })
      .then((res) => {
        const unseen = (res.applications || []).filter(
          (a: any) =>
            (a.phase2_result === "Pemenang" || a.phase2_result === "Tidak Terpilih") &&
            !localStorage.getItem(seenKey(a.id)),
        );
        setQueue(unseen);
      })
      .catch(() => setQueue([]));
  }, [accessToken, role]);

  useEffect(() => {
    if (queue && queue.length === 0 && !doneRef.current) {
      doneRef.current = true;
      onDone?.();
    }
  }, [queue, onDone]);

  const current = queue?.[0];
  if (!current) return null;

  const dismiss = () => {
    localStorage.setItem(seenKey(current.id), "1");
    setQueue((prev) => (prev ? prev.slice(1) : prev));
  };

  const isWinner = current.phase2_result === "Pemenang";
  const values = { company: current.partner_name, project: current.project_name };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="phase2-result-title">
      <div className="fixed inset-0 bg-black/50" onClick={dismiss} aria-hidden="true" />
      <div className="relative z-10 w-full max-w-md overflow-hidden rounded-2xl bg-white shadow-2xl">
        <div className={isWinner ? "h-1.5 bg-green-600" : "h-1.5 bg-[#D9A3A3]"} />
        <button
          onClick={dismiss}
          aria-label={t("close")}
          className="absolute right-3 top-4 rounded-lg p-1.5 text-ptba-gray hover:bg-ptba-section-bg hover:text-ptba-charcoal"
        >
          <X className="h-5 w-5" />
        </button>
        <div className="px-7 pb-7 pt-8 text-center">
          <div className={`mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full ${isWinner ? "bg-green-50" : "bg-[#FBF3F3]"}`}>
            {isWinner
              ? <Trophy className="h-8 w-8 text-green-600" aria-hidden="true" />
              : <Handshake className="h-8 w-8 text-[#B06A6A]" aria-hidden="true" />}
          </div>
          <h2 id="phase2-result-title" className={`text-xl font-bold ${isWinner ? "text-green-800" : "text-[#9B4A4A]"}`}>
            {isWinner ? t("winnerTitle") : t("notSelectedTitle")}
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-ptba-charcoal">
            {isWinner ? t("winnerBody", values) : t("notSelectedBody", values)}
          </p>
          <div className="mt-6 flex flex-col gap-2 sm:flex-row">
            <button
              onClick={dismiss}
              className="flex-1 rounded-lg border border-ptba-light-gray px-4 py-2.5 text-sm font-medium text-ptba-gray hover:bg-ptba-section-bg"
            >
              {t("close")}
            </button>
            <button
              onClick={() => { const pid = current.project_id; dismiss(); router.push(`/mitra/projects/${pid}`); }}
              className={`flex-1 rounded-lg px-4 py-2.5 text-sm font-semibold ${isWinner ? "bg-green-700 text-white hover:bg-green-800" : "border border-[#E6C8C8] bg-[#F8E9E9] text-[#8F4141] hover:bg-[#F3DDDD]"}`}
            >
              {t("viewProject")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
