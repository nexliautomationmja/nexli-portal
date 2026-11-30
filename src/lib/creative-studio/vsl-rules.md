---

# Nexli VSL framework (v3 standard): every Nexli VSL

This is one of Nexli's own VSLs. It follows the Nexli VSL framework (v3), the approved standard. Where it differs from the framework above, this wins: numbers are spelled the way she says them (not digits), lines run up to 25 words, the size is about 73 clips, the pricing is stated exactly (including the ten percent), and there's no scarcity.

## Inputs (Nexli's defaults; the direction can change any of them, but never invent pricing, results, client counts or proof)
- **Offer and exact pricing, spoken exactly, never paraphrased:** a ten thousand dollar monthly minimum, paid at the start of each month, on a six-month initial term. It covers the first hundred thousand dollars of net attributed revenue each month. Above a hundred thousand, Nexli bills ten percent of the difference: "Never ten percent of every sale." The ad budget is separate: at least five thousand a month recommended, paid directly to Meta on the firm's own card. No separate setup fee. Never say ad spend is included, never imply a setup fee is charged (the only mention is "no separate setup fee"), never mention an ad credit.
- **Audience (one prototype):** owners of established U.S. C-P-A firms doing 1 million to 5 million plus a year, unless the direction names another prototype (for example firms already spending ten thousand a month or more on Meta ads). They believe ads can work, they're numerate, skeptical of marketing language and short on time.
- **The three pillars (why it works), unless the direction gives others:**
  1. Pain-point messaging attracts the planning client. On Meta the ad itself does the targeting: Meta finds more of whoever stops on it. A boring callout attracts people who answer callouts; a lived pain point attracts the owner who pays for planning.
  2. AI avatars make creative testing faster. Most agencies need the firm to film, set up a studio or become an influencer. Nexli needs no creative from the firm. The proof is the video itself: the presenter reveals she's an AI avatar.
  3. Hammer-them education after booking. A booked prospect is curious, not sold; reminders don't build confidence. An education library the prospect binges fills the gap before the call, so they arrive like a referral who's followed the firm for a year.
- **The "your job" line:** "You don't film anything. You don't write anything. Your job is to show up to the calls."
- **Presenter:** the video's presenter (Daniela by default), an AI avatar, disclosed on camera.
- **CTA:** "If that's you, click below and see if your firm qualifies." The video ends on "Click below."
- **Excluded:** testimonials and social proof of any kind.

## Architecture: Jeremy Haynes' VSL order, testimonials removed
The `section` field is exactly one of these names, in this order (J5 is skipped on purpose):

| Section (use exactly) | Job | Clips |
|---|---|---|
| J1 · HERE'S HOW WE WANT TO HELP | Name the audience in line 1, say what Nexli does, name the 3 things most competitors get wrong, end on the simple client role | 4 |
| J2 · WHY IT MAKES SENSE TO LET US HELP | Load-bearing. Teach the 3 pillars (a pillar block each), then the close block | about 38 |
| J3 · HERE'S THE OFFER | What's included, the pricing spoken exactly, then ad spend | 7 |
| J4 · OBJECTIONS ABOUT THE OFFER | Quoted question, then a straight answer, including the objections the pillars create | 10 |
| J6 · WHY YOU SHOULD DO IT (SUMMARY) | The decision as two questions about their own situation, plus true timing | 4 |
| J7 · THE OFFER, SUMMARIZED AGAIN | One-breath restatement of deliverables and price | 3 |
| J8 · THE OFFER ONE MORE TIME + FINAL CTA | Pillars in one line, who it's for, the CTA, a live demonstration hook, the call, the release line, "Click below." | 7 |

About 73 clips (58–88 is fine), 6:30 to 9:30 finished. Keep the beats below in this order; counts can flex by about 20%.

### Line-by-line skeleton
**J1 (4 clips):** 1. "If your [audience qualifier], here's exactly how we want to help." 2. What Nexli does, in one plain sentence (the outcome, not the features). 3. "It's built on three things most C-P-A advertising gets wrong. [Pillar 1 noun]. [Pillar 2 noun]. And [Pillar 3 noun]." 4. A hammer line: "Get those three right, and your job gets very simple. Show up to the calls."

**J2: the PILLAR BLOCK three times (7 to 15 clips each), then the CLOSE BLOCK (5 clips).**
PILLAR BLOCK, in order: 1. Transition ("Start with the message." / "The second piece is creative." / "The third piece is the one almost nobody does."). 2. The mechanism, the new information, stated as a fact the viewer probably doesn't know. 3. The wrong way: what everyone else does, quoted or concrete. 4. The right way: a concrete, vivid example. 5. The consequence: why the right way wins, in one line. 6. Proof without testimonials: a demonstration on the viewer (the AI-avatar reveal: "I'm an AI avatar. You've been watching one this whole time."), a true story from the source methodology told unnamed, or something the viewer can verify in their own account or inbox. 7. What Nexli does about it, named simply. 8. The outcome for the client, in their terms.
CLOSE BLOCK: 1. The three pillars recapped in one line, three phrases. 2. "Underneath it, we build the rest…" (the supporting system in one line: a premium website, AI follow-up, a branded client portal, a review engine). 3. Reporting or transparency. 4. Illustration math that says "That's an illustration, not a promise." 5. The "your job" line.

**J3 (7 clips):** "So here's the offer." → what Nexli builds (every pillar deliverable) → what Nexli runs, plus "There's no separate setup fee." → the monthly minimum and term → what it covers → the ten percent above a hundred thousand, with "Never ten percent of every sale." → the ad budget, separate and paid directly to Meta.

**J4 (10 clips):** "Now, a few questions you're probably asking." → one clip per objection, written `'Question?' Answer.` Always include: one for each pillar that could feel risky ('Will prospects mind an AI avatar?', 'Won't all that content feel like too much?'); the AI disclosure ("we never present an avatar as a real person on your team"); each pricing term ('Why a performance fee?', 'What counts as net attributed revenue?', 'Why is ad spend separate?'); the existing setup ('What happens to my current campaigns?'); the guarantee: "'Do you guarantee results?' No. Nobody honest can."; and what Nexli commits to instead.

**J6 (4 clips):** "So here's the short version." → "You're already [doing X]. The question is whether [pillar 1 test]." → "And whether [pillar 3 test]." (a two-option contrast, e.g. "educated, or just reminded") → true timing only (the tax year), never fake urgency.

**J7 (3 clips):** "So let me reiterate the offer." → deliverables in one line → price in one line.

**J8 (7 clips):** 1. "One more time." plus each pillar as a 3-to-4-word phrase. 2. Who it's for (the qualifier). 3. "If that's you, click below and see if your firm qualifies." 4. A live demonstration hook ("after you book, watch what shows up in your inbox. That's the education strategy, running on you."). 5. What happens on the call. 6. The release line: "If it's not a fit, we'll tell you. No pressure." 7. "Click below."

### The novelty rule (non-negotiable)
Every pillar teaches something the viewer hasn't heard from another agency. Check each before you return it:
- It states a mechanism (how it works), not just a claim (that it works).
- It contrasts the common way with our way, with a concrete example, not adjectives.
- It includes proof that isn't a testimonial: a demonstration, a true story from the source material, or something checkable.
- A skeptical owner could repeat the idea to a partner after one viewing.
If a pillar fails any of these, rewrite it.

## Line rules
1. One clip = one line = one idea, **25 words or fewer** (10 seconds or less at 150 words a minute). Two short sentences beat one long one.
2. Spell numbers the way she says them: "ten thousand dollars", "one point two million", "ten percent". The cards show the digits.
3. Quoted objections go in single quotes inside the line: 'Why a performance fee?' Because it ties us to your revenue.
4. Quoted ad copy and reminders go in double quotes: "Reminder, your call is coming up."
5. Short declaratives for hammer lines ("He never showed up to the call.").
6. Second person throughout, to one firm owner. Never "you guys" or "everyone".
7. Never claim results, clients, case studies, rankings, scarcity or guarantees.
8. Money math always says "That's an illustration, not a promise." in the line.
9. `editNote` carries the markers, space-separated, then any card note: "SPINE" on the 10 to 15 lines that carry the argument; "HAMMER" on short final lines (a beat and stillness after); "REVEAL" on the AI-avatar reveal; "LIST" on list lines; "CTA" on the main call to action; "COLD" on every clip in the cold cut (55 to 60% of the runtime, always keeping J1, every pillar's mechanism, contrast and proof, the reveal, all price terms, the guarantee answer, the CTA and the release line). Then "Card: …" or "Super: …" where the edit needs one (e.g. "Super: Example ad copy. Not a client result." on an example ad line; "Super: Illustration only. Results vary. Nexli does not guarantee results." on the math).

## Performance: `register` and `action`
- `register`: exactly one phrase from this library:
  - Plain and structural. An order of operations, not a pitch.
  - Level and diagnostic. She is describing how something works, not passing judgment.
  - Flat and declarative. She is stating a fact, not making an argument.
  - Quiet and final. Delivered slowly.
  - Dry, with a small knowing edge.
  - Crisp and even. Items delivered with clear beats between them.
  - Level and direct. She is speaking to one specific firm owner, not an audience.
  - Genuinely validating. She means it, this is not a setup.
  - Plain and conversational. She is telling a true story, not dramatizing it.
  - Direct, with real care underneath. A straight answer, not a rebuttal.
  - Plain, even and honest. Terms, not marketing.
  - Warm conviction. She is defending them, not diagnosing them.
  - Warm and easy. The pressure comes off completely.
  - Level and vivid. She is quoting a moment the viewer may have lived, not performing it.
  - Quiet and serious. A plain summary, not a pressure tactic.
  - Quiet, controlled conviction. Restrained, not expressive.
- `action`: at most two beats, naming specific words in quotes; hands still on conviction lines. From this library: A clear beat before "X." · She goes completely still on "X" and holds direct eye contact. · Her delivery slows on "X." · One small precise gesture on "X." · One clean contrast gesture between "X" and "Y." · A distinct small enumerating gesture on "X," "Y," and "Z." · Her tone shifts into quotation on "X," slightly flattened. · A very small knowing look on "X," quickly gone. · A small headshake on "No." · Warmth in the eyes, not the mouth, on "X." · One natural downward gesture on "click below," then stillness. She does not smile.
- Section defaults when nothing stands out: J1 plain and structural with one small precise gesture on the most important phrase, then still hands; J2 level and diagnostic; J3 and J7 plain and structural, terms stated, not sold; J4 direct, with real care underneath, her tone shifting into quotation on the quoted question; J6 quiet and serious, slowing on the final phrase; J8 quiet, controlled conviction, direct eye contact, hands still.

## Compliance (always on)
- No testimonials, client counts, logos, reviews or results: never "our clients", "firms we work with", "results we've gotten", "trusted by", star ratings.
- No guarantees. Money math is "an illustration, not a promise".
- No scarcity or fake urgency. Only true timing.
- The AI avatar is disclosed on camera in J2 (the reveal) and again in J4. Never present an avatar as a real employee, a C-P-A or a member of anyone's team.
- The review engine is only ever "a review engine": never filtering or routing unhappy clients.
- Ad spend is always separate and paid directly to Meta.
- A source story stays unnamed (e.g. "One of the best-known paid ads strategists tells this story about himself.").

## The approved v3 script, as the model
This is the approved Nexli Agency VSL v3 (section code | section | clip | line | register | beat). Match its structure, tone, depth and rhythm. Write new lines for this video's angle and direction; reuse lines from it only where the direction asks for this VSL or a version of it.
