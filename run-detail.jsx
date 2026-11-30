import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  CircleAlert,
  ClipboardCheck,
  Copy,
  FileText,
  LoaderCircle,
  RefreshCw,
  RotateCcw,
  ScanText,
  Send,
  SquarePen,
  Trash2,
} from "lucide-react";
import { useState } from "react";
import { ArticleReader, Badge, Notice, PosterCover, Stepper } from "./components.jsx";
import { safeHref } from "./insight.js";
import { describeProgress } from "./progress.js";
import {
  api,
  displayDate,
  fieldLabels,
  percent,
  sourceLabels,
  useResource,
  useRun,
} from "./workspace.js";

const sourceStates = {
  pending: "รอประมวลผล",
  available: "อ่านแล้ว",
  reference_only: "แนบแล้ว",
  failed: "อ่านไม่สำเร็จ",
};
const stageStates = {
  done: "เสร็จแล้ว",
  passed: "ผ่านขั้นตอน",
  active: "กำลังทำ",
  waiting: "รอเริ่ม",
  failed: "ไม่สำเร็จ",
  boundary: "หยุดที่ขั้นนี้",
  blocked: "ยังไม่รับไฟล์",
  pending: "ยังไม่เริ่ม",
};

function Fields({ run }) {
  const competition = run.competition;
  if (!competition) return <Notice>ข้อมูลการแข่งขันจะแสดงเมื่อจัดข้อมูลจากโปสเตอร์เสร็จ</Notice>;
  const fields = [
    ...Object.entries(fieldLabels).map(([key, label]) => [key, label, competition[key]]),
    ...Object.entries(competition.additionalContext ?? {}).map(([key, value]) => [
      `additionalContext.${key}`,
      key,
      value,
    ]),
  ];
  return (
    <dl className="field-list">
      {fields.map(([key, label, value]) => {
        const sourceIds = new Set(run.fieldEvidence?.[key]?.map(({ sourceId }) => sourceId));
        const href = key === "applicationUrl" ? safeHref(value) : null;
        const evidence = run.sources?.filter(({ id }) => sourceIds.has(id)) ?? [];
        return (
          <div key={key} className={key === "description" ? "wide" : undefined}>
            <dt>{label}</dt>
            <dd>
              {href ? (
                <a href={href} target="_blank" rel="noreferrer">
                  {value} <ArrowUpRight />
                </a>
              ) : (
                value || <span className="muted">ยังไม่พบข้อมูล</span>
              )}
            </dd>
            {evidence.length > 0 && (
              <dd className="evidence-label">
                จาก{" "}
                {[...new Set(evidence.map(({ type }) => sourceLabels[type] ?? type))].join(", ")}
              </dd>
            )}
          </div>
        );
      })}
    </dl>
  );
}

function CompetitionOutput({ run, context }) {
  const tier = context?.extractedData?.tier ?? run.tier;
  const extractionScore = context?.extractionConfidence ?? run.extractionConfidence?.value;
  const missing = context?.missingFields ?? run.missingFields ?? [];
  const match = run.match;
  return (
    <>
      <h2>ข้อมูลการแข่งขัน</h2>
      {run.competition && (
        <div className="metrics">
          <div>
            <span>ระดับการแข่งขัน</span>
            <strong>{tier?.value ?? "—"}</strong>
          </div>
          <div>
            <span>ความมั่นใจ OCR / ข้อมูล</span>
            <strong>{percent(extractionScore)}</strong>
          </div>
          {typeof run.generationConfidence === "number" && (
            <div>
              <span>ความมั่นใจบทความ</span>
              <strong>{percent(run.generationConfidence)}</strong>
            </div>
          )}
        </div>
      )}
      <Fields run={run} />
      {missing.length > 0 && (
        <Notice>ข้อมูลที่ยังขาด · {missing.map((key) => fieldLabels[key] ?? key).join(", ")}</Notice>
      )}
      {match && (
        <p className="muted">
          {match.competitionId ? "พบการแข่งขันที่ตรงกับข้อมูลเดิม" : "ยังไม่จับคู่กับการแข่งขันเดิม"}
          {typeof match.similarity === "number" ? ` · ความคล้าย ${percent(match.similarity)}` : ""}
        </p>
      )}
      {tier?.evidence?.length > 0 && (
        <details className="evidence-detail">
          <summary>หลักฐานการจัดระดับ ({tier.evidence.length})</summary>
          <ul>
            {tier.evidence.map(({ quote, sourceId, signal }) => (
              <li key={`${sourceId}-${signal}-${quote}`}>{quote}</li>
            ))}
          </ul>
        </details>
      )}
    </>
  );
}

function SourceOutput({ run, ocr }) {
  const title = run.competition?.title ?? "การแข่งขัน";
  const url = safeHref(run.posterUrl);
  return (
    <>
      <h2>โปสเตอร์และแหล่งข้อมูล</h2>
      <div className="source-grid">
        <div>
          <PosterCover url={url} title={title} contain />
          {url && (
            <a className="text-link" href={url} target="_blank" rel="noreferrer">
              เปิดภาพขนาดเต็ม <ArrowUpRight />
            </a>
          )}
        </div>
        <div>
          <h3 className="block-title">ข้อความจาก OCR</h3>
          {ocr.loading && <Notice>กำลังโหลดข้อความ…</Notice>}
          {ocr.error && <Notice tone="error">{ocr.error.message}</Notice>}
          {ocr.data?.extraction ? (
            <>
              <pre className="ocr-text">{ocr.data.extraction.rawText}</pre>
              <p className="muted">{ocr.data.extraction.spans.length} ช่วงข้อความ</p>
            </>
          ) : (
            !ocr.error && !ocr.loading && <Notice>ยังไม่มีข้อความ OCR ที่บันทึกไว้</Notice>
          )}
        </div>
      </div>
      {run.sources?.length > 0 && (
        <section className="sources">
          <h3>แหล่งข้อมูลที่ใช้</h3>
          <ul>
            {run.sources.map(({ id, type, contentStatus }, index) => (
              <li key={id}>
                <span>
                  {sourceLabels[type] ?? type} {index + 1}
                </span>
                <span>{sourceStates[contentStatus] ?? contentStatus}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function ProcessPanel({ progress }) {
  return (
    <section className="surface process-panel" aria-labelledby="process-title">
      <h2 id="process-title">ขั้นตอนประมวลผล</h2>
      <ol>
        {progress.steps.map(({ key, label, state, details }) => (
          <li key={key} data-state={state}>
            <span className="stage-dot" aria-hidden="true">
              {state === "done" ? <Check /> : state === "active" ? <LoaderCircle /> : null}
            </span>
            <details>
              <summary>
                <span>{label}</span>
                <small>{stageStates[state]}</small>
              </summary>
              <p>{details.result}</p>
            </details>
          </li>
        ))}
      </ol>
    </section>
  );
}

function ReviewPanel({ run, context, busy, onDecision }) {
  const [routeTo, setRouteTo] = useState(run.currentStage === "tier" ? "generate" : "enrich");
  const [notes, setNotes] = useState("");
  const [editing, setEditing] = useState(false);
  const [checking, setChecking] = useState(false);
  if (run.status !== "PENDING_HITL") return null;
  const review = context.data;
  const confirming = checking === review?.updatedAt;
  return (
    <section className="surface review-panel" aria-labelledby="review-title">
      <div className="review-label">
        <ClipboardCheck />
        <h2 id="review-title">ตรวจและส่งผล</h2>
      </div>
      {context.loading && <Notice>กำลังโหลดรายละเอียดการตรวจ…</Notice>}
      {context.error && <Notice tone="error">{context.error.message}</Notice>}
      {review && (
        <>
          <p>
            {review.generationReviewReason === "ADMISSION_GUARANTEE"
              ? "ร่างมีข้อความรับประกันการรับเข้า โปรดตรวจและส่งกลับให้แก้"
              : review.canApprove
                ? "ตรวจร่างบทความและแหล่งอ้างอิงก่อนยืนยันส่งเผยแพร่"
                : "ส่งไปสร้างร่างหรือระบุจุดที่ต้องแก้ในข้อมูลที่บันทึกไว้ได้"}
          </p>
          {review.canApprove && !confirming && (
            <button
              className="button primary full"
              type="button"
              onClick={() => {
                setChecking(review.updatedAt);
                setEditing(false);
              }}
              disabled={busy}
            >
              <Check /> ยืนยันร่างบทความ
            </button>
          )}
          {review.canApprove && confirming && (
            <div className="confirm-area">
              <p>ส่งร่างนี้เข้าสู่ขั้นเผยแพร่หรือไม่</p>
              <button
                className="button primary full"
                type="button"
                onClick={() => onDecision({ decision: "APPROVED", updatedAt: checking })}
                disabled={busy}
              >
                <Send /> ส่งเผยแพร่
              </button>
              <button
                className="button quiet full"
                type="button"
                onClick={() => setChecking(false)}
                disabled={busy}
              >
                กลับไปตรวจร่าง
              </button>
            </div>
          )}
          <button
            className="button secondary full"
            type="button"
            aria-expanded={editing}
            onClick={() => {
              setEditing(!editing);
              setChecking(false);
            }}
            disabled={busy}
          >
            <SquarePen /> {run.currentStage === "tier" ? "สร้างร่างหรือขอแก้ไข" : "ขอแก้ไข"}
          </button>
          {editing && (
            <form
              className="form-stack review-form"
              onSubmit={(event) => {
                event.preventDefault();
                if (notes.trim())
                  onDecision({ decision: "REJECTED", routeTo, notes: notes.trim() });
              }}
            >
              <label htmlFor="return-stage">ส่งกลับไปที่</label>
              <select
                id="return-stage"
                value={routeTo}
                onChange={(event) => setRouteTo(event.target.value)}
                disabled={busy}
              >
                <option value="extract">อ่านโปสเตอร์ใหม่</option>
                <option value="enrich">ค้นและแก้ข้อมูลการแข่งขัน</option>
                <option value="generate">สร้างร่างบทความ</option>
              </select>
              <label htmlFor="review-notes">คำตอบหรือข้อมูลเพิ่มเติม</label>
              <textarea
                id="review-notes"
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                rows="4"
                maxLength="2000"
                placeholder="ระบุข้อมูลที่ยืนยัน หรือจุดที่ต้องแก้ก่อนทำขั้นถัดไป"
                required
                disabled={busy}
              />
              <button
                className="button primary full"
                type="submit"
                disabled={busy || !notes.trim()}
              >
                <Send /> {busy ? "กำลังบันทึก…" : "ส่งผลการตรวจ"}
              </button>
            </form>
          )}
        </>
      )}
    </section>
  );
}

const outputs = [
  ["fields", "ข้อมูลการแข่งขัน", ClipboardCheck],
  ["sources", "โปสเตอร์และ OCR", ScanText],
  ["article", "บทความ", FileText],
];

function ManualArticleDraft({ runId, competition }) {
  const storageKey = `portcas-studio:article-draft:${runId}`;
  const [text, setText] = useState(() => {
    try {
      return localStorage.getItem(storageKey);
    } catch {
      return null;
    }
  });
  const [feedback, setFeedback] = useState(null);
  const { title, description, ...details } = competition;
  const initialText = [
    title?.trim(),
    description?.trim(),
    Object.entries(fieldLabels)
      .filter(([key]) => key !== "title" && key !== "description")
      .map(([key, label]) => `${label}: ${details[key]?.trim() || "[เติมข้อมูล]"}`)
      .join("\n"),
  ]
    .filter(Boolean)
    .join("\n\n");
  const draftText = text ?? initialText;

  function saveDraft(event) {
    event.preventDefault();
    try {
      localStorage.setItem(storageKey, draftText);
      setFeedback({ text: "บันทึกร่างในเบราว์เซอร์แล้ว" });
    } catch {
      setFeedback({ text: "บันทึกไม่ได้ กรุณาคัดลอกข้อความไว้ก่อนออกจากหน้า", error: true });
    }
  }

  return (
    <form className="form-stack" onSubmit={saveDraft}>
      <h2>ร่างบทความสำหรับแก้เอง</h2>
      <p className="muted">ร่างนี้เริ่มจากข้อมูลการแข่งขันและบันทึกได้ในเบราว์เซอร์นี้เท่านั้น</p>
      <label htmlFor="manual-article-draft">ข้อความร่าง</label>
      <textarea
        id="manual-article-draft"
        rows="12"
        value={draftText}
        onChange={(event) => {
          setText(event.target.value);
          setFeedback(null);
        }}
      />
      <div>
        <button className="button secondary" type="submit">
          บันทึกร่างในเบราว์เซอร์
        </button>
      </div>
      {feedback && <Notice tone={feedback.error ? "error" : undefined}>{feedback.text}</Notice>}
    </form>
  );
}

function ReviewDraftEditor({ review, busy, onSave, onCancel }) {
  const [updatedAt] = useState(review.updatedAt);
  const [tier, setTier] = useState(review.extractedData?.tier?.value ?? "UNKNOWN");
  const [insightText, setInsightText] = useState(review.insightText ?? "");
  return (
    <form
      className="form-stack review-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (insightText.trim()) onSave({ tier, insightText, updatedAt });
      }}
    >
      <h2>แก้ Tier และบทความ</h2>
      <label htmlFor="draft-tier">Tier</label>
      <select
        id="draft-tier"
        value={tier}
        onChange={(event) => setTier(event.target.value)}
        disabled={busy}
      >
        {["S", "A", "B", "F", "UNKNOWN"].map((value) => (
          <option key={value} value={value}>
            {value === "UNKNOWN" ? "ยังจัดระดับไม่ได้" : value}
          </option>
        ))}
      </select>
      <label htmlFor="review-article-text">ข้อความบทความ</label>
      <textarea
        id="review-article-text"
        rows="15"
        maxLength="50000"
        required
        value={insightText}
        onChange={(event) => setInsightText(event.target.value)}
        disabled={busy}
      />
      <div className="run-actions">
        <button className="button primary" type="submit" disabled={busy || !insightText.trim()}>
          <Check /> บันทึกร่าง
        </button>
        <button className="button secondary" type="button" onClick={onCancel} disabled={busy}>
          ยกเลิก
        </button>
      </div>
    </form>
  );
}

export function RunDetail({ id, onDeleted }) {
  const { run, error, refresh } = useRun(id);
  const pending = run?.status === "PENDING_HITL";
  const failed = run?.status === "FAILED";
  const published = run?.status === "PUBLISHED";
  const context = useResource(pending ? `/hitl/${id}` : null);
  const publicArticle = useResource(published ? `/insights/${id}` : null);
  const [selectedTab, setTab] = useState(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [copied, setCopied] = useState(false);
  const [editingDraft, setEditingDraft] = useState(false);
  const draft =
    run?.draft ??
    (run?.currentStage === "evalGeneration" && context.data?.insightText
      ? { text: context.data.insightText, citations: context.data.citations }
      : null);
  const hasArticle = published || Boolean(draft);
  const tab = selectedTab ?? (hasArticle ? "article" : "fields");
  const canEditDraft =
    pending && run.currentStage === "evalGeneration" && context.data?.extractedData?.competition;
  const ocr = useResource(tab === "sources" && run ? `/workflow-runs/${id}/extraction` : null);

  async function decide(body) {
    if (busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      await api(`/hitl/${id}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      setFeedback({
        text:
          body.decision === "APPROVED"
            ? "บันทึกการอนุมัติแล้ว งานเข้าสู่ขั้นเผยแพร่"
            : "บันทึกผลการตรวจแล้ว งานกำลังไปขั้นที่เลือก",
      });
      refresh();
    } catch (issue) {
      setFeedback({ text: issue.message, tone: "error" });
      if (issue.status === 409) {
        refresh();
        context.reload();
      }
    } finally {
      setBusy(false);
    }
  }

  async function deleteRun() {
    if (busy || !window.confirm("ลบงานนี้ออกจากระบบ? งานจะหายจากคิวและรายการโปสเตอร์")) {
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      await api(`/hitl/${id}`, { method: "DELETE" });
      onDeleted(id);
    } catch (issue) {
      setFeedback({ text: issue.message, tone: "error" });
      if (issue.status === 409) reload();
    } finally {
      setBusy(false);
    }
  }

  async function restartRun() {
    if (busy || !window.confirm("เริ่มประมวลผลใหม่ตั้งแต่ขั้นอ่านโปสเตอร์?")) return;
    setBusy(true);
    setFeedback(null);
    try {
      await api(`/workflow-runs/${id}/restart`, { method: "POST" });
      setFeedback({ text: "ส่งงานให้เริ่มประมวลผลใหม่แล้ว" });
      setTab(null);
      reload();
    } catch (issue) {
      setFeedback({ text: issue.message, tone: "error" });
      if (issue.status === 409) reload();
    } finally {
      setBusy(false);
    }
  }

  async function startDraft() {
    if (busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      await api(`/workflow-runs/${id}/generate`, { method: "POST" });
      setTab("article");
      setFeedback({ text: "ส่งงานให้สร้างร่างแล้ว ร่างจะรอเจ้าหน้าที่ตรวจ" });
      reload();
    } catch (issue) {
      setFeedback({ text: issue.message, tone: "error" });
      if (issue.status === 409) reload();
    } finally {
      setBusy(false);
    }
  }

  async function saveDraft(body) {
    if (busy) return;
    setBusy(true);
    setFeedback(null);
    try {
      await api(`/hitl/${id}/draft`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      setEditingDraft(false);
      setFeedback({ text: "บันทึกร่างและ Tier แล้ว" });
      reload();
    } catch (issue) {
      setFeedback({ text: issue.message, tone: "error" });
      if (issue.status === 409) reload();
    } finally {
      setBusy(false);
    }
  }

  function reload() {
    refresh();
    context.reload();
    publicArticle.reload();
    ocr.reload();
  }

  if (!run)
    return (
      <main className="shell page">
        <a className="back" href="#home">
          <ArrowLeft /> งานโปสเตอร์
        </a>
        <Notice tone={error ? "error" : "neutral"}>
          {error?.message ?? "กำลังโหลดรายละเอียดงาน…"}
        </Notice>
        {error && (
          <button className="button secondary" type="button" onClick={refresh}>
            ลองอีกครั้ง
          </button>
        )}
      </main>
    );

  const progress = describeProgress(run);
  const title = run.competition?.title || "โปสเตอร์การแข่งขัน";
  const failing = ["FAILED", "REJECTED"].includes(run.status);
  return (
    <main className="shell page">
      <a className="back" href="#home">
        <ArrowLeft /> งานโปสเตอร์
      </a>
      <header className="page-heading detail-heading">
        <div>
          <div className="title-with-badge">
            <h1>{title}</h1>
            <Badge status={run.status} />
          </div>
          <p>
            {run.competition?.organizer && `${run.competition.organizer} · `}อัปเดต{" "}
            {displayDate(run.updatedAt)}
          </p>
        </div>
        <button className="button secondary" type="button" onClick={reload}>
          <RefreshCw /> รีเฟรช
        </button>
      </header>
      <Stepper run={run} heading={false} />
      <section className="action-strip run-status">
        <div className="action-icon">{failing ? <CircleAlert /> : <ClipboardCheck />}</div>
        <div>
          <h2>
            {run.status === "WAITING_GENERATION" && draft
              ? "ร่างบทความบันทึกแล้ว · รอประมวลผลต่อ"
              : progress.title}
          </h2>
          <p>
            {run.status === "WAITING_GENERATION" && draft
              ? "เปิดอ่านร่างที่บันทึกไว้ได้จากแท็บบทความ"
              : progress.detail}
          </p>
          {(run.failure?.code || run.rejectReason) && (
            <p className="failure-code">
              {run.failure?.code ?? run.rejectReason}
              {run.failure?.providerStatus ? ` · HTTP ${run.failure.providerStatus}` : ""}
            </p>
          )}
        </div>
        <button
          className="button secondary compact"
          type="button"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(id);
              setCopied(true);
            } catch {
              setFeedback({ text: `Run ID · ${id}` });
            }
          }}
        >
          <Copy /> {copied ? "คัดลอกแล้ว" : "Run ID"}
        </button>
      </section>
      {error && <Notice tone="error">{error.message}</Notice>}
      {feedback && <Notice tone={feedback.tone}>{feedback.text}</Notice>}
      {run.status === "WAITING_GENERATION" && run.currentStage === "tier" && (
        <button className="button primary" type="button" disabled={busy} onClick={startDraft}>
          <FileText /> เริ่มสร้างร่างบทความ
        </button>
      )}
      {(pending || failed) && (
        <div className="run-actions">
          {failed && (
            <button className="button primary" type="button" disabled={busy} onClick={restartRun}>
              <RotateCcw /> เริ่มรันใหม่
            </button>
          )}
          <button className="button secondary" type="button" disabled={busy} onClick={deleteRun}>
            <Trash2 /> ลบงานออกจากระบบ
          </button>
        </div>
      )}
      <div className="detail-grid">
        <section className="surface output-panel" aria-label="ผลของงาน">
          <nav className="output-tabs" aria-label="เลือกผลลัพธ์">
            {outputs.map(([value, label, Icon]) => (
              <button
                key={value}
                type="button"
                aria-pressed={value === tab}
                onClick={() => setTab(value)}
              >
                <Icon /> {label}
                {value === "article" && hasArticle && <span className="result-dot" />}
              </button>
            ))}
          </nav>
          <div className="output-body">
            {tab === "fields" && <CompetitionOutput run={run} context={context.data} />}
            {tab === "sources" && <SourceOutput run={run} ocr={ocr} />}
            {tab === "article" && (
              <>
                {canEditDraft && !editingDraft && (
                  <button
                    className="button secondary"
                    type="button"
                    disabled={busy}
                    onClick={() => setEditingDraft(true)}
                  >
                    <SquarePen /> แก้ Tier และบทความ
                  </button>
                )}
                {publicArticle.loading && <Notice>กำลังโหลดบทความที่เผยแพร่…</Notice>}
                {publicArticle.error && <Notice tone="error">{publicArticle.error.message}</Notice>}
                {canEditDraft && editingDraft ? (
                  <ReviewDraftEditor
                    review={context.data}
                    busy={busy}
                    onSave={saveDraft}
                    onCancel={() => setEditingDraft(false)}
                  />
                ) : published && publicArticle.data ? (
                  <ArticleReader article={publicArticle.data} />
                ) : !published && draft ? (
                  <ArticleReader
                    article={{
                      competition: run.competition,
                      tier: run.tier?.value,
                      insightText: draft.text,
                      citations: draft.citations,
                    }}
                    draft
                  />
                ) : !published && run.competition ? (
                  <ManualArticleDraft key={id} runId={id} competition={run.competition} />
                ) : (
                  !published && (
                    <>
                      <h2>บทความ</h2>
                      <Notice>
                        ยังไม่มีร่างบทความที่บันทึกไว้{pending ? " · ใช้แผงตรวจและส่งผลเพื่อส่งไปสร้างร่างได้" : ""}
                      </Notice>
                    </>
                  )
                )}
              </>
            )}
          </div>
        </section>
        <aside className="detail-aside">
          <ReviewPanel
            key={run.currentStage}
            run={run}
            context={context}
            busy={busy || editingDraft}
            onDecision={decide}
          />
          <ProcessPanel progress={progress} />
        </aside>
      </div>
    </main>
  );
}
