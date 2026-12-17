import { type RouteConfig, index, route } from "@react-router/dev/routes";

export default [
  route("admin", "routes/layout.tsx", [
    index("routes/home.tsx"),
    route("alerts/:id?", "routes/alerts.tsx"),
    route("users", "routes/users.tsx"),
    route("*", "routes/not-found.tsx"),
  ]),
] satisfies RouteConfig;
