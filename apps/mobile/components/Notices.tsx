import React, { useState } from "react";
import { colors } from "@pocket/design-tokens";
import { useTranslation } from "react-i18next";
import { locale } from "../lib/i18n";
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { IncidentSignal } from "./WelcomeArt";
export type { Notice } from "../lib/notice-types";
import type { Notice, NoticeKind, IncidentStatus } from "../lib/notice-types";

type IconComponent = React.ComponentType<{
  name: string;
  size?: number;
  color?: string;
}>;

const filters = ["all", "incident", "feature", "update"] as const;
const tones = {
  active: {
    color: "#A63223",
    tint: "#FFD6CA",
    paper: "#FFF0EB",
    icon: "pulse",
  },
  resolved: {
    color: "#11664B",
    tint: "#BDF2D7",
    paper: "#E5FAEE",
    icon: "check",
  },
  feature: {
    color: "#784509",
    tint: "#FFE17C",
    paper: "#FFF8DB",
    icon: "sparkle",
  },
  update: {
    color: colors.brandDark,
    tint: colors.seaGlass,
    paper: "#E9FBF7",
    icon: "bell",
  },
};

export function isOpenIncident(notice: Notice) {
  return notice.kind === "incident" && notice.status !== "resolved";
}

const dateTime = new Intl.DateTimeFormat(locale, {
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

function displayTime(value: string) {
  return dateTime.format(new Date(value));
}

function toneFor(kind: NoticeKind, status: IncidentStatus | null) {
  return kind === "incident"
    ? status === "resolved"
      ? tones.resolved
      : tones.active
    : tones[kind];
}

function NoticeBadge({
  kind,
  status,
  highlight = false,
}: {
  kind: NoticeKind;
  status: IncidentStatus | null;
  highlight?: boolean;
}) {
  const { t } = useTranslation();
  const tone = toneFor(kind, status);
  const label = t(
    kind === "incident"
      ? `notices.phases.${status ?? "investigating"}`
      : kind === "feature"
        ? "notices.categories.feature"
        : "notices.tab",
  );
  return (
    <View
      style={[
        s.badge,
        { backgroundColor: highlight ? colors.danger : tone.tint },
      ]}
    >
      <Text
        style={[
          s.badgeText,
          { color: highlight ? colors.surface : tone.color },
        ]}
      >
        {label}
      </Text>
    </View>
  );
}

function NoticeCard({
  notice,
  selected,
  open,
  Icon,
}: {
  notice: Notice;
  selected: boolean;
  open: () => void;
  Icon: IconComponent;
}) {
  const { t } = useTranslation();
  const active = isOpenIncident(notice);
  const tone = toneFor(notice.kind, notice.status);
  const lastUpdate = notice.updates?.at(-1);
  const stamp = displayTime(notice.updatedAt || notice.createdAt);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected }}
      testID={`alert-${notice.id}`}
      onPress={open}
      style={({ pressed }) => [
        active ? s.incident : s.article,
        selected && (active ? s.selectedIncident : s.selectedArticle),
        pressed && s.pressed,
      ]}
    >
      {!active && (
        <View style={[s.cardIcon, { backgroundColor: tone.tint }]}>
          <Icon name={tone.icon} size={22} color={tone.color} />
          {!notice.readAt && (
            <View accessibilityLabel={t("notices.unread")} style={s.iconDot} />
          )}
        </View>
      )}
      <View style={active ? s.incidentContent : s.cardContent}>
        <View style={[s.cardMeta, active && s.incidentMeta]}>
          {active ? (
            <NoticeBadge kind={notice.kind} status={notice.status} highlight />
          ) : (
            <Text style={[s.category, { color: tone.color }]}>
              {t(
                notice.kind === "incident"
                  ? "notices.phases.resolved"
                  : notice.kind === "feature"
                    ? "notices.categories.feature"
                    : "notices.tab",
              )}
            </Text>
          )}
          <Text style={[s.time, active && s.incidentTime]}>
            {stamp}
            {notice.updatedAt !== notice.createdAt
              ? ` ${t("notices.updateLabel")}`
              : ""}
          </Text>
          {active && !notice.readAt && (
            <View accessibilityLabel={t("notices.unread")} style={s.unread} />
          )}
        </View>
        <Text numberOfLines={2} style={active ? s.incidentTitle : s.cardTitle}>
          {notice.title}
        </Text>
        <Text
          numberOfLines={active ? 3 : 2}
          style={active ? s.incidentCopy : s.cardDescription}
        >
          {lastUpdate?.body || (active && notice.impact) || notice.body}
        </Text>
        {active && (
          <View style={s.action}>
            <Icon
              name={notice.nextUpdateAt ? "clock" : "info"}
              size={16}
              color={tone.color}
            />
            <Text style={s.actionText}>
              {notice.nextUpdateAt
                ? t("notices.updateAt", {
                    time: displayTime(notice.nextUpdateAt),
                  })
                : t("notices.details")}
            </Text>
            <Icon name="arrow" size={18} color={tone.color} />
          </View>
        )}
      </View>
      {active ? (
        <View style={s.illustration}>
          <IncidentSignal />
        </View>
      ) : (
        <Icon name="chev" size={17} color="#779B95" />
      )}
    </Pressable>
  );
}

export function NoticeFeed({
  notices,
  selectedId,
  open,
  connected,
  refreshing,
  failed,
  refresh,
  showBesideDetail,
  hidden,
  Icon,
}: {
  notices: Notice[];
  selectedId: string | null;
  open: (notice: Notice) => void;
  connected: boolean;
  refreshing: boolean;
  failed: boolean;
  refresh: () => void | Promise<unknown>;
  showBesideDetail: boolean;
  hidden: boolean;
  Icon: IconComponent;
}) {
  const { t } = useTranslation();
  const [filter, setFilter] = useState<(typeof filters)[number]>("all");
  const [search, setSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [pulling, setPulling] = useState(false);
  const query = search.trim().toLocaleLowerCase(locale);
  const visible = notices.filter(
    (notice) =>
      (filter === "all" || filter === notice.kind) &&
      [
        notice.title,
        notice.body,
        notice.impact,
        notice.workaround,
        ...(notice.updates ?? []).map((update) => update.body),
      ].some((text) => text?.toLocaleLowerCase(locale).includes(query)),
  );
  const active = visible.filter(isOpenIncident);
  const articles = visible.filter((notice) => !isOpenIncident(notice));
  const unreadCount = articles.filter((notice) => !notice.readAt).length;
  function renderCards(list: Notice[]) {
    return list.map((notice) => (
      <NoticeCard
        key={notice.id}
        notice={notice}
        selected={notice.id === selectedId}
        open={() => open(notice)}
        Icon={Icon}
      />
    ));
  }
  if (hidden) return null;
  return (
    <View
      testID="it-notices"
      style={[s.feed, showBesideDetail && s.feedCompact]}
    >
      <ScrollView
        contentContainerStyle={s.feedContainer}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshControl={
          <RefreshControl
            refreshing={pulling}
            tintColor={colors.brand}
            onRefresh={async () => {
              setPulling(true);
              try {
                await refresh();
              } finally {
                setPulling(false);
              }
            }}
          />
        }
      >
        <View style={s.heading}>
          <View style={s.headingTitle}>
            <Text accessibilityRole="header" style={s.title}>
              {t("notices.title")}
            </Text>
            <View style={s.beat} />
            <View style={[s.beat, s.beatShort]} />
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t(
              searchOpen ? "notices.closeSearch" : "notices.search",
            )}
            onPress={() => {
              if (searchOpen) setSearch("");
              setSearchOpen(!searchOpen);
            }}
            style={({ pressed }) => [
              s.searchButton,
              searchOpen && s.searchOpen,
              pressed && s.pressed,
            ]}
          >
            <Icon
              name={searchOpen ? "close" : "search"}
              size={21}
              color={searchOpen ? colors.surface : colors.brandDark}
            />
          </Pressable>
        </View>
        {searchOpen && (
          <TextInput
            accessibilityLabel={t("notices.search")}
            autoFocus
            onChangeText={setSearch}
            placeholder={t("notices.keyword")}
            placeholderTextColor={colors.muted}
            style={s.searchInput}
            value={search}
          />
        )}
        <View style={s.filters}>
          {filters.map((item) => (
            <Pressable
              key={item}
              accessibilityRole="button"
              accessibilityState={{ selected: filter === item }}
              onPress={() => setFilter(item)}
              style={({ pressed }) => [
                s.filter,
                filter === item && s.filterActive,
                pressed && s.pressed,
              ]}
            >
              <Text
                style={[s.filterText, filter === item && s.filterTextActive]}
              >
                {t(`notices.categories.${item}`)}
              </Text>
            </Pressable>
          ))}
        </View>
        {(failed || (!connected && !refreshing)) && (
          <View style={s.warning}>
            <Icon name="wifi" size={18} color={tones.active.color} />
            <Text accessibilityRole="alert" style={s.warningText}>
              {t(notices.length ? "notices.stale" : "notices.loadError")}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={refresh}
              style={s.retry}
            >
              <Text style={s.retryLabel}>{t("common.retry")}</Text>
            </Pressable>
          </View>
        )}
        {!connected && refreshing && !notices.length && (
          <ActivityIndicator
            accessibilityLabel={t("notices.loading")}
            color={colors.brand}
            style={s.loading}
          />
        )}
        {active.length > 0 ? (
          <View testID="active-incidents" style={s.section}>
            <View style={s.sectionHeader}>
              <Text accessibilityRole="header" style={s.sectionTitle}>
                {t("notices.active")}
              </Text>
              <Text style={[s.sectionCount, s.incidentCount]}>
                {t("notices.count", { count: active.length })}
              </Text>
            </View>
            {renderCards(active)}
          </View>
        ) : connected && !query && filter === "all" ? (
          <View testID="active-incidents" style={s.clearStatus}>
            <View style={s.clearIcon}>
              <Icon name="check" size={16} color="#fff" />
            </View>
            <Text style={s.clearStatusText}>{t("notices.noneActive")}</Text>
          </View>
        ) : null}
        {(articles.length > 0 || (active.length === 0 && connected)) && (
          <View style={s.section}>
            <View style={s.sectionHeader}>
              <Text accessibilityRole="header" style={s.sectionTitle}>
                {t(
                  filter === "all"
                    ? "notices.latest"
                    : `notices.categories.${filter}`,
                )}
              </Text>
              {unreadCount > 0 && (
                <Text style={s.sectionCount}>
                  {t("notices.unreadCount", { count: unreadCount })}
                </Text>
              )}
            </View>
            {articles.length ? (
              renderCards(articles)
            ) : (
              <Text style={s.emptyText}>
                {t(
                  query || filter !== "all" ? "notices.empty" : "notices.none",
                )}
              </Text>
            )}
          </View>
        )}
        {connected && (
          <Pressable
            accessibilityRole="button"
            onPress={refresh}
            disabled={refreshing}
            style={s.refresh}
          >
            <Icon name="refresh" size={15} color={colors.muted} />
            <Text style={s.refreshLabel}>{t("common.retry")}</Text>
          </Pressable>
        )}
      </ScrollView>
    </View>
  );
}

export function NoticeDetail({
  notice,
  Icon,
}: {
  notice: Notice;
  Icon: IconComponent;
}) {
  const { t } = useTranslation();
  const incident = notice.kind === "incident";
  const resolved = incident && notice.status === "resolved";
  const active = isOpenIncident(notice);
  const tone = toneFor(notice.kind, notice.status);
  const updates = [...(notice.updates ?? [])].reverse();
  const historical = resolved || updates.length > 0;
  const showNextUpdate = !!notice.nextUpdateAt && active;
  const summary = incident &&
    (notice.impact || notice.workaround || showNextUpdate) && (
      <View style={s.summary}>
        {!!notice.impact && (
          <View style={s.summaryRow}>
            <Icon name="pulse" size={20} color={tone.color} />
            <View style={s.summaryCopy}>
              <Text style={s.summaryLabel}>
                {t(historical ? "notices.pastImpact" : "notices.impact")}
              </Text>
              <Text selectable={false} style={s.summaryText}>
                {notice.impact}
              </Text>
            </View>
          </View>
        )}
        {!!notice.workaround && (
          <View style={s.summaryRow}>
            <Icon name="arrow" size={20} color={colors.brand} />
            <View style={s.summaryCopy}>
              <Text style={s.summaryLabel}>
                {t(
                  historical ? "notices.pastWorkaround" : "notices.workaround",
                )}
              </Text>
              <Text selectable={false} style={s.summaryText}>
                {notice.workaround}
              </Text>
            </View>
          </View>
        )}
        {showNextUpdate && notice.nextUpdateAt && (
          <View style={s.summaryRow}>
            <Icon name="clock" size={20} color={colors.brand} />
            <View style={s.summaryCopy}>
              <Text style={s.summaryLabel}>{t("notices.nextUpdate")}</Text>
              <Text style={s.summaryText}>
                {displayTime(notice.nextUpdateAt)}
              </Text>
            </View>
          </View>
        )}
      </View>
    );

  return (
    <ScrollView
      key={notice.id}
      testID="notice-detail"
      style={s.detailScroll}
      contentContainerStyle={s.detailContent}
    >
      <View style={[s.detailHeader, { backgroundColor: tone.paper }]}>
        <View style={[s.detailMeta, active && s.incidentMeta]}>
          <NoticeBadge
            kind={notice.kind}
            status={notice.status}
            highlight={active}
          />
          <Text style={[s.time, active && s.incidentTime]}>
            {displayTime(notice.updatedAt || notice.createdAt)}
            {` ${t(notice.updatedAt !== notice.createdAt ? "notices.updateLabel" : "notices.published")}`}
          </Text>
        </View>
        {active && (
          <View style={s.illustration}>
            <IncidentSignal />
          </View>
        )}
        <Text accessibilityRole="header" style={s.detailTitle}>
          {notice.title}
        </Text>
        <View style={s.author}>
          <Icon name="shield" size={16} color={colors.brand} />
          <Text style={s.authorText}>{notice.author}</Text>
        </View>
      </View>
      {!resolved && summary}
      {!!updates.length && (
        <View testID="incident-timeline" style={s.timeline}>
          <Text accessibilityRole="header" style={s.detailSectionTitle}>
            {t("notices.timeline")}
          </Text>
          {updates.map((update, i) => (
            <View key={update.id} style={s.timelineItem}>
              <View style={s.timelineRail}>
                <View
                  style={[
                    s.timelineDot,
                    i === 0 && {
                      backgroundColor: active ? colors.coral : colors.brand,
                    },
                  ]}
                />
                <View style={s.timelineLine} />
              </View>
              <View style={s.timelineCopy}>
                <View style={s.timelineMeta}>
                  <NoticeBadge kind="incident" status={update.status} />
                  <Text style={s.time}>{displayTime(update.createdAt)}</Text>
                </View>
                <Text selectable={false} style={s.body}>
                  {update.body}
                </Text>
              </View>
            </View>
          ))}
        </View>
      )}
      <View style={s.description}>
        {incident && (
          <Text accessibilityRole="header" style={s.detailSectionTitle}>
            {t(
              updates.length
                ? "notices.firstReport"
                : resolved
                  ? "notices.recovery"
                  : "notices.summary",
            )}
          </Text>
        )}
        <Text selectable={false} style={s.body}>
          {notice.body}
        </Text>
      </View>
      {resolved && summary}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  feed: { flex: 1, minWidth: 0, backgroundColor: "#F1FAF7" },
  feedCompact: {
    flex: 0,
    width: 415,
    borderRightWidth: 1,
    borderRightColor: colors.line,
  },
  feedContainer: {
    width: "100%",
    maxWidth: 750,
    alignSelf: "center",
    paddingHorizontal: 16,
    paddingTop: 15,
    paddingBottom: 25,
  },
  heading: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingLeft: 3,
    marginBottom: 13,
  },
  headingTitle: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "flex-start",
  },
  title: {
    flexShrink: 1,
    color: colors.ink,
    fontSize: 24,
    lineHeight: 35,
    letterSpacing: -0.6,
    fontWeight: "800",
  },
  beat: {
    width: 5,
    height: 13,
    borderRadius: 3,
    marginLeft: 7,
    marginTop: 1,
    transform: [{ rotate: "23deg" }],
    backgroundColor: colors.coral,
  },
  beatShort: {
    height: 10,
    marginLeft: 4,
    marginTop: 9,
    transform: [{ rotate: "62deg" }],
    backgroundColor: "#F4B829",
  },
  searchButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.seaGlass,
  },
  searchOpen: { backgroundColor: colors.brand },
  searchInput: {
    minHeight: 46,
    backgroundColor: colors.surface,
    borderColor: colors.brand,
    borderWidth: 1.5,
    borderRadius: 16,
    paddingHorizontal: 16,
    color: colors.ink,
    fontSize: 16,
    marginBottom: 12,
  },
  filters: {
    flexDirection: "row",
    flexWrap: "wrap",
    backgroundColor: "#E0F2ED",
    borderRadius: 26,
    padding: 4,
    gap: 2,
  },
  filter: {
    minHeight: 44,
    paddingHorizontal: 6,
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 22,
  },
  filterText: { fontSize: 14, color: "#355E5A", fontWeight: "600" },
  filterActive: { backgroundColor: colors.brand },
  filterTextActive: { color: colors.surface, fontWeight: "800" },
  section: { marginTop: 22 },
  sectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingHorizontal: 3,
  },
  sectionTitle: {
    flexShrink: 1,
    fontSize: 17,
    lineHeight: 25,
    fontWeight: "800",
    color: colors.ink,
  },
  sectionCount: {
    backgroundColor: colors.seaGlass,
    color: colors.brandDark,
    fontSize: 12,
    fontWeight: "700",
    lineHeight: 18,
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 14,
  },
  incidentCount: {
    color: tones.active.color,
    backgroundColor: tones.active.tint,
  },
  clearStatus: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 15,
    borderRadius: 20,
    backgroundColor: colors.seaGlass,
    marginTop: 21,
  },
  clearIcon: {
    width: 26,
    height: 26,
    borderRadius: 13,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.brand,
  },
  clearStatusText: {
    flex: 1,
    color: tones.resolved.color,
    fontSize: 14,
    lineHeight: 22,
    fontWeight: "600",
  },
  incident: {
    marginTop: 10,
    borderWidth: 1.5,
    borderColor: "#FFB39F",
    borderRadius: 24,
    paddingHorizontal: 17,
    paddingTop: 10,
    paddingBottom: 0,
    backgroundColor: tones.active.paper,
    overflow: "hidden",
  },
  illustration: { position: "absolute", top: 9, right: 10 },
  incidentMeta: { paddingRight: 75, minHeight: 49 },
  incidentTitle: {
    fontSize: 19,
    lineHeight: 28,
    fontWeight: "800",
    letterSpacing: -0.3,
    color: "#53221D",
    marginTop: 3,
  },
  incidentTime: { color: "#8C493B" },
  incidentCopy: { fontSize: 14, lineHeight: 22, color: "#6D4138" },
  action: {
    borderTopWidth: 1,
    borderTopColor: "#FFC6B6",
    marginTop: 7,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
  },
  actionText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 20,
    fontWeight: "700",
    color: tones.active.color,
  },
  article: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderWidth: 1,
    borderColor: "#D6ECE6",
    backgroundColor: colors.surface,
    borderRadius: 22,
    marginTop: 10,
    paddingVertical: 16,
    paddingLeft: 14,
    paddingRight: 10,
  },
  selectedIncident: { borderColor: tones.active.color },
  selectedArticle: { borderColor: colors.brand, backgroundColor: "#F8FFFE" },
  pressed: { opacity: 0.8, transform: [{ scale: 0.985 }] },
  cardIcon: {
    width: 42,
    height: 42,
    borderRadius: 21,
    borderBottomRightRadius: 9,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "flex-start",
  },
  cardContent: { flex: 1, minWidth: 0, gap: 5 },
  incidentContent: { gap: 6 },
  cardMeta: {
    flexDirection: "row",
    flexWrap: "wrap",
    alignItems: "center",
    columnGap: 8,
    rowGap: 4,
  },
  cardTitle: {
    color: colors.ink,
    fontSize: 16,
    lineHeight: 24,
    fontWeight: "700",
  },
  cardDescription: { fontSize: 14, lineHeight: 21, color: colors.muted },
  category: { fontSize: 12, fontWeight: "800" },
  badge: {
    borderRadius: 15,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  badgeText: { fontSize: 12, fontWeight: "800", lineHeight: 18 },
  iconDot: {
    position: "absolute",
    width: 13,
    height: 13,
    borderRadius: 7,
    borderWidth: 2,
    borderColor: colors.surface,
    backgroundColor: colors.coral,
    top: -1,
    right: -1,
  },
  unread: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.coral,
  },
  time: {
    color: colors.muted,
    fontSize: 12,
    lineHeight: 18,
    fontVariant: ["tabular-nums"],
  },
  emptyText: {
    color: colors.muted,
    fontSize: 14,
    lineHeight: 23,
    paddingVertical: 15,
  },
  warning: {
    padding: 13,
    borderRadius: 18,
    marginTop: 14,
    backgroundColor: tones.feature.paper,
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
  },
  warningText: {
    color: tones.active.color,
    fontSize: 13,
    lineHeight: 20,
    flex: 1,
  },
  retry: { minHeight: 44, justifyContent: "center" },
  retryLabel: { fontWeight: "700", color: colors.brand, fontSize: 13 },
  loading: { marginTop: 60 },
  refresh: {
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    minHeight: 46,
    marginTop: 12,
  },
  refreshLabel: { fontSize: 13, color: colors.muted },
  detailScroll: { flex: 1, backgroundColor: colors.surface },
  detailContent: {
    width: "100%",
    maxWidth: 720,
    alignSelf: "center",
    paddingHorizontal: 18,
    paddingTop: 10,
    paddingBottom: 40,
  },
  detailHeader: {
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 20,
    borderRadius: 24,
  },
  detailMeta: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 10,
    marginBottom: 10,
  },
  detailTitle: {
    color: colors.ink,
    fontSize: 23,
    lineHeight: 34,
    fontWeight: "800",
    letterSpacing: -0.5,
  },
  author: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 12 },
  authorText: {
    color: colors.brandDark,
    fontSize: 13,
    fontWeight: "600",
    flexShrink: 1,
  },
  summary: {
    backgroundColor: "#F1FAF7",
    borderRadius: 22,
    marginTop: 13,
    padding: 17,
    gap: 18,
  },
  summaryRow: { flexDirection: "row", gap: 11, alignItems: "flex-start" },
  summaryCopy: { flex: 1, minWidth: 0, gap: 4 },
  summaryLabel: {
    fontSize: 13,
    fontWeight: "700",
    color: colors.muted,
    lineHeight: 19,
  },
  summaryText: {
    color: colors.ink,
    fontSize: 16,
    lineHeight: 25,
    fontWeight: "600",
  },
  description: { gap: 12, marginTop: 24, paddingHorizontal: 3 },
  detailSectionTitle: {
    color: colors.ink,
    fontSize: 17,
    fontWeight: "800",
    lineHeight: 25,
  },
  body: { color: colors.ink, fontSize: 16, lineHeight: 27 },
  timeline: { marginTop: 25, paddingHorizontal: 3, gap: 12 },
  timelineItem: { flexDirection: "row", gap: 13 },
  timelineRail: { alignItems: "center", width: 12, paddingTop: 8, gap: 4 },
  timelineCopy: { flex: 1, minWidth: 0, paddingBottom: 18, gap: 9 },
  timelineMeta: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 9,
  },
  timelineDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: "#9ACBC0",
  },
  timelineLine: { width: 2, flex: 1, backgroundColor: colors.line },
});
