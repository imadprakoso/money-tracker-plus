"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Download,
  ExternalLink,
  Lock,
  ScanLine,
} from "lucide-react";
import { useApp } from "@/components/Providers";
import { usePwaInstall } from "@/hooks/usePwaInstall";
import { useOfflineSync } from "@/components/offline/OfflineSyncProvider";
import { Modal } from "@/components/ui/Modal";
import {
  deriveOfflineReadiness,
  getInstallGuideSteps,
  getInstallGuideTabFromPlatform,
  LAUNCH_PREFERENCE_CHANGED_EVENT,
  type GuideTopicId,
} from "@/lib/onboarding/guide-config";
import {
  DEFAULT_PWA_LAUNCH_SCREEN,
  resolveEffectiveLaunchPreference,
  writeLaunchPreference,
  type PwaLaunchScreen,
} from "@/lib/pwa/launch-preference";
import {
  OFFICIAL_APPLE_SHORTCUT_NAME,
  OFFICIAL_APPLE_SHORTCUT_URL,
  OFFICIAL_SHORTCUT_CAPABILITIES,
  OFFICIAL_SHORTCUT_INSTALL_STEPS,
  OFFICIAL_SHORTCUT_RELEASE_NOTES,
} from "@/lib/shortcuts/official-shortcut";
import {
  AppleShortcutsVisual,
  InstallVisual,
  OfflineVisual,
  QuickCaptureVisual,
  SamsungSideKeyVisual,
  ShareTargetVisual,
} from "@/components/settings/GuideVisuals";

function StepList({ steps }: { steps: string[] }) {
  const { t } = useApp();
  return (
    <ol className="space-y-2.5">
      {steps.map((step, idx) => (
        <li key={step} className="flex items-start gap-3 text-sm text-foreground">
          <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-muted text-[11px] font-semibold tabular-nums text-foreground">
            {idx + 1}
          </span>
          <span className="leading-snug">{t(step)}</span>
        </li>
      ))}
    </ol>
  );
}

function focusSettingElement(panelTestId: string, focusTestId?: string) {
  window.requestAnimationFrame(() => {
    setTimeout(() => {
      const panel = document.querySelector<HTMLElement>(
        `[data-testid="${panelTestId}"]`
      );
      if (panel) {
        panel.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      if (focusTestId) {
        const target = document.querySelector<HTMLElement>(
          `[data-testid="${focusTestId}"]`
        );
        target?.focus({ preventScroll: true });
      }
    }, 180);
  });
}

function InstallGuideBody() {
  const { t } = useApp();
  const {
    isStandalone,
    isInstalled,
    canPrompt,
    platform,
    lastOutcome,
    promptInstall,
  } = usePwaInstall();
  const [busy, setBusy] = useState(false);
  const [manualOpen, setManualOpen] = useState(false);
  const [tab, setTab] = useState<"android" | "iphone" | "desktop">(() =>
    getInstallGuideTabFromPlatform(platform)
  );

  useEffect(() => {
    setTab(getInstallGuideTabFromPlatform(platform));
  }, [platform]);

  const resolvedPlatform =
    tab === "iphone"
      ? "ios-safari"
      : tab === "desktop"
        ? "desktop"
        : platform === "android-samsung"
          ? "android-samsung"
          : "android-chrome";

  const steps = getInstallGuideSteps(resolvedPlatform);

  if (isStandalone || isInstalled) {
    return (
      <div data-testid="guide-view-install" className="space-y-4">
        <InstallVisual />
        <p className="flex items-center justify-center gap-2 text-center text-sm font-medium text-[var(--income-text)]">
          <Check size={16} aria-hidden="true" />
          <span>{t("DuitPlus sudah terpasang di perangkat ini.")}</span>
        </p>
      </div>
    );
  }

  return (
    <div data-testid="guide-view-install" className="space-y-4">
      <InstallVisual />

      {canPrompt ? (
        <div className="space-y-3">
          <button
            type="button"
            disabled={busy}
            data-testid="guide-install-native-btn"
            onClick={async () => {
              setBusy(true);
              try {
                await promptInstall();
              } finally {
                setBusy(false);
              }
            }}
            className="cta min-h-11 w-full text-sm"
          >
            <Download size={16} aria-hidden="true" />
            <span>{t("Instal DuitPlus")}</span>
          </button>

          <div className="rounded-2xl border border-line bg-card">
            <button
              type="button"
              aria-expanded={manualOpen}
              onClick={() => setManualOpen((prev) => !prev)}
              className="flex min-h-11 w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-xs font-medium text-secondary"
            >
              <span>{t("Cara instal manual")}</span>
              <ChevronDown
                size={15}
                aria-hidden="true"
                className={`transition-transform ${manualOpen ? "rotate-180" : ""}`}
              />
            </button>
            {manualOpen && (
              <div className="border-t border-line px-4 py-3.5">
                <StepList steps={steps} />
              </div>
            )}
          </div>
          {lastOutcome === "dismissed" && (
            <p className="text-xs text-secondary">
              {t(
                "Pemasangan dibatalkan. Anda tetap bisa menginstal DuitPlus kapan saja."
              )}
            </p>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="segment w-full" role="group" aria-label={t("Pilih perangkat")}>
            <button
              type="button"
              className="option"
              aria-pressed={tab === "android"}
              onClick={() => setTab("android")}
            >
              Android
            </button>
            <button
              type="button"
              className="option"
              aria-pressed={tab === "iphone"}
              onClick={() => setTab("iphone")}
            >
              iPhone
            </button>
            <button
              type="button"
              className="option"
              aria-pressed={tab === "desktop"}
              onClick={() => setTab("desktop")}
            >
              Desktop
            </button>
          </div>

          <StepList steps={steps} />

          {lastOutcome === "dismissed" && (
            <p className="text-xs text-secondary">
              {t(
                "Pemasangan dibatalkan. Anda tetap bisa menginstal DuitPlus kapan saja."
              )}
            </p>
          )}

          <p className="text-xs text-secondary">
            {t("Menu dapat berbeda sesuai browser.")}
          </p>
        </div>
      )}
    </div>
  );
}

function QuickCaptureGuideBody({
  subView,
  setSubView,
}: {
  subView: "main" | "samsung";
  setSubView: (view: "main" | "samsung") => void;
}) {
  const { t } = useApp();
  const [launchScreen, setLaunchScreen] = useState<PwaLaunchScreen>(
    DEFAULT_PWA_LAUNCH_SCREEN
  );

  useEffect(() => {
    setLaunchScreen(resolveEffectiveLaunchPreference().preference);
    const onChanged = () => {
      setLaunchScreen(resolveEffectiveLaunchPreference().preference);
    };
    window.addEventListener(LAUNCH_PREFERENCE_CHANGED_EVENT, onChanged);
    return () => {
      window.removeEventListener(LAUNCH_PREFERENCE_CHANGED_EVENT, onChanged);
    };
  }, []);

  const handleSelectLaunch = (next: PwaLaunchScreen) => {
    if (writeLaunchPreference(next)) {
      setLaunchScreen(next);
      window.dispatchEvent(new Event(LAUNCH_PREFERENCE_CHANGED_EVENT));
    }
  };

  if (subView === "samsung") {
    return (
      <div data-testid="guide-view-samsung" className="space-y-4">
        <button
          type="button"
          data-testid="guide-samsung-back"
          onClick={() => setSubView("main")}
          className="inline-flex min-h-9 items-center gap-1.5 rounded-full px-2 text-xs font-medium text-secondary hover:bg-muted hover:text-foreground"
        >
          <ArrowLeft size={14} aria-hidden="true" />
          <span>{t("Kembali")}</span>
        </button>

        <SamsungSideKeyVisual />

        <StepList
          steps={[
            "Buka pengaturan tombol samping.",
            "Aktifkan tekan dua kali.",
            "Pilih DuitPlus.",
          ]}
        />

        <div className="space-y-2.5 rounded-2xl border border-line bg-muted/40 p-3.5">
          <p className="text-xs text-secondary">
            {t("Atur halaman awal DuitPlus ke Catat Cepat.")}
          </p>
          {launchScreen === "quick_capture" ? (
            <p className="flex items-center gap-1.5 text-xs font-medium text-[var(--income-text)]">
              <Check size={14} aria-hidden="true" />
              <span>{t("Sudah diatur ke Catat Cepat")}</span>
            </p>
          ) : (
            <button
              type="button"
              data-testid="guide-samsung-set-qc"
              onClick={() => handleSelectLaunch("quick_capture")}
              className="cta min-h-10 w-full text-xs font-medium"
            >
              {t("Gunakan Catat Cepat")}
            </button>
          )}
        </div>

        <p className="text-xs text-secondary">
          {t("Opsional khusus Samsung yang mendukung.")}
        </p>
      </div>
    );
  }

  return (
    <div data-testid="guide-view-quick-capture" className="space-y-4">
      <QuickCaptureVisual />

      <StepList
        steps={[
          "Tekan lama ikon DuitPlus.",
          "Pilih jenis transaksi.",
          "Simpan catatan.",
        ]}
      />

      <div className="space-y-2 border-t border-line pt-4">
        <span className="block text-xs font-medium text-secondary">
          {t("Halaman awal aplikasi")}
        </span>
        <div
          className="segment w-full"
          role="group"
          aria-label={t("Halaman awal aplikasi")}
        >
          <button
            type="button"
            data-testid="guide-launch-summary"
            className="option"
            aria-pressed={launchScreen === "summary"}
            onClick={() => handleSelectLaunch("summary")}
          >
            {t("Ringkasan")}
          </button>
          <button
            type="button"
            data-testid="guide-launch-quick-capture"
            className="option"
            aria-pressed={launchScreen === "quick_capture"}
            onClick={() => handleSelectLaunch("quick_capture")}
          >
            {t("Catat Cepat")}
          </button>
        </div>
      </div>

      <button
        type="button"
        data-testid="guide-samsung-trigger"
        onClick={() => setSubView("samsung")}
        className="flex min-h-12 w-full items-center justify-between gap-3 rounded-2xl border border-line bg-card px-4 py-3 text-left text-sm font-medium text-foreground hover:bg-muted/60"
      >
        <span>{t("Tombol Samping Samsung (Opsional)")}</span>
        <ChevronRight size={17} className="shrink-0 text-secondary" aria-hidden="true" />
      </button>
    </div>
  );
}

function ShareTargetGuideBody({ onClose }: { onClose: () => void }) {
  const { session, t } = useApp();
  const aiEntitled = session?.entitlements?.ai_receipt_scan === true;

  return (
    <div data-testid="guide-view-share-target" className="space-y-4">
      <ShareTargetVisual />

      <StepList
        steps={[
          "Pilih gambar struk.",
          "Ketuk Bagikan, pilih DuitPlus.",
          "Pilih akun dan pindai.",
        ]}
      />

      <div className="flex flex-wrap gap-1.5">
        {["Android PWA terpasang", "Akses AI aktif", "Perlu internet"].map(
          (chip) => (
            <span
              key={chip}
              className="rounded-full border border-line bg-muted px-2.5 py-1 text-[11px] font-medium text-secondary"
            >
              {t(chip)}
            </span>
          )
        )}
      </div>

      {aiEntitled ? (
        <Link
          href="/quick-capture?type=receipt"
          onClick={onClose}
          className="cta min-h-11 w-full text-sm"
        >
          <ScanLine size={16} aria-hidden="true" />
          <span>{t("Buka Pindai Struk")}</span>
        </Link>
      ) : (
        <div
          data-testid="guide-share-locked"
          className="flex items-start gap-2.5 rounded-2xl border border-line bg-muted/45 p-3.5 text-xs leading-relaxed text-secondary"
        >
          <Lock size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
          <span>
            {t(
              "Fitur Pindai Struk AI saat ini tersedia terbatas untuk akun yang telah diaktifkan."
            )}
          </span>
        </div>
      )}
    </div>
  );
}

function OfflineGuideBody({ onClose }: { onClose: () => void }) {
  const { t } = useApp();
  const { deviceState, trustStatus, onlineHint, pendingCount } = useOfflineSync();
  const [privacyOpen, setPrivacyOpen] = useState(false);

  const readiness = deriveOfflineReadiness({
    deviceState,
    trustStatus,
    onlineHint,
    busy: false,
  });

  return (
    <div data-testid="guide-view-offline" className="space-y-4">
      <OfflineVisual readiness={readiness} pendingCount={pendingCount} />

      <StepList
        steps={[
          "Aktifkan Pencatatan Offline.",
          "Catat transaksi tanpa internet.",
          "Buka DuitPlus saat koneksi kembali.",
        ]}
      />

      <p className="text-xs font-medium text-secondary">
        {t("Catatan sementara disimpan pada perangkat ini.")}
      </p>

      <div className="rounded-2xl border border-line bg-card">
        <button
          type="button"
          aria-expanded={privacyOpen}
          onClick={() => setPrivacyOpen((prev) => !prev)}
          className="flex min-h-11 w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-xs font-medium text-secondary"
        >
          <span>{t("Detail privasi")}</span>
          <ChevronDown
            size={15}
            aria-hidden="true"
            className={`transition-transform ${privacyOpen ? "rotate-180" : ""}`}
          />
        </button>
        {privacyOpen && (
          <div className="space-y-1.5 border-t border-line px-4 py-3 text-xs leading-relaxed text-secondary">
            <p>
              {t(
                "Tanpa saldo, riwayat transaksi, atau kredensial. Berlaku 24 jam sejak verifikasi terakhir."
              )}
            </p>
            <p>
              {t(
                "Catatan masuk sebagai draf dan tidak mengubah saldo sampai Anda menyetujuinya."
              )}
            </p>
          </div>
        )}
      </div>

      <button
        type="button"
        data-testid="guide-offline-open-setting"
        onClick={() => {
          onClose();
          focusSettingElement("offline-settings-panel", "offline-settings-toggle");
        }}
        className="cta min-h-11 w-full text-sm"
      >
        {t("Buka Pengaturan Offline")}
      </button>
    </div>
  );
}

function AppleShortcutsGuideBody({
  onOpenTokenManager,
}: {
  onOpenTokenManager: () => void;
}) {
  const { session, t } = useApp();
  const aiEntitled = session?.entitlements?.ai_receipt_scan === true;
  const [guideOpen, setGuideOpen] = useState(false);
  const [notesOpen, setNotesOpen] = useState(false);
  const [devOpen, setDevOpen] = useState(false);

  return (
    <div data-testid="guide-view-apple-shortcuts" className="space-y-4">
      <AppleShortcutsVisual />

      <StepList
        steps={[
          "Unduh Apple Shortcut.",
          "Atur token personal.",
          "Coba satu transaksi.",
        ]}
      />

      <div className="flex flex-col gap-2">
        <a
          href={OFFICIAL_APPLE_SHORTCUT_URL}
          target="_blank"
          rel="noopener noreferrer"
          data-testid="guide-shortcut-download"
          className="cta min-h-11 w-full text-sm"
        >
          <ExternalLink size={16} aria-hidden="true" />
          <span>{t("Unduh Apple Shortcut")}</span>
        </a>
        <button
          type="button"
          data-testid="guide-shortcut-open-tokens"
          onClick={onOpenTokenManager}
          className="quiet min-h-10 w-full justify-center text-xs font-medium"
        >
          {t("Kelola Token Personal")}
        </button>
      </div>

      {/* Expandable Full Installation Guide */}
      <div className="space-y-2">
        <div className="min-w-0 rounded-2xl border border-line bg-card">
          <button
            type="button"
            aria-expanded={guideOpen}
            aria-controls="apple-shortcut-guide"
            onClick={() => setGuideOpen((prev) => !prev)}
            className="flex min-h-11 w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-xs font-medium text-foreground"
          >
            <span>{t("Panduan Pemasangan")}</span>
            <ChevronDown
              size={15}
              aria-hidden="true"
              className={`shrink-0 text-secondary transition-transform ${
                guideOpen ? "rotate-180" : ""
              }`}
            />
          </button>
          {guideOpen && (
            <div
              id="apple-shortcut-guide"
              className="space-y-3 border-t border-line px-4 py-3.5 text-xs text-secondary"
            >
              <ol className="list-decimal space-y-1.5 pl-4 text-foreground/90">
                {OFFICIAL_SHORTCUT_INSTALL_STEPS.map((step) => (
                  <li key={step}>{t(step)}</li>
                ))}
              </ol>
              <ul
                className="flex flex-wrap gap-1.5 pt-1"
                aria-label={t("Kapabilitas")}
              >
                {OFFICIAL_SHORTCUT_CAPABILITIES.map((cap) => (
                  <li
                    key={cap}
                    className="rounded-full border border-line bg-muted px-2.5 py-0.5 text-[11px] text-secondary"
                  >
                    {t(cap)}
                  </li>
                ))}
              </ul>
              <p className="text-secondary">
                {t(
                  "Akun dan kategori diambil secara dinamis saat alur kerja dijalankan. Anda tidak perlu mengedit shortcut secara manual saat menambahkan akun atau kategori baru."
                )}
              </p>
              <p className="text-secondary">
                {t(
                  "Memerlukan perangkat Apple yang mendukung aplikasi Apple Shortcuts."
                )}{" "}
                {t(
                  "Integrasi ini independen dan bukan produk tersertifikasi oleh Apple."
                )}
              </p>
            </div>
          )}
        </div>

        {/* Expandable Release Notes */}
        <div className="min-w-0 rounded-2xl border border-line bg-card">
          <button
            type="button"
            aria-expanded={notesOpen}
            aria-controls="apple-shortcut-release-notes"
            onClick={() => setNotesOpen((prev) => !prev)}
            className="flex min-h-11 w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-xs font-medium text-foreground"
          >
            <span>
              {t("Catatan Rilis")} — {OFFICIAL_SHORTCUT_RELEASE_NOTES.version}
            </span>
            <ChevronDown
              size={15}
              aria-hidden="true"
              className={`shrink-0 text-secondary transition-transform ${
                notesOpen ? "rotate-180" : ""
              }`}
            />
          </button>
          {notesOpen && (
            <div
              id="apple-shortcut-release-notes"
              className="space-y-2.5 border-t border-line px-4 py-3.5 text-xs text-secondary"
            >
              <div className="space-y-0.5">
                <p className="font-medium text-foreground">
                  {OFFICIAL_APPLE_SHORTCUT_NAME} ·{" "}
                  {t(OFFICIAL_SHORTCUT_RELEASE_NOTES.title)}
                </p>
                <p className="text-secondary">
                  {t(OFFICIAL_SHORTCUT_RELEASE_NOTES.releaseDate)}
                </p>
              </div>
              <ul className="list-disc space-y-1 pl-4 text-foreground/90">
                {OFFICIAL_SHORTCUT_RELEASE_NOTES.changes.map((item) => (
                  <li key={item}>{t(item)}</li>
                ))}
              </ul>
            </div>
          )}
        </div>

        {/* Collapsed Technical / Developer Details */}
        <div className="min-w-0 rounded-2xl border border-line bg-card">
          <button
            type="button"
            aria-expanded={devOpen}
            aria-controls="apple-shortcut-dev-details"
            onClick={() => setDevOpen((prev) => !prev)}
            className="flex min-h-11 w-full items-center justify-between gap-2 px-4 py-2.5 text-left text-xs font-medium text-secondary"
          >
            <span className="inline-flex items-center gap-1.5">
              <Code2 size={14} aria-hidden="true" />
              <span>{t("Detail Teknis / Pengembang")}</span>
            </span>
            <ChevronDown
              size={15}
              aria-hidden="true"
              className={`shrink-0 text-secondary transition-transform ${
                devOpen ? "rotate-180" : ""
              }`}
            />
          </button>
          {devOpen && (
            <div
              id="apple-shortcut-dev-details"
              className="space-y-2 border-t border-line px-4 py-3.5 text-xs text-secondary"
            >
              <p>
                {t(
                  "Hanya hash SHA-256 yang disimpan di database. Token mentah tidak pernah disimpan atau ditampilkan ulang."
                )}
              </p>
              <div className="space-y-1 overflow-x-auto rounded-xl bg-muted p-3 font-mono text-[11px] leading-relaxed text-secondary">
                <div className="break-all">GET /api/shortcut/options</div>
                <div className="break-all">
                  POST /api/shortcut/ingest (atau Supabase Edge Function /functions/v1/shortcut-ingest)
                </div>
                <div className="break-all">
                  Headers: Authorization: Bearer &lt;token&gt;, Idempotency-Key: &lt;UUID&gt;
                </div>
                <div className="break-all">
                  JSON: {"{ \"mode\": \"shortcut_text\", \"text\": \"Kopi 25 ribu pakai BCA\" }"}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {!aiEntitled && (
        <p className="text-xs leading-relaxed text-secondary">
          {t(
            "Transaksi manual & transfer tersedia untuk semua akun; pindai struk AI mengikuti akses akun."
          )}
        </p>
      )}
    </div>
  );
}

const TOPIC_TITLES: Record<GuideTopicId, string> = {
  install: "Instal Aplikasi",
  "quick-capture": "Catat Cepat",
  "share-target": "Bagikan Struk",
  offline: "Pencatatan Offline",
  "apple-shortcuts": "Apple Shortcuts",
};

export function GuideModal({
  topic,
  onClose,
  onOpenTokenManager,
}: {
  topic: GuideTopicId;
  onClose: () => void;
  onOpenTokenManager: () => void;
}) {
  const [quickSubView, setQuickSubView] = useState<"main" | "samsung">("main");

  useEffect(() => {
    setQuickSubView("main");
  }, [topic]);

  const title =
    topic === "quick-capture" && quickSubView === "samsung"
      ? "Tombol Samping Samsung"
      : TOPIC_TITLES[topic];

  return (
    <Modal title={title} close={onClose} drawer maxWidthClass="max-w-md">
      {topic === "install" && <InstallGuideBody />}
      {topic === "quick-capture" && (
        <QuickCaptureGuideBody
          subView={quickSubView}
          setSubView={setQuickSubView}
        />
      )}
      {topic === "share-target" && <ShareTargetGuideBody onClose={onClose} />}
      {topic === "offline" && <OfflineGuideBody onClose={onClose} />}
      {topic === "apple-shortcuts" && (
        <AppleShortcutsGuideBody onOpenTokenManager={onOpenTokenManager} />
      )}
    </Modal>
  );
}
