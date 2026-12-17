import type { Schema } from "./types";

export type Notice = Schema["Notice"];
export type NoticeKind = Notice["kind"];
export type IncidentStatus = NonNullable<Notice["status"]>;
