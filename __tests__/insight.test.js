import { expect, test } from "bun:test";
import { articleBlocks, describeInsight, safeHref } from "../insight.js";

test("renders generator section headings as headings, not as text with #", () => {
  expect(
    articleBlocks("## ภาพรวมกิจกรรม\nSynthetic overview [S1]\n\n## คำแนะนำ\n\nSynthetic advice"),
  ).toEqual([
    { type: "heading", text: "ภาพรวมกิจกรรม" },
    { type: "paragraph", text: "Synthetic overview [S1]" },
    { type: "heading", text: "คำแนะนำ" },
    { type: "paragraph", text: "Synthetic advice" },
  ]);
  expect(articleBlocks("#hashtag is not a heading")).toEqual([
    { type: "paragraph", text: "#hashtag is not a heading" },
  ]);
  expect(articleBlocks(null)).toEqual([]);
});

const insight = {
  id: "00000000-0000-4000-8000-000000000101",
  competitionId: "00000000-0000-4000-8000-000000000001",
  competition: {
    title: "Synthetic Robotics Challenge",
    organizer: "Synthetic Organizer",
    description: "Synthetic description",
    eligibility: null,
    applicationDeadline: "2026-12-15",
    eventDate: null,
    location: "Online",
    applicationUrl: "https://example.test/apply",
  },
  insightText: "First paragraph [S1]\n\n  Second paragraph [S2]  \n\n\n",
  citations: [
    { citationId: "S1", sourceId: "00000000-0000-4000-8000-000000000201", type: "poster" },
    {
      citationId: "S2",
      sourceId: "00000000-0000-4000-8000-000000000202",
      type: "url",
      url: "https://example.test/details",
    },
  ],
  tier: "A",
  updatedAt: "2026-11-27T00:00:00.000Z",
};

test("describes a published insight with its article, tier, citations and facts", () => {
  const view = describeInsight(insight);
  expect(view.title).toBe("Synthetic Robotics Challenge");
  expect(view.tier).toEqual({ value: "A", label: expect.stringContaining("ระดับ A") });
  expect(view.blocks).toEqual([
    { type: "paragraph", text: "First paragraph [S1]" },
    { type: "paragraph", text: "Second paragraph [S2]" },
  ]);
  expect(view.citations).toEqual([
    { id: "S1", label: "ภาพโปสเตอร์", href: null },
    { id: "S2", label: "ลิงก์", href: "https://example.test/details" },
  ]);
  expect(view.facts.map((fact) => fact.label)).toEqual(["ผู้จัด", "วันปิดรับสมัคร", "สถานที่", "ลิงก์สมัคร"]);
  expect(view.facts.at(-1)?.href).toBe("https://example.test/apply");
});

test("a missing tier and missing citations stay empty", () => {
  const view = describeInsight({ ...insight, tier: null, citations: null });
  expect(view.tier).toBeNull();
  expect(view.citations).toEqual([]);
});

test.each(["javascript:alert(1)", "data:text/html,x", "not a url", "ftp://example.test/file", 42])(
  "never turns %p into a link",
  (url) => {
    expect(safeHref(url)).toBeNull();
    const view = describeInsight({
      ...insight,
      citations: [{ citationId: "S1", sourceId: "x", type: "url", url }],
      competition: { ...insight.competition, applicationUrl: url },
    });
    expect(view.citations[0]?.href).toBeNull();
    expect(view.facts.find((fact) => fact.label === "ลิงก์สมัคร")?.href ?? null).toBeNull();
  },
);

test("keeps http and https links", () => {
  expect(safeHref("http://example.test/a")).toBe("http://example.test/a");
  expect(safeHref("https://example.test/b")).toBe("https://example.test/b");
});
