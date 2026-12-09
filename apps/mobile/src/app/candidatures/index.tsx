import { useLocalSearchParams } from "expo-router";
import { ApplicationsMenu } from "../../menus/MenuPages";

/**
 * Mes candidatures: its conversation, the Applications a card in it (#690), led by its filter (#1314):
 * `/candidatures?statut=applied&profil=…&archivees=1` opens it filtered, as on the web.
 */
export default function Applications() {
  const params = useLocalSearchParams<{ statut?: string | string[]; profil?: string | string[]; archivees?: string | string[] }>();
  return <ApplicationsMenu params={params} />;
}
