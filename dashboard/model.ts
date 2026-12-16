export const tones = ["Olumlu", "Nötr", "Olumsuz"] as const;
export type Tone = (typeof tones)[number];
export interface Ticket {
  id: number;
  name: string;
  owner?: string;
  subject: string;
  message: string;
  reply: string;
  rating: number;
  day: number;
  time: string;
  channel: string;
  closed: boolean;
  seconds: number;
}
export interface Filter {
  query: string;
  channel: string;
  tone: string;
  status: string;
  period: number;
  day: number;
}
export const initial: Filter = {
  query: "",
  channel: "",
  tone: "",
  status: "",
  period: 14,
  day: 0,
};
const normalize = (text: string) =>
  text.toLocaleLowerCase("tr").normalize("NFC");
const tokenize = (text: string): string[] =>
  normalize(text).match(/[a-zçğıöşü]+/g) ?? [];
const examples = [
  "memnun başarılı harika teşekkürler hızlı çözüldü güzel mükemmel kolay yardımcı sorunsuz memnunum hızlıydı erkenden",
  "nasıl nereden bilgi adresimi fatura indirebilirim güncellerim nedir kaç hangi alabilir silebilirim alabilirim zaman",
  "kötü hata çalışmıyor rahatsız gecikti bozuk mağdur kızgınım yanlış açılmıyor düzeltilmedi eksik giremiyorum geçersiz",
].map(tokenize);
const vocab = new Set(examples.flat());
export function classify(message: string) {
  const words = tokenize(message).filter((w) => vocab.has(w));
  // Multinomial Naive Bayes with uniform priors and Laplace smoothing.
  const scores = examples.map((doc) =>
    words.reduce(
      (s, w) =>
        s +
        Math.log(
          (1 + doc.filter((x) => x === w).length) / (vocab.size + doc.length),
        ),
      0,
    ),
  );
  const max = Math.max(...scores);
  const winner =
    scores.filter((s) => s === max).length === 1 ? scores.indexOf(max) : -1;
  return {
    tone: tones[winner < 0 ? 1 : winner],
    evidence:
      winner < 0
        ? []
        : [...new Set(words.filter((w) => examples[winner].includes(w)))],
  };
}
export function parse(data: unknown) {
  if (
    !Array.isArray(data) ||
    new Set(data.map((t) => t?.id)).size !== data.length
  )
    throw Error("Invalid dataset");
  return data.map((t: Ticket) => {
    if (
      !t ||
      !Number.isSafeInteger(t.id) ||
      ![t.name, t.subject, t.message, t.reply, t.channel, t.time].every(
        (x) => typeof x === "string" && x.trim(),
      ) ||
      !Number.isInteger(t.rating) ||
      t.rating < 1 ||
      t.rating > 5 ||
      !Number.isInteger(t.day) ||
      t.day < 1 ||
      t.day > 14 ||
      !Number.isSafeInteger(t.seconds) ||
      t.seconds < 0 ||
      typeof t.closed !== "boolean"
    )
      throw Error("Invalid conversation");
    return { ...t, ...classify(t.message) };
  });
}
export type Row = ReturnType<typeof parse>[number];
export function filterRows(rows: Row[], f: Filter) {
  const q = normalize(f.query.trim());
  return rows.filter(
    (t) =>
      t.day > 14 - f.period &&
      (!f.day || t.day === f.day) &&
      (!f.channel || t.channel === f.channel) &&
      (!f.tone || t.tone === f.tone) &&
      (!f.status || t.closed === (f.status === "Çözüldü")) &&
      normalize(
        ["#" + t.id, t.name, t.message, t.subject, t.reply, t.owner].join(" "),
      ).includes(q),
  );
}
export function stats(rows: Row[]) {
  const n = rows.length;
  const rated = rows.filter((t) => t.seconds > 0);
  const avg = (field: "rating" | "seconds") =>
    rated.length
      ? rated.reduce((sum, t) => sum + t[field], 0) / rated.length
      : 0;
  const seconds = Math.round(avg("seconds"));
  return {
    n,
    closed: rows.filter((t) => t.closed).length,
    rating: rated.length ? avg("rating").toFixed(1).replace(".", ",") : "—",
    time: rated.length
      ? Math.floor(seconds / 60) + " dk " + (seconds % 60) + " sn"
      : "—",
  };
}
export function csv(rows: Row[]) {
  const quote = (v: string | number) =>
    '"' +
    String(v)
      .replace(/^([\s]*[=+@-])/, "'$1")
      .replaceAll('"', '""') +
    '"';
  return (
    "\uFEFF" +
    [
      [
        "No",
        "Müşteri",
        "Konu",
        "Kanal",
        "Gün (Aralık 2026)",
        "Saat",
        "Duygu",
        "Puan",
        "Durum",
        "İlk yanıt (sn)",
        "Temsilci",
      ],
      ...rows.map((t) => [
        t.id,
        t.name,
        t.subject,
        t.channel,
        t.day,
        t.time,
        t.tone,
        t.seconds ? t.rating : "",
        t.closed ? "Çözüldü" : "Açık",
        t.seconds || "",
        t.owner || "",
      ]),
    ]
      .map((row) => row.map(quote).join(";"))
      .join("\r\n")
  );
}
