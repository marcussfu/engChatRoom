import { useState } from "react";
import {
  Bot,
  EllipsisVertical,
  GraduationCap,
  Hand,
  MessageSquare,
  Mic,
  MicOff,
  Monitor,
  MonitorOff,
  Smile,
  Users,
  Video,
  VideoOff,
} from "lucide-react";
import type { Game } from "../engine/Game";
import type { MediaStatus } from "../media/livekit";
import type { ConnStatus } from "../net/socket";
import type { EmoteKind, PlayerStatus, SessionState } from "../net/types";
import { BarButton, BarMenu } from "./BarMenu";
import { DevicePicker } from "./DeviceMenu";
import { HostConsole } from "./HostConsole";

const CONN_LABEL: Record<ConnStatus, string> = {
  connecting: "連線中…",
  open: "已連線",
  closed: "已斷線，重連中…",
};

const MEDIA_LABEL: Record<MediaStatus, string> = {
  idle: "語音未啟動",
  connecting: "語音連線中…",
  connected: "語音已連線",
  disconnected: "語音已斷線",
  unavailable: "語音未設定",
  error: "語音連線失敗",
};

const STATUS_LABEL: Record<PlayerStatus, string> = {
  present: "🟢 有空聊天",
  meeting: "📅 開會中",
  lunch: "🍔 用餐中",
  focus: "🎯 專注中",
};

const EMOTES: { kind: EmoteKind; icon: string; label: string }[] = [
  { kind: "wave", icon: "👋", label: "揮手" },
  { kind: "clap", icon: "👏", label: "拍手" },
  { kind: "heart", icon: "❤️", label: "愛心" },
  { kind: "laugh", icon: "😂", label: "大笑" },
];

interface BottomBarProps {
  game: Game | null;
  name: string;
  myStatus: PlayerStatus;
  onStatus: (s: PlayerStatus) => void;
  status: ConnStatus;
  online: number;
  mediaStatus: MediaStatus;
  micEnabled: boolean;
  cameraEnabled: boolean;
  screenShareEnabled: boolean;
  headphonesMode: boolean;
  firstPerson: boolean;
  onToggleMic: () => void;
  onToggleCamera: () => void;
  onToggleScreenShare: () => void;
  onToggleHeadphones: () => void;
  onToggleView: () => void;
  /** Whether we have an AI partner — the button then toggles its panel. */
  aiActive: boolean;
  /** Summoning needs a seat, so the button waits for one. */
  seated: boolean;
  onAiClick: () => void;
  membersOpen: boolean;
  onMembersClick: () => void;
  /** Whether the conversation sidebar is open; its badge counts every unread
   * message — room, private and AI partner. */
  chatOpen: boolean;
  chatUnread: number;
  onChatClick: () => void;
  session: SessionState | null;
  hostResult: { ok: boolean; error?: string } | null;
}

/** The full-width toolbar along the bottom: who/where you are on the left,
 * media toggles, then reactions and tools that open small menus upward, and
 * the sidebars (member list, conversation) plus your own menu on the right. Every
 * button is an icon with a tooltip, so the bar stays one line. */
export function BottomBar(props: BottomBarProps) {
  const { game, mediaStatus, myStatus: status } = props;
  const [raised, setRaised] = useState(false);
  const media = mediaStatus === "connected";
  const mediaTip = (on: string, off: string, enabled: boolean) =>
    media ? (enabled ? on : off) : `${off}（${MEDIA_LABEL[mediaStatus]}）`;


  return (
    <div className="bar" role="toolbar" aria-label="工具列">
      <div className="bar__room">
        <div className="bar__logo">英</div>
        <div className="bar__roomText">
          <div className="bar__roomName">英語咖啡廳</div>
          <div className="bar__roomMeta">
            <span className={`bar__dot bar__dot--${props.status}`} />
            {CONN_LABEL[props.status]} · 線上 {props.online}
            <span className={`bar__dot bar__dot--media-${mediaStatus}`} title={MEDIA_LABEL[mediaStatus]} />
          </div>
        </div>
      </div>

      <div className="bar__group">
        <BarButton
          tip={mediaTip("關閉麥克風", "打開麥克風", props.micEnabled)}
          icon={props.micEnabled ? <Mic size={20} /> : <MicOff size={20} />}
          off={!props.micEnabled}
          disabled={!media}
          onClick={props.onToggleMic}
        />
        <BarButton
          tip={mediaTip("關閉鏡頭", "打開鏡頭", props.cameraEnabled)}
          icon={props.cameraEnabled ? <Video size={20} /> : <VideoOff size={20} />}
          off={!props.cameraEnabled}
          disabled={!media}
          onClick={props.onToggleCamera}
        />
        <BarButton
          tip={mediaTip("停止分享螢幕", "分享螢幕", props.screenShareEnabled)}
          icon={props.screenShareEnabled ? <Monitor size={20} /> : <MonitorOff size={20} />}
          off={!props.screenShareEnabled}
          active={props.screenShareEnabled}
          disabled={!media}
          onClick={props.onToggleScreenShare}
        />
      </div>

      <div className="bar__group">
        <BarMenu tip="表情" icon={<Smile size={20} />}>
          {(close) => (
            <div className="bar__emotes">
              {EMOTES.map((e) => (
                <button
                  key={e.kind}
                  className="bar__emote"
                  title={e.label}
                  onClick={() => {
                    game?.sendEmote(e.kind);
                    close();
                  }}
                >
                  {e.icon}
                </button>
              ))}
            </div>
          )}
        </BarMenu>

        <BarMenu
          tip={raised ? "已舉手（點開可以放下）" : "打招呼／舉手"}
          icon={<Hand size={20} color={raised ? "#f5a623" : "currentColor"} />}
        >
          {(close) => (
            <div className="bar__popCol">
              <div className="bar__popTitle">打招呼</div>
              <button
                className="bar__emote"
                title="揮手"
                onClick={() => {
                  game?.sendEmote("wave");
                  close();
                }}
              >
                👋
              </button>
              <button
                className={`bar__primary${raised ? " bar__primary--on" : ""}`}
                onClick={() => {
                  setRaised(game?.toggleRaisedHand() ?? false);
                  close();
                }}
              >
                ✋ {raised ? "放下手" : "舉手"}
              </button>
            </div>
          )}
        </BarMenu>

        <BarButton
          tip={
            props.aiActive
              ? "打開／收起 AI 夥伴對話"
              : props.seated
                ? "呼叫一位 AI 夥伴坐到你對面"
                : "先坐到座位上，才能呼叫 AI 夥伴"
          }
          icon={<Bot size={20} />}
          label={props.aiActive ? "AI 夥伴" : "呼叫 AI"}
          active={props.aiActive}
          disabled={!props.aiActive && !props.seated}
          onClick={props.onAiClick}
        />

        <BarMenu tip="主持活動" icon={<GraduationCap size={20} />} keepMounted panelClassName="bar__pop--host">
          {() => <HostConsole game={game} session={props.session} result={props.hostResult} />}
        </BarMenu>

        <BarMenu tip="更多" icon={<EllipsisVertical size={20} />}>
          {(close) => (
            <div className="bar__popCol bar__popCol--wide">
              <button
                className="bar__item"
                onClick={() => {
                  props.onToggleView();
                  close();
                }}
              >
                👁️ 切換成{props.firstPerson ? "第三人稱" : "第一人稱"}視角
                <kbd>V</kbd>
              </button>
              <div className="bar__popTitle">裝置</div>
              {media ? <DevicePicker game={game} /> : <div className="bar__muted">{MEDIA_LABEL[mediaStatus]}，連上語音後才能選裝置</div>}
              <div className="bar__popTitle">操作說明</div>
              <ul className="bar__help">
                <li>WASD／方向鍵移動，或點地板走過去</li>
                <li>點椅子坐下，再點一次站起來</li>
                <li>拖曳旋轉視角，滾輪縮放</li>
                <li>點別人的 avatar 看資料、傳私訊</li>
              </ul>
            </div>
          )}
        </BarMenu>
      </div>

      <div className="bar__spacer" />

      <div className="bar__group">
        <BarButton
          tip={props.membersOpen ? "收起成員名單" : "打開成員名單（點人可以私訊）"}
          icon={<Users size={18} />}
          label="成員"
          active={props.membersOpen}
          onClick={props.onMembersClick}
        />
        <BarButton
          tip={props.chatOpen ? "收起對話欄" : "打開對話欄（房間聊天、私訊、AI 夥伴）"}
          icon={<MessageSquare size={18} />}
          label="聊天"
          active={props.chatOpen}
          badge={props.chatUnread}
          onClick={props.onChatClick}
        />
        <BarMenu
          tip={props.name}
          icon={<span className={`bar__avatar bar__avatar--${status}`}>{props.name.slice(0, 1).toUpperCase()}</span>}
          align="right"
        >
          {() => (
            <div className="bar__popCol bar__popCol--wide">
              <div className="bar__me">
                <span className={`bar__avatar bar__avatar--${status}`}>{props.name.slice(0, 1).toUpperCase()}</span>
                <div>
                  <div className="bar__meName">{props.name}</div>
                  <div className="bar__muted">{STATUS_LABEL[status]}</div>
                </div>
              </div>
              <div className="bar__popTitle">狀態</div>
              {(Object.keys(STATUS_LABEL) as PlayerStatus[]).map((s) => (
                <button
                  key={s}
                  className={`bar__item${s === status ? " bar__item--on" : ""}`}
                  onClick={() => props.onStatus(s)}
                >
                  {STATUS_LABEL[s]}
                </button>
              ))}
              <div className="bar__sep" />
              <label className="bar__switch">
                <span>
                  🎧 耳機模式
                  <span className="bar__muted bar__block">把所有人靜音，只聽得到廣播區的公告</span>
                </span>
                <input type="checkbox" checked={props.headphonesMode} onChange={props.onToggleHeadphones} />
              </label>
            </div>
          )}
        </BarMenu>
      </div>
    </div>
  );
}
