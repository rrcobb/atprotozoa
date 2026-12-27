// Dated, publicly announced volume figures. Everything is tokens/day of *processed* text
// (input + output), converted from whatever unit the source announced.
// Edit here: add a point as new announcements land.
const D = (s) => Date.parse(s + "T00:00:00Z");
const perDayFromMonth = (t) => t / 30.4375;

export const WORDS_PER_TOKEN = 0.75;

export const SERIES = [
  {
    id: "google", name: "Google (all surfaces)", color: "#5ec2e0",
    note: "Monthly tokens processed across Google products and APIs, announced at I/O and in earnings calls. Counts input and output, and includes internal surfaces like Search AI.",
    points: [
      { t: D("2024-04-15"), v: perDayFromMonth(9.7e12), src: "Google I/O 2025: 9.7T tokens/month a year earlier" },
      { t: D("2025-05-15"), v: perDayFromMonth(480e12), src: "Google I/O 2025: 480T tokens/month" },
      { t: D("2025-07-15"), v: perDayFromMonth(980e12), src: "Google Q2 2025: 980T tokens/month" },
      { t: D("2025-10-15"), v: perDayFromMonth(1.3e15), src: "Google Q3 2025: 1.3 quadrillion tokens/month" },
      { t: D("2026-05-15"), v: perDayFromMonth(3.2e15), src: "Google I/O 2026: 3.2 quadrillion tokens/month" },
    ],
  },
  {
    id: "openai-api", name: "OpenAI API", color: "#ffb454",
    note: "OpenAI's paid API only (ChatGPT's own app traffic is not in it). Announced as tokens per minute at DevDay and later events.",
    points: [
      { t: D("2025-10-06"), v: 6e9 * 1440, src: "OpenAI DevDay 2025: 6B tokens/minute" },
      { t: D("2026-03-15"), v: 15e9 * 1440, src: "OpenAI, March 2026: 15B+ tokens/minute" },
    ],
  },
  {
    id: "openai-chatgpt", name: "ChatGPT, first-party words", color: "#ff6b81",
    note: "Altman, Feb 2024: OpenAI generates ~100 billion words a day. Words, converted to tokens at 0.75 words/token. Output only, so no input-share adjustment applies.",
    outputOnly: true,
    points: [
      { t: D("2024-02-15"), v: 100e9 / WORDS_PER_TOKEN, src: "Sam Altman, Feb 2024: ~100B words/day" },
    ],
  },
  {
    id: "openrouter", name: "OpenRouter (public paid inference)", color: "#9b8cff",
    note: "A public aggregator routing to many labs' models. It overlaps with the labs' own numbers, and its share of total serving is a guess, so it is a floor on a slice of the ecosystem.",
    points: [
      { t: D("2025-10-15"), v: 23.8e12, src: "OpenRouter, Oct 2025: ~23.8T tokens/day (about 33x a year earlier)" },
    ],
  },
];

// Human text anchors by year: public estimates of the web/public-text stock, in tokens.
export const STOCK_NOTES = "Epoch AI estimates the effective stock of public human text at roughly 300T tokens (range ~100T-1000T+).";
