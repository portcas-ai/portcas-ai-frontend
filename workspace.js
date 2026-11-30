import { useEffect, useState } from "react";
import { describeProgress } from "./progress.js";

export const statuses = {
  QUEUED: "รอในคิว",
  PROCESSING: "กำลังประมวลผล",
  PENDING_HITL: "รอตรวจ",
  WAITING_GENERATION: "รอสร้างบทความ",
  PUBLISHED: "เผยแพร่แล้ว",
  FAILED: "งานหยุด",
  REJECTED: "ไม่ผ่านการตรวจ",
};

export const fieldLabels = {
  title: "ชื่อการแข่งขัน",
  organizer: "ผู้จัด",
  eligibility: "คุณสมบัติผู้สมัคร",
  applicationDeadline: "ปิดรับสมัคร",
  eventDate: "วันจัดกิจกรรม",
  location: "สถานที่",
  applicationUrl: "ลิงก์สมัคร",
  description: "รายละเอียดการแข่งขัน",
};

export const sourceLabels = {
  poster: "โปสเตอร์",
  text: "ข้อความเพิ่มเติม",
  url: "ลิงก์ที่แนบ",
  qr_link: "ลิงก์จาก QR",
  poster_link: "ลิงก์บนโปสเตอร์",
  related_link: "หน้าที่เกี่ยวข้อง",
  search_link: "ผลการค้นหา",
};

const timeFormat = new Intl.DateTimeFormat("th-TH", {
  dateStyle: "medium",
  timeStyle: "short",
});

export const displayDate = (value) => (value ? timeFormat.format(new Date(value)) : "—");
export const percent = (value) => (typeof value === "number" ? `${Math.round(value * 100)}%` : "—");
export const working = (status) => ["QUEUED", "PROCESSING"].includes(status);
export const validId = (value) =>
  /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value ?? "");

export async function api(path, { signal, ...options } = {}) {
  const headers = new Headers(options.headers);
  headers.set("X-Manual-Test", "1");
  const response = await fetch(`/api${path}`, {
    ...options,
    headers,
    cache: "no-store",
    signal: AbortSignal.any([AbortSignal.timeout(65_000), ...(signal ? [signal] : [])]),
  });
  const body = await response.json();
  if (!response.ok || body.status === false) {
    const retry = Number(response.headers.get("Retry-After"));
    const error = new Error(
      retry > 0 ? `กรุณาลองอีกครั้งใน ${retry} วินาที` : body.error?.message || "คำขอไม่สำเร็จ",
    );
    error.status = response.status;
    error.code = body.error?.code;
    error.runId = body.error?.details?.runId;
    throw error;
  }
  return body;
}

export function useResource(path) {
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState({ path: null, data: null, error: null, loading: false });
  // biome-ignore lint/correctness/useExhaustiveDependencies: Reload reruns the same resource request.
  useEffect(() => {
    if (!path) return;
    const controller = new AbortController();
    setState({ path, data: null, error: null, loading: true });
    api(path, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) {
          setState({ path, data: result.data ?? result, error: null, loading: false });
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted) setState({ path, data: null, error, loading: false });
      });
    return () => controller.abort();
  }, [path, revision]);
  return {
    ...(state.path === path ? state : { data: null, error: null, loading: Boolean(path) }),
    reload: () => setRevision((value) => value + 1),
  };
}

export function useRun(id) {
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState({ id: null, run: null, error: null });
  // biome-ignore lint/correctness/useExhaustiveDependencies: Refresh replaces the current polling loop.
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    let timer;
    let retries = 0;
    let polls = 0;
    async function poll() {
      try {
        const { data } = await api(`/workflow-runs/${id}`, { signal: controller.signal });
        if (controller.signal.aborted) return;
        setState({ id, run: data, error: null });
        retries = 0;
        polls++;
        if (working(data.status)) timer = setTimeout(poll, polls < 20 ? 2800 : 6500);
      } catch (error) {
        if (controller.signal.aborted) return;
        setState((before) => ({ id, run: before.id === id ? before.run : null, error }));
        if (![401, 403, 404].includes(error.status) && ++retries <= 2)
          timer = setTimeout(poll, 3000 * retries);
      }
    }
    void poll();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [id, revision]);
  return {
    run: state.id === id ? state.run : null,
    error: state.id === id ? state.error : null,
    refresh: () => setRevision((value) => value + 1),
  };
}

export const phases = ["ส่งโปสเตอร์", "อ่านและจัดข้อมูล", "สร้างบทความ", "ตรวจและเผยแพร่"];
const preparation = ["queue", "extract", "structure", "match", "evalExtraction", "enrich", "tier"];

export function activePhase(run) {
  if (!run) return 0;
  if (run.status === "PUBLISHED") return phases.length - 1;
  if (run.status === "WAITING_GENERATION") return 2;
  const progress = describeProgress(run);
  const step = progress.steps.find(({ state }) =>
    ["active", "waiting", "failed", "boundary"].includes(state),
  );
  const focus = step?.key ?? run.currentStage;
  if (["evalGeneration", "reviewCache"].includes(focus)) return 3;
  if (focus === "generate") return 2;
  if (preparation.includes(focus)) return 1;
  return 0;
}
