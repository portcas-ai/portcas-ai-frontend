import {
  ArrowUpRight,
  Check,
  ClipboardCheck,
  FileText,
  Image,
  ScanText,
  Sparkles,
  UploadCloud,
} from "lucide-react";
import { useState } from "react";
import { describeInsight, safeHref } from "./insight.js";
import { activePhase, phases, statuses } from "./workspace.js";

export function Badge({ status }) {
  return (
    <span className="badge" data-status={status}>
      {statuses[status] ?? status}
    </span>
  );
}

export function Stepper({ run, heading = true }) {
  const current = activePhase(run);
  const icons = [UploadCloud, ScanText, Sparkles, ClipboardCheck];
  return (
    <section className="stepper" aria-label="ความคืบหน้าการทำบทความ">
      {heading && (
        <div className="stepper-heading">
          <strong>เส้นทางการทำบทความ</strong>
          {run && <Badge status={run.status} />}
        </div>
      )}
      <ol>
        {phases.map((label, index) => {
          const Icon = icons[index];
          const finished = index < current || run?.status === "PUBLISHED";
          const state = finished ? "done" : index === current ? "current" : "future";
          return (
            <li
              key={label}
              data-state={state}
              aria-current={state === "current" ? "step" : undefined}
            >
              <span className="step-icon">{finished ? <Check /> : <Icon />}</span>
              <span>{label}</span>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function PosterCover({ url, title, contain = false }) {
  const href = safeHref(url);
  const [failedUrl, setFailedUrl] = useState(null);
  return (
    <div className={contain ? "poster-cover poster-cover--contain" : "poster-cover"}>
      {href && href !== failedUrl ? (
        <img
          src={href}
          alt={`โปสเตอร์ ${title}`}
          decoding="async"
          onError={() => setFailedUrl(href)}
        />
      ) : (
        <div className="poster-placeholder">
          <Image aria-hidden="true" />
          <span>ไม่มีภาพโปสเตอร์</span>
        </div>
      )}
    </div>
  );
}

export function Notice({ children, tone = "neutral" }) {
  return (
    <p className="notice" data-tone={tone} role={tone === "error" ? "alert" : "status"}>
      {children}
    </p>
  );
}

export function ArticleReader({ article, draft = false }) {
  const view = describeInsight(article);
  const occurrences = new Map();
  const blocks = view.blocks.map(({ type, text }) => {
    const content = `${type}:${text}`;
    const count = (occurrences.get(content) ?? 0) + 1;
    occurrences.set(content, count);
    return { type, text, key: `${content}:${count}` };
  });
  return (
    <article className="article-reader" aria-label={draft ? "ร่างบทความ" : "บทความที่เผยแพร่"}>
      <header className="article-header">
        <span className="article-tag">
          <FileText />
          {draft ? "ร่างบทความ" : "บทความที่เผยแพร่"}
        </span>
        <h2>{view.title === "บทความที่เผยแพร่" && draft ? "ร่างบทความการแข่งขัน" : view.title}</h2>
        {view.tier && <p className="muted">{view.tier.label}</p>}
      </header>
      {view.facts.length > 0 && !draft && (
        <dl className="article-facts">
          {view.facts.map(({ label, value, href }) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>
                {href ? (
                  <a href={href} target="_blank" rel="noreferrer">
                    {value}
                  </a>
                ) : (
                  value
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}
      <div className="prose">
        {blocks.length ? (
          blocks.map(({ type, text, key }) =>
            type === "heading" ? <h3 key={key}>{text}</h3> : <p key={key}>{text}</p>,
          )
        ) : (
          <p className="muted">ยังไม่มีเนื้อหาบทความที่บันทึกไว้</p>
        )}
      </div>
      {view.citations.length > 0 && (
        <section className="article-citations">
          <h3>แหล่งอ้างอิง</h3>
          <ol>
            {view.citations.map(({ id, href, label }) => (
              <li key={id}>
                <span className="citation-id">{id}</span>
                {href ? (
                  <a href={href} target="_blank" rel="noreferrer">
                    {label} <ArrowUpRight aria-hidden="true" />
                  </a>
                ) : (
                  label
                )}
              </li>
            ))}
          </ol>
        </section>
      )}
    </article>
  );
}
