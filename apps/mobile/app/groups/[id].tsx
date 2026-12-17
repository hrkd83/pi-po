import { useLocalSearchParams } from "expo-router";
import { PocketScreen } from "../../screens/PocketScreen";

export default function GroupRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <PocketScreen tab="groups" selection={id} />;
}
