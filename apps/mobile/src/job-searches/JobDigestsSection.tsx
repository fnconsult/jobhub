import type { JobDigestsResponse } from "@jobhub/shared/reads";
import { useRouter } from "expo-router";
import { useTranslation } from "react-i18next";
import { ScrollView, View } from "react-native";
import { useJobDigests } from "../api/reads";
import { shareLinkAction } from "../navigation/links";
import { paths } from "../navigation/pages";
import { ReadState } from "../screens/ReadState";
import { space } from "../theme/theme";
import { AppText } from "../ui/AppText";
import { ObjectRow } from "../ui/ObjectRow";

/**
 * Mon compte's « Job Digests » in the app (ADR-0124, #1235), as the web's Section: each active Profile (an Archived one is
 * not there), how often its Job Digest is sent, then every one sent, newest first, with how many Job Offers it lists, each
 * opening on its Job Offers (#692). No conversation: the AI Coach changes a frequency from any conversation.
 */
export function JobDigestsSection() {
  const { t } = useTranslation();
  const read = useJobDigests();
  return (
    <ScrollView contentContainerStyle={{ padding: space[4], gap: space[4] }}>
      <AppText variant="h2" heading>
        {t("jobDigestsSection.title")}
      </AppText>
      <AppText tone="secondary">{t("jobDigestsSection.intro")}</AppText>
      <ReadState read={read}>{(data) => <Groups profiles={data.profiles} />}</ReadState>
    </ScrollView>
  );
}

function Groups({ profiles }: { profiles: JobDigestsResponse["profiles"] }) {
  const { t, i18n } = useTranslation();
  const router = useRouter();
  const date = new Intl.DateTimeFormat(i18n.language, { dateStyle: "full", timeZone: "Europe/Paris" });
  if (profiles.length === 0) return <AppText tone="secondary">{t("mobile.profiles.none")}</AppText>;
  return profiles.map(({ profile, frequency, digests }) => (
    <View key={profile.id} style={{ gap: space[1] }}>
      <AppText variant="h3" heading>
        {profile.name}
      </AppText>
      <AppText tone="secondary">
        {frequency === "none" ? t("mobile.jobDigests.off") : t("mobile.jobDigests.frequency", { frequency: t(`jobDigest.frequencyOptions.${frequency}`) })}
      </AppText>
      {digests.length === 0 ? <AppText tone="secondary">{t("jobDigestsSection.none")}</AppText> : null}
      {digests.map((digest) => {
        const to = paths.jobDigest(digest.id);
        const open = () => router.navigate(to);
        return (
          <View key={digest.id}>
            <ObjectRow
              label={`${t("jobDigestsSection.sentOn")} ${date.format(new Date(digest.sentAt))}`}
              onPress={open}
              actions={[{ label: t("mobile.rowMenu.open"), onPress: open }, shareLinkAction(t("mobile.rowMenu.shareLink"), to)]}
            />
            <View style={{ paddingHorizontal: space[3] }}>
              <AppText variant="meta" tone="secondary">{`${t("jobDigestsSection.count")} : ${digest.count}`}</AppText>
            </View>
          </View>
        );
      })}
    </View>
  ));
}
