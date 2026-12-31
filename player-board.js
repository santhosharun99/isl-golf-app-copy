/* The leaderboard numbers, worked out in one place for the player page and the clubhouse TV. Scoring rules live in scoring.js. */
import * as G from "./scoring.js";

/** A real minus sign on screen */
export const minus = v => String(v).replace(/^(~?)-/, "$1\u2212");
export const key = (r, h) => r + "-" + h;
/** event_cards answer -> { players, cards: Map(id -> Map("round-hole" -> strokes)), restricted, verified, at } */
export function readField(data) {
  const cards = new Map();
  (data.scores || []).forEach(([id, r, h, st]) => { if (!cards.has(id)) cards.set(id, new Map()); cards.get(id).set(key(r, h), st); });
  return { players: data.players || [], cards, restricted: !!data.restricted, verified: data.verified || [], at: new Date() };
}
const single = F => !F.team_format || F.team_format === "none";
/** Prize categories this player plays in */
export const myCategories = (city, me) => (city.format?.categories || []).filter(k => G.playsIn(city.format, k, me, city.format.cat_basis));

/** Players with the handicap they play with. A calculated handicap comes from the player's own card */
export const withHandicaps = (F, holes, field, fallback) => (field.players.length ? field.players : fallback ? [{ ...fallback.player, is_me: true }] : [])
  .map(p => G.calcFromGame(F, p) ? { ...p, playing_handicap: G.gameHandicap(F, holes, field.cards.get(p.id) || (p.is_me && fallback ? fallback.card : null)).hcp } : p);
const signed = v => v === 0 ? "level par" : v > 0 ? `+${v}` : minus(v);
/** "9 of 18 holes" with the number an unfinished card is ranked on, "Finished", or "" when not started */
export const progress = (r, strokes) => !r.sc.played ? "" : r.sc.complete ? "Finished" : `${r.sc.played} of ${r.sc.total} holes${strokes ? `, ${signed(r.sc.metric)} so far` : ""}`;

/**
 * city: the event row. F: its normalised format. holes: [{hole, par, stroke_index}]. field: readField().
 * cat: a prize category, or null for Overall. day: "all" or a day number. fallback: { player, card } when the field is empty.
 * -> { rows, strokes, heads, cells(row), prizes }
 */
export function board({ city, F, holes, field, cat = null, day = "all", fallback = null }) {
  const fmt = city.format || {}, rounds = city.rounds_count, days = Math.max(1, city.days || 1), basis = fmt.cat_basis;
  // calculated handicaps come from each player's own card; prize categories need them
  const all = withHandicaps(F, holes, field, fallback);
  const rank = (k, players) => G.leaderboard(k ? G.rankFormat(F, k) : G.overallFormat(F), holes, rounds, players, field.cards);
  let rows = rank(cat, all.filter(p => (days <= 1 || day === "all" || (p.play_day || 1) === +day) && G.playsIn(fmt, cat, p, basis)));
  const prizes = !!fmt.prize_rules && !field.restricted && single(F);
  if (prizes) {   // one prize per player, decided over the whole event: Overall (best gross) first, then the categories in order
    const won = G.prizeWinners([{ key: "all", name: "Overall", rows: rank(null, all) }, ...(fmt.categories || []).map(k => ({ key: k.id, name: k.name, rows: rank(k, all.filter(p => G.playsIn(fmt, k, p, basis))) }))]);
    rows = G.applyPrizes(rows, won, cat ? cat.id : "all");
  }
  // Gross, HCP, Net where the order follows them; otherwise the number the list is ranked on
  const strokes = F.scoring === "stroke" && (single(F) || G.ONE_BALL.has(F.team_format)) || !!(cat && cat.rank) || (!cat && G.overallBy(F) === "gross");
  const gross = r => r.sc.played ? r.sc.gross : "\u2013";
  const hcp = r => F.handicap === "none" ? 0 : r.sc.played ? (r.sc.hcpKnown ? r.sc.hcp : "~" + r.sc.hcp) : F.handicap === "admin" ? r.playing_handicap ?? "\u2013" : "\u2013";
  const net = r => { if (!r.sc.played) return "\u2013"; if (!r.sc.complete) return "\u2013"; return r.sc.rounds.reduce((t, x) => t + (x.adj ?? x.gross), 0) - (F.handicap === "none" ? 0 : r.sc.hcp || 0); }   // adj: with the highest score per hole applied;
  return { rows, strokes, prizes, overall: G.overallBy(F) === "gross" ? "Gross" : "Overall", heads: strokes ? ["Gross", "HCP", "Net"] : ["HCP", "Gross", G.metricLabel(F)],
    cells: r => (strokes ? [gross(r), hcp(r), net(r)] : [hcp(r), gross(r), G.fmtMetric(F, r.sc)]).map(minus) };
}
export const position = r => r.pos ? String(r.pos) : "\u2013";
/** The words beside a prize winner's name, or "" */
export function prizeTag(r, { prizes, cat, finished, overall = "Gross" }) {
  const w = finished ? "winner" : "leader";
  if (r.wonElsewhere) return `${r.wonElsewhere === "Overall" ? overall : r.wonElsewhere} ${w}`;
  if (r.alsoLeads) return `${r.alsoLeads} ${w}`;
  if (r.leader && prizes) return cat ? w[0].toUpperCase() + w.slice(1) : `${overall} ${w}`;
  return "";
}
