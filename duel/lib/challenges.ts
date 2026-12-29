import { supabase } from "./supabase";

// Sponsor-branded challenges a competitor chases ("win 3 duels this season").
// Reading my_sponsor_challenges also self-evaluates: when progress reaches the
// target the backend records completion and grants the reward (badge and/or a
// sponsored prize → dojo fulfillment), idempotently.
export type SponsorChallenge = {
  id: string;
  title: string;
  description: string | null;
  imageUrl: string | null;
  sponsorName: string | null;
  metric: string;            // duel_wins | duels_fought | votes_cast | win_streak
  target: number;
  progress: number;
  completed: boolean;
  rewardBadge: string | null;
  rewardPrize: string | null;
};

export async function mySponsorChallenges(competitorId: string): Promise<SponsorChallenge[]> {
  const { data, error } = await supabase.rpc("my_sponsor_challenges", { p_competitor: competitorId });
  if (error || !data) return [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (data as any[]).map((c) => ({
    id: c.id, title: c.title, description: c.description ?? null, imageUrl: c.image_url ?? null,
    sponsorName: c.sponsor_name ?? null, metric: c.metric, target: Number(c.target ?? 0),
    progress: Number(c.progress ?? 0), completed: !!c.completed,
    rewardBadge: c.reward_badge ?? null, rewardPrize: c.reward_prize ?? null,
  }));
}

export function metricLabel(metric: string): string {
  switch (metric) {
    case "duel_wins": return "duel wins";
    case "duels_fought": return "duels";
    case "votes_cast": return "votes";
    case "win_streak": return "win streak";
    default: return metric;
  }
}
