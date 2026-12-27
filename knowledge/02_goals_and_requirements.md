# Goals and requirements

One organizer plays and runs the tournament. The web app handles registration, administration, electronic duel bets, results and individual balances. Players follow their own balance on their devices. The TV shows the live competition and standings. All nine games take place in person.

## Program

Play in order, one game at a time. Each block starts with a team game, continues with sequential duels and ends with a casino game. There is no round countdown. Only the stopwatch challenge uses a time target.

| Block | Team | Duel | Casino |
| --- | --- | --- | --- |
| 1 | 1. Beer Pong | 2. Internal Timer | 3. Card Roulette |
| 2 | 4. Cup Bowling | 5. On the Edge | 6. Blackjack |
| 3 | 7. Bounce Pong | 8. Memory | 9. Texas Hold'em |

Use two teams as equal in size as possible for 12 to 16 players. Draw teams at random for Beer Pong. Regroup for each later team game to keep total chip balances roughly equal. Pair neighbors in the standings for duels. With an odd count, form one group of three in each duel game. A zero balance does not prevent team or duel participation. Players can decline or substitute drinks without affecting their scores.

| Players | Team sizes | Frames per team | Duel groups per block |
| --- | --- | ---: | --- |
| 12 | 6 and 6 | 6 | 6 pairs |
| 13 | 6 and 7 | 7 | 5 pairs and 1 trio |
| 14 | 7 and 7 | 7 | 7 pairs |
| 15 | 7 and 8 | 8 | 6 pairs and 1 trio |
| 16 | 8 and 8 | 8 | 8 pairs |

## Individual balances

Start each player at **50** fictional chips. All amounts below already include the factor of 10. Game points, targets, hand counts and payout multipliers stay unchanged.

| Per player | Blocks 1 and 2 | Block 3 |
| --- | ---: | ---: |
| Team or duel win | +40 | +80 |
| Draw where allowed | +20 | +20 |
| Loss | 0 | 0 |
| Allowed spectator stakes per duel | 10 or 20 | 10, 20, 30 or 40 |

Every winning teammate receives the full award. Cups, frames and pairs determine the result only. Casino games use the players' own balances and pay no extra placement award.

### Spectator bets

Before each duel starts, spectators may each place one electronic bet on its winner. No bets on one's own duel, team games or casino games. There is no cap on the number of eligible duels a spectator can back. Settled returns can fund the next bet.

The return **includes the stake**. A correct pick returns twice the stake in a pair or three times in a trio. A wrong pick loses the stake. A drawn duel refunds it. Partial ties in a trio still need a rule.

### Casino accounting

The digital balance is the tournament record. Before each casino game, give each player at zero a single 10-chip credit. Issue physical chips for the resulting balances. A player who runs out during the game sits out its remaining hands or draws. Count and collect physical chips after each game and reconcile the digital balances before continuing. A closing count already includes the opening stack and any entry credit. Do not add it as winnings.

## Game rules

The schedule and amounts above incorporate the later roster and scoring decisions. The procedures below retain the earlier guide where unchanged. See [decisions](03_decisions.md) for revisions and the open questions below for unresolved cases.

### Block 1

1. **Beer Pong.** Set up 15 cups per side in a triangle. Alternate single throws and rotate throwers within each team. Remove a cup on a direct hit. Bounces do not count. Clear the other side to win. If the starting team clears first, allow one reply to equalize attempts. Clearing in equal attempts is a draw.
2. **Internal Timer.** Announce a new target in seconds for each mini-round. Players start together, hide their stopwatch displays and stop by feel. Each gets one attempt. The smallest absolute error wins a point. Equal errors score no point in a pair. First to two wins, with at most three mini-rounds. At the limit compare wins and allow a draw if level.
3. **Card Roulette.** Five draws from a standard deck. Before each reveal, stake exactly 10 per selected outcome. Gross returns are 2x for color, 4x for suit and 13x for rank. A miss pays zero. Replace the card and shuffle after settlement. The guide describes a single pick per player. Confirm the pick limit before implementing it.

### Block 2

4. **Cup Bowling.** Roll a tennis ball at ten inverted cups on the floor. Alternate teams. One player takes up to two rolls per frame. Remove fallen cups between rolls, reset after the frame and rotate players. Score 0 to 9 by count, 12 for a spare and 15 for a strike. Higher total wins, equal totals draw. Each team plays as many frames as the larger team has players. One player on the smaller side plays twice.
5. **On the Edge.** From a fixed line, take turns rolling the same ball toward the far table edge. Measure from the resting contact point to the edge, then remove the ball. Closest wins. A fall loses to a ball on the table. Repeat a tied mini-round or one where all fall. First to two wins, no draw.
6. **Blackjack.** Five hands at one table with two decks and a shared dealer. Stake 10 or 20. Deal two cards each, one dealer card hidden. Face cards count 10, aces 1 or 11. Hit or stand. Busts lose immediately. Dealer hits below 17 and stands on all 17s or higher. Beat the dealer or survive a dealer bust for a 2x return. Equal totals refund the stake. All 21s are equal. No splits, doubling or insurance.

### Block 3

7. **Bounce Pong.** Set 12 cups per side in four rows of three, worth 1, 2, 3 and 5 from nearest to farthest. Alternate teams and rotate throwers. Require exactly one table bounce. Score and remove a hit cup. At 25 or more out of 33, complete the pair of throws. Higher score wins. If tied, continue in equal turns until one side leads. Use identical replacement targets if needed. No draw.
8. **Memory.** At one table, shuffle ten pairs of matching ranks into a face-down 4 by 5 grid for each duel. Reveal two cards. Keep a match and play again, otherwise turn them back in place and pass. Most pairs wins when all are collected. A 5-5 split is a draw. Settle all bets before poker.
9. **Texas Hold'em.** One table, one full 52-card deck, five no-limit hands. No blinds or antes. All accumulated chips are available, with no borrowing. Deal two private cards each. Bet preflop and after the flop, turn and river. Check or open from 10, then call, raise or fold when facing a bet. A raise must cover the last full raise except for a short all-in. A checked-through empty pot still counts as a hand.

The last remaining player wins without showing. Otherwise compare the best five cards from the seven available, including the option to play the board. Split identical winning hands. Return unmatched excess and award each side pot only among players who covered it and remain in contention.

### Tournament winner

Highest final balance after poker wins. End poker early if one player holds all chips. Tied leaders estimate a target length by pulling out a measuring tape without seeing the scale. Smallest absolute error wins. A repeat tie is unresolved.

## Proposed checks

These are paper examples for review, not verified software behavior.

- With 13 players, each team gets seven bowling frames. The six-player team repeats one bowler. A strike and a spare score 27 game points. A winning player starting at 50 ends at 90 in block 2.
- From 50, a 20 bet in a pair leaves 70 on a win, 30 on a loss or 50 on a draw. In a trio a correct pick leaves 90. A repeated result must not pay twice.
- A 5-5 Memory draw awards 20 each and refunds spectators. A decisive result awards the winner 80.
- A zero balance becomes 10 at casino entry. A correct 10 rank bet returns 130 including stake. If the final physical count is 130, record 130 once. A bust during play earns no second credit in that game.
- Poker contributions of 30, 70 and 70 create a 90 main pot and an 80 side pot for the two larger contributors. Total chips remain 170.

| Required capability | Proposed evidence for acceptance |
| --- | --- |
| Registration and tournament administration | Rehearse with 12 and 16 synthetic players, including an organizer who also competes. |
| Nine physical games with individual standings | Walk through all nine results and compare standings with a manually scored example, including a team event and a duel. |
| Electronic betting and digital chip accounting | Trace a wager from placement through settlement. Compare each balance with the approved rules and confirm a repeated submission cannot double-count it. |
| Physical casino chips | Reconcile a sample physical count with the digital balances before the next game. |
| Live TV, leaderboards and real-time synchronization | Observe the same result on the TV, organizer and player devices. Check a reconnect against the latest confirmed standings. |

Exclude real money, material prizes, commercialization, long-term maintenance and scaling beyond this event. Use fictional test data only.

## Open requirements

- Review the program with the owner. Confirm the roulette pick limit, trio placements, partial ties, tied estimates, dealer rotation and indivisible pot remainders.
- Decide how to break ranking ties for pairings, select the trio and repeat bowler, manage turn order in unequal teams and resolve disputed results.
- Define betting cutoff control, stake reservation, edits, cancellation, voids, corrections and discrepancies in physical counts.
- Decide organizer privileges while playing, registration access and what each screen may reveal.
- Agree on UI language, screen flows, latency expectations, connectivity loss and recovery before selecting an architecture.
