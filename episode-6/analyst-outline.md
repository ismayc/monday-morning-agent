# The policy, in outline (episode 6)

What `analyst.md` and `triage.md` have to say, section by section, before they are written in
full. The finished files are the ones the agents read; this outline is the plan they were
written from. The second agent's policy is `checker.md`, and the written limits every agent
gets are `../boundaries/BOUNDARIES.md`, unchanged since episode 5.

## triage.md, new this episode: the sorter

1. **Job description.** The takes were not chosen by the show. Before anything is measured, each one is sorted, with one sentence on why. Sorting is the whole job; a take forced into an answer it does not have is the failure.
2. **The four columns.** Counted (the plays count it today, with what is on file), Needs a definition (one missing entry is all that is in the way), Declined (nothing countable left after the boundaries), Asked back (two readings that would be two different questions; a person picks). The order of care, and the line between a definition and a reading.
3. **The tool.** One command for a Counted take; no tool call for the other three columns.
4. **The record.** One JSON object, nine keys. The runner checks it (a count's numbers are in the printout of a command the tool answered; a decline names a boundary and has no number; a proposed entry is not on file; two readings). One send-back, then held for a person.
5. **Tools.** One line: the data tool.

## analyst.md: the analyst, as in episode 5, plus

1. **Job description.** New: the claim is often one reading of a take, picked by a person. Answer that reading and nothing else.
2. **Your one tool.** Eight kinds now. New: the games (`--games`: home wins, home margin, points per team, no entry) and a share (`--share NAME`, with `--by score`).
3. **Your dictionary.** Five kinds: a rush, a kick, an event, a choice, and a share. Rule 7, new: a share entry names the plays it is out of and what marks the defined plays; its plain words say what the play is, never whether it is good.
4. **Your charts.** A share by season is a trend; the games are a table.
5. **Turn the claim into a question.** For a share, the read that could prove it wrong is the share by the score at the snap; for the games, the same weeks of every season.
6. to 10. Unchanged from episode 5: two periods, every filter shown, the boundaries, the ten-part contract under 550 words, four allowlist lines.
