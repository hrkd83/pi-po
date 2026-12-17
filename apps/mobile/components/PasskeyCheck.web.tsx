// Only the dedicated iPhone pilot has a native device check.
export const PasskeyCheck: (props: {
  disabled?: boolean;
  onBusyChange?: (busy: boolean) => void;
}) => null = () => null;
