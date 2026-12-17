import { useLocalSearchParams } from "expo-router";
import { PocketScreen } from "../../screens/PocketScreen";

export default function NoticeRoute() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return <PocketScreen tab="alerts" selection={id} />;
}
