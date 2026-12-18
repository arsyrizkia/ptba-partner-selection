"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { FolderKanban, FileCheck, BarChart3, ArrowRight, Loader2, Clock, CheckCircle2, XCircle, Inbox, Trophy, MinusCircle } from "lucide-react";
import { cn } from "@/lib/utils/cn";
import { useAuth } from "@/lib/auth/auth-context";
import { api, projectApi } from "@/lib/api/client";
import { formatDate } from "@/lib/utils/format";
import { useTranslations } from "next-intl";

const STATUS_STYLE: Record<string, string> = {
  Draft: "bg-amber-50 text-amber-700 border border-amber-200",
  Dikirim: "bg-ptba-steel-blue/10 text-ptba-steel-blue border border-ptba-steel-blue/20",
  "Dalam Review": "bg-amber-50 text-amber-600 border border-amber-200",
  Shortlisted: "bg-green-50 text-green-700 border border-green-200",
  Terpilih: "bg-ptba-gold/15 text-ptba-navy border border-ptba-gold/40",
  notSelected: "bg-gray-100 text-gray-600 border border-gray-200",
  Ditolak: "bg-red-50 text-red-600 border border-red-200",
  Diterima: "bg-green-50 text-green-700 border border-green-200",
};

const STATUS_ICON: Record<string, typeof Clock> = {
  Draft: FileCheck,
  Dikirim: Clock,
  "Dalam Review": Clock,
  Shortlisted: CheckCircle2,
  Terpilih: Trophy,
  Ditolak: XCircle,
  notSelected: MinusCircle,
};

export default function MitraDashboardPage() {
  const { user, accessToken } = useAuth();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [applications, setApplications] = useState<any[]>([]);
  const [openProjectsCount, setOpenProjectsCount] = useState(0);
  const t = useTranslations("dashboard");
  const tc = useTranslations("common");

  useEffect(() => {
    if (!accessToken) return;
    Promise.all([
      api<{ applications: any[] }>("/applications", { token: accessToken }),
      projectApi(accessToken).list(),
    ]).then(([appRes, projRes]) => {
      setApplications(appRes.applications || []);
      const projects = projRes.data || [];
      setOpenProjectsCount(projects.filter((p: any) => p.isOpenForApplication).length);
    }).catch(() => {})
      .finally(() => setLoading(false));
  }, [accessToken]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <Loader2 className="h-8 w-8 animate-spin text-ptba-steel-blue" />
        <span className="ml-3 text-ptba-gray">{tc("loading")}</span>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Welcome Card */}
      <div className="rounded-xl bg-gradient-to-r from-ptba-navy to-ptba-steel-blue p-6 text-white">
        <h1 className="text-2xl font-bold">{t("welcome", { name: user?.name || "" })}</h1>
        <p className="mt-1 text-white/80 text-sm">{t("subtitle")}</p>
      </div>

      {/* KPI Cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="rounded-xl bg-white p-5 border border-ptba-light-gray/50">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-sm text-ptba-gray">{t("activeApplications")}</p>
              <p className="mt-1 text-3xl font-bold text-ptba-charcoal">{applications.length}</p>
            </div>
            <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-ptba-steel-blue">
              <FolderKanban className="h-6 w-6 text-white" />
            </div>
          </div>
        </div>
        <button
          onClick={() => router.push("/mitra/projects")}
          className="rounded-xl bg-white p-5 border border-ptba-light-gray/50 text-left hover:border-ptba-steel-blue/30 transition-all"
        >
          <div className="flex items-start justify-between">
            <div>
              <p className="text-sm text-ptba-gray">{t("availableProjects")}</p>
              {openProjectsCount > 0 ? (
                <p className="mt-1 text-3xl font-bold text-ptba-charcoal">{openProjectsCount}</p>
              ) : (
                <p className="mt-0.5 text-xs text-ptba-gray">{t("findProjectsDesc")}</p>
              )}
            </div>
            <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-ptba-green">
              <BarChart3 className="h-6 w-6 text-white" />
            </div>
          </div>
        </button>
      </div>

      {/* Lamaran Saya */}
      <div className="rounded-xl bg-white p-5 border border-ptba-light-gray/50">
        <div className="flex items-center justify-between mb-4">
          <h2 className="text-lg font-semibold text-ptba-charcoal">{t("myApplications")}</h2>
          {applications.length > 0 && (
            <button
              onClick={() => router.push("/mitra/projects")}
              className="text-xs font-medium text-ptba-steel-blue hover:underline"
            >
              {tc("viewAll")}
            </button>
          )}
        </div>

        {applications.length === 0 ? (
          <div className="py-10 text-center">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-ptba-section-bg">
              <Inbox className="h-8 w-8 text-ptba-light-gray" />
            </div>
            <p className="mt-4 text-sm font-medium text-ptba-charcoal">{t("noApplications")}</p>
            <p className="mt-1 text-xs text-ptba-gray max-w-xs mx-auto">
              {t("noApplicationsDesc")}
            </p>
            <button
              onClick={() => router.push("/mitra/projects")}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-ptba-navy px-4 py-2 text-sm font-medium text-white hover:bg-ptba-navy/90 transition-colors"
            >
              <FolderKanban className="h-4 w-4" />
              {t("exploreProjects")}
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            {applications.map((app) => {
              // Mitra that lost the Phase 2 selection are 'Ditolak' too, but are
              // shown "Tidak Terpilih" rather than "Tidak Lolos"
              const statusKey = app.phase2_result === "Tidak Terpilih" ? "notSelected" : app.status;
              const Icon = STATUS_ICON[statusKey] || Clock;
              return (
                <button
                  key={app.id}
                  onClick={() => router.push(`/mitra/projects/${app.project_id}`)}
                  className="w-full rounded-lg border border-ptba-light-gray p-4 text-left hover:border-ptba-steel-blue/30 hover:border border-ptba-light-gray/50 transition-all"
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-ptba-charcoal truncate">{app.project_name}</p>
                      <p className="text-xs text-ptba-gray mt-0.5">
                        {t("appliedAt", {
                          date: formatDate(app.phase === "phase2" ? (app.phase2_submitted_at || app.updated_at) : app.applied_at),
                          phase: app.phase === "phase2" ? "2" : "1",
                        })}
                      </p>
                    </div>
                    <span className={cn(
                      "inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium shrink-0",
                      STATUS_STYLE[statusKey] || STATUS_STYLE.Dikirim
                    )}>
                      <Icon className="h-3 w-3" />
                      {tc(`status.${statusKey}`)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
