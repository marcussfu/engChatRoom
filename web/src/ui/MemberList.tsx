import { Bot, MessageSquare, X } from "lucide-react";
import type { PlayerProfile } from "../engine/profile";
import type { PlayerStatus } from "../net/types";
import type { ConvView } from "./convView";

interface MemberListProps {
  open: boolean;
  myName: string;
  myStatus: PlayerStatus;
  /** Everyone else here (Game's onRoster). */
  others: PlayerProfile[];
  /** People who left but whose private chat we still have. */
  gone: { id: string; name: string }[];
  /** What the conversation sidebar shows, to highlight that row. */
  view: ConvView | null;
  roomUnread: number;
  aiUnread: number;
  unreadOf: (id: string) => number;
  onOpen: (view: ConvView) => void;
  onClose: () => void;
}

/** The left sidebar: the room's chat, then everyone here — people first, then
 * AI partners. Clicking a row opens that conversation in the right sidebar. */
export function MemberList(props: MemberListProps) {
  if (!props.open) return null;
  const people = props.others.filter((p) => !p.ai);
  const ais = props.others.filter((p) => p.ai);
  const isView = (v: ConvView) =>
    props.view !== null &&
    props.view.kind === v.kind &&
    (v.kind !== "person" || (props.view.kind === "person" && props.view.id === v.id));

  return (
    <nav className="members" aria-label="成員">
      <div className="members__head">
        <span className="members__title">英語咖啡廳</span>
        <button className="members__close" onClick={props.onClose} aria-label="收起成員名單">
          <X size={16} />
        </button>
      </div>

      <div className="members__scroll">
        <Row
          icon={<MessageSquare size={15} />}
          name="房間聊天"
          active={isView({ kind: "room" })}
          unread={props.roomUnread}
          onClick={() => props.onOpen({ kind: "room" })}
        />

        <div className="members__section">真人 · {people.length + 1}</div>
        <div className="members__row members__row--me">
          <Avatar name={props.myName} color="#45464c" status={props.myStatus} />
          <span className="members__name">
            {props.myName} <span className="members__muted">（你）</span>
          </span>
        </div>
        {people.map((p) => (
          <Row
            key={p.id}
            icon={<Avatar name={p.name} color={p.color} status={p.status} />}
            name={p.name}
            note={p.raisedHand ? "✋" : undefined}
            active={isView({ kind: "person", id: p.id })}
            unread={props.unreadOf(p.id)}
            onClick={() => props.onOpen({ kind: "person", id: p.id })}
          />
        ))}

        {ais.length > 0 && <div className="members__section">AI 夥伴 · {ais.length}</div>}
        {ais.map((p) =>
          p.ownedByMe ? (
            <Row
              key={p.id}
              icon={<Avatar name={p.name} color={p.color} ai />}
              name={p.name}
              note="你的"
              active={isView({ kind: "ai" })}
              unread={props.aiUnread}
              onClick={() => props.onOpen({ kind: "ai" })}
            />
          ) : (
            <Row
              key={p.id}
              icon={<Avatar name={p.name} color={p.color} ai />}
              name={p.name}
              note={p.ownerName ? `${p.ownerName} 的` : undefined}
              active={isView({ kind: "person", id: p.id })}
              unread={0}
              onClick={() => props.onOpen({ kind: "person", id: p.id })}
            />
          ),
        )}

        {props.gone.length > 0 && <div className="members__section">已離開</div>}
        {props.gone.map((g) => (
          <Row
            key={g.id}
            icon={<Avatar name={g.name} color="#5a5b60" />}
            name={g.name}
            dim
            active={isView({ kind: "person", id: g.id })}
            unread={props.unreadOf(g.id)}
            onClick={() => props.onOpen({ kind: "person", id: g.id })}
          />
        ))}
      </div>
    </nav>
  );
}

function Row(props: {
  icon: React.ReactNode;
  name: string;
  note?: string;
  active: boolean;
  unread: number;
  dim?: boolean;
  onClick: () => void;
}) {
  const cls = ["members__row", props.active ? "members__row--active" : "", props.dim ? "members__row--dim" : ""]
    .filter(Boolean)
    .join(" ");
  return (
    <button className={cls} onClick={props.onClick}>
      {props.icon}
      <span className="members__name">{props.name}</span>
      {props.note && <span className="members__muted">{props.note}</span>}
      {props.unread > 0 && <span className="members__badge">{props.unread}</span>}
    </button>
  );
}

/** A small round avatar: initial on their colour, with a status dot (people)
 * or a bot mark (AI partners). */
export function Avatar({ name, color, status, ai }: { name: string; color: string; status?: PlayerStatus; ai?: boolean }) {
  return (
    <span className="mAvatar" style={{ background: color }}>
      {name.slice(0, 1).toUpperCase()}
      {ai ? (
        <span className="mAvatar__bot">
          <Bot size={9} />
        </span>
      ) : (
        status && <span className={`mAvatar__dot mAvatar__dot--${status}`} />
      )}
    </span>
  );
}
