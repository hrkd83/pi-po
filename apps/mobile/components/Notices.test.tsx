import { render, screen, userEvent } from "@testing-library/react-native";
import "../lib/i18n";
import { NoticeDetail, NoticeFeed, type Notice } from "./Notices";

jest.mock("expo-localization", () => ({
  getLocales: () => [{ languageTag: "ja-JP" }],
}));

const overview: Notice = {
  id: "00000000-0000-4000-8000-000000000001",
  kind: "incident",
  status: "investigating",
  title: "VPN接続障害",
  body: "現在調査中です。",
  impact: null,
  workaround: null,
  nextUpdateAt: null,
  author: "IT部門",
  choices: [],
  deadline: null,
  answer: null,
  createdAt: "2026-01-01T02:00:00.000Z",
  updatedAt: "2026-01-01T02:00:00.000Z",
  readAt: null,
  updates: [],
};

test("filters the Japanese notice feed and opens the selected version", async () => {
  const open = jest.fn();
  const update = {
    ...overview,
    id: "00000000-0000-4000-8000-000000000003",
    kind: "feature" as const,
    status: null,
    title: "ITヘルプ検索",
  };
  await render(
    <NoticeFeed
      notices={[overview, update]}
      selectedId={null}
      open={open}
      connected
      refresh={() => {}}
      refreshing={false}
      failed={false}
      showBesideDetail={false}
      hidden={false}
      Icon={() => null}
    />,
  );
  expect(screen.getByText("対応中の障害")).toBeOnTheScreen();
  const user = userEvent.setup();
  await user.press(screen.getByRole("button", { name: "新機能" }));
  expect(screen.queryByText("VPN接続障害")).toBeNull();
  await user.press(screen.getByTestId(`alert-${update.id}`));
  expect(open).toHaveBeenCalledWith(update);
});

test("distinguishes current and former workarounds and removes the next update when resolved", async () => {
  const incident = {
    ...overview,
    impact: "社内システムを利用できません。",
    workaround: "Webメールをご利用ください。",
    nextUpdateAt: "2026-01-01T03:00:00.000Z",
  };
  const view = await render(
    <NoticeDetail notice={incident} Icon={() => null} />,
  );
  expect(screen.getByText("利用できる回避策")).toBeOnTheScreen();
  expect(screen.getByText(incident.workaround)).toHaveProp("selectable", false);
  expect(screen.getByText(incident.impact)).toHaveProp("selectable", false);
  expect(screen.getByText("次回の更新予定")).toBeOnTheScreen();
  const resolved = {
    ...incident,
    status: "resolved" as const,
    updates: [
      {
        id: "resolution",
        body: "VPNが復旧しました。",
        status: "resolved" as const,
        createdAt: "2026-01-01T02:30:00.000Z",
        nextUpdateAt: null,
        author: "IT部門",
      },
    ],
  };
  await view.rerender(<NoticeDetail notice={resolved} Icon={() => null} />);
  expect(screen.queryByText("次回の更新予定")).toBeNull();
  expect(screen.queryByText("利用できる回避策")).toBeNull();
  expect(screen.getByText("初報時の回避策")).toBeOnTheScreen();
  expect(screen.getByText(resolved.updates[0].body)).toHaveProp(
    "selectable",
    false,
  );
});
