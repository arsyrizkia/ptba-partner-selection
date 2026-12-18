"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { Handshake, X } from "lucide-react";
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
 * Shows the Phase 2 result (winner / not selected) once per login for each
 * application; the auth context clears the seen keys on every login.
 */
export default function Phase2ResultPopup() {
  const { accessToken, role } = useAuth();
  const router = useRouter();
  const t = useTranslations("phase2Result");
  const [queue, setQueue] = useState<ResultApp[] | null>(null);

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
      <div className="relative z-10 max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white shadow-2xl">
        {!isWinner && <div className="h-1.5 bg-[#D9A3A3]" />}
        <button
          onClick={dismiss}
          aria-label={t("close")}
          className="absolute right-3 top-4 rounded-lg p-1.5 text-ptba-gray hover:bg-ptba-section-bg hover:text-ptba-charcoal"
        >
          <X className="h-5 w-5" />
        </button>
        <div className="px-7 pb-7 pt-8 text-center">
          <div className={`mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full ${isWinner ? "bg-green-50" : "bg-[#FBF3F3]"}`}>
            <Handshake className={`h-8 w-8 ${isWinner ? "text-green-700" : "text-[#B06A6A]"}`} aria-hidden="true" />
          </div>
          <h2 id="phase2-result-title" className={`text-xl font-bold ${isWinner ? "text-green-800" : "text-[#9B4A4A]"}`}>
            {isWinner ? t("winnerTitle") : t("notSelectedTitle")}
          </h2>
          {isWinner && <p className="mt-2 text-base font-semibold text-ptba-charcoal">{t("winnerSubtitle")}</p>}
          <div className="mt-3 space-y-3 text-sm leading-relaxed text-ptba-charcoal">
            {(isWinner
              ? [t("winnerBody", values), t("winnerNext")]
              : [t("notSelectedThanks", values), t("notSelectedBody"), t("notSelectedClosing")]
            ).map((text) => <p key={text}>{text}</p>)}
          </div>
          <div className={`flex flex-col gap-2 sm:flex-row ${isWinner ? "mt-5 border-t border-ptba-light-gray pt-5" : "mt-6"}`}>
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
