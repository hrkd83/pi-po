import { colors, piPoIcon } from "@pocket/design-tokens";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Links, Meta, Outlet, Scripts, ScrollRestoration } from "react-router";
import { useState, type CSSProperties, type ReactNode } from "react";
import { InitialLoading } from "./ui";
import "./styles.css";

const theme = {
  "--ink": colors.ink,
  "--muted": colors.muted,
  "--canvas": colors.background,
  "--white": colors.surface,
  "--line": colors.line,
  "--brand": colors.brand,
  "--brand-dark": colors.brandDark,
  "--brand-soft": colors.brandSoft,
  "--danger": colors.danger,
} as CSSProperties;

export function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="ja" style={theme}>
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="theme-color" content={colors.brand} />
        <meta name="color-scheme" content="light" />
        <link rel="icon" type="image/svg+xml" href={piPoIcon} />
        <Meta />
        <Links />
      </head>
      <body>
        {children}
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export function meta() {
  return [{ title: "pi-po — パスキーの初回登録" }];
}

export const HydrateFallback = InitialLoading;

export default function App() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: false } },
      }),
  );
  return (
    <QueryClientProvider client={queryClient}>
      <Outlet />
    </QueryClientProvider>
  );
}
