import { useEffect } from "react";
import type { Feedback } from "../net/types";

/** The after-chat feedback report (docs/PLAN.md §8.4), in a lightbox. */
export function FeedbackCard({ feedback, onClose }: { feedback: Feedback | null; onClose: () => void }) {
  useEffect(() => {
    if (!feedback) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [feedback, onClose]);

  if (!feedback) return null;
  const corrections = feedback.corrections ?? [];
  const phrases = feedback.phrases ?? [];
  const vocabulary = feedback.vocabulary ?? [];

  return (
    <div className="lightbox" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="lightbox__card fb__card" onClick={(e) => e.stopPropagation()}>
        <button className="lightbox__close" onClick={onClose} aria-label="關閉">
          ✕
        </button>
        <h2 className="lightbox__title">📝 對話回饋報告</h2>
        {feedback.summary && <p className="fb__summary">{feedback.summary}</p>}

        <h3 className="fb__h">✏️ 可以說得更好的句子</h3>
        {corrections.length === 0 ? (
          <p className="fb__none">沒有找到需要修改的句子，很棒！🎉</p>
        ) : (
          <ul className="fb__list">
            {corrections.map((c, i) => (
              <li key={i} className="fb__fix">
                <div className="fb__said">{c.said}</div>
                <div className="fb__better">→ {c.better}</div>
                {c.why && <div className="fb__why">{c.why}</div>}
              </li>
            ))}
          </ul>
        )}

        {phrases.length > 0 && (
          <>
            <h3 className="fb__h">💬 好用的說法</h3>
            <ul className="fb__list">
              {phrases.map((g) => (
                <li key={g.text} className="fb__gloss">
                  <span className="fb__en">{g.text}</span>
                  <span className="fb__zh">{g.meaning}</span>
                </li>
              ))}
            </ul>
          </>
        )}

        {vocabulary.length > 0 && (
          <>
            <h3 className="fb__h">📚 單字</h3>
            <ul className="fb__words">
              {vocabulary.map((g) => (
                <li key={g.text}>
                  <span className="fb__en">{g.text}</span> <span className="fb__zh">{g.meaning}</span>
                </li>
              ))}
            </ul>
          </>
        )}

        {feedback.tip && <p className="fb__tip">💡 {feedback.tip}</p>}
      </div>
    </div>
  );
}
