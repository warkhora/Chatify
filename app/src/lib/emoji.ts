export interface EmojiCategory {
  id: string;
  label: string;
  /** "emoji name keywords" entries, space separated after the emoji */
  items: string[];
}

const raw: Array<[string, string, string]> = [
  ["smileys", "Smileys", `😀 grinning happy|😃 smiley happy|😄 smile happy|😁 grin|😆 laughing|😅 sweat smile|🤣 rofl laugh|😂 joy tears laugh|🙂 slight smile|🙃 upside down|😉 wink|😊 blush|😇 innocent halo|🥰 love hearts|😍 heart eyes|🤩 star struck|😘 kiss|😋 yum|😛 tongue|😜 wink tongue|🤪 zany crazy|🤗 hug|🤭 oops|🤫 shush|🤔 thinking|🤐 zipper|🤨 raised eyebrow|😐 neutral|😑 expressionless|😶 no mouth|😏 smirk|😒 unamused|🙄 eye roll|😬 grimace|😌 relieved|😔 pensive|😪 sleepy|😴 sleeping|😷 mask|🤒 sick|🤯 mind blown|🥳 party|😎 cool sunglasses|🤓 nerd|🧐 monocle|😕 confused|😟 worried|😮 open mouth wow|😲 astonished|🥺 pleading|😢 cry sad|😭 sob|😱 scream|😤 triumph|😡 angry|🤬 cursing|💀 skull dead|🤡 clown|👻 ghost|👽 alien|🤖 robot`],
  ["gestures", "People", `👍 thumbs up yes|👎 thumbs down no|👌 ok|🤌 pinched|✌️ peace|🤞 fingers crossed|🤟 love you|🤘 rock|🤙 call me|👈 left|👉 right|👆 up|👇 down|☝️ point|👋 wave hi bye|🤚 raised back|✋ hand|🖖 vulcan|👏 clap|🙌 raised hands|👐 open hands|🤲 palms|🤝 handshake|🙏 pray thanks please|✍️ writing|💪 muscle strong|🧠 brain|👀 eyes look|👁️ eye|🫡 salute|🫶 heart hands|🤷 shrug|🤦 facepalm|🙋 raising hand|🙇 bow|💁 info|🧑‍💻 developer coder|🎅 santa`],
  ["hearts", "Hearts", `❤️ red heart love|🧡 orange heart|💛 yellow heart|💚 green heart|💙 blue heart|💜 purple heart|🖤 black heart|🤍 white heart|🤎 brown heart|💔 broken heart|❣️ heart exclamation|💕 two hearts|💞 revolving hearts|💓 beating heart|💗 growing heart|💖 sparkling heart|💘 cupid|💝 gift heart|💯 hundred|💢 anger|💥 boom|💫 dizzy|💦 sweat|💨 dash|🔥 fire lit|✨ sparkles|⭐ star|🌟 glowing star|⚡ zap lightning|🌈 rainbow`],
  ["nature", "Nature", `🐶 dog|🐱 cat|🐭 mouse|🦊 fox|🐻 bear|🐼 panda|🐨 koala|🐯 tiger|🦁 lion|🐸 frog|🐵 monkey|🐧 penguin|🐦 bird|🦄 unicorn|🐝 bee|🦋 butterfly|🐢 turtle|🐙 octopus|🐬 dolphin|🐳 whale|🦈 shark|🌵 cactus|🌲 tree|🌴 palm|🍀 clover luck|🍁 maple|🌸 blossom|🌻 sunflower|🌙 moon|☀️ sun|☁️ cloud|❄️ snow|🌊 wave ocean`],
  ["food", "Food", `🍎 apple|🍊 orange|🍋 lemon|🍌 banana|🍉 watermelon|🍇 grapes|🍓 strawberry|🍑 peach|🍍 pineapple|🥑 avocado|🌶️ pepper hot|🍞 bread|🧀 cheese|🍔 burger|🍟 fries|🍕 pizza|🌮 taco|🍣 sushi|🍜 ramen|🍩 donut|🍪 cookie|🎂 cake birthday|🍫 chocolate|🍿 popcorn|☕ coffee|🍵 tea|🧋 boba|🍺 beer|🍷 wine|🥂 cheers`],
  ["activity", "Activity", `⚽ soccer|🏀 basketball|🏈 football|⚾ baseball|🎾 tennis|🏐 volleyball|🎱 pool|🏓 ping pong|🎮 game controller|🕹️ joystick|🎲 dice|♟️ chess|🎯 target bullseye|🎳 bowling|🏆 trophy win|🥇 gold medal|🎉 party tada|🎊 confetti|🎈 balloon|🎁 gift|🎵 music note|🎶 notes|🎧 headphones|🎤 microphone|🎸 guitar|🎨 art palette|🎬 movie|📸 camera|🚀 rocket launch|✈️ plane`],
  ["objects", "Objects", `💻 laptop|🖥️ desktop|⌨️ keyboard|🖱️ mouse|📱 phone|🔋 battery|🔌 plug|💡 idea bulb|🔦 flashlight|📚 books|📝 memo note|✏️ pencil|📌 pin|📎 paperclip|✂️ scissors|🔒 lock|🔑 key|🔨 hammer|🛠️ tools|⚙️ gear settings|🧪 test tube|🔭 telescope|📦 package|📅 calendar|⏰ alarm|⌛ hourglass|💰 money|💎 gem|🧭 compass|🗺️ map`],
  ["symbols", "Symbols", `✅ check done|☑️ checkbox|✔️ check mark|❌ cross no|❎ cross box|➕ plus|➖ minus|❓ question|❗ exclamation|⚠️ warning|🚫 prohibited|⛔ no entry|🔴 red circle|🟠 orange circle|🟡 yellow circle|🟢 green circle|🔵 blue circle|🟣 purple circle|⚫ black circle|⚪ white circle|🔺 triangle up|🔻 triangle down|💬 speech|💭 thought|🗨️ chat|🔔 bell|🔕 muted|🆗 ok button|🆕 new|🆒 cool|🔝 top|♻️ recycle|🔁 repeat|➡️ arrow right|⬅️ arrow left`],
];

export const EMOJI_CATEGORIES: EmojiCategory[] = raw.map(([id, label, list]) => ({ id, label, items: list.split("|") }));

export const ALL_EMOJI = EMOJI_CATEGORIES.flatMap((c) =>
  c.items.map((entry) => {
    const [char, ...words] = entry.split(" ");
    return { char, keywords: words.join(" ") };
  }),
);

export const QUICK_REACTIONS = ["👍", "❤️", "😂", "🎉", "😮", "🔥"];

const RECENT_KEY = "chatify.recentEmoji.v1";
export function recentEmoji(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(v) ? v.slice(0, 16) : [];
  } catch {
    return [];
  }
}
export function pushRecentEmoji(e: string) {
  const list = [e, ...recentEmoji().filter((x) => x !== e)].slice(0, 16);
  localStorage.setItem(RECENT_KEY, JSON.stringify(list));
}
