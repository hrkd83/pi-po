import type { components } from "@pocket/api-client";

export type Schema = components["schemas"];
export type User = Schema["AuthUser"];
export type Message = Schema["Message"];
export type Group = Schema["Group"];
export type GroupDetails = Schema["GroupDetails"];
export type MessagePage = Schema["MessagePage"];
export type SessionData = Schema["SessionState"];
