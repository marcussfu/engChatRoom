import { useEffect, useState } from "react";
import type { Game } from "../engine/Game";

/** Mic/camera device pickers, shown in the bottom bar's "more" menu once
 * LiveKit is connected. Device labels are blank until permission has been
 * granted once (browser privacy rule) — by then mic/camera have usually been
 * used at least once. The lists load each time the menu opens (it mounts
 * this fresh), so a newly plugged-in device shows up. */
export function DevicePicker({ game }: { game: Game | null }) {
  const [audioInputs, setAudioInputs] = useState<MediaDeviceInfo[]>([]);
  const [videoInputs, setVideoInputs] = useState<MediaDeviceInfo[]>([]);

  useEffect(() => {
    if (!game) return;
    game.listAudioInputs().then(setAudioInputs);
    game.listVideoInputs().then(setVideoInputs);
  }, [game]);

  return (
    <>
      <label className="bar__field">
        <span>麥克風</span>
        <select defaultValue="" onChange={(e) => e.target.value && game?.setAudioInputDevice(e.target.value)}>
          <option value="" disabled>
            選擇裝置…
          </option>
          {audioInputs.map((d) => (
            <option key={d.deviceId} value={d.deviceId}>
              {d.label || "麥克風"}
            </option>
          ))}
        </select>
      </label>
      <label className="bar__field">
        <span>鏡頭</span>
        <select defaultValue="" onChange={(e) => e.target.value && game?.setVideoInputDevice(e.target.value)}>
          <option value="" disabled>
            選擇裝置…
          </option>
          {videoInputs.map((d) => (
            <option key={d.deviceId} value={d.deviceId}>
              {d.label || "鏡頭"}
            </option>
          ))}
        </select>
      </label>
    </>
  );
}
