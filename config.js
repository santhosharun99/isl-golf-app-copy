/* The one place that says which database the app talks to. The publishable keys are safe in the browser; Row Level Security protects the data.
 * On this computer: the database on this computer. On the internet (GitHub Pages): the copy's own Supabase project "ISL Golf App Copy". Never the original app's database. */
/* Email address or phone number for players who need help. The pages show it. */
export const CONTACT = "santhosh@islworld.in";
const LOCAL = { url: "http://127.0.0.1:54321", key: "sb_publishable_ACJWlzQHlZjBrEguHvfOxg_3BJgxAaH", keep: "isl." };
const ONLINE = { url: "https://zmdtbyhlbdnnmjlkbrhc.supabase.co", key: "sb_publishable_eVJOmusa_yluDl6YNGcwHQ_ERPsyz0p", keep: "islcopy." };
const here = /\.github\.io$/.test(globalThis.location?.hostname || "") ? ONLINE : LOCAL;
export const SUPABASE_URL = here.url;
export const SUPABASE_KEY = here.key;
/** Start of the names under which the pages keep things in the browser (unsent strokes, saved card). The original app is on the same
 *  github.io address and shares that storage, and its players have the same numbers, so the online copy must use names of its own. */
export const KEEP = here.keep;
