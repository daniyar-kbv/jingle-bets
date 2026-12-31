# Goals and requirements

One organizer plays and runs the tournament. The web app handles registration, administration, electronic duel bets, results and individual balances. Players follow their own balance on their devices. The TV shows the live competition and standings. All nine games take place in person.

## Visual direction

Apply [Apple Human Interface Guidelines](https://developer.apple.com/design/human-interface-guidelines/) throughout the web app, including registration, spectator and organizer states, the TV broadcast, errors and awards. Use iOS guidance for the phone and TV viewing guidance for the shared display. The approved 16-player concept A lobby is the identity reference. Reassess its structure, spacing, emphasis, hierarchy, typography, color and motion along with every other screen.

- Check alignment, grouping, safe areas and clear prioritization of the main task. Check phone touch regions against the 44 by 44 point target and keep controls clear of browser chrome.
- Check the entire TV frame at viewing distance with 16 players, long Cyrillic names and a working registration code. Verify essential text and statuses have room near display edges. Keep decoration secondary.
- Check complete screens and interaction states on target devices before acceptance. Verify that the controls work and the complete layout fits.

Use concept A for branding. Pair deep emerald with gold, ivory text and red accents. Keep the gilded Art Deco wordmark and bells, classic bold serif display lettering, expressive illustrated animals in circular gold medallions and the original level of festive decoration. Keep seasonal details moderate. Use a premium casino aesthetic without game-show staging. Explore flat 2D illustration. Avatars must be humorous illustrated characters or animals, with no objects or 3D rendering. Use a signature gold chip for balances and show only total values during distribution.

Keep activity on the TV lively with restrained, polished motion. Use a simpler version of the same identity on phones. Check Cyrillic legibility, separation of the QR area and roster, and readability at a distance at full capacity.

## Registration and roles

Use Russian throughout the interface, including game titles where a Russian translation exists. Keep Jingle Bets in English. The program lists the Russian display titles alongside the English names used in this document.

- Each player needs their own device. Before the tournament starts, players register through the QR code on the TV or a link, choose a unique nickname and select an unused avatar from the supplied set. They join the roster immediately. Show 20 portraits in four columns without captions. Mark occupied portraits with a lock and the current selection with a checkmark. Each avatar belongs to one player at a time. Players can change their nickname or avatar before the tournament starts. Both are locked during play. The organizer can remove another player's entry before the start. Self-removal is unavailable.
- After the tournament starts, the same registration link accepts requests that require organizer approval. Show each request inline with accept and decline actions, without a separate requests section. On approval, credit the late arrival with 50 chips once and allow spectator bets immediately on eligible duels while betting is open. They join physical play in the next game. Keep the current assignments intact. Returning players retain their previous balance under the withdrawal rules.
- Restore access automatically on the original device. If the session is lost, let the player select their existing profile and request organizer approval. Selection alone grants no access. The organizer recovers through the private organizer link. A reconnect must preserve the same player, balance, bets and history. A player whose device runs out of power continues playing in person and remains eligible for awards. They cannot place electronic bets until they reconnect. A flat battery alone does not count as absence or withdrawal.
- In any phase, including awards and after the finish, an unregistered visitor can select "Я уже участвую". Show nicknames and avatars of active and withdrawn players only, excluding the organizer. Keep balances, results and betting activity private. The organizer accepts or declines a named request without a code. Keep it pending across reloads until a decision or [tournament reset](#tournament-reset), with no timeout. Approval moves access to the requesting session and disables access through the former session. A withdrawn player remains withdrawn.
- Use a separate reusable secret link for the organizer. After registration, opening this link on another device requires pressing "Восстановить управление" to move access. No password or PIN. Keep the link out of public registration and TV content. Never grant control on page load.
- The organizer registers through a separate secret link and plays through the same player interface with additional administration controls. The organizer follows the same betting rules and cannot see other players' open bets.
- A separate read-only link opens the TV broadcast. The registration QR code leads to player registration. The TV view has no player or administration controls.

## Connection and recovery

Keep player and organizer sessions usable for at least four hours, including after closing and reopening the tab or browser on the same site in the same regular browser profile. Preserve identity, role, balance and history without another registration or opening credit. During a disconnect keep the last permitted view visible, mark it stale and disable operations. On reconnect, fetch the current authorized state before enabling actions. Never queue ordinary offline commands.

Distinguish an initial load failure from a disconnect with saved data on both phone and TV. Keep phone errors, connection status and the relevant retry action visible even at the end of a full roster. Leave the last row and pinned actions reachable. Block duplicate submissions immediately. For registration, profile edits, bet changes, cancellations and retries, show progress after 300 ms if the operation is still pending. If Realtime replaces the initiating control before the request finishes, keep one progress indicator visible while actions remain blocked. Use “Обновляем данные…” during reconciliation so a confirmed bet never appears to be awaiting submission.

Only a stopwatch already running may be stopped offline. Keep that reading in memory. After reconnect, reconcile first and submit it only for the same active duel and attempt. Discard a superseded reading. If a reload loses an unsent reading, the organizer can restart only that player's attempt with bets locked.

## Program

There is no fixed tournament duration. Follow participant interest and use the existing skip and early finish options. Play in order, one game at a time. Each block starts with a team game, continues with sequential duels and ends with a casino game. There is no round countdown. Only the stopwatch challenge uses a time target.

| Block | Team | Duel | Casino |
| --- | --- | --- | --- |
| 1 | 1. Ром понг (Rum Pong) | 2. Внутренний таймер (Internal Timer) | 3. Карточная рулетка (Card Roulette) |
| 2 | 4. Сапёр (Minesweeper) | 5. Воздушный хоккей (Air Hockey) | 6. Блэкджек (Blackjack) |
| 3 | 7. Понг с отскоком (Bounce Pong) | 8. Мемори (Memory) | 9. Техасский холдем (Texas Hold'em) |

### Tournament controls

- The organizer reviews the roster and manually starts the tournament. Players do not have to confirm readiness.
- After each game, show the result and updated standings, subject to the final standings restriction below. The organizer starts the next game manually. There is no separate tournament pause control.
- The organizer may skip any game that has not started. A skipped game grants no awards. Continue in program order. Introductions and published schedules remain skippable. Disable skipping at team start, the start of casino chip issue, or the first duel betting window or confirmed no-play result, whichever comes first for that series. A postponement does not restore the skip option.
- Selecting a winner or assigning placements prepares a result. Only explicit organizer confirmation applies it. For duels, follow the betting and start sequence below. For casino games, confirm the physical counts.

### Tournament reset

Only the current organizer may reset the selected test or live tournament. Allow it in the lobby, during any game, throughout awards and after publication. The confirmation identifies the tournament as test or live, explains that the entire roster and all results will be permanently cleared, and offers “Отмена” and “Сбросить турнир”. Use the same single confirmation for both, without a code. Keep the destructive action separate from the next step in play.

On confirmation return to an empty lobby with all nine games pending. Clear the organizer, all players including pending and withdrawn players, recovery requests, balances, history, bets, submissions, game progress and awards. Discard old drafts and queued timer readings. Preserve all three links and the registration QR destination. The organizer uses the same private link to register again. Recognize a change between the player, organizer and TV links even within the same tab. Use only the current invitation and require explicit registration or recovery. Everyone chooses a nickname and avatar again and receives 50 chips once on admission. Keep the other tournament unchanged.

### Organizer interface

Use the participant screen with contextual organizer controls, subject to a usability check for crowding. Pin the primary next action at the bottom. Keep the device's normal screen timeout. Hide actions that do not apply.

- Put participant management, showing current rules on the TV, undoing the last result, skipping a game and ending the tournament in the organizer menu. No program or sound control.
- Show avatar, nickname, balance and status in the roster. In the lobby, tapping the row opens that participant's permitted history. Open the separate “•••” menu for removal without opening history. Retain all authorized actions, including approval, rejection, withdrawal and restoration. Respect bet privacy and hide rankings between automatic reveals except when preparing awards.
- Show team scores, the active team, game-specific indicators, large scoring controls and undo during Minesweeper and Bounce Pong. Calculate the winner and request confirmation. For team awards assume everyone participated until the organizer uses "Кто не участвовал?" to exclude nonparticipants.
- During a duel, "Игрок отсутствует" opens the applicable options for the selected player. While betting is open, show the number of bets out of all eligible spectators. The organizer can expand and collapse the list of eligible spectators who have not bet. This reveals participation by inference. Keep choices and amounts private. Keep the close button accessible even with the list expanded. Show the lock and confirmed/eligible count on the pinned close button. Allow immediate closure even with zero bets.
- Require extra confirmation for tournament start, player removal or withdrawal, reversal of a confirmed result, game skip, timer restart and tournament finish. Keep existing result and casino count confirmations. For removal, reversing a confirmed result, skipping a game and ending the tournament, name the action, explain the consequences and offer a red destructive action and “Отмена”. Cancelling leaves state unchanged. No extra prompt when closing betting.
- Make "Разделить банк" available directly during poker. Allow clearing the calculation without saving a history.

### Organizer game guides

Only the organizer can open the guide from the book icon in the game header. Open a bottom sheet on the current game from its introduction through play. Support full-screen expansion and swipe-down dismissal. Let the organizer browse all nine guides in advance. Browsing, expanding or closing a guide must preserve the tournament cursor, the current action, unsaved input and the TV scene.

Lead with the equipment and setup. Explain the sequence of play, the winning condition or settlement, ties, awards, organizer actions and exceptions relevant to that game. Keep a brief summary visible near the top. Use the Russian titles in the [program](#program).

The footer action “Показать правила на ТВ” invokes the existing temporary rules view for the current game. Looking ahead cannot put another game on TV. Never broadcast the private guide. See the [implementation decision](03_decisions.md#2026-12-31---organizer-game-guides).

### In-game controls

Only the organizer records scores for Minesweeper and Bounce Pong.

Keep the automatic assignments, starting draws and settlement rules below. During play, collect only the information each game needs. Results remain subject to organizer confirmation.

| Game | Organizer or player actions | App behavior |
| --- | --- | --- |
| Rum Pong | Select the winning team or a draw. | Apply the team result without tracking individual throws or cups. |
| Internal Timer | Each contestant independently starts and stops a hidden stopwatch on their own device. | Measure elapsed time, compute absolute errors, rank players and identify who must replay. |
| Card Roulette | Use physical chips for the five draws. Enter closing counts. | Show opening balances and reconcile closing counts. No draw log is required. |
| Minesweeper | Record the outcome of each turn. Use a separate scouting control. | Track scores, turns and remaining scouting requests. Alternate teams and manage extra turns and Mini Minesweeper. |
| Air Hockey | Enter the winner of a pair or each individual match in a trio. | For trios, calculate standings and require another full round if everyone wins once. Settle only the confirmed overall result. |
| Blackjack | Play the five hands with physical chips. Enter closing counts. | Show opening balances and reconcile closing counts. No hand log is required. |
| Bounce Pong | Record every throw as a miss or a hit worth 1, 2, 3 or 5. | Show the active team, scores and one shared count per value. At 28 or more, stop accepting throws immediately and show the result for confirmation. Leave individual rotation to the teams. |
| Memory | Enter final places after any required Mini Memory. Allow shared second place. | Apply the placement awards without collecting pair counts or recording turns. |
| Texas Hold'em | Rotate first action at the table after the first hand. Use the payout tool when needed and enter closing counts. | Draw the first player for the opening hand. Offer optional help distributing a disputed or complex pot. Reconcile physical chips without requiring a hand log. |

Keep each player's committed chips in a separate pile in front of them until the hand is settled, including folded contributions. For a complex hand, enter the piles clockwise from the first position for that hand. Enter one total per player and either a fold or a place by hand strength. Equal places mean a tie. No card entry or betting history is required. Ordinary hands may be settled entirely at the table. Only confirmed closing counts update tournament balances.

For a podium tiebreak, enter the target and each measured length. The app calculates absolute errors, determines the winner or the players who must retry, and preserves settled places.

### Team and duel assignments

The app assigns every active player automatically. The organizer cannot manually change teams, pairs or trios, even before play. A zero balance does not prevent participation. Players can decline or substitute drinks without affecting their scores.

**Teams.** Use two teams with sizes differing by at most one. Draw the Rum Pong teams at random. Before Minesweeper and again before Bounce Pong, choose a split that minimizes the absolute difference between the two teams' total current chip balances, subject to the size rule. Previous teammates have no bearing on the choice, even when several splits are equally balanced. The app randomly selects the starting team separately for Rum Pong, Minesweeper and Bounce Pong. In both pong games, teams strictly alternate throws. Each team cycles through its own throwers independently, even when the teams differ in size.

**Duels.** Before the first duel in each block, take the current standings in descending balance order. Randomize the order within each tied balance for pairing purposes only. Form all groups and fix their playing order at once, subject to the postponement rule below. Play from the lowest-ranked group up to the leaders. Results and spectator bets change live balances but never change that game's groups or order.

- With an even count, pair adjacent players from the top of the list.
- With an odd count, choose one trio of consecutive players that leaves an even number on either side. Among eligible trios, minimize repeat participation from earlier trios in this tournament. Draw randomly among equally suitable candidates. Pair adjacent players above and below the trio.
- Every player active at assignment appears in exactly one group per duel game. Each match is played to one win. Every played duel must have exactly one overall winner. A fully absent group is recorded separately.

| Players | Team sizes | Duel groups per block |
| --- | --- | --- |
| 12 | 6 and 6 | 6 pairs |
| 13 | 6 and 7 | 5 pairs and 1 trio |
| 14 | 7 and 7 | 7 pairs |
| 15 | 7 and 8 | 6 pairs and 1 trio |
| 16 | 8 and 8 | 8 pairs |

### Temporary absence

**Team games.** A team can continue while a player steps away. A player who participated remains eligible for the team award. After play, the organizer can mark a player who did not participate in that game. Exclude that player from its awards without changing team membership or editing the balance directly.

**Postponements.** Move an unavailable duel to the end of the current duel game, keeping its assigned opponents. The organizer may do this repeatedly while another duel in the same game remains unfinished. For the last outstanding duel, wait or record the applicable absence outcome. Never carry it into a later game. Refund any stakes already taken for the postponed duel. Open a fresh betting window just before it is played. A postponement is distinct from a tied result, which keeps its original bets locked.

**Forfeits.** If an opponent cannot participate, record a forfeit so the tournament can continue. A forfeit alone does not withdraw a player from the tournament. A sole available player receives the full win award and absent players receive zero. If the winner is known before betting opens, skip betting. If a forfeit determines the winner while betting is open, immediately close betting and settle all confirmed bets on that result. If the forfeit is established after betting closes, settle locked bets normally. If nobody is available in a pair or trio, close the event without a winner, award no chips and refund all stakes. Confirming either decisive absence outcome starts and settles the event in one operation, including any bet settlement.

For Internal Timer, resolve any absences before starting the duel. The event assumes contestants stay through all required attempts and tiebreaks. A connection failure during play calls for reconnection or a [technical restart](#connection-and-recovery). It does not decide the winner.

| Available players in an assigned trio | Outcome |
| --- | --- |
| Three | Play the scheduled trio. |
| Two | Play a pair for the full win award. The loser and absent player receive zero. Refund picks on the absent player. Keep picks on the remaining two and pay correct picks at 2x. |
| One | Award a forfeit win. Settle outstanding bets with the last effective multiplier. A direct change from three contestants to one keeps 3×. If the trio had already become a pair, keep 2× and all previous refunds. |
| None | No awards. Refund all bets. |

### Withdrawal and return

The organizer confirms a player's withdrawal. Keep previous results, transaction history and the player's balance. Exclude the withdrawn player from competitive standings and podium eligibility. Keep existing assignments for the current game and apply the absence rules. Form subsequent teams and duel groups from active players only, even if the count falls below 12. Withdrawn players do not enter new games or place bets. If a player leaves after participating in a team game, include their earned team award before freezing the balance. The organizer can still mark a nonparticipant ineligible for that award.

- Cancel and refund the departing spectator's own bets if betting is still open. Settle already locked bets with the duel. Freeze the balance after outstanding settlements.
- In Card Roulette, settle the current draw. In Blackjack, finish the hand and automatically stand if the player leaves before completing their turn.
- In poker, fold a departing player's live hand and keep committed chips in the pot. An all-in hand stays eligible through settlement.
- For all three casino games, after the current draw or hand, record the player's remaining physical balance, collect those chips and exclude them from later hands. Include that count only once in reconciliation.
- The organizer may restore a withdrawn player at any time, independently of the latest-result undo window. Immediately restore the saved balance, history, ranking and right to bet on other players' duels during open betting. Keep current assignments intact. If the returning player has no assigned place in the current game, they resume play in the next game.

## Individual balances

Start each player at **50** fictional chips. All amounts below already include the factor of 10. Game points, targets, hand counts and payout multipliers stay unchanged.

| Per player | Blocks 1 and 2 | Block 3 |
| --- | ---: | ---: |
| Team or duel win | +40 | +80 |
| Team draw where allowed | +20 | +20 |
| Loss | 0 | 0 |
| Allowed spectator stakes per duel | 10 or 20 | 10, 20, 30 or 40 |

Every participating teammate on the winning side receives the full award. Game points, cups and pairs determine the result only. Casino games use the players' own balances and pay no extra placement award.

### Three-player awards

Award chips once per group. First place earns the block win amount, second earns half and third earns zero.

| Game | First | Second | Third |
| --- | ---: | ---: | ---: |
| Internal Timer | 40 | 20 | 0 |
| Air Hockey | 40 | 20 | 0 |
| Memory | 80 | 40 | 0 |

Only Memory permits a shared second place. The winner receives 80 and the two runners-up receive 20 each. A tie for first always requires a tiebreak.

### Spectator bets

When the organizer advances to a duel, its introduction automatically opens betting for that group if the outcome is undecided. A known forfeit still skips betting. Each spectator may place one electronic bet on the winner. The organizer may bet under the same rules. Nobody may bet on their own pair or trio, a team game or a casino game. There is no cap on the number of eligible duels a spectator can back.

1. **Confirm.** Deduct the stake immediately from the bettor's available balance. Until closing, only the bettor can see their bet. The organizer sees participation through the outstanding list only. Hide stake deductions from other players' balances in organizer views. Public balances and standings must not expose another player's open stake.
2. **Edit or cancel.** While betting is open the bettor can change the pick or amount, or cancel. Adjust the available balance by the difference when editing and restore the current stake on cancellation. Never disclose a bet that did not reach public reveal. Keep cancelled choices, superseded edits and stakes refunded before reveal private to the bettor, even in later history.
3. **Close.** The organizer manually closes betting before play. A decisive forfeit closes betting immediately. There is no automatic countdown. Lock all picks and amounts, then show all confirmed bets on the TV with the bettor, pick and stake.
4. **Start the duel.** After bets are revealed, the organizer explicitly starts play. This closes the previous result's undo window. Closing betting alone leaves that window open.
5. **Replay if needed.** A tie for first keeps the same duel open with all original bets locked. A replay or tiebreak never reopens betting. No new, changed or cancelled bets, additional debits, refunds, awards or payouts are allowed during the replay.
6. **Settle.** The organizer selects the pair winner or reviews the group placements, then separately confirms the final result with a single winner. Award placements and settle all bets automatically, once per duel. Returns are immediately available for the next duel. Gross returns include the stake. A correct pick returns 2x for a pair or 3x for a trio, including when second place is shared. Losing stakes go to the house even if nobody picked the winner. Losing stakes never increase the next duel's payout.

### Casino accounting

Use the supplied set specification for allocation. The physical contents have not been independently counted.

| Denomination | Available | Face value |
| ---: | ---: | ---: |
| 5 | 20 | 100 |
| 10 | 100 | 1,000 |
| 20 | 40 | 800 |
| 50 | 40 | 2,000 |
| 100 | 60 | 6,000 |
| 500 | 20 | 10,000 |
| 1,000 | 20 | 20,000 |
| Total | 300 | 39,900 |

Prefer playable stacks with enough small chips for the game's bets and change. Match each balance exactly using a common inventory. If an exact allocation is impossible, warn the organizer and leave the exchange to them. Keep denominations and digital balances unchanged.

The digital balance is the tournament record. Before each casino game, give each player at zero a single 10-chip credit. Plan denomination combinations for all resulting balances together, respecting the available count of each denomination. During issuance, show the organizer the total value to distribute and one post-credit amount per player. Omit denomination breakdowns and issuance checkboxes. Keep any inventory shortage warning. Issue physical chips for those balances. A player who runs out during the game sits out its remaining hands or draws. After each casino game the organizer opens chip collection. Each player, including the organizer using the same submission screen, groups their chips by denomination, keeps them visible and enters one numeric total on their phone. Only the submitting player and organizer may see that provisional amount. Keep provisional totals off the TV and out of public results.

The organizer sees one table with each player's opening balance, closing amount or pending status, and change from the opening balance. Verify amounts against the stacks as chips are collected. Optional checkboxes mark which stacks have been checked and collected. Unchecked boxes do not prevent confirmation. These markers are separate from submitted amounts and do not affect balances. The organizer can correct a count or enter it for a player without device access. Accept zero or a positive whole multiple of five for every physical count, including corrections and early collection. Ask for a recount for other values. A blank entry is missing. Confirm the table once to apply all verified counts as digital balances. The count already includes the opening stack and any entry credit. Do not add it as winnings.

Show the combined closing total for each casino game. In poker, compare it with the total issued after entry credits, including any departing player's collected chips exactly once on the closing side. Warn about a mismatch. Roulette and Blackjack allow changes against the house and do not require equal totals.

### Corrections and transaction history

- In team games and duels, before confirmation, the organizer can undo intermediate actions one at a time in reverse order. Restore the running game state after each undo. No interim action settles bets or changes awards. After confirmation, use the latest-result rule below.
- In casino games, edit an individual count or toggle its collection mark. From review, reopen collection, make the changes and review again. There is no step-by-step undo for the sheet. The latest-result rule still applies to the confirmed settlement.
- The organizer has the final say in disputes, including those involving their own play. This authority does not allow arbitrary balance changes.
- The organizer may undo only the latest result before the next game event starts. Reverse all related awards, debits and payouts together. Restore the state immediately before result confirmation, including any locked bets. A corrected result settles once. If the next event is a duel, the cutoff is the start of play. Opening betting, closing it and revealing the bets all precede that cutoff. A confirmed no-play outcome closes the window immediately. For other games the cutoff is team start or chip issue. Skipping an introduction does not close the window. Preserve published assignments after a correction.
- If the upcoming duel already has bets, cancel every bet on that duel and refund each stake once before reversing the preceding result. This also applies to locked bets already shown on TV. Keep the original bets on the preceding duel locked for its corrected settlement. After correction, reopen betting on the upcoming duel with no picks carried over. Previously revealed picks may already be known to spectators.
- If the organizer mistakenly confirmed a fully absent group, undo only the refunds triggered by that confirmation. Restore the original locked stakes without asking spectators to bet again. Preserve any earlier independent refunds.
- No manual balance adjustments are permitted. Confirming a physical casino count is a specific settlement step, not a general balance editor.
- Players can see only their own transaction history. The organizer can see all transaction histories. This access must not reveal anyone else's open bets before betting closes. The TV still shows the current duel's bets after closing.

## Participant interface

After registration use one dynamic screen without tabs. Reserve persistent feedback for connectivity, errors and retry actions. Changes to the screen communicate the current state. During ordinary play show the player's avatar, nickname and available balance. Hide rank and rank changes on phones during play. The automatic TV standings reveal positions. Tapping the balance opens private transaction history with the reason, signed change and resulting balance for each entry. Before the start, offer nickname and avatar editing through a separate profile control with a chevron. Keep the balance and edit targets independent. Omit statistics and other players' profiles.

| State | Participant device |
| --- | --- |
| Waiting or playing at the table | Personal header and current game |
| Eligible spectator | Current contestants, bet controls and the player's own bet |
| Own duel | Opponents and the necessary game controls, including the integrated stopwatch for Internal Timer |
| Casino chip collection | One numeric field for the player's own closing amount |
| Finish | "Подводим итоги" during awards, then the player's own result |

The TV carries the shared roster, program, rules, team assignments, duel schedule, live scores, full standings, all revealed bets, public results and awards. Do not duplicate those views on participant devices. The organizer retains administrative access.

- To bet, select a contestant's card with avatar and nickname, select an allowed stake and press the button showing the amount. Use “Коэффициент”, “Чистый выигрыш” and “Выплата со ставкой” consistently. Distinguish a preview from an accepted ticket. In both states show what a correct pick would pay, including the stake in the total return only.
- After confirmation, show the pick, stake and potential payout. Offer edit and cancel while betting is open. After closing, keep the player's own locked bet visible. Show the full bet reveal only on the TV.
- For Internal Timer, show the target prominently. Starting the duel enables a personal "СТАРТ" button for every contestant. During the attempt, use a full-screen view with a large "СТОП" button. Only a tap on that button stops the attempt. Hide clocks, rhythmic animation and other timing cues. After the server accepts the stop, show “Замер принят. Результаты — на ТВ.” Keep this acknowledgement through the simultaneous reveal without implying that others are still playing. No player or organizer sees other contestants' progress or a count of completed attempts.
- During the ceremony, show "Подводим итоги" and hide updated balances, rankings, statistics and history across the participant interface. Keep the podium reveal on the TV. Restore access to personal information after the ceremony.

## TV broadcast

The read-only TV automatically follows the organizer's actions. The only manual content override is a temporary view of the current game's rules. Preserve play, betting status and privacy. There is no manual shortcut for the standings or program. Use short sound effects for arrivals, draws, betting close, result reveals and awards.

### Registration and introductions

- Display "Jingle Bets" with the subtitle "Новогоднее казино", the registration QR code, registered count, avatars and nicknames. Animate each new arrival briefly.
- When the tournament starts, play a 5 to 7 second opening with the Jingle Bets logo, actual participant count, "9 игр · 1 победитель" and the 50-chip starting balance. Transition directly into the first game introduction.
- Introduce every game with its title, a themed illustration, concise rules and available rewards. The organizer advances after explaining the game.
- Animate the team assignments already calculated by the app, then show both rosters. Preserve balance-based assignments for Minesweeper and Bounce Pong.
- Before a series of duels, show every pair and trio in playing order. Introduce each group as its betting window opens, unless betting is skipped.

### Bets and results

- While betting is open, show the opponents' avatars, nicknames, pre-betting balances, win award, payout multiplier, betting status and number of confirmed bets. Keep bettors, picks, individual stakes and the total staked private until closing.
- At closing, animate bets into groups under the selected opponents. Show each bettor's avatar, nickname and stake. While waiting for the organizer, show “Ожидаем старта” with the current pair or trio payout multiplier. When a technical result is reopened, show “Проверка результата” without a start prompt or multiplier. Play starts on the organizer's separate command.
- After the organizer confirms a duel, automatically animate the winner, show awards, winning and losing bets and the resulting balance changes, then show the standings subject to the ceremony rules. Wait for the organizer to press "Следующая дуэль" before advancing to another group.
- Show updated standings after every duel and game except for the final standings held for the ceremony. Display all ranked players at once in two columns, with rank, avatar, nickname, balance and changes in balance and rank. During play, assign the same rank to equal balances and use consecutive ranks for distinct balances. For example, 90, 90 and 50 rank first, first and second. This display order does not change the group draw or final podium rules. On the first table show each player's rank, balance and chip change from 50 without a rank arrow. From the second result onward compare against the immediately preceding confirmed result. Put ↑1 or ↓1 directly after the place number when the rank changes, using the actual number of positions gained or lost. Leave this space empty for an unchanged rank. Keep the balance and its change together on the right. Each settled duel, team game or casino game counts once. Viewing the standings or placing a bet does not reset the comparison.

### Awards ceremony

- After the last game, only the organizer's administrative view can show the updated standings until the ceremony is complete. Apply this restriction to the TV and participant devices, including after a refresh or reconnect. Keep unrevealed places and rank changes hidden.
- An early finish may follow an already published result. The organizer need not designate a game as the last in advance. Apply the ceremony restrictions from the early finish onward, even though players may already know the standings.
- Resolve any podium ties before the ceremony. The organizer triggers only occupied places, one at a time. Reveal third, second and first with at least three active players, second then first with two, and first alone with one. Play each reveal for 10 seconds. After third or second, wait for the organizer to trigger the next place.
- After the 10-second first-place reveal, automatically show the podium for 15 seconds. Then publish the complete final standings on the TV without another organizer action. Each phone shows only the participant's own result.

### During play

| Game | TV content |
| --- | --- |
| Rum Pong | Team rosters and awards |
| Internal Timer | Opponents and target only. Hide elapsed time and individual start and stop states until everyone finishes. Reveal results together. |
| Card Roulette | Betting options and payout multipliers |
| Minesweeper | Scores, active team, turns and scouting requests remaining |
| Air Hockey | Opponents, revealed bets and individual match results in a trio |
| Blackjack | Short rules, allowed stakes and payouts |
| Bounce Pong | Scores, active team and shared remaining cups by value |
| Memory | Opponents, starting player and revealed bets |
| Texas Hold'em | Hand rankings and betting rules |

## Game rules

The schedule and amounts above incorporate the later roster and scoring decisions. The procedures below retain the earlier guide where unchanged. See [decisions](03_decisions.md) for revisions and the open questions below for unresolved cases.

### Block 1

1. **Rum Pong.** Set up 15 cups per side in a triangle. Alternate single throws and rotate throwers within each team. Remove a cup on a direct hit. Bounces do not count. Clear the other side to win. If the starting team clears first, allow one reply to equalize attempts. Clearing in equal attempts is a draw.
2. **Internal Timer.** The app draws a random whole number of seconds from 10 through 30 inclusive separately for each pair or trio. Everyone in that group shares the target for the attempt. The organizer starts the duel, ending the preceding result's undo window. Each contestant then starts and stops their own timer independently, with no countdown. Measure each interval from that contestant's start. Hold all results even if one contestant finishes before another starts. Players stop by feel with elapsed time hidden. Each gets one attempt. Measure and compare to the nearest hundredth of a second. Reveal the group's results together on the TV only after every competing player has stopped. Rank by absolute error, smallest first. A unique smallest error wins immediately. If absolute errors are equal, leave the readings on TV until the organizer starts a tiebreak. Give only the tied players a new target. Keep all uncontested places fixed and repeat for any remaining ties until every place is decided. No final draw is allowed. Until result confirmation, even after the readings appear, the organizer may restart a failed attempt for just the affected player in the current round, including a tiebreak. Keep the target. Remove the current readings from display and recompute the proposed result when the replacement arrives. Preserve everyone else's valid readings or ongoing attempts, fixed places and locked bets. Ignore a late reading from the replaced attempt. Keep results hidden until all current contestants have valid readings. No manual time entry.
3. **Card Roulette.** Play five draws with a standard 52-card deck. Before each reveal, each player may skip the draw or stake exactly 10 chips on one color, one suit or one rank. Only one bet per player is allowed across all categories in that draw. Skipping leaves the balance unchanged and the player may bet on a later draw if funded. Gross returns are 2x for color, 4x for suit and 13x for rank. A miss pays zero. Replace the card and shuffle after settlement.

### Block 2

4. **Minesweeper.** Each team secretly places four physical mine markers in a 4 by 4 grid of inverted cups, one per mined cell. The two boards require 32 cups and eight markers. Teams alternate playing on the opposing board for 12 regular turns each. The team decides together which cup to lift and whether to open it normally or attempt a defusal. Any teammate may take the initiative, announce the agreed action and then lift the chosen cup. There is no fixed player rotation. Remove the revealed cup from play.

   Each team has three scouting requests for the game. Before a turn, the team may use one request by pointing to a full row, a full column or a contiguous 2 by 2 square on the opponent's physical board. No coordinate labels, spoken coordinates or position entry are needed. The defending team reports the exact number of mines still hidden in that area. The scouting team then plays its turn as usual.

   Keep the boards, mine locations and cup positions physical. The scouting control consumes one request for the active team without advancing play. Disable scouting after use for that turn, at zero requests and throughout Mini Minesweeper.

   Use "Безопасно" (+1), "Взрыв" (-2), "Разминировано" (+2) or "Ложная тревога" (-1) to record each reveal. Update the score and remaining turns, then pass play to the other team or resolve the completed pair of turns. Score each reveal according to the action announced before lifting the cup. These points determine the team result only. They can be negative.

   Disable "Взрыв" and "Разминировано" when no mines remain on the target board. When all remaining cups hide mines, disable "Безопасно" and "Ложная тревога". Reject impossible outcomes without consuming a turn. Correct a mistaken entry with undo.

   | Declared action | Safe cup | Mine |
   | --- | ---: | ---: |
   | Open | +1 | -2 |
   | Defuse | -1 | +2 |

   If the teams are level after 12 turns each, give each team one more turn. Repeat until one team leads after equal turns. A lead halfway through an extra pair of turns does not end the game. The game requires a winner.

   **Mini Minesweeper.** If both boards run out while tied, each team secretly hides one mine under one of four cups. Start each fresh layout at 0 to 0 with no scouting. Keep the same points per action. After both teams have played one turn each, the higher score wins. If tied with both mines still hidden, keep the score and remaining cups and play another pair of turns. If tied with both mines revealed, restore four cups per side and secretly hide one mine on each side again. Repeat until one team wins.
5. **Air Hockey.** Put an upside-down cup at the center of the table. Players start at opposite short ends with uninflated balloons and may move and aim their balloons from any side of the table. Neither player nor balloon is restricted to one half. On the signal, each inflates their balloon by mouth and releases air from it to move the cup. Players may reinflate as often as needed. The first to send the cup off the opponent's short end wins. There is no time limit. Replay a tied pair until someone wins.

   If the cup falls off a long side, return it to the center and continue. If a balloon bursts, pause, replace it and preserve the cup position. Both players resume with uninflated balloons.

   Touching the cup with a hand or balloon and blowing directly on it by mouth are fouls. On a player's first foul, warn that player and restore the cup to its previous position. A second foul by that player loses the match.

   Resolve absences before starting. Fix the remaining contestants and multiplier at the start, including for all replays. If someone leaves during play, the organizer still selects a winner for each remaining match, including any technical wins.

   For a trio listed as A, B, C, play A against B, B against C, then C against A over one shared cup. Show the next pair and let the organizer select the winner. Finish all three matches even if one player has already won twice. Rank players by wins.

   If everyone wins once, keep the three results on TV until the organizer selects “Переиграть круг”. The organizer can undo the last entry until then. Starting the replay clears that round and its undo history. Repeat the same order until one player wins twice. Only the decisive round counts for the 40, 20 and 0 awards.

   Each spectator may place one bet on the overall winner before the first match. There are no separate bets on individual matches or replays.
6. **Blackjack.** Play five hands at one table. Before each deal, each player may skip that hand or stake 10 or 20 chips from their balance. Skipping costs nothing and does not prevent joining a later hand. The organizer deals all five hands and may play a personal hand. The house has a separate hand and chip bank. Only the organizer's personal bets affect their tournament balance.

   Deal two cards to each participating player and two to the house. All player cards, including hits, are face up. Only the second house card is face down. Nobody, including the organizer, looks at it until all players have finished. Play clockwise. Each player completes their turn before the next player acts. Face cards count 10, aces 1 or 11. Hit or stand. Busts lose immediately.

   Reveal the hidden card, then draw for the house below 17 and stand on all totals of 17 or more. Beat the house or survive a house bust for a 2x return including the stake. Equal totals refund the stake. All 21s are equal. No splits, doubling or insurance. After each hand, collect every card and reshuffle both full decks together.

### Block 3

7. **Bounce Pong.** Set up one shared field of 20 cups in four rows of five. Each cup is worth 1, 2, 3 or 5 points, from the nearest row to the farthest. Both teams throw from the same side and may aim at any remaining cup. Alternate single throws and rotate players within each team. A hit requires exactly one table bounce before the ball lands in a cup. Award the row value to the throwing team and remove the cup for both teams. Disable that value for everyone when its fifth cup is gone. A miss consumes the turn and leaves the field unchanged.

   The first team to reach or exceed 28 wins immediately. Count the full hit and go straight to review without a reply, regardless of remaining cups or turn counts. The field holds 55 points, so the opponent can score at most 27 once a team reaches 28. No draw, refill or tiebreak is possible.
8. **Memory.** A pair or trio shares one face-down grid of 20 cards in four rows of five, with ten ranks appearing twice each. Shuffle before each game. Resolve absences before the organizer starts play. At that point the app fixes the contestants and betting multiplier and draws the first player from that group. If someone leaves during play, the organizer assigns places for the same group, including the departing player. This also applies during Mini Memory. Players take turns revealing two cards. Keep a matching pair and play again. On a miss, turn both cards back in place and pass to the next player. When all ten pairs have been collected, rank players by pairs won. If two players share second place, split their awards without replaying.

   **Mini Memory.** For a 5-5 pair or two players tied for first in a trio (5-5-0 or 4-4-2), only those two players play a fresh board of three pairs (six cards) under the same matching rules. The first to collect two pairs wins. Keep third place fixed in a trio. Settle all bets before poker.
9. **Texas Hold'em.** One table, one full 52-card deck, five no-limit hands. No blinds or antes. All accumulated chips are available, with no borrowing. The organizer deals all five hands. Track only who acts first. When issuing chips, draw the first player for the opening hand once from the active participants. Show that name to the organizer and on the TV. Rotate the first action clockwise at the table for subsequent hands. The same player acts first on every betting round of that hand. If they have folded or gone all-in, start with the next player clockwise who can act. There is no decision clock or automatic action for taking time.

   Deal two private cards each. Bet preflop and after the flop, turn and river. Burn one card face down immediately before dealing each of the flop, turn and river. Check or open from 10, then call, raise or fold when facing a bet. A raise must cover the last full raise except for a short all-in. A checked-through empty pot still counts as a hand.

   The last remaining player wins without showing. Otherwise compare the best five cards from the seven available, including the option to play the board. Return unmatched excess and award each side pot only among players who covered it and remain in contention. Split each pot separately among its tied winners in units of 5. Give each winner an equal whole-unit share, then distribute any remaining 5-chip units one per winner in turn order, starting from the hand's first position and moving clockwise. Include eligible all-in winners. A change in folded contributions alone does not create a new side pot. If two or more players covered a pot but all of them are marked as folded, highlight those names and ask the organizer to check the entries. Show no payouts until corrected.

### Final standings

Normally finish after poker. End poker early if one player holds all chips still in play. The organizer may also end the tournament after any completed game in the program. For a duel game, finish all its groups first. An introduction, a published schedule or one or more skips keep the finish option open until the [next game actually starts](#tournament-controls). Skips alone do not qualify a tournament for finishing. In all cases, rank active players by their chip balances at the finish. Award each occupied podium place to one active player. The organizer ends the tournament before withdrawing the entire roster. A zero-player ceremony is outside the event scope. Use the length estimate only for ties affecting a podium place. Players with equal balances outside the podium share their place. Number the remaining places consecutively, for example 1, 2, 3, 4, 4, 5.

Before ending the tournament, show a warning about the consequences and require explicit organizer confirmation. The organizer may reopen from awards only before starting the first occupied place reveal. Once that first reveal starts, the finish is final. On reopening, restore the state immediately before finishing, including the position in the program, balances, results and skipped games. Reopening must not repeat any settlement.

For each contested podium place, the organizer announces a length in centimeters. Contenders take turns extending a measuring tape without seeing the scale. Enter the target and each reading to the nearest millimeter in centimeters. Accept a comma or decimal point and at most one decimal place. Show the contender's name and length and require confirmation before saving a measurement. To correct a saved mistake before the first reveal, reopen the tournament and start the tiebreaks again. The organizer may announce each absolute error immediately after the attempt. The smallest absolute error wins that place. If several players share the smallest error, only those players repeat with a new target until one wins. Keep settled places and chip balances unchanged. If another podium place is still contested, resolve it among the remaining eligible players.

## Proposed checks

- Open reset as the organizer and cancel. Nothing changes. Confirm in a separate test run while a bet is open. All connected screens return to registration or the empty TV lobby. The old history is inaccessible. The same links still work and the other tournament keeps its roster and results.
- Delay a registration across a reset. Reject the old request. Register again and retry the original reset after a lost response. The new participant and single opening credit must survive.

- As organizer, open the current guide during a duel, expand it, preview a later game and dismiss it. Preserve the betting window, ticket, draft input and TV scene. Verify all nine guides are reachable and an ordinary player has no guide control. Activate the TV shortcut for the current game and check that only the public rules appear. Returning from rules preserves play and the public disclosure boundary.

These examples define expected behavior. See the [implementation plan](07_implementation_plan.md) for staged proof.

- A disconnected spectator sees stale data and cannot bet. After reconnecting to a closed window, no pending input is sent. Stop an already running timer offline. Accept that reading once on the same attempt and reject it after a restart.
- Skip an introduction without losing the previous correction. Publishing groups still permits a skip. Opening betting prevents skipping but allows correction until play or confirmed absence.
- With two active players, reopening is possible before second place and blocked when second begins. With one, the cutoff is the first-place trigger. Recover after podium playback and publish once without a manual action.

- Register one player via the TV QR code and another via a link. Both appear immediately. Reject a duplicate nickname. Removing a pre-start entry excludes it from the initial draw.
- Reopen the app on the original device with a bet pending. The same player and bet return without an extra 50 chips or another debit. In a new browser profile, request the same player. Access requires the organizer's approval. Check that recovery preserves the existing player and grants no second credit. Verify rejection, reload, approval, competing requests and old-browser revocation. A repeat organizer visit requires the matching secret and an explicit action to transfer control.
- The organizer starts after reviewing the roster. A new registration through the same player link during Internal Timer is pending until approved. Approval gives the player 50 once. They can immediately stake 10 on an open pair. A winning pick leaves 60 for Card Roulette. They play no Internal Timer duel. Restoring a withdrawn player with 35 retains 35.
- A player's battery runs out during a team game. Keep the player on the team, apply the earned award and restore the updated balance on reconnection. Do not record a forfeit.
- Two players cannot hold the same avatar. Allow a change to a free avatar before the start and reject nickname or avatar edits after the start.
- With 50 chips, preview a 20-chip pair bet as 20 potential profit and 40 total return. On confirmation, show 30 available privately. On closing, show both sides' bets on the TV and only the player's own pick and amount on their phone. After a win, personal history shows the debit to 30 and the credit to 70. Another player cannot open the bettor's profile.
- Start the duel. A starts and finishes while B has yet to start. Neither device nor the TV may show A's result. B's later start measures only B's own interval. Reveal both once B stops.
- With four eligible spectators and three accepted bets, show 3 of 4 and reveal the one outstanding nickname when the organizer expands the list. Editing a stake must not expose its value. Cancelling changes the count to two. With all bets in, offer no empty list. With 14 outstanding spectators, all 14 names are accessible without scrolling the close button away. Closing needs no extra confirmation.
- Check the organizer's own bet and the pinned close action for overlap. A personal timer tap must not trigger an administrative action. Verify that chip allocations sum to each issued balance and never exceed shared inventory.
- Tapping outside the timer button leaves the attempt running. Pressing "СТОП" shows the waiting state without an elapsed time while another player is still running.
- Reconnect during awards. The phone shows only the waiting message while the TV reveals each place. After awards, the player sees their own result and history, and the TV shows the final standings. An early finish after published standings requires no advance flag.
- With 16 ranked players, the TV shows all 16 in two columns. Verify the team animation ends on the assigned rosters. A temporary rules view must preserve the active team and score.
- Two spectators each start at 50. They stake 10 and 20 on opposite players. The TV shows a count of two. Neither the TV nor the rules view discloses the open stakes. No manual standings or program action is available. Closing reveals both picks and stakes. If the first pick wins the pair, show changes of +10 and -20 and balances of 60 and 30 before the next duel.
- Start with 13 registered players. The opening shows 13 players, nine games, one winner and 50 starting chips for 5 to 7 seconds before the first game introduction. Muting must preserve the visual cues.
- A spectator moves from 50 to 60 and then to 80 after two consecutive winning bets. If their rank changes from sixth to fifth to third, the second update shows +20 chips and a gain of two places. The phone shows 80 without a rank. The TV reveals third place on the automatic standings screen.
- Confirm the last game and resolve any podium tie. Check that the organizer sees the final order while a TV standings request and a reconnected player cannot reveal it. Trigger third place and wait past the animation. Second stays hidden until the organizer triggers it. Repeat for first, then show the podium and verify the complete table becomes available to everyone after the ceremony.
- Check that the organizer can play and manage the game in one interface. A player cannot administer the tournament. The TV link cannot submit a bet or change a result.
- With 13 players, form teams of six and seven for the team game, then five pairs and one trio for the duels. A player starting a block 2 duel at 50 ends at 90 after a win.
- With 13 players numbered from the top, a trio at positions 5, 6 and 7 allows the order (12, 13), (10, 11), (8, 9), (5, 6, 7), (3, 4), (1, 2). A trio starting at position 4 would leave three players above it and is invalid.
- If the player initially in position 8 moves to the top after winning a spectator bet, they still play against the player originally in position 9 in this example. The organizer cannot swap them.
- With 13 players holding 100 each, the smallest possible team balance gap is 100 (600 versus 700). An exact match is not required when impossible.
- If the six-player team starts a pong game, the seventh pair of throws is its first thrower against the seven-player team's seventh thrower.
- In Minesweeper, the same teammate may lift two successive cups for their team after a collective decision and a declaration on each turn. A declaration after seeing the contents is too late.
- On the first Minesweeper turn, scout once. Two requests remain and the same team still plays. Record a successful defusal. It earns 2 and passes the turn. Undo the defusal to return to the same turn with two requests. Undo scouting to restore all three.
- Point at a row that originally held two mines after one has been revealed. The defending team reports one. The organizer taps “Разведка” once without entering a position or a mine count. The team still lifts a cup that turn. No second request is allowed on the same turn and no fourth request is allowed in the game.
- After 12 turns per team, four cups remain on each board. A tie can therefore require up to four extra pairs of turns before mini Minesweeper.
- Opening a safe cup, opening a mine, attempting to defuse a safe cup and defusing a mine score +1, -2, -1 and +2 respectively. The four turns net zero game points.
- If the main boards end level, a safe opening for one team and a successful defusal for the other give the latter a 2 to 1 win in the first pair of mini turns.
- If both teams first open safe cups, each side keeps three cups in place. If both then defuse their mines, the teams are still level and each side sets up four cups with one hidden mine again.
- If one team opens its target mine and the other defuses its target mine, the second wins (+2 versus -2). Revealing both mines alone does not trigger a reset.
- After a tied first pair of successful defusals in Mini Minesweeper, both teams have four new targets and zero points. Undo the second defusal. Expect the first team to have two points and three safe cups left to play. The second team still faces four cups with one hidden mine.
- After a winning Minesweeper turn, exclude a teammate. Undo once to restore eligibility and keep the winner in review. Undo again to restore the board counts, score, scouting state and turn before the winning action. No chips move.
- If the first team takes the lead on its first extra turn, the second still gets its reply. If the scores are then equal and cups remain, play another pair of turns.
- If the cup falls off the end defended by player B, player A wins. No second win is required. A fall off a long side returns the cup to the center without a win. A burst balloon instead preserves the cup position.
- In Rum Pong select team A, exclude one player, then undo once. Expect team A and no exclusions. Undo again and expect no proposed winner. The teams and opening side remain unchanged throughout. Neither undo changes a balance.
- A Rum Pong draw entered without a throw log awards 20 to each eligible player on confirmation.
- Draw once for a pair and again for the following trio. Each draw applies to all players in its own group. Independent draws may coincide.
- Accept both 10 and 30 seconds as timer targets. Never draw a target above 30. A stop at 31.01 against 30 is valid and has an error of 1.01 seconds. For a target of 17, keep 16.80 hidden while the opponent is running. After the opponent stops at 17.30, reveal both results together. Errors of 0.20 and 0.30 put the first player ahead.
- In Bounce Pong, three 5-point hits by one team and two by the other exhaust that row for both teams. Reject another 5 without changing the turn. Undo the fifth hit to restore one shared target, the previous score and the active team.
- A score of 25 does not end play. At 25 to 20, a 3-point hit on the first throw of a pair makes it 28 to 20. Go straight to review with cups left. Reject any further throw, including a miss, without changing state. Undo the winning hit before confirmation to restore 25 to 20, the 3-point cup, turn counts and the active team.
- At 27 to 27, only one 1-point cup remains. Hitting it ends play at 28 to 27 even on the first throw of a pair. Do not record a fictitious miss.
- In a separate game, a 5-point hit from 26 on the second throw of a pair ends play at 31. Count the full value and skip the reply.
- In Bounce Pong at 24 to 24, a 1-point hit followed by a 2-point hit makes the score 25 to 26. Keep playing. Neither team has reached 28.
- After the winning Bounce Pong hit, mark a teammate as a nonparticipant. Undo once to restore their eligibility while keeping the result in review. Undo again to restore the shared field and the winning team's turn before the hit. Neither undo changes a balance.
- With a 15-second target, 14.90 and 15.10 both miss by 0.10. If the third player records 15.00, that player keeps first place while the other two replay for second and third.
- After two Air Hockey trio matches, undo both winner entries in reverse order. Restore the initial match standings, preserve the locked bets and make no payouts.
- At one win each, undo the third match and re-enter it. Start another round. Undo cannot cross the restart. Repeat the tie, then play a decisive round. Keep the same bets throughout and make one settlement.
- Enter only first place and two tied runners-up for a Memory trio. On confirmation, award 80, 20 and 20 without requiring card counts.
- Save a Memory result with A first, then another with B first. Undo once to restore A's result, then again to clear the draft. Keep the same starter, contestants, locked bets and balances.
- In Memory, finding the first matching pair earns another turn. It does not win the duel.
- In Air Hockey, aiming from the other half is legal. Touching the cup with the balloon is still a foul.
- If three Air Hockey players start at 50 each and place first, second and third, their balances become 90, 70 and 50 before any other events. The total award is 60.
- For an Air Hockey trio, if A beats B, B beats C and C beats A, all three have one win. Replay all three matches. If the next round ends with two wins for B, one for A and none for C, award B 40, A 20 and C 0. Settle bets on B as the winner only once.
- From 50, confirming a bet of 20 leaves 30 available. Changing only the pick leaves 30. Reducing the stake to 10 leaves 40. Cancelling restores 50. None of these changes reveals the stake to other players before closing.
- The organizer cannot inspect other bets while betting is open. After closing, reject a late edit or cancellation. If both spectators bet 10 on the losing player and nobody backs the winner, the house keeps 20 without increasing the next payout.
- From 50, a 20 bet in a pair leaves 70 on a win or 30 on a loss. The available balance stays at 30 throughout any tiebreak. In a trio a correct pick leaves 90. A repeated result must not pay twice.
- At 5-5, Mini Memory decides the pair's 80 and 0 awards. A correct 20 bet returns 40.
- At 4-4-2 or 5-5-0, the Mini Memory winner receives 80, the runner-up 40 and the third player 0. At 4-3-3, award 80, 20 and 20 immediately. In either case a correct 20 bet returns 60 because the original group was a trio.
- A player with 50 may skip all five roulette draws and finish with 50. After skipping the first draw, the player may bet 10 on hearts in the second. A second pick on red in that draw is invalid. A heart leaves 80, any other suit leaves 40.
- If a teammate stepped away after participating, a block 2 team win pays 40. A teammate marked as a nonparticipant receives zero. Neither case changes the team roster.
- A 20 stake from 50 leaves 30. Postponement restores 50 once. A fresh 20 bet on A in a pair locks before B withdraws. When A wins by forfeit, the bettor finishes with 70.
- Two spectators start with 50 each and stake 20 on opposite players in a pair. B forfeits while betting is open. Close betting immediately, reject further edits and settle once. A's backer finishes with 70 and B's with 30.
- If a spectator leaves with the same bet still open, refund it and preserve 50. If the bet was locked and wins, preserve 70 after settlement. Do not rank that player while withdrawn.
- Three spectators start with 50 each and bet 20 on A, B and C respectively. C is absent and the trio plays as a pair. If A wins, the spectators finish at 70, 30 and 50. If nobody is available instead, all three finish at 50. This differs from a Mini Memory tiebreak in a trio where all three played and 3x still applies.
- Compare a direct forfeit from a trio with a pair reduced from a trio. A winning 20-chip ticket returns 60 in the first case and 40 in the second. Losing tickets return zero. A previously refunded ticket stays refunded.
- A player with 50 who participated before leaving a winning block 2 team keeps 90. If restored after the next game's groups are fixed without them, they reappear in the standings with 90 and can bet on others immediately. They join play in the following game.
- If 12 players started and one withdraws, keep existing assignments. The next team game has five and six players. The next duel game has four pairs and one trio if the roster stays at 11.
- A spectator starts with 50 and stakes 20 on A. Confirming A as the pair winner leaves 70. Undoing that confirmation restores 30 available with 20 still committed. Correcting the winner to B leaves 30. The original award to A must also be reversed. Reject undo after the next event starts.
- After confirmation, let the results and standings sequence finish. No new betting window opens until the organizer advances. A single advance introduces the next eligible duel and opens betting. Undo of the previous result remains available until play starts.
- A has secured first. B and C replay for second. C stops and B has a technical failure. Restart B alone. Reject B's delayed old stop, preserve C's hidden reading and keep exactly 20 committed on a 20-chip bet. Reveal B and C together once B finishes and settle once on confirmation. Repeat with C still timing, allowing C to finish uninterrupted.
- With a 17-second target, disclose 16.80 and 17.30. Before confirmation restart only the first player. Hide the results again, reject the old confirmation and keep 17.30. A replacement of 16.70 produces a tie. Keep the readings visible until the organizer starts the tiebreak. Keep bets locked without another debit.
- A spectator stakes 20 from 50. Confirming full absence refunds the stake to 50. Undo returns the balance to 30 with 20 locked. Correcting to a pair win pays 40 once for a balance of 70. A different ticket refunded before that confirmation remains refunded.
- With 500 issued for poker including entry credits, 450 returned at closing and 50 collected earlier from a departing player reconcile. A total of 490 triggers a warning in poker. A 490 total in Blackjack need not match 500.
- After closing bets, show the picks and wait for the organizer to start the duel. Selecting a winner after play leaves balances unchanged until confirmation. Confirming twice must settle only once.
- With no bets placed on the next duel, allow undo before and after betting closes. Reject it once play begins.
- A spectator stakes their last 10 on a pair, receives 20 and stakes all 20 on the next duel. Another spectator stakes 10 from 50 on that next duel. Undo the first result before the next duel starts. Refund both new stakes, then correct the first bet to a loss. The two balances must be 0 and 50, with no bets carried over. Check both open and already revealed bets. Reopening must not refund either stake twice.
- With the complete set, 16 stacks of 150 can each use two 50s, one 20 and three 10s. An aggregate request of 40,000 must raise a shortage warning and leave balances untouched.
- With all counts entered, leave the collection checkboxes clear and confirm successfully. Toggling a checkbox alone cannot supply a missing amount or change the submitted count.
- Accept 0 and 65. Reject 63 on player submission, organizer correction and early collection. Rejection preserves the existing amount, row version, collection mark and balance.
- A player issued 80 enters 60. Only that player and the organizer can see the submission. The organizer counts 65, corrects the entry and sees a change of -15. Keep the digital balance at 80 until confirmation, then set it to 65. Reject a separate manual credit of 15.
- A player cannot inspect a rival's transaction history, even after the TV reveals a bet. The organizer's history view cannot expose that bet before closing.
- A zero balance becomes 10 at casino entry. A correct 10 rank bet returns 130 including stake. If the final physical count is 130, record 130 once. A bust during play earns no second credit in that game.
- In Blackjack the organizer starts with 50 and stakes 20. Their 19 beats the house's 18. Two other players lose 20 and 10. The organizer finishes with 70. The house nets 10 separately. Skipping the next hand leaves the organizer at 70 even while dealing.
- With 16 players, a hand through the river uses 32 private cards, five community cards and three burn cards, leaving 12 in the deck.
- Four players sit clockwise in order A, B, C, D. A acts first and goes all-in. B folds. C and D call with chips left. C acts first on the flop. A remains eligible for the main pot.
- Two winners split 150 into 75 each. Three winners split 100 into 35, 35 and 30 in turn order.
- Three players tied for third target 50 cm and extend 48, 52 and 55 cm. Only the first two replay for third. Once third is decided, the other two share fourth without another attempt. The next lower balance takes fifth. With a 50 cm target, 49.8 and 50.2 are equally close and both beat 50.3.
- After Rum Pong, show updated standings and wait. Skip Internal Timer before it starts. No duel awards are paid. Start Card Roulette manually and reject attempts to skip it after it starts.
- Cancel the finish warning after a completed game and verify the tournament stays open. Confirm the finish, then reopen before the third-place reveal. The same game is complete, skipped games stay skipped, and balances and transaction counts are unchanged. Finish again and start the third-place reveal. Reject reopening from that point onward.
- After the first of several Memory groups, the organizer cannot finish the tournament. After the final group settles, the organizer can finish without poker. Resolve a tie for third by the usual length estimate.
- Poker contributions of 30, 70 and 70 create a 90 main pot and an 80 side pot for the two larger contributors. If the first player wins the main pot and the others split the side pot, distribute 90, 40 and 40. Total chips remain 170. Consulting the tool twice makes no digital balance changes.
- With the same contributions, mark both players on 70 as folded. Flag both names and withhold the entire calculation. After correcting the entries, change the last contribution to 100. Return 30 to that player in addition to the original payouts.
- Two tied players contribute 30 each. Four folded players contribute 5, 10, 15 and 20. The same pair contests all 110 chips. Pay 55 each.

| Required capability | Proposed evidence for acceptance |
| --- | --- |
| Registration and tournament administration | Rehearse with 12 and 16 synthetic players, including an organizer who also competes. |
| Nine physical games with individual standings | Walk through all nine results and compare standings with a manually scored example, including a team event and a duel. |
| Electronic betting and digital chip accounting | Trace a wager from placement through settlement. Compare each balance with the approved rules and confirm a repeated submission cannot double-count it. |
| Physical casino chips | Reconcile a sample physical count with the digital balances before the next game. |
| Live TV, leaderboards and real-time synchronization | Reconcile a confirmed result across the organizer view, public TV and personal balance after reconnecting. Check each view discloses only its allowed information. |

Exclude real money, material prizes, commercialization, long-term maintenance and scaling beyond this event. Use fictional test data only.

## Open requirements

- Validate the full lobby layout and organizer screen density.
- Resolve the [contract gaps](07_implementation_plan.md#dependencies-by-stage) before their respective stages.
