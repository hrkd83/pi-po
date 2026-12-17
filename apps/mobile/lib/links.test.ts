import { extractEnrollmentCode, notificationDestination } from "./links";

const code = "ab".repeat(21) + "c";
const noticeId = "00000000-0000-4000-8000-000000000001";
const groupId = "00000000-0000-4000-8000-000000000002";

describe("pi-po entry links", () => {
  it("keeps existing QR fragment links and accepts a manual code", () => {
    expect(
      extractEnrollmentCode(
        `https://pocket.example.jp/#code=${code}`,
        "https://pocket.example.jp",
      ),
    ).toBe(code);
    expect(extractEnrollmentCode(` ${code} `)).toBe(code);
    expect(extractEnrollmentCode("https://pocket.example.jp/#code=bad")).toBe(
      "",
    );
  });

  it("only accepts enrollment links belonging to the configured pi-po host", () => {
    const host = "https://pocket.example.jp";
    expect(extractEnrollmentCode(`${host}/#code=${code}`, host)).toBe(code);
    expect(
      extractEnrollmentCode(`https://other.example.jp/#code=${code}`, host),
    ).toBe("");
    expect(extractEnrollmentCode(`${host}/admin/#code=${code}`, host)).toBe("");
    expect(
      extractEnrollmentCode(`http://pocket.example.jp/#code=${code}`, host),
    ).toBe("");
  });

  it("maps notification data to pi-po routes without following supplied URLs", () => {
    expect(
      notificationDestination({ kind: "alert_reminder", alertId: noticeId }),
    ).toEqual({
      pathname: "/notices/[id]",
      params: { id: noticeId },
    });
    expect(notificationDestination({ kind: "chat", groupId })).toEqual({
      pathname: "/groups/[id]",
      params: { id: groupId },
    });
    expect(
      notificationDestination({ kind: "chat", url: "https://example.jp" }),
    ).toBeNull();
    expect(
      notificationDestination({ kind: "alert", alertId: "../../groups" }),
    ).toBeNull();
  });
});
