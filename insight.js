// View model for a published insight (TMU-184). Pure: no DOM, so it can be unit tested.

const tierLabels = {
  S: "ระดับ S · เวทีระดับประเทศหรือสูงกว่า",
  A: "ระดับ A · น่าเชื่อถือสูง",
  B: "ระดับ B · ประสบการณ์ที่ดี",
  F: "ระดับ F · ไม่ผ่านเกณฑ์",
  UNKNOWN: "ยังจัดระดับไม่ได้",
};
const citationTypes = { poster: "ภาพโปสเตอร์", text: "ข้อความเพิ่มเติม", url: "ลิงก์" };
const factLabels = {
  organizer: "ผู้จัด",
  eligibility: "คุณสมบัติผู้สมัคร",
  applicationDeadline: "วันปิดรับสมัคร",
  eventDate: "วันจัดกิจกรรม",
  location: "สถานที่",
  applicationUrl: "ลิงก์สมัคร",
};

/** Only http(s) links may become anchors; anything else (javascript:, data:, malformed) is text. */
export function safeHref(value) {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : null;
  } catch {
    return null;
  }
}

/** Splits the article into headings (`## ` lines, as the generator writes sections) and paragraphs. */
export function articleBlocks(text) {
  const blocks = [];
  for (const chunk of String(text ?? "").split(/\n\s*\n/)) {
    const lines = [];
    for (const line of chunk.split("\n")) {
      const heading = line.match(/^\s{0,3}#{1,6}\s+(.+?)\s*#*\s*$/);
      if (heading) {
        const before = lines.join("\n").trim();
        if (before) blocks.push({ type: "paragraph", text: before });
        lines.length = 0;
        blocks.push({ type: "heading", text: heading[1] });
      } else {
        lines.push(line);
      }
    }
    const rest = lines.join("\n").trim();
    if (rest) blocks.push({ type: "paragraph", text: rest });
  }
  return blocks;
}

export function describeInsight(data) {
  const competition = data?.competition ?? {};
  const tier = typeof data?.tier === "string" ? data.tier : null;
  return {
    id: data?.id ?? null,
    title: competition.title || "บทความที่เผยแพร่",
    tier: tier ? { value: tier, label: tierLabels[tier] ?? tier } : null,
    blocks: articleBlocks(data?.insightText),
    citations: (Array.isArray(data?.citations) ? data.citations : []).map((citation) => ({
      id: citation.citationId,
      label: citationTypes[citation.type] ?? "แหล่งข้อมูล",
      href: safeHref(citation.url),
    })),
    facts: Object.entries(factLabels)
      .filter(([field]) => typeof competition[field] === "string" && competition[field])
      .map(([field, label]) => ({
        label,
        value: competition[field],
        href: field === "applicationUrl" ? safeHref(competition[field]) : null,
      })),
    updatedAt: data?.updatedAt ?? null,
  };
}
