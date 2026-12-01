// Edit these before you deploy, or change them live in the Demo drawer (⚙ bottom-right).
// Values set in the drawer are saved in this browser and win over these defaults.
export const CONFIG = {
  // n8n W0 webhook (Webhook node, POST, path "soultied/events").
  // Local n8n:  http://localhost:5678/webhook/soultied/events
  // Test URL while the workflow editor is listening: .../webhook-test/soultied/events
  WEBHOOK_URL: 'https://alokae.app.n8n.cloud/webhook/soultied/events',

  // Delete-my-data webhook (DPDP / GDPR). Leave '' to hide the button.
  DELETE_WEBHOOK_URL: 'https://alokae.app.n8n.cloud/webhook/soultied/delete',

  // Shared secret sent as a header. Set the same value in the n8n Webhook node's Header Auth credential.
  SECRET_HEADER: 'X-Soultied-Secret',
  SECRET: 'change-me-cosy-secret',

  // Your Telegram bot's username (without @). Sign-up offers a one-tap Start link to it; the bot can only
  // message someone after they press Start, so a phone number alone is never enough.
  TELEGRAM_BOT: 'Soultied_bot',

  // Free movie nights per month on the free plan (from the case).
  FREE_MOVIE_NIGHTS: 3,

  // Prices, shown in-app. One payment covers both people.
  PRICES: {
    IN: { currency: '₹', monthly: '149', yearly: '1,199', perMonth: '100' },
    DEFAULT: { currency: '$', monthly: '3.99', yearly: '29.99', perMonth: '2.50' },
  },
};

// The events the n8n W0 intake accepts (the case's 9, plus prefs_changed). Keep this list identical to the Validate node.
export const EVENTS = [
  'signed_up',
  'place_created',
  'invite_shared',
  'partner_joined',
  'letter_opened',
  'movie_night_started',
  'limit_reached',
  'plus_started',
  'went_quiet',
  'prefs_changed', // from the Fewer messages / Stop all links in every email
];

export const COUNTRIES = [
  ['IN', 'India', 'Asia/Kolkata'],
  ['CA', 'Canada', 'America/Toronto'],
  ['US', 'United States', 'America/New_York'],
  ['GB', 'United Kingdom', 'Europe/London'],
  ['AU', 'Australia', 'Australia/Sydney'],
  ['DE', 'Germany', 'Europe/Berlin'],
  ['IE', 'Ireland', 'Europe/Dublin'],
  ['NL', 'Netherlands', 'Europe/Amsterdam'],
  ['AE', 'UAE', 'Asia/Dubai'],
  ['SG', 'Singapore', 'Asia/Singapore'],
  ['NZ', 'New Zealand', 'Pacific/Auckland'],
  ['FR', 'France', 'Europe/Paris'],
];

export const LETTERS = [
  { q: 'Sing in the shower, or dance in the kitchen?', a: ['Sing in the shower', 'Dance in the kitchen', 'Both, loudly', 'Neither, I hum'] },
  { q: 'Surprises for you?', a: ['Love them', 'Like a hint', 'Get nervous', 'Ruin them by guessing'] },
  { q: 'Our perfect lazy Sunday starts with…', a: ['A long breakfast', 'Sleeping in', 'A walk somewhere new', 'A film in bed'] },
  { q: 'What would you cook for me first?', a: ['Something from home', 'Pasta, obviously', 'Breakfast for dinner', 'I would order in'] },
  { q: 'The first thing we do when we see each other again?', a: ['A very long hug', 'Eat something good', 'Just sit together', 'Take a silly photo'] },
  { q: 'Pick a little ritual for us', a: ['Good-morning voice notes', 'One song a day', 'A Sunday movie', 'A photo of our sky'] },
  { q: 'Which room would you decorate first?', a: ['The kitchen', 'A reading corner', 'The balcony', 'Our bedroom'] },
];

export const SERVICES = [
  { id: 'netflix', name: 'Netflix', beta: false },
  { id: 'prime', name: 'Prime Video', beta: false },
  { id: 'youtube', name: 'YouTube', beta: false },
  { id: 'jiohotstar', name: 'JioHotstar', beta: true },
  { id: 'sonyliv', name: 'Sony LIV', beta: true },
  { id: 'zee5', name: 'ZEE5', beta: true },
];

export const GAMES = [
  { id: 'two-truths', name: 'Two truths and a wish', plus: false },
  { id: 'draw-guess', name: 'Draw it, guess it', plus: false },
  { id: 'word-chain', name: 'Word chain', plus: false },
  { id: 'map-dash', name: 'Map dash', plus: true },
  { id: 'cook-off', name: 'Tiny cook-off', plus: true },
];

export const ESCAPE_ROOMS = [
  { id: 'old-attic', name: 'The Old Attic', plus: false },
  { id: 'lighthouse', name: 'The Lighthouse', plus: true },
  { id: 'night-train', name: 'The Night Train', plus: true },
  { id: 'greenhouse', name: 'The Greenhouse', plus: true },
];
