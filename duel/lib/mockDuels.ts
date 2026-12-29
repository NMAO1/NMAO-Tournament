import type { QueueDuel } from "./duel";

// Mock Arena feed for building/testing VoteCard before the live DB cutover.
// Shape is IDENTICAL to voteQueue()'s QueueDuel[] — swap this import for a
// `voteQueue(competitorId)` call at integration and nothing else changes.
// Names are masked (first name + last initial) per Duel UGC-safety norms;
// videos are null because there are no real clip URLs yet (placeholders render).
export const mockDuels: QueueDuel[] = [
  {
    duel_id: "mock-duel-01",
    duel_type: "forms",
    vote_count: 128,
    challenger_id: "mock-c-01", challenger_name: "Ava K.", challenger_school: "Summit Martial Arts", challenger_video: null,
    opponent_id: "mock-o-01", opponent_name: "Mateo R.", opponent_school: "Ironside Dojo", opponent_video: null,
  },
  {
    duel_id: "mock-duel-02",
    duel_type: "sparring",
    vote_count: 47,
    challenger_id: "mock-c-02", challenger_name: "Priya N.", challenger_school: "Evergreen Martial Arts", challenger_video: null,
    opponent_id: "mock-o-02", opponent_name: "Jordan T.", opponent_school: "Granite Kempo Academy", opponent_video: null,
  },
  {
    duel_id: "mock-duel-03",
    duel_type: "weapons",
    vote_count: 302,
    challenger_id: "mock-c-03", challenger_name: "Liang W.", challenger_school: "Lotus Gate Kung Fu", challenger_video: null,
    opponent_id: "mock-o-03", opponent_name: "Sofia B.", opponent_school: "Summit Martial Arts", opponent_video: null,
  },
  {
    duel_id: "mock-duel-04",
    duel_type: "breaking",
    vote_count: 9,
    challenger_id: "mock-c-04", challenger_name: "Dre H.", challenger_school: "Harbor Taekwondo", challenger_video: null,
    opponent_id: "mock-o-04", opponent_name: "Kenji O.", opponent_school: "Ironside Dojo", opponent_video: null,
  },
];

export default mockDuels;
