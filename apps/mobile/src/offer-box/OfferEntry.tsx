import { importanceTier, matchScoreCardInWords } from "@jobhub/shared";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Linking, View } from "react-native";
import { siteOf } from "../applications/application-formats";
import { radius, space, useTheme } from "../theme/theme";
import { AppText } from "../ui/AppText";
import { Control } from "../ui/Control";
import { siteEntity } from "../ui/EntityLogo";

/**
 * One entry card, as the Boîte de réception draws each of its entries (ADR-0090) and Mes candidatures each Application
 * (#1325), the app's counterpart of the web's OfferEntry: a bordered card named `label`, its border set off for an entry
 * « À ne pas manquer » still à traiter (`highlighted`), its background the surface's once it is decided (`settled`).
 *
 *   <OfferEntryCard label="DAF H/F"><ObjectRow … /><MatchScoreText score={82} /></OfferEntryCard>
 */
export function OfferEntryCard({ label, highlighted = false, settled = false, children }: { label: string; highlighted?: boolean; settled?: boolean; children: ReactNode }) {
  const { colors } = useTheme();
  return (
    <View
      aria-label={label}
      style={{
        gap: space[1],
        padding: space[2],
        borderRadius: radius.card,
        borderWidth: highlighted ? 2 : 1,
        borderColor: highlighted ? colors.success : colors.border,
        backgroundColor: settled ? colors.surface : colors.background,
      }}
    >
      {children}
    </View>
  );
}

/**
 * A Match Score in words (« Match Score 82 », « Match Score incomplet : 1 critère sur 5 comparé » with `compared`, #1376,
 * « Match Score non calculable »), tinted by its Importance tier, as on the web.
 */
export function MatchScoreText({ score, compared = null }: { score: number | null; compared?: number | null }) {
  const { t } = useTranslation();
  const tier = importanceTier(score);
  return (
    <AppText weight="semiBold" tone={tier === "not_to_miss" ? "success" : tier === "to_look_at" ? "warn" : "secondary"}>
      {matchScoreCardInWords(score, compared, t)}
    </AppText>
  );
}

/** « Voir l'offre sur <site> »: the Job Offer's address, opened in the browser as the Application's Fiche opens it (#1295). */
export function SourceLink({ url, title }: { url: string; title: string }) {
  const { t } = useTranslation();
  const site = siteOf(url);
  return (
    <View style={{ alignSelf: "flex-start", maxWidth: "100%" }}>
      <Control
        label={t("jobOffer.sourceLink", { site })}
        accessibleName={t("offerBox.sourceLinkLabel", { site, title })}
        entity={siteEntity(url)}
        onPress={() => void Linking.openURL(url).catch(() => undefined)}
      />
    </View>
  );
}
