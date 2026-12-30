import { useState } from "react";
import { prefs } from "../../lib/prefs";
import { t } from "../../lib/i18n";

const CATEGORIES: { label: string; icon: string; emojis: string }[] = [
  { label: t("Smileys"), icon: "😀", emojis: "😀 😃 😄 😁 😆 😅 😂 🤣 😊 😇 🙂 🙃 😉 😌 😍 🥰 😘 😗 😙 😚 😋 😛 😝 😜 🤪 🤨 🧐 🤓 😎 🥸 🤩 🥳 😏 😒 😞 😔 😟 😕 🙁 😣 😖 😫 😩 🥺 😢 😭 😤 😠 😡 🤯 😳 🥵 🥶 😱 😨 😰 😥 😓 🤗 🤔 🫣 🤭 🤫 🤥 😶 😐 😑 😬 🙄 😯 😦 😧 😮 😲 🥱 😴 🤤 😪 😵 🤐 🥴 🤢 🤮 🤧 😷 🤒 🤕" },
  { label: t("Gesten"), icon: "👍", emojis: "👍 👎 👌 🤌 🤏 ✌️ 🤞 🫶 🤟 🤘 🤙 👈 👉 👆 👇 ☝️ 👋 🤚 🖐️ ✋ 🖖 👏 🙌 👐 🤲 🙏 ✍️ 💪 🧠 👀 👂 👃 👄 💋" },
  { label: t("Herzen"), icon: "❤️", emojis: "❤️ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 ❣️ 💕 💞 💓 💗 💖 💘 💝 💯 💢 💥 💫 💦 💨 🔥 ✨ ⭐ 🌟 🎉 🎊 🎈 🎁 🏆 🥇 🥈 🥉" },
  { label: t("Lernen"), icon: "📚", emojis: "📚 📖 📝 ✏️ 🖊️ 📌 📎 🔖 🗂️ 📅 ⏰ ⏳ 💡 🔍 🎯 ✅ ☑️ ❌ ❓ ❗ ⚠️ 🔤 🔠 🗣️ 💬 💭 🌍 🌎 🌏 🗺️ 🇩🇪 🇬🇧 🇺🇸 🇪🇸 🇮🇷 🇯🇵 🇦🇹 🇨🇭" },
  { label: t("Essen"), icon: "🍕", emojis: "🍎 🍐 🍊 🍋 🍌 🍉 🍇 🍓 🫐 🍒 🍑 🥭 🍍 🥥 🥝 🍅 🥑 🥦 🥕 🌽 🥔 🍞 🥐 🥨 🧀 🥚 🍳 🥞 🥓 🍗 🍔 🍟 🍕 🌭 🥪 🌮 🍜 🍣 🍱 🍰 🎂 🍫 🍩 🍪 ☕ 🍵 🧃 🍺 🍷" },
  { label: t("Natur"), icon: "🌸", emojis: "🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🐔 🐧 🐦 🦆 🦉 🐝 🦋 🐢 🐍 🐙 🐬 🐳 🌸 🌼 🌻 🌹 🌷 🌱 🌳 🍀 🍁 🌈 ☀️ 🌙 ⛅ 🌧️ ❄️ ⚡" },
  { label: t("Dinge"), icon: "⚽", emojis: "⚽ 🏀 🏈 ⚾ 🎾 🏐 🎮 🎲 🧩 🎨 🎬 🎤 🎧 🎵 🎶 🎸 🎹 📱 💻 ⌚ 📷 🎥 📺 📻 🚗 🚕 🚌 🚲 ✈️ 🚀 🏠 🏫 🏥 ⛺ 🏖️ 🗽 🗼 🕌" },
];
const RECENT_KEY = "vochat.emojiRecent";

export function recentEmojis(): string[] {
  try {
    return JSON.parse(prefs.get(RECENT_KEY) ?? "[]") as string[];
  } catch {
    return [];
  }
}

function remember(e: string) {
  prefs.set(RECENT_KEY, JSON.stringify([e, ...recentEmojis().filter((x) => x !== e)].slice(0, 24)));
}

/** Leichter Emoji-Auswähler ohne Fremdbibliothek: Kategorien, zuletzt benutzt, Escape schließt. */
export function EmojiPicker({ onPick, onClose }: { onPick: (emoji: string) => void; onClose: () => void }) {
  const recent = recentEmojis();
  const [tab, setTab] = useState(recent.length ? -1 : 0);
  const list = tab === -1 ? recent : CATEGORIES[tab].emojis.split(" ");
  return (
    <div className="emoji-picker" role="dialog" aria-label={t("Emoji auswählen")} onKeyDown={(e) => e.key === "Escape" && onClose()}>
      <div className="emoji-tabs" role="tablist">
        {recent.length > 0 && (
          <button type="button" role="tab" aria-selected={tab === -1} className={tab === -1 ? "on" : ""} onClick={() => setTab(-1)} title={t("Zuletzt")}>
            🕘
          </button>
        )}
        {CATEGORIES.map((c, i) => (
          <button key={c.label} type="button" role="tab" aria-selected={tab === i} className={tab === i ? "on" : ""} onClick={() => setTab(i)} title={c.label}>
            {c.icon}
          </button>
        ))}
      </div>
      <div className="emoji-grid">
        {list.map((e) => (
          <button
            key={e}
            type="button"
            onClick={() => {
              remember(e);
              onPick(e);
            }}
            aria-label={e}
          >
            {e}
          </button>
        ))}
      </div>
    </div>
  );
}

export const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];
