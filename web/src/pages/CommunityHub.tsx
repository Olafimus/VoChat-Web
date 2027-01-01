import { Navigate, useSearchParams } from "react-router-dom";
import { t } from "../lib/i18n";
import { CommunityPage } from "./CommunityPage";
import { SocialPage } from "./SocialPage";
import { ChallengesPage } from "./ChallengesPage";
import { PageHeader } from "../components/PageHeader";
import { useHasDetailView } from "../lib/detail";
import { IconCommunity } from "../components/icons";

/** Bereiche der Community. Darunter gibt es keine weiteren Reiter. */
const TABS = [
  { key: "freunde", label: t("Leute") },
  { key: "challenges", label: t("Challenges") },
  { key: "mitmachen", label: t("Mitmachen") },
];

/** Community: Leute, Challenges und Mitmachen am Wörterbuch. */
export function CommunityHub() {
  const [params, setParams] = useSearchParams();
  // Eine geöffnete Challenge hat ihren eigenen Kopf mit Zurück-Pfeil.
  const detail = useHasDetailView();
  const challenge = params.get("challenge");
  const wanted = params.get("tab");
  if (wanted === "experten") return <Navigate to="/review" replace />; // früherer Reiter
  const tab = challenge ? "challenges" : (TABS.find((x) => x.key === wanted)?.key ?? "freunde");
  return (
    <div className="stack">
      {!detail && <PageHeader icon={<IconCommunity size={22} />} tone="qt-coral" title={t("Community")} subtitle={t("Challenges, Freunde und das gemeinsame Wörterbuch")} />}
      {!detail && <div className="segmented three" role="tablist" aria-label={t("Ansicht")}>
        {TABS.map((x) => (
          <button key={x.key} role="tab" aria-selected={tab === x.key} className={tab === x.key ? "on" : ""} onClick={() => setParams({ tab: x.key }, { replace: true })}>{x.label}</button>
        ))}
      </div>}
      {tab === "freunde" && <SocialPage />}
      {tab === "challenges" && <ChallengesPage key={challenge ?? ""} initialOpen={challenge} />}
      {tab === "mitmachen" && <CommunityPage />}
    </div>
  );
}
