import {
  ArrowDownRight,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  ClipboardList,
  FileText,
  FolderOpen,
  Plus,
  RefreshCw,
  Search,
  UploadCloud,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { ArticleReader, Badge, Notice, PosterCover, Stepper } from "./components.jsx";
import { RunDetail } from "./run-detail.jsx";
import { api, displayDate, useResource, useRun, validId } from "./workspace.js";

const filters = [
  ["", "ทั้งหมด"],
  ["PENDING_HITL", "รอตรวจ"],
  ["PROCESSING", "กำลังประมวลผล"],
  ["WAITING_GENERATION", "รอสร้างบทความ"],
  ["PUBLISHED", "เผยแพร่แล้ว"],
  ["FAILED", "งานหยุด"],
];
const runHref = (id) => `#run/${id}`;

function getRoute() {
  const [page, id] = window.location.hash.slice(1).split("/");
  if (page === "new" || page === "articles") return { page };
  if (page === "run" && validId(id)) return { page, id };
  return { page: "home" };
}

function Header({ page }) {
  const health = useResource("/health");
  return (
    <header className="site-header">
      <div className="shell header-inner">
        <a href="#home" className="brand" aria-label="PorTCAS Studio หน้ารวมโปสเตอร์">
          Por<span>TCAS</span>
          <small>Studio</small>
        </a>
        <nav aria-label="หน้าหลัก">
          <a href="#home" aria-current={page !== "articles" ? "page" : undefined}>
            <FolderOpen /> งานโปสเตอร์
          </a>
          <a href="#articles" aria-current={page === "articles" ? "page" : undefined}>
            <FileText /> บทความที่เผยแพร่
          </a>
        </nav>
        <span className="connection" data-ready={Boolean(health.data)}>
          <i />
          {health.error ? "API ไม่พร้อม" : health.data ? "เชื่อมต่อแล้ว" : "กำลังเชื่อมต่อ"}
        </span>
      </div>
    </header>
  );
}

function PosterCard({ summary, detail }) {
  const run = detail ?? summary;
  const title = detail?.competition?.title || "โปสเตอร์การแข่งขัน";
  return (
    <a className="poster-card" href={runHref(run.runId)}>
      <PosterCover url={detail?.posterUrl} title={title} />
      <div className="poster-card-body">
        <div className="card-meta">
          <Badge status={run.status} />
          {detail?.tier?.value && <span className="tier">Tier {detail.tier.value}</span>}
        </div>
        <h3>{title}</h3>
        {detail?.competition?.organizer && (
          <p className="muted organizer">{detail.competition.organizer}</p>
        )}
        <p className="card-date">
          {displayDate(run.updatedAt)}
          <ArrowUpRight aria-hidden="true" />
        </p>
      </div>
    </a>
  );
}

function Home({ lastRun, onLookup }) {
  const [filter, setFilter] = useState("");
  const [entries, setEntries] = useState([]);
  const [cursor, setCursor] = useState(null);
  const [loading, setLoading] = useState(true);
  const [issue, setIssue] = useState(null);
  const [lookup, setLookup] = useState("");
  const [lookupError, setLookupError] = useState("");
  const [recentId, setRecentId] = useState(null);
  const pending = useRef(null);
  const { run: active } = useRun(lastRun ?? recentId);

  const load = useCallback(async (selected, after = null) => {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setLoading(true);
    setIssue(null);
    if (!after) {
      setEntries([]);
      setCursor(null);
    }
    const query = new URLSearchParams({ limit: "8" });
    const reviewQueue = selected === "PENDING_HITL";
    if (selected && !reviewQueue) query.set("status", selected);
    if (after) query.set("cursor", after);
    try {
      const endpoint = reviewQueue ? "/hitl/pending" : "/workflow-runs";
      const { data, meta } = await api(`${endpoint}?${query}`, { signal: controller.signal });
      if (!selected && !after && !controller.signal.aborted) setRecentId(data[0]?.runId ?? null);
      const cards = await Promise.all(
        data.map(async (summary) => {
          try {
            const { data: detail } = await api(`/workflow-runs/${summary.runId}`, {
              signal: controller.signal,
            });
            return { summary, detail };
          } catch {
            return { summary, detail: null };
          }
        }),
      );
      if (controller.signal.aborted) return;
      setEntries((previous) => (after ? [...previous, ...cards] : cards));
      setCursor(meta?.nextCursor ?? null);
    } catch (error) {
      if (!controller.signal.aborted) setIssue(error.message);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(filter);
    return () => pending.current?.abort();
  }, [filter, load]);

  return (
    <main className="shell page home">
      <header className="page-heading">
        <div>
          <h1>งานโปสเตอร์</h1>
          <p>สร้างบทความจากโปสเตอร์การแข่งขัน และติดตามงานจนถึงขั้นเผยแพร่</p>
        </div>
        <a className="button primary" href="#new">
          <Plus /> สร้างบทความใหม่
        </a>
      </header>
      <Stepper run={active} />
      <section className="action-strip">
        <div className="action-icon">
          <ClipboardList />
        </div>
        <div>
          <h2>
            {active?.competition?.title ?? (active ? "โปสเตอร์ที่เปิดล่าสุด" : "เริ่มจากโปสเตอร์การแข่งขัน")}
          </h2>
          <p>
            {active
              ? `อัปเดต ${displayDate(active.updatedAt)}`
              : "ส่งภาพเพื่ออ่านข้อมูลการแข่งขันและจัดทำร่างบทความ"}
          </p>
        </div>
        <a className="button secondary" href={active ? runHref(active.runId) : "#new"}>
          {active ? "เปิดงานล่าสุด" : "ส่งโปสเตอร์"}
          <ArrowRight />
        </a>
      </section>
      <section className="library" aria-labelledby="library-title">
        <div className="section-heading">
          <div>
            <h2 id="library-title">โปสเตอร์ที่เคยทำ</h2>
            <p>เลือกการ์ดเพื่อดูผลที่บันทึกไว้ หรือเข้าไปตรวจงาน</p>
          </div>
          <button
            className="button secondary compact"
            type="button"
            onClick={() => load(filter)}
            disabled={loading}
          >
            <RefreshCw /> รีเฟรช
          </button>
        </div>
        <fieldset className="filters" aria-label="ตัวกรองสถานะ">
          {filters.map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={filter === value}
              onClick={() => setFilter(value)}
            >
              {label}
            </button>
          ))}
        </fieldset>
        {loading && entries.length === 0 && <Notice>กำลังโหลดโปสเตอร์…</Notice>}
        {issue && <Notice tone="error">{issue}</Notice>}
        {!loading && !issue && entries.length === 0 && <Notice>ไม่มีโปสเตอร์ในสถานะนี้</Notice>}
        <div className="poster-grid">
          {entries.map(({ summary, detail }) => (
            <PosterCard key={summary.runId} summary={summary} detail={detail} />
          ))}
        </div>
        {cursor && (
          <button
            type="button"
            className="button secondary more"
            disabled={loading}
            onClick={() => load(filter, cursor)}
          >
            {loading ? "กำลังโหลด…" : "โหลดโปสเตอร์เพิ่ม"}
            <ArrowDownRight />
          </button>
        )}
        <details className="lookup">
          <summary>เปิดงานจาก Run ID</summary>
          <form
            className="inline-form"
            onSubmit={(event) => {
              event.preventDefault();
              const id = lookup.trim();
              if (validId(id)) onLookup(id);
              else setLookupError("กรุณากรอก Run ID ที่ถูกต้อง");
            }}
          >
            <label className="sr-only" htmlFor="run-lookup">
              Run ID
            </label>
            <input
              id="run-lookup"
              value={lookup}
              onChange={(event) => setLookup(event.target.value)}
              placeholder="วาง Run ID"
              required
            />
            <button className="button secondary" type="submit">
              เปิดงาน
            </button>
          </form>
          {lookupError && <Notice tone="error">{lookupError}</Notice>}
        </details>
      </section>
    </main>
  );
}

function NewPoster({ onCreated }) {
  const config = useResource("/config");
  const [file, setFile] = useState(null);
  const [preview, setPreview] = useState(null);
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState("");
  const retryKey = useRef(null);
  const allowLinks =
    config.data && (config.data.urlPolicy === "public" || config.data.allowedHosts.length > 0);

  useEffect(() => {
    if (!file) {
      setPreview(null);
      return;
    }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  async function submit(event) {
    event.preventDefault();
    if (!file || !config.data || busy) return;
    const inputs = new FormData(event.currentTarget);
    const text = String(inputs.get("text") ?? "").trim();
    const links = String(inputs.get("links") ?? "")
      .split(/\r?\n/)
      .map((value) => value.trim())
      .filter(Boolean);
    if (file.size > config.data.posterMaxBytes) {
      setIssue("ไฟล์โปสเตอร์เกินขนาดที่กำหนด");
      return;
    }
    if (links.length > config.data.linkMaxCount) {
      setIssue(`แนบได้ไม่เกิน ${config.data.linkMaxCount} ลิงก์`);
      return;
    }
    if (links.some((link) => link.length > config.data.urlMaxCharacters)) {
      setIssue("มีลิงก์ยาวเกินขนาดที่กำหนด");
      return;
    }
    setBusy(true);
    setIssue("");
    retryKey.current ??= crypto.randomUUID();
    const body = new FormData();
    body.append("poster", file);
    if (text) body.append("supplementaryText", text);
    for (const link of links) body.append("detailsLinks", link);
    try {
      const { data } = await api("/posters", {
        method: "POST",
        headers: { "Idempotency-Key": retryKey.current },
        body,
      });
      onCreated(data.runId);
    } catch (error) {
      if (validId(error.runId)) onCreated(error.runId);
      else setIssue(error.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="shell page">
      <a className="back" href="#home">
        <ArrowLeft /> งานโปสเตอร์
      </a>
      <header className="page-heading">
        <div>
          <h1>สร้างบทความจากโปสเตอร์</h1>
          <p>แนบภาพต้นฉบับ พร้อมข้อมูลเพิ่มเติมที่ใช้ตรวจสอบได้</p>
        </div>
      </header>
      <Stepper />
      <form
        className="new-form surface"
        onSubmit={submit}
        onChange={() => {
          retryKey.current = null;
        }}
      >
        <fieldset disabled={busy}>
          <div className="new-layout">
            <div>
              <label className="upload-zone" htmlFor="poster-file">
                <UploadCloud aria-hidden="true" />
                <strong>{file ? "เปลี่ยนไฟล์โปสเตอร์" : "เลือกไฟล์โปสเตอร์"}</strong>
                <span>
                  PNG หรือ JPG
                  {config.data ? ` · ไม่เกิน ${config.data.posterMaxBytes / 1_048_576} MB` : ""}
                </span>
                <input
                  id="poster-file"
                  type="file"
                  accept="image/png,image/jpeg,.png,.jpg,.jpeg"
                  onChange={(event) => setFile(event.target.files[0] ?? null)}
                  required
                />
              </label>
              {file && <p className="file-name">{file.name}</p>}
              {preview && <img className="upload-preview" src={preview} alt="ตัวอย่างโปสเตอร์ที่เลือก" />}
            </div>
            <div className="form-stack">
              <label htmlFor="poster-text">
                ข้อมูลเพิ่มเติม <small>ไม่บังคับ</small>
              </label>
              <textarea
                id="poster-text"
                name="text"
                rows="4"
                maxLength={config.data?.textMaxCharacters}
                placeholder="เช่น คุณสมบัติผู้สมัคร หรือวันสำคัญที่ไม่อยู่ในภาพ"
              />
              {allowLinks && (
                <>
                  <label htmlFor="poster-links">
                    ลิงก์อ้างอิง <small>ไม่บังคับ</small>
                  </label>
                  <textarea
                    id="poster-links"
                    name="links"
                    rows="3"
                    placeholder="ใส่ลิงก์ HTTPS หนึ่งรายการต่อบรรทัด"
                  />
                  <p className="muted">
                    ไม่เกิน {config.data.linkMaxCount} ลิงก์
                    {config.data.urlPolicy === "allowlist"
                      ? ` · ${config.data.allowedHosts.join(", ")}`
                      : ""}
                  </p>
                </>
              )}
            </div>
          </div>
        </fieldset>
        {(issue || config.error) && <Notice tone="error">{issue || config.error.message}</Notice>}
        {config.data?.workerEnabled === false && (
          <Notice>Worker ยังปิดอยู่ ระบบจะบันทึกโปสเตอร์ไว้ในคิว</Notice>
        )}
        <div className="form-footer">
          <a className="button secondary" href="#home">
            ยกเลิก
          </a>
          <button className="button primary" type="submit" disabled={busy || !file || !config.data}>
            {busy ? "กำลังส่งโปสเตอร์…" : "ส่งโปสเตอร์เข้าประมวลผล"}
            <ArrowRight />
          </button>
        </div>
      </form>
    </main>
  );
}

function Articles() {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [articleId, setArticleId] = useState(null);
  const results = useResource(
    search ? `/insights/search?${new URLSearchParams({ q: search })}` : null,
  );
  const article = useResource(articleId ? `/insights/${articleId}` : null);
  return (
    <main className="shell page">
      <header className="page-heading">
        <div>
          <h1>บทความที่เผยแพร่</h1>
          <p>ค้นบทความการแข่งขันที่เผยแพร่แล้วและอ่านแหล่งอ้างอิง</p>
        </div>
      </header>
      <div className="article-search-grid">
        <section className="surface">
          <form
            className="inline-form"
            onSubmit={(event) => {
              event.preventDefault();
              const value = query.trim();
              setArticleId(null);
              if (search === value) results.reload();
              else setSearch(value);
            }}
          >
            <label className="sr-only" htmlFor="article-query">
              คำค้นบทความ
            </label>
            <input
              id="article-query"
              type="search"
              maxLength="200"
              required
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="ชื่อการแข่งขันหรือผู้จัด"
            />
            <button className="button primary" type="submit">
              <Search /> ค้นหา
            </button>
          </form>
          {results.loading && <Notice>กำลังค้นหา…</Notice>}
          {results.error && <Notice tone="error">{results.error.message}</Notice>}
          {search && results.data?.length === 0 && <Notice>ไม่พบบทความสำหรับคำค้นนี้</Notice>}
          <ul className="search-results">
            {results.data?.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  aria-pressed={articleId === item.id}
                  onClick={() => setArticleId(item.id)}
                >
                  <strong>{item.title}</strong>
                  <span>{item.organizer}</span>
                  <ArrowRight />
                </button>
              </li>
            ))}
          </ul>
        </section>
        <section className="surface">
          {article.loading && <Notice>กำลังโหลดบทความ…</Notice>}
          {article.error && <Notice tone="error">{article.error.message}</Notice>}
          {article.data ? (
            <ArticleReader article={article.data} />
          ) : (
            !article.loading && !article.error && <Notice>เลือกบทความจากผลการค้นหา</Notice>
          )}
        </section>
      </div>
    </main>
  );
}

function App() {
  const [route, setRoute] = useState(getRoute);
  const [lastRun, setLastRun] = useState(() => {
    const stored = sessionStorage.getItem("portcas:last-run");
    return validId(stored) ? stored : null;
  });
  useEffect(() => {
    const onRoute = () => {
      setRoute(getRoute());
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", onRoute);
    return () => window.removeEventListener("hashchange", onRoute);
  }, []);
  useEffect(() => {
    if (route.id) {
      sessionStorage.setItem("portcas:last-run", route.id);
      setLastRun(route.id);
    }
  }, [route.id]);
  const openRun = (id) => {
    window.location.hash = runHref(id);
  };
  const returnAfterDeletion = (id) => {
    if (sessionStorage.getItem("portcas:last-run") === id) {
      sessionStorage.removeItem("portcas:last-run");
      setLastRun(null);
    }
    window.location.hash = "#home";
  };
  return (
    <>
      <Header page={route.page} />
      {route.page === "new" ? (
        <NewPoster onCreated={openRun} />
      ) : route.page === "run" ? (
        <RunDetail key={route.id} id={route.id} onDeleted={returnAfterDeletion} />
      ) : route.page === "articles" ? (
        <Articles />
      ) : (
        <Home lastRun={lastRun} onLookup={openRun} />
      )}
    </>
  );
}

createRoot(document.getElementById("root")).render(<App />);
