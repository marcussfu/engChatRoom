import { useEffect } from "react";

/** One rule: Chinese for a beginner who needs it, English alongside. */
interface Rule {
  icon: string;
  zh: string;
  en: string;
}

// What the guide at the entrance explains (docs/PLAN.md §8.3). Fixed text for
// now; letting the guide answer questions with the AI is the next step.
export const GUIDE_RULES: Rule[] = [
  { icon: "🚶", zh: "用 WASD／方向鍵走路，或點地板走過去；按 V 切換第一人稱。", en: "Walk with WASD / arrow keys, or click the floor. Press V for first person." },
  { icon: "🪑", zh: "進門後點一張椅子坐下。同一桌的人聲音最清楚，離越遠越小聲。", en: "Go inside and click a chair to sit. You hear your table best; farther away is quieter." },
  { icon: "🗣️", zh: "這裡只講英文。說錯沒關係、慢慢說，也幫別人一起練習。", en: "English only, please. Mistakes are fine — take your time and help others practice too." },
  { icon: "🎓", zh: "活動分好幾輪，每輪有一個話題（看西牆的黑板和上方的計時）。", en: "Events run in rounds; each round has a topic (see the boards on the west wall)." },
  { icon: "🔄", zh: "換輪時，坐黑椅的人可以移到下一桌認識新夥伴（自行決定）；白椅不用動。", en: "When a round changes, people in black chairs may move to the next table. White chairs stay." },
  { icon: "🤖", zh: "沒人可以聊？坐下後按工具列的 🤖 呼叫 AI 對話夥伴，可以選程度。", en: "No one to talk to? Sit down and press 🤖 to call an AI partner at your level." },
  { icon: "✋", zh: "想發言可以舉手；😊 送表情；💬 房間聊天和私訊在右側欄。", en: "Raise your hand to speak; 😊 for emotes; 💬 room chat and private messages on the right." },
  { icon: "📢", zh: "站進紫色的廣播區，全場都聽得到你（主持人宣布事情用）。", en: "Stand in the purple broadcast area and everyone hears you (for announcements)." },
];

/** The rules card the entrance guide shows when clicked. */
export function GuideCard({ open, onClose }: { open: boolean; onClose: () => void }) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="lightbox" role="dialog" aria-modal="true" onClick={onClose}>
      <div className="lightbox__card" onClick={(e) => e.stopPropagation()}>
        <button className="lightbox__close" onClick={onClose} aria-label="關閉">
          ✕
        </button>
        <h2 className="lightbox__title">ℹ️ 歡迎來到英語咖啡廳 · Welcome!</h2>
        <ul className="guide__rules">
          {GUIDE_RULES.map((r) => (
            <li key={r.icon}>
              <span className="guide__icon">{r.icon}</span>
              <span>
                <span className="guide__zh">{r.zh}</span>
                <span className="guide__en">{r.en}</span>
              </span>
            </li>
          ))}
        </ul>
        <button className="hud__btn guide__go" onClick={onClose}>
          知道了，進去找位子 →
        </button>
      </div>
    </div>
  );
}
