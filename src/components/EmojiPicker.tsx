// 이모티콘 고르기. 그림은 글꼴이 그린다(윈도우에서는 Segoe UI Emoji). 윈도우 10에도 있는 것만 넣었다.
import { useState } from "react";
import { inputCls } from "./fields";

const GROUPS: [string, string][] = [
  ["표시", "⭐ 🌟 ❗ ❓ ✅ ❌ ⚠️ 🚫 📌 📍 🔔 🔥 💯 🆕 🔴 🟠 🟡 🟢 🔵 🟣 ❤️ 💙 💚 💛"],
  ["업무", "📢 📞 📅 ⏰ ⏳ 💡 📝 📋 📁 📊 📈 📦 📧 🖨️ 💻 🔧 🔨 🛒 💰 💳 🔑 🔒 🧾 🏢"],
  ["병원", "🏥 🚑 💊 💉 🩺 🩹 🦽 🦼 🦴 🧠 👣 💪 🚶 🏃 🧘 🛏️ 😷 🌡️ 🧼 🧤"],
  ["사람", "👥 👤 👨‍⚕️ 👩‍⚕️ 👶 👴 👵 🤝 👍 👎 👏 🙏 🙌 👌 ✋ 👀 😊 😀 😂 😍 😢 😭 😡 😴"],
  ["행사", "🎉 🎂 🎁 🎓 🏆 🥇 💐 🌸 🕯️ 🎄 🎵 📷 🍽️ ☕ 🍺 🍕 🍰 ✈️ 🚗 🚌 🏖️ ⚽"],
  ["날씨·자연", "☀️ ⛅ ☔ ❄️ ⛄ 🌈 🌙 🌳 🍀 🌻 🍁 🐶 🐱 🐰"],
];

/** picked 는 지금 「새로 적기」에 놓인 이모티콘. 누르면 놓거나 뺀다. */
export default function EmojiPicker({ picked, onToggle, onClose }: { picked: string[]; onToggle: (emoji: string) => void; onClose: () => void }) {
  const [own, setOwn] = useState("");
  // 적은 글에서 첫 이모티콘 하나만 쓴다.
  const first = [...new Intl.Segmenter("ko", { granularity: "grapheme" }).segment(own.trim())].map(s => s.segment).find(s => /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u.test(s));
  return (
    <div role="group" aria-label="이모티콘 고르기" className="grid gap-1.5 rounded-md border border-[#0E6B78] bg-[#F7FBFC] p-2.5">
      <p className="text-[13px] text-[#4C6373]">누르면 위에 놓이고, 놓인 것을 다시 누르면 빠져요.</p>
      <div className="grid max-h-56 gap-1 overflow-y-auto">
        {GROUPS.map(([name, list]) => (
          <div key={name} className="flex gap-2">
            <span className="w-16 shrink-0 pt-1 text-[12px] text-[#5B7180]">{name}</span>
            <div className="flex flex-wrap gap-0.5">
              {list.split(" ").map(e => (
                <button key={e} type="button" aria-pressed={picked.includes(e)} aria-label={`이모티콘 ${e}`} onClick={() => onToggle(e)}
                  className={`emoji grid h-7 w-7 place-items-center rounded text-[17px] ${picked.includes(e) ? "bg-[#CFE7EA] outline-1 outline-[#0E6B78]" : "hover:bg-[#E3F0F2]"}`}>{e}</button>
              ))}
            </div>
          </div>
        ))}
      </div>
      <form onSubmit={e => { e.preventDefault(); if (first && !picked.includes(first)) onToggle(first); setOwn(""); }} className="flex flex-wrap items-center gap-1.5 text-[13px]">
        <input aria-label="다른 이모티콘" placeholder="윈도우 키 + . 으로 고르기" value={own} onChange={e => setOwn(e.target.value)} className={`${inputCls} w-52 py-1 text-[13px]`} />
        <button disabled={!first} className="rounded-md border border-[#C9D6DE] bg-white px-2.5 py-1 hover:border-[#0E6B78] disabled:opacity-50">더하기</button>
        <button type="button" onClick={onClose} className="ml-auto rounded-md bg-[#0E6B78] px-3 py-1 font-semibold text-white">다 골랐어요</button>
      </form>
    </div>
  );
}
