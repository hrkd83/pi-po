import Svg, { Circle, G, Path, Rect, SvgXml } from "react-native-svg";
import { welcomeArtwork } from "./welcome-art";

export function WelcomeArt() {
  return (
    <SvgXml
      xml={welcomeArtwork}
      width="100%"
      height="100%"
      accessible={false}
    />
  );
}

// The open-incident card uses a small beacon, without text or motion.
export function IncidentSignal() {
  return (
    <Svg width={76} height={56} viewBox="0 0 76 56" accessible={false}>
      <G transform="rotate(-9 38 28)">
        <Path fill="#FF694E" d="M19 42L22 23A16 16 0 0 1 54 23L57 42Z" />
        <Path
          stroke="#FFFFFF"
          strokeLinecap="round"
          strokeWidth="4.5"
          d="M38 19V28"
        />
        <Circle fill="#fff" cx="38" cy="35" r="2.3" />
        <Rect x="14" y="42" width="48" height="8" rx="4" fill="#953727" />
        <Path
          stroke="#FF694E"
          strokeLinecap="round"
          strokeWidth="4"
          fill="none"
          d="M14 15L9 11M12 25H5M62 15L67 11M64 25H71"
        />
      </G>
    </Svg>
  );
}
