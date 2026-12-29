# NMAO Duel — content seed bank

**Status:** copy seed, 2026-12-28. Ready-to-use microcopy for the standalone **Duel** app (free, sponsor-funded, crowd-voted martial-arts dueling). Companion to `DUEL-STANDALONE-SPEC.md` and `DUEL-CONSENT-MODERATION-MODEL.md`. Each entry is labeled with where it goes; the most important strings carry 1–2 variants (**A** / **B**). Pick one per surface — do not ship both.

> **Tone, one line:** dojo-luxe — premium, confident, respectful of the art; warm but never cutesy, never hype-bro, never urgency-baiting. Short and punchy for mobile. The crowd is the authority ("the crowd decides"); the guardian ask is plain and respectful, never pressured. This matches the shipped in-app voice ("Watch. Vote. Decide." / "The crowd decides every duel.").

**Writing rules baked into the strings below:**
- The product is **free**. Never imply a charge, a trick, or "avoiding store fees." The only money word allowed is sponsorship framed as "presented by."
- Names are masked everywhere: **first name + last initial** ("Mia T."). Never a full surname.
- Sponsor mentions are **contextual only** (a name, a placement). Never "picked for you," never anything implying tracking or targeting.
- Guardian asks are **tier-aware** (under-13 strict / 13–17 lighter / 18+ none) and written for a minor to hand to a parent without feeling pushed.

---

## 1. Empty states

### 1.1 Arena — no duels open for voting
*Surface: Arena / vote feed, when the queue is empty.* (Replaces the current "The arena is quiet" block.)

- **Eyebrow:** THE ARENA
- **Title — A:** The arena is quiet
- **Title — B:** No duels in the ring
- **Body — A:** No duels are open for voting right now. Check back soon — the next round is always coming.
- **Body — B:** Every duel here has been decided. New ones drop throughout the day.
- **Secondary action (optional):** Notify me when a duel goes live

### 1.2 My Duels — none yet
*Surface: My Duels tab, voter who has not competed / competitor with no duels.*

- **Eyebrow:** MY DUELS
- **Title:** Your corner is empty
- **Body (voter, not yet a competitor):** You're here to vote — nice. When you're ready to step in and duel, become a competitor and your matches show up here.
- **CTA:** Become a competitor
- **Body (competitor, no duels yet):** You're in. Record your first clip and we'll match you with someone near your level.
- **CTA:** Start a duel

### 1.3 Team — not on a team yet
*Surface: Team tab, user with no team.*

- **Eyebrow:** TEAM
- **Title — A:** No crew yet
- **Title — B:** Represent your dojo
- **Body — A:** Join your dojo's team to duel under one banner and climb the standings together.
- **Body — B:** Teams duel dojo-vs-dojo. Find yours and defend it.
- **CTA:** Find my team
- **Empty-note (no team to find):** Don't see your dojo? Ask your instructor — they can set up your team.

---

## 2. Onboarding microcopy

### 2.1 Voter sign-up value prop
*Surface: sign-up / account-create screen for the voter-first path.*

- **Headline — A:** Your vote decides the duel.
- **Headline — B:** Watch. Vote. Decide.
- **Subhead — A:** Free to join. Watch two martial artists go head-to-head, call the winner, and build your streak.
- **Subhead — B:** Create a free account to vote on every duel and see who the crowd crowns.
- **Reassurance line (under the button):** Free, always. No card needed to vote.

### 2.2 "Become a competitor" upgrade prompt
*Surface: prompt shown when a voter chooses to step in as a competitor.*

- **Title — A:** Ready to step in the ring?
- **Title — B:** Stop watching. Start dueling.
- **Body:** Become a competitor to record your own duels, get matched with someone at your level, and let the crowd vote on you.
- **What you get (bullet list):**
  - Get matched fair — opponents near your rank and age
  - Earn your rating, streak, and frame
  - Represent your dojo on a team
- **Minor note (shown when DOB indicates under 18):** One step first — a parent or guardian needs to say yes. We'll walk you through it.
- **CTA:** Continue

### 2.3 Competitor profile step labels
*Surface: the become-a-competitor form. Keep labels short; helper text one line.*

| Field | Label | Helper (optional, one line) |
|---|---|---|
| Name | Your name | We only ever show your first name and last initial. |
| DOB | Date of birth | Sets your age group — and whether we need a guardian's OK. |
| Rank | Your rank | So we match you with someone at your level. |
| Discipline | Your discipline | Kata, weapons, or your style — pick what you duel in. |

- **Step progress format:** Step 2 of 4
- **Privacy microcopy (near Name):** Shown as "Mia T." — never your full name.

---

## 3. Tier-aware guardian consent

> Three separate permissions live behind these (data / public-display / commercial). The copy below is the **competitor-facing waiting state** plus the **guardian-facing note**. Keep the ask respectful and factual. Never add countdowns, "hurry," or guilt.

### 3.1 Under-13 — strict parental consent
*Surface: shown to the child after they request to compete; strong VPC path.*

- **Title:** Let's get a parent's OK
- **Body — A:** Because you're under 13, a parent or guardian has to say yes before you can duel. Add their email or phone and we'll send them a quick, secure form.
- **Body — B:** One more step: a parent or guardian needs to review and approve. We'll send them everything to look over.
- **Field label:** Parent or guardian's email or phone
- **CTA:** Send the approval request
- **Fine print:** The approval link goes to your parent, not to you. Nothing goes public until they say yes.

### 3.2 Ages 13–17 — lighter guardian consent
*Surface: shown to the teen competitor; guardian notice-and-assent path.*

- **Title:** Loop in your parent or guardian
- **Body — A:** You're almost in. A parent or guardian just needs to review and give the OK — add their email or phone and we'll send it over.
- **Body — B:** One quick step: your parent or guardian reviews what dueling involves and approves. We'll send them the details.
- **Field label:** Parent or guardian's email or phone
- **CTA:** Send for approval
- **Fine print:** We send them a short review. You're set to duel once they approve.

### 3.3 Neutral "waiting on your parent" state
*Surface: competitor's screen while a consent request is pending. Tier-agnostic.*

- **Title — A:** Waiting on your guardian
- **Title — B:** We've sent the request
- **Body — A:** We've sent the approval to your parent or guardian. As soon as they say yes, you're in the ring. No rush — this stays here until they do.
- **Body — B:** Your request is with your parent or guardian. You'll get a nudge the moment it's approved.
- **Secondary action:** Resend the request
- **Tertiary action:** Change their contact info

### 3.4 Guardian-facing note (subject + body)
*Surface: the email/SMS sent to the guardian contact. Plain, no marketing pressure. "{child}" = first name only; "{link}" = the signed consent link.*

**Subject — A:** {child} wants to join Duel — your approval is needed
**Subject — B:** A quick approval for {child} on NMAO Duel

**Body (SMS/short):**
> {child} asked to compete on NMAO Duel, a free martial-arts app where the crowd votes on head-to-head clips. Nothing of {child}'s goes public until you approve it. Review and decide here: {link}

**Body (email/long):**
> Hi,
>
> {child} would like to compete on **NMAO Duel** — a free app where martial artists post short head-to-head clips and the crowd votes on the winner. Before {child} can take part, we need your OK.
>
> A few things worth knowing:
> - **It's free.** There's nothing to buy, now or later.
> - **We show only a first name and last initial** (like "{child} T.") — never a full name.
> - **There's no messaging** between competitors or from viewers. No one can contact {child}.
> - **You're in control.** You can review what you're approving, and you can change your mind and remove {child} at any time.
>
> Review the details and decide here:
> {link}
>
> Questions? Reach us at support@nmao.us.
>
> — The NMAO Duel team

---

## 4. Vote flow

### 4.1 Watch-to-unlock hint
*Surface: VoteCard, during the watch-to-vote gate (default 15s).*

- **While counting — A:** Watch both sides — voting unlocks in {n}s
- **While counting — B:** Keep watching… your vote opens in {n}s
- **Unlocked — A:** Your call. Who took it?
- **Unlocked — B:** Vote unlocked — pick your winner

### 4.2 "Create a free account to vote" nudge
*Surface: signed-out viewer tries to vote on the teaser feed.* (Matches shipped button text.)

- **Button:** Create a free account to vote
- **Title (if shown as a sheet) — A:** Want your vote to count?
- **Title — B:** Join the crowd
- **Body — A:** Create a free account and your vote helps decide this duel. Takes a few seconds.
- **Body — B:** Voting's free. Make an account to call winners and build your streak.
- **Reassurance:** Free, no card needed.

### 4.3 Post-vote confirmation
*Surface: the confirmation beat after a vote is cast.*

- **A:** Locked in.
- **B:** Your call is counted.
- **With streak (optional):** Locked in — {n}-day streak
- **"Called it" tie-in (optional, post-reveal):** You called it. Sharp eye.

---

## 5. Error / edge strings

*Keep these calm and short — never alarming, never blame the user.*

### 5.1 Expired / closed duel
- **A:** This duel's already been decided. Here's the next one.
- **B:** Voting closed on this one — on to the next.

### 5.2 Already voted
- **A:** You've already called this one.
- **B:** Your vote's in for this duel.

### 5.3 Consent not enabled yet (competitor action blocked)
*Surface: a minor tries to duel before guardian approval is on file.*

- **A:** You're not in the ring just yet — we're still waiting on your guardian's OK.
- **B:** Hang tight — dueling opens up once your parent or guardian approves.

### 5.4 Generic vote failure (retryable)
*Matches shipped fallback.*
- **A:** Couldn't record your vote — try again.
- **B:** That didn't go through. Tap to try again.

### 5.5 Feed load failure
- **A:** Couldn't load the arena. Pull to refresh.
- **B:** The arena didn't load — give it another tap.

---

## Appendix — sponsor placement copy (contextual only)
*Surface: pre-duel interstitial / "presented by" framing. Contextual, never behavioral. No "for you," no targeting language.*

- **Pre-duel — A:** This duel presented by {sponsor}
- **Pre-duel — B:** {sponsor} presents the Arena
- **Reveal screen (optional):** Tonight's round, presented by {sponsor}

> Never write "chosen for you," "based on your activity," or anything implying a profile. The sponsor line is tied to the event/placement, identical for everyone seeing that context.
