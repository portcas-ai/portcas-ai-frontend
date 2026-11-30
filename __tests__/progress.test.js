import { expect, test } from "bun:test";
import { describeProgress } from "../progress.js";

test("shows active OCR from ledger even before currentStage is set", () => {
  const progress = describeProgress({
    status: "PROCESSING",
    currentStage: null,
    execution: { stage: "extract", status: "RUNNING" },
  });
  expect(progress.title).toContain("อ่านภาพ");
  expect(progress.steps[2].state).toBe("active");
  expect(progress.steps[3].state).toBe("pending");
});

test("last executed stage does not masquerade as an active stage", () => {
  const progress = describeProgress({
    status: "PROCESSING",
    currentStage: "extract",
    execution: { stage: "extract", status: "SUCCEEDED", nextStage: "structure" },
  });
  expect(progress.steps[2].state).toBe("done");
  expect(progress.steps[3].state).toBe("waiting");
  expect(progress.title).toContain("รอขั้น");
});

test("retries and terminal failure override stale RUNNING telemetry", () => {
  const progress = describeProgress({
    status: "PROCESSING",
    execution: { stage: "extract", status: "FAILED" },
  });
  expect(progress.title).toContain("รอลองใหม่");
  const failed = describeProgress({
    status: "FAILED",
    failedStage: "extract",
    currentStage: "extract",
    execution: { stage: "extract", status: "RUNNING" },
    failure: { code: "EXTRACTION_VALIDATION_FAILED" },
  });
  expect(failed.steps[2].state).toBe("failed");
  expect(failed.steps[3].state).toBe("pending");
  expect(failed.steps.some((step) => step.state === "active")).toBe(false);
});

test("demo boundary preserves completed OCR and structure without claiming publication", () => {
  const progress = describeProgress({
    status: "FAILED",
    currentStage: "match",
    failedStage: "match",
    failure: { code: "NOT_IMPLEMENTED" },
  });
  expect(progress.steps.map((step) => step.state)).toEqual([
    "done",
    "done",
    "done",
    "done",
    "boundary",
    "pending",
    "pending",
    "pending",
    "pending",
    "pending",
    "pending",
  ]);
});

test("lists every pipeline stage so the run can be followed until it finishes", () => {
  const progress = describeProgress({ status: "QUEUED", currentStage: null });
  expect(progress.steps.map((step) => step.key)).toEqual([
    "upload",
    "queue",
    "extract",
    "structure",
    "match",
    "evalExtraction",
    "enrich",
    "tier",
    "generate",
    "evalGeneration",
    "reviewCache",
  ]);
  for (const step of progress.steps) expect(step.details?.tasks.length).toBeGreaterThan(0);
});

test("stages before the last executed one are complete and optional enrich is only passed", () => {
  const progress = describeProgress({
    status: "PROCESSING",
    currentStage: "tier",
    execution: { stage: "tier", status: "SUCCEEDED", nextStage: "generate" },
  });
  const states = Object.fromEntries(progress.steps.map((step) => [step.key, step.state]));
  expect(states).toMatchObject({
    extract: "done",
    structure: "done",
    match: "done",
    evalExtraction: "done",
    enrich: "passed",
    tier: "done",
    generate: "waiting",
    evalGeneration: "pending",
    reviewCache: "pending",
  });
});

test("a published run shows every stage complete", () => {
  const progress = describeProgress({ status: "PUBLISHED", currentStage: "reviewCache" });
  expect(progress.title).toBe("เผยแพร่แล้ว");
  expect(progress.steps.every((step) => step.state === "done")).toBe(true);
});

test("a run sent back by a reviewer shows the stage it resumes at as waiting", () => {
  const progress = describeProgress({
    status: "PROCESSING",
    currentStage: "evalGeneration",
    execution: { stage: "evalGeneration", status: "SUCCEEDED", nextStage: "enrich" },
  });
  expect(progress.title).toContain("รอขั้น");
  expect(progress.steps.find((step) => step.key === "enrich")?.state).toBe("waiting");
});

test("upload and rejection never mark OCR as started", () => {
  for (const status of ["UPLOADING", "UPLOAD_ERROR", "REJECTED"]) {
    expect(describeProgress({ status }).steps[2].state).toBe("pending");
  }
});

test("tier pause suppresses stale activity and never claims generation or publication", () => {
  const progress = describeProgress({
    status: "WAITING_GENERATION",
    currentStage: "tier",
    execution: { stage: "generate", status: "RUNNING" },
  });
  expect(progress.title).toContain("รอสร้างเนื้อหา");
  expect(progress.steps.find((step) => step.key === "tier")?.state).toBe("done");
  expect(progress.steps.some((step) => step.state === "active")).toBe(false);
  expect(progress.steps.find((step) => step.key === "generate")?.state).toBe("pending");
});

test("tier review retains OCR and never treats F, UNKNOWN or low confidence as rejection", () => {
  for (const tier of [
    { value: "F", confidence: 1, needsReview: false },
    { value: "UNKNOWN", confidence: 0, needsReview: true },
    { value: "A", confidence: 0.5, needsReview: false },
    { value: "S", confidence: 0, needsReview: true },
  ]) {
    const progress = describeProgress({
      status: "PENDING_HITL",
      currentStage: "tier",
      tier,
      execution: { stage: "generate", status: "RUNNING" },
    });
    expect(progress.title).toContain("รอเจ้าหน้าที่ตรวจสอบ");
    expect(progress.detail).toContain("ยังไม่สร้างเนื้อหาหรือปฏิเสธการแข่งขันอัตโนมัติ");
    for (const key of ["extract", "structure", "tier"]) {
      expect(progress.steps.find((step) => step.key === key)?.state).toBe("done");
    }
    expect(progress.steps.some((step) => step.state === "active")).toBe(false);
    expect(progress.steps.find((step) => step.key === "generate")?.state).toBe("pending");
  }
});

test("legacy tier rejection preserves completed OCR and structure, distinct from intake rejection", () => {
  const progress = describeProgress({
    status: "REJECTED",
    currentStage: "tier",
    execution: { stage: "tier", status: "RUNNING" },
  });
  expect(progress.title).toContain("เกณฑ์ระดับ");
  expect(progress.detail).not.toContain("ไม่เริ่ม OCR");
  expect(progress.steps.find((step) => step.key === "extract")?.state).toBe("done");
  expect(progress.steps.find((step) => step.key === "structure")?.state).toBe("done");
  expect(progress.steps.find((step) => step.key === "tier")?.state).toBe("done");
  expect(progress.steps.some((step) => step.state === "active")).toBe(false);
});

test("provider outages and structure validation have distinct failure explanations", () => {
  for (const providerStatus of [502, 503, 504]) {
    expect(
      describeProgress({
        status: "FAILED",
        failedStage: "extract",
        failure: { code: "AI_PROVIDER_ERROR", providerStatus },
      }).detail,
    ).toContain("บริการ AI ไม่พร้อมใช้งาน");
  }
  expect(
    describeProgress({
      status: "FAILED",
      failedStage: "structure",
      failure: { code: "STRUCTURE_VALIDATION_FAILED" },
    }).detail,
  ).toContain("OCR สำเร็จแล้ว");
});
