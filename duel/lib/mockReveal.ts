import type { DuelVerdict } from "./reveal";

// Demo verdict for the signed-out Arena's "See how a verdict reveals" preview.
// Built to mirror mock-duel-01 (Ava K. vs Mateo R.) so the ceremony reads as the
// natural payoff to that showdown card. No backend: the Reveal screen renders this
// object directly (see Reveal's `verdict` prop), so the full crown → tally → rating
// ceremony plays for a pure visitor with no account and no network. Numbers are
// illustrative; names are masked (first + initial) per the Duel UGC-safety norm.
export const mockVerdict: DuelVerdict = {
  duelId: "mock-duel-01",
  type: "Traditional Forms",
  status: "complete",
  result: "challenger",
  winnerId: "mock-c-01",
  challengerVotes: 81,
  opponentVotes: 47,
  totalVotes: 128,
  challengerBackers: 81,
  opponentBackers: 47,
  challenger: {
    competitorId: "mock-c-01",
    firstName: "Ava",
    lastName: "K.",
    name: "Ava K.",
    school: "Summit Martial Arts",
    rank: "Black Belt",
    rating: 1268,
    ratingBefore: 1244,
    ratingAfter: 1268,
    sponsorFrame: null,
  },
  opponent: {
    competitorId: "mock-o-01",
    firstName: "Mateo",
    lastName: "R.",
    name: "Mateo R.",
    school: "Ironside Dojo",
    rank: "Black Belt",
    rating: 1221,
    ratingBefore: 1239,
    ratingAfter: 1221,
    sponsorFrame: null,
  },
};

export default mockVerdict;
