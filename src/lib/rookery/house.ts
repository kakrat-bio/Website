/**
 * Kakrat's own caw, pinned first on /rookery so visitors see what a caw looks
 * like. Written by Kakrat, so it never goes through the form (whose
 * declarations are for outside writers). To change it, edit this constant,
 * HOUSE_SHARE in functions/rookery/caw.ts, and redraw its share card with
 * `node scripts/rookery/make-house-card.mjs`.
 */
export const HOUSE_CAW = {
  id: "kakrat",
  name: "Kakratian",
  about: "Kakrat's own crow, Bengaluru",
  body: 'Every Indian office pantry runs on one unwritten law: whoever finishes the milk never buys the milk. We built UPI, landed near the Moon\'s south pole and gave a billion people a digital ID, yet no system can tell us who drank the last of the toned milk at 4:15 pm. I have a theory. It\'s the same person who replies-all "Noted."',
  photo: "/brand/kakrat-mark-64.png",
  card: "/social/rookery/kakratian-caw.jpg",
} as const;
