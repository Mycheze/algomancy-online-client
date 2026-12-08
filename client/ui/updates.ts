/*
 * RECENT UPDATES — the changelog on the home page, one line per push.
 *
 * The owner, 2026-09-23: "a little area on the homepage, above the footer …
 * a 'recent updates' log that shows what's been added/fixed/changed with each
 * new push". Every push that reaches algomancy.online adds an entry at the TOP
 * of `UPDATES`, in the same commit as the change it describes (CLAUDE.md §
 * Deploy, "Every push players can see gets an update line") — not
 * reconstructed afterwards.
 *
 * WHAT AN ENTRY IS. One or two plain sentences a player would care about, the
 * length of a short tweet (`MAX_UPDATE_CHARS`). Say what changed for someone
 * playing, not how: no ruling numbers, no ticket ids, no file names. A push
 * with nothing a player can see (a test, a ledger row, a deploy script) gets
 * no entry. A push that does three unrelated visible things can take three.
 *
 * `323-recent-updates.test.ts` holds the list to that shape: newest first, a
 * real date not in the future, a known kind, and short.
 *
 * Drawn by the home screen only: `updatesHtml` is the whole band (a
 * `section.updates` with its heading), `updatesListHtml` the list alone, for
 * a sheet that has a heading of its own (docs/24's Updates sheet, opened from
 * the home's bottom bar). `updatesUnseen()` is that button's "N new" badge
 * and `markUpdatesSeen()` is called when the list is OPENED.
 */
import { esc } from './util.ts';

export type UpdateKind = 'new' | 'fix' | 'change';

export interface Update {
  /** ISO day the push went live, `YYYY-MM-DD` */
  date: string;
  kind: UpdateKind;
  /** plain text — escaped when painted, so no markup */
  text: string;
}

/** a short tweet's worth */
export const MAX_UPDATE_CHARS = 240;

/** how many show before "Older updates" */
export const SHOWN_UPDATES = 6;

const KIND_LABEL: Record<UpdateKind, string> = { new: 'New', fix: 'Fix', change: 'Change' };

/** NEWEST FIRST. Add the next push's line at the top. */
export const UPDATES: readonly Update[] = [
  { date: '2026-12-08', kind: 'fix', text: 'Done deploying no longer asks "are you sure?" when the only thing you could still do is use an ability. It still asks when a card is left to play.' },
  { date: '2026-12-08', kind: 'change', text: 'The room before a game fits the window: its settings show as a short line, as the home already chose them, and the host changes them with Change, which opens them over the table.' },
  { date: '2026-12-08', kind: 'change', text: 'Less extra text on the board: several hover notes are cut to what they name, and the stack no longer says X on a card that prints none. Dropslime reads "Deal 3 damage to Gember (so far)".' },
  { date: '2026-12-07', kind: 'fix', text: 'A drawn game now counts as a draw in your profile, your deck records and your match history, instead of a game with no result. A draw leaves your win streak as it was.' },
  { date: '2026-12-07', kind: 'new', text: 'Draft on the base game alone: set Sets to Base game under More settings on the Draft tab, or in the room. No Light or Dark element is offered or drawn, rematches keep it, and the game counts toward your stats like any other.' },
  { date: '2026-12-07', kind: 'change', text: 'Weekly Challenges from 13 December: your draw step keeps 2 of the cards it draws and puts back only the rest, so a lean deck no longer needs filler. Draw 3 and you put back 1; draw 2 or fewer and you keep them all.' },
  { date: '2026-12-07', kind: 'change', text: 'Building an attack or your blocks, drag a unit onto one of your units in another column and the two swap places, even when both columns are full.' },
  { date: '2026-12-06', kind: 'fix', text: 'When an end-of-turn ability asks you to choose right after deployment, you now see your opponent\'s deployment first, and the end of turn plays out once instead of twice.' },
  { date: '2026-12-05', kind: 'new', text: 'New room formats: draft a cube first with Winston, Winchester, Housman or Grid, or open a Sealed Deck, then build and play. Find them under More formats on the Draft and Constructed tabs, where Single Card Duel now lives too.' },
  { date: '2026-12-05', kind: 'new', text: 'Leagues can now run as open play: no pairings, play anybody as often as you like, and a leaderboard by win rate once you reach the minimum games. League drafts can also choose elements by ranked choice.' },
  { date: '2026-12-03', kind: 'fix', text: 'Rooms: picking a deck far down your deck list no longer throws the list back to the top, and neither does another player readying up.' },
  { date: '2026-12-03', kind: 'change', text: 'Deck builder search: el:deck now counts pips too. A deck whose fire cards need at most two fire pips no longer shows three-pip fire cards.' },
  { date: '2026-12-02', kind: 'new', text: 'Weekly Challenges: "Add a dummy card" puts a face-down filler card in your deck. It can be recycled or discarded but never played, and it never counts in your score.' },
  { date: '2026-12-02', kind: 'new', text: 'Free-for-all, in beta: three or four players in one game. Create a room as usual and share the code. Expect some bugs, and please report anything wrong with the 📝 button.' },
  { date: '2026-12-02', kind: 'new', text: 'A new room screen: everyone sits around a table, the host picks the settings, an empty seat invites a friend, and elements are picked one each, by vote, by the host or at random. It works on a phone too.' },
  { date: '2026-12-02', kind: 'new', text: 'Free-for-all games you finish while signed in show on your profile with your placing, and can be watched again. They stay out of your 1v1 record and the ladder.' },
  { date: '2026-12-01', kind: 'fix', text: 'Game log: a unit played in deployment now gets its own line ("mycheze plays Good Whale.") as it is played, before the line saying it spawns, as spells already did.' },
  { date: '2026-12-01', kind: 'fix', text: 'An arrow from one spell on the stack to another, like a negate aimed at a Fireball, now loops up over the stack and comes down onto its target, instead of a short line lost among the stacked cards.' },
  { date: '2026-12-01', kind: 'change', text: 'The card zoom no longer lists a modded card\'s augments again under its text: each augment is named once, above the ability it adds. Only a graft folded into the card\'s own ability is still named there.' },
  { date: '2026-12-01', kind: 'fix', text: 'Deployment: a card that triggers when you play something, like Unstable Apparition, now shows its trigger above your play on the stack, resolving first. Your play waits beneath it and resolves after, as it does in battle.' },
  { date: '2026-12-01', kind: 'change', text: 'Paying counters (Discharge, Soul Reaver) is now done on the board: every unit you can take counters from gets its own dial, set how many come off each, then press Pay. The bar shows X and what each unit will shrink to.' },
  { date: '2026-12-01', kind: 'fix', text: 'Stasis Sentry: two or more in a battle no longer stack. A spell that costs three or less costs 3 there however many Sentries are out, so a Fireball costs 3, not 6. Other cost raises still add on top.' },
  { date: '2026-12-01', kind: 'fix', text: 'Burst tokens: you can now cast just some of your Fireballs, Poisons or Crystals and pay only for those. After your first pick a button lets you stop, and the rest are erased. Short on mana, you can still cast what you can afford.' },
  { date: '2026-12-01', kind: 'fix', text: 'Paying Discharge\'s counters: the bar now says how many counters are left across all your units, and that the dial sizes one unit at a time. Stopping at X = 0 is no longer the big button.' },
  { date: '2026-11-30', kind: 'new', text: 'New card search: el:fire<=1 finds cards that ask for at most one fire pip, whatever else they cost. It works for every element and with =, <, >, <= and >=, so el:wood>=2 finds the heavy wood cards.' },
  { date: '2026-11-30', kind: 'new', text: 'New deck builder search: el:deck shows only the cards whose elements fit inside the elements already in your deck. A card with no element always fits, and -el:deck shows the ones that would add a new element.' },
  { date: '2026-11-30', kind: 'fix', text: 'A unit you sacrifice to pay for a spell or ability can no longer also be its target. Sacrificial Burst aimed at your own unit now asks you to sacrifice a different one, and Throwing Boulder can no longer throw itself.' },
  { date: '2026-11-28', kind: 'change', text: 'Pass all now lasts for the battle you click it in. Click it during the attack and you get priority back when the counterattack starts, so you can say "done with this battle" and still act in the next one.' },
  { date: '2026-11-28', kind: 'fix', text: 'In a draft, the elements badge on the game toolbar now puts an odd element centred under the pair above it, so three elements make a triangle instead of a square with a gap.' },
  { date: '2026-11-28', kind: 'fix', text: 'A "you may … If you do" trigger on the stack now keeps its "If you do": a Mindspore Fiend with no target reads "If you do, draw a card" instead of promising the draw, and Shoreline Specter\'s life loss reads the same way.' },
  { date: '2026-11-27', kind: 'change', text: 'Watching a replay or a challenge run played before a card changed now says which card changed, since the replay shows today\'s version of it.' },
  { date: '2026-11-26', kind: 'fix', text: 'If you opened a cube event\'s link before logging in, the event page now catches up once you log in, so you land in your draft or your deck builder when it starts without reloading.' },
  { date: '2026-11-26', kind: 'new', text: 'Cube events can now be sealed: instead of drafting, every player opens a pool from the cube (75 cards by default) and builds a deck from it. The host picks the pool size, singleton or two of each, and whether everyone gets the same pool.' },
  { date: '2026-11-26', kind: 'change', text: 'Friends lists now show friends who are on the site first, then the ones you play most, wherever they appear: your profile, a room\'s Invite a friend list, and Send to a friend.' },
  { date: '2026-11-26', kind: 'new', text: 'Your friends list does more: each friend shows your record against them and what they are playing, Watch opens their game, and tapping a name shows your games together with Play buttons that invite them straight in.' },
  { date: '2026-11-26', kind: 'new', text: 'After a game against another player with an account, you can add them as a friend right from the results screen.' },
  { date: '2026-11-26', kind: 'new', text: 'You can block a player from a friend request or a friend\'s card. Their requests stop reaching you, and a request you turn down cannot be sent again for a week.' },
  { date: '2026-11-26', kind: 'fix', text: 'Hovering "battle cards" in a deck\'s stats now says "cards with the Battle icon", instead of a code in curly braces.' },
  { date: '2026-11-25', kind: 'change', text: 'Typed your own username and password into Create an account by mistake? You are now simply signed in, instead of being told the name is taken.' },
  { date: '2026-11-25', kind: 'new', text: 'Build a deck together: press Build together in the deck builder, then invite friends or share the link. Everyone moves cards on one table live and sees each other\'s cursors; your search stays your own. It ends when the deck\'s owner leaves.' },
  { date: '2026-11-24', kind: 'fix', text: 'The column heads in the card search\'s syntax help now start with a capital, like every other table\'s.' },
  { date: '2026-11-24', kind: 'fix', text: 'Card stats\' filters, the Metagame sort, the card browser\'s Grid / List / Text switch and the "Working…" and "Sending…" buttons now start with a capital, like every other button.' },
  { date: '2026-11-23', kind: 'fix', text: 'With a screen reader, an achievement on your profile and in the end-of-game Unlocked list is read by its name alone, without its icon\'s emoji spoken first.' },
  { date: '2026-11-23', kind: 'fix', text: 'Hovering a player\'s element icon now says "favourite element" everywhere, including beside a friend in a room\'s Invite a friend list, where it said nothing before.' },
  { date: '2026-11-22', kind: 'fix', text: 'With a screen reader, the little counts on buttons now say what they count: "Alerts, 3 unread", "Join a room, 2 waiting for you", and the profile\'s "Players, 1 friend request waiting". Before, they ran into the label, like "3Alerts".' },
  { date: '2026-11-22', kind: 'fix', text: 'On the Metagame page, the note under a shared deck\'s export formats now says what it holds the way your Decks page does, and the deck file note mentions the sideboard it includes.' },
  { date: '2026-11-22', kind: 'fix', text: 'In a battle with Swift or Sluggish units, the button after blocks now names the first damage that will be dealt ("To Swift damage", "To normal damage") instead of just "To Damage".' },
  { date: '2026-11-22', kind: 'new', text: 'The end-of-game screen now has a Watch the replay button: it opens the game you just played, from the first move, in the replay viewer. In a best-of-three it appears once the match is over.' },
  { date: '2026-11-22', kind: 'change', text: 'The live draft step is redrawn: the pack sits on top in one row, your hand fans out below it. Tap a card to move it, or drag it to exactly where you want it in either row.' },
  { date: '2026-11-22', kind: 'new', text: 'Drag the cards in your hand into any order you like. It is only how your hand looks to you: the game and your opponent never see it.' },
  { date: '2026-11-22', kind: 'fix', text: 'A live draft made with its elements picked now opens in the room first, with the code to send and Invite a friend, like any draft. Nothing is dealt until you are both in and ready.' },
  { date: '2026-11-22', kind: 'fix', text: 'Rank all seven in the draft lobby now gives you the elements you ranked highest together, no longer a weighted lottery. If you both put the same three on top, you get those three. Chance only breaks ties.' },
  { date: '2026-11-22', kind: 'change', text: 'The Metagame page\'s deck export now calls its second format "Deck file (JSON)", the same name your Decks page and the import box use.' },
  { date: '2026-11-21', kind: 'new', text: 'A deck someone shared on the Metagame page can be downloaded from its Export panel, as a card list or the whole deck file, just like your own decks.' },
  { date: '2026-11-21', kind: 'fix', text: 'Every Rotling that leaves your bin now offers its own pay-1 draw. Two leaving in the same turn no longer share one, because cards that only share a name do not affect each other.' },
  { date: '2026-11-21', kind: 'fix', text: 'Rotling no longer offers its pay-1 draw when a unit it was grafted onto dies. A modded unit and its mods are erased without ever reaching the bin, so "When I leave your bin" has nothing to fire on.' },
  { date: '2026-11-21', kind: 'change', text: 'League trophies on profiles, the League page and a finished cube event are now drawn as the game\'s own icons instead of emoji, so they look the same on every device. A season\'s participants get a medal of their own.' },
  { date: '2026-11-20', kind: 'fix', text: 'On the Metagame list and a shared deck\'s page, a deck\'s win rate is now green when it wins more than it loses and red when it loses more, the same as on your own decks.' },
  { date: '2026-11-20', kind: 'fix', text: 'On a tablet, the deck name at the top of the deck builder now steps down a size as the toolbar tightens, as it was meant to, so more of a long name shows before it is cut short.' },
  { date: '2026-11-19', kind: 'fix', text: 'In Learn to Play, the ▶ button under a slideshow now sits centred like the step buttons beside it. It had been picking up the game board\'s layout because the two shared a name.' },
  { date: '2026-11-19', kind: 'change', text: 'On your profile\'s Players tab, the ✕ beside a friend now asks you to press again before it removes them, so one stray click no longer ends a friendship.' },
  { date: '2026-11-18', kind: 'new', text: 'After a rated game, the end-of-game screen now shows how your rating moved, for example "Live draft rating 1000 → 1020 (+20)".' },
  { date: '2026-11-18', kind: 'new', text: 'In a Constructed or Single Card Duel room, you can now change your deck or card after it is in, until your opponent is ready. Press Change deck, or Change card, beside your name.' },
  { date: '2026-11-18', kind: 'fix', text: 'In a Constructed room, My decks no longer snaps back to the room when your opponent arrives or leaves. Your Decks page, or the deck you are editing, stays open until you press Back.' },
  { date: '2026-11-17', kind: 'fix', text: 'Card stats and the Metagame lists now say "Updating…" and dim the old numbers while a new filter or sort loads. Clicking quickly no longer leaves numbers from the filter you clicked before.' },
  { date: '2026-11-17', kind: 'fix', text: 'After a game played as a guest, the Keep this game? box no longer lets you type a username longer than 20 characters, which was then refused only once you pressed Keep it.' },
  { date: '2026-11-17', kind: 'change', text: 'On the rules review page, deleting a comment, or clicking away from one you are writing, now asks you to press or click again on the page itself instead of opening a browser pop-up.' },
  { date: '2026-11-17', kind: 'fix', text: 'Spellbind now offers only grafts and augments as mods. A card with neither, such as Umbral Decay, can no longer be applied to it, as a judge ruled.' },
  { date: '2026-11-16', kind: 'fix', text: 'In Learn to play, Start over no longer throws away your lesson game on one press: it asks you to press again. So do Client tips only, and Start with another element, when a lesson game is still in progress.' },
  { date: '2026-11-16', kind: 'change', text: 'The bin beside each player\'s name now looks like a real discard pile: up to six of its newest cards overlap a little each, the newest on top, instead of three side by side.' },
  { date: '2026-11-16', kind: 'fix', text: 'In a Single Card Duel room and on the home page\'s Single Card Duel sheet, the "Thirty copies…" line under the heading is now the same small grey note as on the other cards, not full-size text.' },
  { date: '2026-11-16', kind: 'fix', text: 'The Learn to play tip on bringing spell tokens into an attack now describes the new dialog, with Bring all and Bring none, instead of saying the bar asks.' },
  { date: '2026-11-16', kind: 'change', text: 'When one combat or one effect takes both players to 0 or less on exactly the same total, the game is now a draw instead of a loss for the initiative player. In a match, a drawn game counts for nobody and you play another.' },
  { date: '2026-11-15', kind: 'fix', text: 'The card search\'s Printed deck filter now calls the expansion Light & Dark, the name printed on its decks.' },
  { date: '2026-11-15', kind: 'new', text: 'Zoom in on any card, anywhere: middle-click it, or press and hold with a mouse or a finger. It now works in the card search, card stats, the metagame lists, shared decks, your decks, your profile and the lessons, not just at the table.' },
  { date: '2026-11-15', kind: 'change', text: 'After Attack!, the spell tokens that can come along now open in a dialog as cards: click the ones to bring, or use Bring all or Bring none. A counterattack asks the same way.' },
  { date: '2026-11-15', kind: 'change', text: 'A cached card shown beside your hand now wears one small "Cache" chip instead of the "cached" label above it and the turn chip. Hover the chip to see how long you have; the cache itself still shows the turn chip.' },
  { date: '2026-11-15', kind: 'change', text: 'On the game table, the bin now has the wider spot beside your name and shows its top three cards side by side; the cache, which rarely holds more than one or two, shows two and a +N.' },
  { date: '2026-11-15', kind: 'fix', text: 'A spell played through Tides of the Cosmos now offers Maelstrom Charger\'s copy, as it does from hand, and Spellbind played that way can take its mods.' },
  { date: '2026-11-15', kind: 'fix', text: 'A unit played through another card, such as Insidious Invitation or Tides of the Cosmos, now asks what it asks when played from hand: The Everywhere names a card, and Tiderunner Initiate and Trench Stalker can join your formation.' },
  { date: '2026-11-15', kind: 'change', text: 'A page left open across an update now reloads itself onto the new version, on any page. It waits while you are in a game, building a deck, playing a challenge or writing a report.' },
  { date: '2026-11-15', kind: 'change', text: 'The League\'s Time code tab now has a message box: write your message, Insert the time where your cursor is, and copy it all into Discord at once. Pick the day off a calendar; AM times show gold, PM dusk blue.' },
  { date: '2026-11-15', kind: 'change', text: 'Games now carry on across a server update instead of being replayed from the start. After an update, moves made before it in the current step can no longer be undone.' },
  { date: '2026-11-15', kind: 'change', text: 'Rated, league and match games can now be watched only by a signed-in player who is not in the game and is on a different network to both players. Friend games are watched as before.' },
  { date: '2026-11-15', kind: 'change', text: 'Changing your password now signs you out on your other devices, and a device you have not used for 90 days is signed out.' },
  { date: '2026-11-15', kind: 'change', text: 'The rules judge on Discord now has the same daily question limit as the judge at the table.' },
  { date: '2026-11-15', kind: 'fix', text: 'If the rules review page cannot load the rules, it now says so in red with a Try again button, instead of a small grey line you could only get past by reloading the page.' },
  { date: '2026-11-15', kind: 'fix', text: 'When the judge cannot answer (it is busy, you reached the daily limit, or it could not be reached), the judge box at the table and in the lessons now says so in red, instead of looking like a ruling.' },
  { date: '2026-11-14', kind: 'new', text: 'Cube draft events: host a table of up to 12, draft packs around it with bots in the empty seats, build from what you drafted, then play a Swiss, round robin or open-play tournament. On the Draft tab, pick Cube draft under Alternate modes.' },
  { date: '2026-11-14', kind: 'change', text: 'The Draft tab is simpler: Mode is now Alternate modes at the bottom, and Cards, Banned and Game values fold away under More settings, which says when any of them is changed.' },
  { date: '2026-11-14', kind: 'fix', text: 'Pictures no longer flash when you click a choice on the home page, the deck pages, Metagame, your profile or card stats.' },
  { date: '2026-11-14', kind: 'fix', text: 'On a tablet, the buttons in every box that opens over the page are now finger-sized: the lessons, the rules away from the table, reports, Propose a fix and the rest. Before, only the boxes on the game table were.' },
  { date: '2026-11-14', kind: 'fix', text: 'The lessons now point at the toolbar buttons as they look: ? for the rules, ⚖ for the judge, 📝 to report. Learn to play says "Continue your Fire game", matching its Fire button.' },
  { date: '2026-11-14', kind: 'fix', text: 'The element buttons in Learn to play are ordinary buttons again. They had been filled with each element\'s colour by mistake, which made Metal and Water hard to read and the picked one harder still.' },
  { date: '2026-11-14', kind: 'new', text: 'Propose a fix has a new box under the reason: "Not a bug! Just taking something back." Tick it to take back a misclick by agreement without typing a reason. Your opponent still sees exactly what is being taken back.' },
  { date: '2026-11-13', kind: 'fix', text: 'Nothing dies halfway through an effect any more. A graft and all its parts resolve as one effect, and a unit brought to 0 defense stays on the board until the whole effect is done, so a later part can still recall it.' },
  { date: '2026-11-13', kind: 'fix', text: 'The card The Everywhere names now also loses abilities it picks up afterwards, such as an augment put on it later, for as long as The Everywhere is in its region.' },
  { date: '2026-11-13', kind: 'fix', text: 'Your clock no longer ticks while auto-pass or a yield passes for you, the same as with Pass all. It only runs when the game is waiting on you to do something.' },
  { date: '2026-11-13', kind: 'fix', text: 'The Cards page and the deck builder\'s filters now say Power, Toughness, Best match, Discard me and Makes tokens, instead of search shorthand like pow, tou and tokenmaker. Searches typed by hand work as before.' },
  { date: '2026-11-13', kind: 'fix', text: 'The League, Weekly challenge and Metagame pages no longer keep saying "could not reach the server" once they have loaded fine again. Switching the League to another season also clears the last season\'s message.' },
  { date: '2026-11-13', kind: 'fix', text: 'In a constructed league season, the note under Your matches no longer says the elements are drawn at random: it says each of you picks a deck (or, in Competitive, registers one) before anything is dealt.' },
  { date: '2026-11-12', kind: 'fix', text: 'On a phone, dragging up or down no longer pulls the whole page around when there is nothing to scroll, and no longer reloads it by accident. Long pages still scroll as before.' },
  { date: '2026-11-12', kind: 'fix', text: 'On your profile\'s Players tab the page itself no longer scrolls, or lets you scroll past the footer: only the player list scrolls, as it should.' },
  { date: '2026-11-12', kind: 'fix', text: 'With Accessible colours on, element bars and dots on your profile, in deck stats and under the deck builder show each element\'s icon, so you can tell them apart without the colour. The deck\'s element bar now runs in its legend\'s order.' },
  { date: '2026-11-12', kind: 'fix', text: 'On your profile\'s Players tab, an offline player\'s dot is now a hollow ring, not just a grey one, and hovering a dot says online or offline. In Invite a friend, a friend in a game now has a gold dot, not a green one.' },
  { date: '2026-11-12', kind: 'fix', text: 'If the home page cannot reach the server for the League or Weekly challenge card, the card now says it could not load, instead of claiming no league or challenge is running. It asks again a little later.' },
  { date: '2026-11-12', kind: 'fix', text: 'On the League, Weekly challenge, Metagame and Card stats pages, a message now shows how things went: a failure in red, a done action like "Saved." in green, and screen readers read it out.' },
  { date: '2026-11-12', kind: 'fix', text: 'With Accessible colours on, every element colour drawn as a shape (a share bar, a swatch, an element chip, a resource pip) now has a thin light edge, so the darker ones like earth stand out from the panels.' },
  { date: '2026-11-11', kind: 'fix', text: 'On a phone, tapping an info button (the phase icons, the clocks, a pile count) while a Cast or Activate button was up left that button on screen but dead. It now goes away; tap the card again to bring it back.' },
  { date: '2026-11-11', kind: 'new', text: 'Hover a player\'s life total (or tap it on a phone or tablet) to see every change to their life this game, newest first: the turn, how much, the new total and what caused it.' },
  { date: '2026-11-11', kind: 'change', text: 'The battle board no longer shows the "nothing placed yet" and "arrives next round" reminders. Counterattackers on their way still sit in their dashed box beside the bin.' },
  { date: '2026-11-11', kind: 'change', text: 'The life gain and loss sound now also plays when your opponent\'s life changes. If both totals move at once, you hear the one for your own life.' },
  { date: '2026-11-11', kind: 'change', text: 'The cached cards beside your hand no longer say "not this step" when you cannot play them yet. The label just reads "cached", and the dark card tells you the rest.' },
  { date: '2026-11-11', kind: 'change', text: 'The marks beside player names at the table (the judge\'s scales, a league champion\'s trophy and the initiative star) are now drawn as proper icons instead of emoji, so they look the same on every device.' },
  { date: '2026-11-11', kind: 'change', text: 'Hovering a spell on the stack now shows its X as just "X = 1", without the extra "played for X".' },
  { date: '2026-11-11', kind: 'fix', text: 'With Accessible colours on, red writing (an error, a loss, a delete button) is a lighter red that is easier to read on the lighter panels. Red badges with white numbers on them keep their red.' },
  { date: '2026-11-11', kind: 'fix', text: 'With Accessible colours on, a card you have picked (a unit in your formation, a card ticked in a choose-cards window) now wears a small ✓. Its blue ring looked like the ring on cards you could still pick.' },
  { date: '2026-11-11', kind: 'fix', text: 'On the Metagame page, a card you searched for on the Card duel ladder no longer turns up as a search on Published decks, hiding decks without it, or the other way round. Each tab keeps its own search box.' },
  { date: '2026-11-11', kind: 'fix', text: 'Pressing Join with no room code, Load or Use pasted list with nothing pasted, or Add a friend with no name used to do nothing at all. Each now says what is missing, like "Type the room code first."' },
  { date: '2026-11-11', kind: 'fix', text: 'A few things were marked by colour alone. A number you changed in Game values now has a dot beside its name. On the League banner, past weeks have a ✓, this week is bold and your own pairing has a bar beside it.' },
  { date: '2026-11-11', kind: 'fix', text: 'With a screen reader, the − and + buttons in Game values and on the card stats page now say which number they change, like "Pack size: one less". Before, all ten in Game values were read out as just "fewer" and "more".' },
  { date: '2026-11-11', kind: 'fix', text: 'The Alerts button in the top bar now lights up while your notifications list is open, like every other button whose panel is open, and goes back when you close it.' },
  { date: '2026-11-11', kind: 'change', text: 'Between Competitive games, the sideboarding table now lays your deck out in the piles you arranged in the deck builder, instead of always by cost. A card you sideboard out and back goes back to its own pile.' },
  { date: '2026-11-11', kind: 'change', text: 'On the Judge review page, questions a judge asks the rules bot on Discord, with their account linked, now come up early and marked with their level too, like the ones asked in a game.' },
  { date: '2026-11-11', kind: 'change', text: 'With Accessible colours on (Profile → Settings), anything you can pick as a target now carries a small ◎ mark, so it no longer depends on telling gold from green.' },
  { date: '2026-11-10', kind: 'change', text: 'On a phone or tablet, tapping a resource in the resource step now activates it straight away, with no zoom and no Activate button to press. Elsewhere a tap still shows the card first.' },
  { date: '2026-11-10', kind: 'fix', text: 'Pressing Attack! no longer makes your attackers jump back to your side for a moment: they stay in the fight while the attack is sent. If the attack is refused, the formation you built is still there to fix.' },
  { date: '2026-11-10', kind: 'fix', text: 'The lit box in the phase bar is now centred on its icon and name: the same space on both sides, with no extra gap after the word.' },
  { date: '2026-11-10', kind: 'new', text: "Send a deck to a friend: open the deck's Share on the Decks page and press Send beside their name. It lands in their notifications with a View button that opens the deck." },
  { date: '2026-11-10', kind: 'change', text: 'Badges beside a player\'s name at the table are now small icons: ⚖ for a judge, 🏆 for a league champion. League champions wear theirs now too. Hover or tap the icon to see what it is.' },
  { date: '2026-11-10', kind: 'fix', text: 'The bar telling you what to do no longer breaks its sentence into gappy pieces. Blocking now reads "choose your blockers — click one of your units, then a front or back space".' },
  { date: '2026-11-10', kind: 'change', text: 'The phase bar above your hand now names the current phase, and the box slides along when the phase changes, so you can see where the turn is at a glance.' },
  { date: '2026-11-10', kind: 'fix', text: "The Discord bot and the in-game card lookup now find a renamed card by its old name as well as its new one, like the site's search does." },
  { date: '2026-11-10', kind: 'change', text: "Caleb's latest card changes are in: Shib is 5/4, Haunting Memories erases itself and Void Mandible is no longer a mod." },
  { date: '2026-11-10', kind: 'change', text: 'Six Light & Dark cards have new names: Consuming Mass, Bloatfiend, Oodvick (now 5/6), Lost Shade, The Birthmother and Stakoloth. Your saved decks still work.' },
  { date: '2026-11-10', kind: 'change', text: 'About twenty more cards have their newest wording or art, including Tilling the Graves, Insatiable Want, Recall and Upheaval.' },
  { date: '2026-11-10', kind: 'change', text: 'League: only your paired matches count in the standings now. Games you start yourself in sign-up week are practice: no win, loss or points, and they no longer tip a tiebreak.' },
  { date: '2026-11-10', kind: 'fix', text: 'Between games of a Competitive match, resting the mouse on a card on the sideboarding table now shows it big, as on the board. Before, only pressing and holding did.' },
  { date: '2026-11-10', kind: 'change', text: 'On the Judge review page, questions a judge asked the judge in a game now come right after the flagged answers, marked with the judge\'s level, so they are not lost among everyone else\'s.' },
  { date: '2026-11-10', kind: 'change', text: "Iyngstra takes the designer's new printing: it now costs 5, and after combat you may exchange life totals with a player of your choice. It no longer gains you life when another ally spawns." },
  { date: '2026-11-10', kind: 'change', text: "Aurozoa takes the designer's new printing: its 'Pay 1 life: Recall me' is now a battle-speed ability, usable only during a battle, whether on Aurozoa itself or on a unit it is augmented onto." },
  { date: '2026-11-10', kind: 'fix', text: 'If the server stops answering, the Matchmaking card on the home page now says it could not reach the server and is trying again, instead of showing an old count and Join buttons that could not work.' },
  { date: '2026-11-10', kind: 'change', text: 'A few labels now match the rest of the game: the draft lobby says an opponent is "not here yet" like the other rooms, the end-of-game button to matchmaking reads "Find a game", and constructed\'s draw-4-put-2-back bar says "Draw phase".' },
  { date: '2026-11-10', kind: 'fix', text: 'When a match is found and the countdown runs out, the box now says time ran out, or that your opponent did not answer, instead of sitting on a dead "Accept 0".' },
  { date: '2026-11-10', kind: 'fix', text: 'In the draft lobby, once you lock in, the elements you can no longer pick now turn grey with a dashed edge, so they no longer look the same as the ones you simply did not choose. Your own pick keeps its colour.' },
  { date: '2026-11-10', kind: 'fix', text: 'With a screen reader, a box that opens over the table now says it is a dialog and which one: your bin or cache, the card inspector, the judge, the game log, the draft pick, Match found, the concede question, the end-of-game screen.' },
  { date: '2026-11-10', kind: 'fix', text: 'With a screen reader, the end-of-game screen now announces who won as a heading, and reads each number with what it counts, like "life left". Table columns that showed no heading, such as the profile\'s replays, now have a spoken one.' },
  { date: '2026-11-10', kind: 'fix', text: 'With a screen reader, buttons that light up when chosen now say so: the draft room\'s methods and elements, Ranked or Open, the element filters, the clock, the table\'s option switches. Before, each was read out only as "button".' },
  { date: '2026-11-10', kind: 'fix', text: 'With a screen reader, the buttons drawn as a symbol now say what they do: the replay\'s play and step buttons, the table\'s undo, judge and report, every close ✕ and the bell. Before, they were read out as the symbol.' },
  { date: '2026-11-10', kind: 'fix', text: 'With a screen reader, every text box and menu now says what it is for: the room link, your deck, each search box, the username and password boxes, the report box. Before, many were read out only as "edit text".' },
  { date: '2026-11-09', kind: 'fix', text: 'On a tablet or phone, the instructions now say "Tap" where they said "Click": putting two cards on the bottom of your deck, playing from your cache, placing a unit on the line, blocking, and ranking elements in the draft lobby.' },
  { date: '2026-11-09', kind: 'fix', text: 'Opening a room link while the server restarts no longer looks like the room is gone. The "reconnecting" line is no longer red with a button home: the page says it will join by itself as soon as the server answers.' },
  { date: '2026-11-09', kind: 'fix', text: 'Opening a replay, a lesson, a challenge or a rules question no longer says "Connecting to the server…" while it loads. It says what it is loading, like "Loading the replay…".' },
  { date: '2026-11-09', kind: 'fix', text: "Challenging a player from the queue page now reads \"Joining Rashi's game…\" while you wait for them to accept, instead of \"Joining Rashi game…\"." },
  { date: '2026-11-09', kind: 'fix', text: "The live draft room now tells you when the connection drops or the server turns down a choice, in red under the players, like the other waiting rooms. Before, it only played the error sound." },
  { date: '2026-11-09', kind: 'fix', text: "If your device is set to reduce motion, nothing pulses forever any more: the rematch answer after a game, the lesson highlights, a unit you can activate or mod onto, and the live dot now glow steadily instead." },
  { date: '2026-11-09', kind: 'change', text: "When something goes wrong outside a game (a room that refused you, a lost connection, a wrong password, an invite that did not go), the message is now red. It used to be the same gold as good news." },
  { date: '2026-11-09', kind: 'new', text: "The deck builder now reminds you, beside the card count, that you can zoom any card: hold the mouse wheel (or hold a click) on it, or hold it with a finger on a tablet." },
  { date: '2026-11-09', kind: 'fix', text: "While your life total can't change (Suspend), you can no longer pay life, so a 'Pay 1 life' ability like Aurozoa's waits until that battle is over. Before, the payment was skipped and you got the effect for free." },
  { date: '2026-11-09', kind: 'fix', text: "When you have seen your opponent's hand, its reminder no longer covers your own units while you choose your attackers. It stays over their side of the table, where it sits in deployment." },
  { date: '2026-11-09', kind: 'fix', text: "Hovering a prophesied card in a player's cache now keeps its countdown on the enlarged card (the turns so far, waiting, or free to play), just as it shows on the table." },
  { date: '2026-11-09', kind: 'change', text: "Every page now names itself in its top bar, and says Algomancy in its bottom bar, in the same lettering as the home page." },
  { date: '2026-11-09', kind: 'change', text: "Big Glimpse Card's caster now chooses a pile from a window showing both piles as cards, with a Cache button under each, instead of two long text buttons." },
  { date: '2026-11-09', kind: 'change', text: "Joining a friend's Constructed room no longer starts the game the moment you arrive. You see the deck you are bringing, can change it, and the game starts when you press Play this deck." },
  { date: '2026-11-09', kind: 'new', text: "Casual or Competitive is now the rules: play each step at the same time, or in turn while the other player watches. Draft gets the choice too, and Constructed picks Best of 1 or 3 apart from it. Hover either for what it means." },
  { date: '2026-11-09', kind: 'fix', text: "The red damage number on a unit is now drawn on top of its mods and of the cards piled next to it, with a dark edge, so you can read it on a modded unit without zooming in." },
  { date: '2026-11-09', kind: 'change', text: "A cached card you may still play this turn now stays beside your hand the whole turn, not only at the moments it can be played. It glows when you can play it now, like a hand card, and sits dark until then." },
  { date: '2026-11-09', kind: 'fix', text: "During a battle, the units in play no longer shrink to a thin row beside a half-empty fight. They now take the room there is, as large as the cards in the fight, and the fight keeps the rest." },
  { date: '2026-11-09', kind: 'fix', text: "Declaring blocks on a crowded board no longer freezes the game for a moment, for you or for anyone else playing." },
  { date: '2026-11-09', kind: 'change', text: "Splitting Big Glimpse Card's seven now opens a window with both piles side by side. Tap a card to move it to the other pile, as often as you like, then confirm once." },
  { date: '2026-11-09', kind: 'fix', text: "A deck you copy from someone else's shared list now says it is by them, by name, instead of a long string of letters and numbers. Copies you already have no longer show that string either." },
  { date: '2026-11-09', kind: 'change', text: "The home page's League card no longer says \"Next: vs\" one opponent. It lists everyone you still have to play this week, in no order, like \"This week vs: Yagamino, invi and Gember\"." },
  { date: '2026-11-09', kind: 'fix', text: "On the home page, the League card's standings no longer run into the bottom of the box or get cut off on a short window. There is room under the last line now, and the Challenge card gets the same." },
  { date: '2026-11-09', kind: 'fix', text: "On the home page, the League, Challenge and Matchmaking cards now open wherever you click them, title and text included. Join on an open game still joins it." },
  { date: '2026-11-09', kind: 'change', text: "Spell tokens riding along with your attack now sit at the bottom right of the battle, under your own units and near your bin, instead of up by your opponent's side. Your opponent sees them on your side of the battle too." },
  { date: '2026-11-09', kind: 'fix', text: "A unit sacrificed to pay for its own ability now keeps what its column gave it. Throwing Boulder thrown from beside a Deadly unit deals Deadly damage, as the card's last state says." },
  { date: '2026-11-08', kind: 'fix', text: "A modded unit's mods now go into battle with it. Mods trashed when an attacker is recalled or dies there count as trashed in that battle, so Dropslime counts them." },
  { date: '2026-11-08', kind: 'change', text: 'A card in a bin that something on the stack is aiming at now says what: hover its crosshair, or open the bin, where it reads "by Blightwalker" under the card. Two copies aimed at by two effects no longer look alike.' },
  { date: '2026-11-08', kind: 'change', text: "Waxen Witness has its new printing: the unit it caches gains 'Prophecy — One Regroup Passes', so its owner gets it back in the next deployment, no longer in the same turn's counterattack." },
  { date: '2026-11-08', kind: 'fix', text: 'A triggered ability set off while other triggers go on the stack, say by a card discarded to pay for one of them, now goes on top of them all. It used to be mixed in with them, and you were asked to order them again.' },
  { date: '2026-11-08', kind: 'new', text: 'Judges have a Judge review page, from their profile: every answer the rules bot gave, on Discord and in games, with a way to flag a wrong one and say why. Flagged answers go to the top of the list for the next rules update.' },
  { date: '2026-11-08', kind: 'new', text: 'Learn to Play now shows short tips the first time you can undo, block, pick a target, pass faster or bring spell tokens along, with the button lit up. Already know the game? "Client tips only" skips the rules lessons.' },
  { date: '2026-11-08', kind: 'fix', text: 'When a card you play sets off a triggered ability, you now get the first chance to respond to that trigger, before your opponent.' },
  { date: '2026-11-08', kind: 'fix', text: 'On the stack, a card whose player only may do something now says so: Bripp reads "Look at Rashi\'s hand. Gember may recycle a card from it; if so, Rashi draws a card".' },
  { date: '2026-11-08', kind: 'fix', text: 'Priority now works as written: when you play a card or activate an ability, your opponent\'s pass resolves it, so you no longer get asked twice. Hold Ctrl to keep priority. Triggers still ask each player in turn.' },
  { date: '2026-11-08', kind: 'fix', text: 'A deck\'s description, on a shared deck from the Metagame and on your Decks page, could be cut off after three lines with no way to read the rest. Now "more" is there to open it whenever any of it is hidden.' },
  { date: '2026-11-08', kind: 'fix', text: 'Copy to my decks on a shared deck now opens your copy in the deck builder straight away, and it is in your deck list at once. It used to stay hidden until you reloaded the page.' },
  { date: '2026-11-08', kind: 'change', text: 'A deck opened from the Metagame list now has a Back button that takes you to the list again, right where you were, instead of only Home.' },
  { date: '2026-11-08', kind: 'change', text: 'The site owner no longer wears an "Owner" badge, on his profile or at the table. Judges keep their Judge L1–L3 badge.' },
  { date: '2026-11-08', kind: 'change', text: 'Buttons outside the game now all start with a capital letter, like the rest: Copy in the room-code bar, Start over in the draft lobby, View the final board after a game, and the card browser\'s and metagame\'s tools.' },
  { date: '2026-11-08', kind: 'change', text: 'The end-of-game screen fits on one screen: on a computer or tablet the stats sit on the left and Rematch, Return to home and the rest on the right, so the buttons are never pushed out of sight.' },
  { date: '2026-11-08', kind: 'new', text: 'Competitive: a best-of-three\'s result now lists who won each game, not just the score. And the deck you pick for Competitive is remembered, so it is still chosen after a reload or when you come back.' },
  { date: '2026-11-08', kind: 'new', text: 'Judges and the site\'s owner now wear their badge at the table: a "Judge L1–L3" or "Owner" chip sits beside their name on the board, for both players and anyone watching.' },
  { date: '2026-11-07', kind: 'fix', text: 'A Blightwalker grafted onto another unit can now bring back the very card whose trashing set it off — Splort carrying Blightwalker can recall the Dropslime you just discarded. Blightwalker\'s own trigger still cannot pick itself.' },
  { date: '2026-11-07', kind: 'change', text: 'The league match waiting rooms are tidier: the extra explanatory lines are gone. The seat list still shows who has arrived and whose deck is in.' },
  { date: '2026-11-07', kind: 'change', text: 'The home page has colour: card art behind League, Challenge and Matchmaking, a different card behind Draft and Constructed each visit, and your favourite element\'s orb behind it all.' },
  { date: '2026-11-07', kind: 'fix', text: 'Edits to a saved deck now reach your next constructed game. Before, a game used the list as it was when you picked "Play this deck", leaving out every change since — including changes made while you were queued.' },
  { date: '2026-11-07', kind: 'change', text: 'Your profile is redesigned: Overview, Achievements, Games, Players and a new Settings tab. Friends and the ladders are together under Players, and you can add a friend straight from the ladder.' },
  { date: '2026-11-07', kind: 'new', text: 'Accessible colours, for red-green colour blindness: turn them on in Profile, Settings. Fire, earth and wood are easier to tell apart, and the table\'s green glow turns cyan.' },
  { date: '2026-11-07', kind: 'fix', text: 'A unit The Everywhere has silenced stays silent while The Everywhere dies, even when other cards die alongside it: Cerebrox no longer triggers for some of them depending on the order they were binned.' },
  { date: '2026-11-07', kind: 'fix', text: 'The "That\'s enough" button when you choose how much to pay is orange now, like every other confirm button at the table, and the stack window floats on the table\'s purple instead of an old navy.' },
  { date: '2026-11-06', kind: 'fix', text: 'When a long game ends, the rest of the server no longer freezes while its Game summary is worked out. Other tables keep playing, and the summary appears as soon as it is ready.' },
  { date: '2026-11-06', kind: 'fix', text: 'Reloading into a game that has ended brings its Game summary back at once. It used to be worked out all over again on every reload, which on a crowded board held up every game on the server for a few seconds.' },
  { date: '2026-11-06', kind: 'change', text: 'The Everywhere has its new printing: it names a card as it is played, or when it or the unit it is on is modded, instead of during Haste.' },
  { date: '2026-11-06', kind: 'change', text: 'Murkstalker and Seer of Empty Spaces have their new printings: Murkstalker costs 2 and drains 1 life instead of 3, and Seer costs 2.' },
  { date: '2026-11-06', kind: 'change', text: 'Mindburn\'s card picture is now its new printing, with the new art and the new text on the card itself.' },
  { date: '2026-11-06', kind: 'change', text: 'Mindburn now has its new text: each player sacrifices a nontoken unit, gains a rot or discards a card, X times. Gaining a rot is always an option, so nobody runs out of choices.' },
  { date: '2026-11-06', kind: 'new', text: 'Four or more identical units in one region, like a crowd of Robots, now stand as one overlapping stack with a count on it. Hover the stack, or tap its count, to fan them all out.' },
  { date: '2026-11-06', kind: 'fix', text: 'During a battle, when the board is short on room, your opponent\'s units no longer spread far apart across the screen, and the last of them no longer slips out of sight. They stand side by side, overlapping only when there are too many.' },
  { date: '2026-11-06', kind: 'fix', text: 'Games with a crowded board, like a field full of Robots, run much faster, and the Game summary now shows up when the game ends instead of half a minute later.' },
  { date: '2026-11-06', kind: 'fix', text: 'After you reconnect or reload mid-game, the table no longer flashes back to an older board for a moment before it catches up.' },
  { date: '2026-11-06', kind: 'fix', text: 'In a deck description, writing a card as [[Card Name]] now makes it a card link you can hover, without the brackets showing.' },
  { date: '2026-11-05', kind: 'fix', text: 'When several units die at once, a "whenever a unit dies" ability a dying unit got from an augment or a graft, like Refuse Reclaimer\'s, now still sees the others die, whichever order they go in.' },
  { date: '2026-11-05', kind: 'fix', text: 'After a game lost on time, "view the final board" no longer strands you: the bar says who won and has Post-game summary and Home, and the table menu no longer offers to concede a finished game.' },
  { date: '2026-11-05', kind: 'change', text: 'Casting a group of Burst tokens: the one you click now resolves first, so you no longer click it twice. You pick the rest in order, the last one too, instead of having it placed for you.' },
  { date: '2026-11-05', kind: 'fix', text: 'A trigger you may pay for, like Thoughtripper\'s, no longer reads on the stack as if it will surely happen: its line now ends "if you pay 2" until you decide.' },
  { date: '2026-11-05', kind: 'fix', text: 'On the deck table, letting go of a card over the "Main deck" row at the top no longer makes a new pile at the end: the card goes back where it came from.' },
  { date: '2026-11-05', kind: 'fix', text: 'On the deck table, a long deck name is now cut short with "…" instead of running under the card count beside it on narrower screens.' },
  { date: '2026-11-05', kind: 'fix', text: 'A deck exported as a card list now includes its sideboard, and pasting that list back in puts the sideboard and the maybeboard where they belong instead of into the deck.' },
  { date: '2026-11-05', kind: 'fix', text: 'The soft green pulse round a unit whose ability you can use now stays whole at the edge of the table, instead of being cut off on the side that touches it.' },
  { date: '2026-11-05', kind: 'fix', text: 'A spell on the stack no longer drops the "s" from "pays" or "gains" when a player\'s or unit\'s name ends in 1, e.g. "unless Player 1 pays 5".' },
  { date: '2026-11-05', kind: 'fix', text: 'Units sacrificed together to pay one cost (Infernal Cultivator, Malevolent Machinations, Deformant) now die at the same moment, so each one sees the others die and the order you pick them in no longer matters.' },
  { date: '2026-11-05', kind: 'fix', text: 'The rules reference now says Reaping right: killing one or more units draws one card, not a card for each unit killed.' },
  { date: '2026-11-05', kind: 'fix', text: 'Life Channel now counts the life you actually gained: under Arbiter of Vitality its 3 becomes 6 and the unit gets +6/+6, and if the gain is stopped the unit gets nothing extra. The number shown in your hand agrees.' },
  { date: '2026-11-05', kind: 'fix', text: 'If all your blockers die after blocks, you can still play a unit like Tiderunner Initiate into the column they were blocking, and it blocks there. Before, you were offered only the unblocked columns.' },
  { date: '2026-11-05', kind: 'fix', text: 'A column that gains Swift after Swift damage now deals its normal damage, and one that loses Sluggish before Sluggish damage still strikes then. Before, either one dealt no combat damage at all.' },
  { date: '2026-11-04', kind: 'fix', text: 'When several units die at once, the game log now puts each "Deadly" or "Unaware" reason right before that unit\'s own death line, instead of listing all the reasons first.' },
  { date: '2026-11-04', kind: 'fix', text: 'Automaton of Abundance and Cosmic Conspirator: when you choose the Automaton first, that choice now holds for every token the effect makes, so a Poison the Conspirator later turns into a Robot is no longer copied.' },
  { date: '2026-11-04', kind: 'fix', text: 'On the deck table, the bar between the card pool and your piles can always be dragged back down, even after shrinking the pool all the way.' },
  { date: '2026-11-04', kind: 'new', text: 'Decks are rebuilt: your decks sit on a shelf you pick from, and building is one table — every card above, your piles below, the sideboard and maybe beside them. Drag or tap, with undo and redo.' },
  { date: '2026-11-04', kind: 'fix', text: 'You can always get back home: leaving a test game shows its end screen right away, and a finished game, a game you are watching, or a room that closed while you were away all have a Home button.' },
  { date: '2026-11-04', kind: 'change', text: 'The rules open full screen. The comprehensive rules read like a book: contents on the side, one section at a time, a search that finds rules and jumps to a number like 608.2b, and every rule number a link with a Back button.' },
  { date: '2026-11-04', kind: 'change', text: 'Every page now shares the home screen’s look and fits on one screen: Cards, Metagame, Matchmaking, your profile, sign-in, League, the weekly challenge, the rooms and Admin. Each has the same toolbar, and its lists scroll by themselves.' },
  { date: '2026-11-03', kind: 'change', text: 'Sideboarding between Competitive games happens on the deck table: your deck below, your sideboard above. Tap a card or drag it across.' },
  { date: '2026-11-03', kind: 'fix', text: 'The board is easier to read: tooltips fit their text, card text sits in one box, the action bar keeps one height and shows its notices instead of popping them up, and empty block slots and live counts lose their clutter.' },
  { date: '2026-11-03', kind: 'change', text: 'A new look: the site now uses the colours of the official rulebook, deep purple with orange highlights, and the comprehensive rules are dark like everything else.' },
  { date: '2026-11-03', kind: 'change', text: 'A new home screen that fits on one screen: one Play card for drafts and constructed games (Competitive included), with Beginner mode, bans and the card filter right on it, and League, Challenge and Matchmaking beside it.' },
  { date: '2026-11-03', kind: 'new', text: 'Competitive matches, best of 1 or 3: a sideboard of up to 7 to swap between games, 45 minutes each for the whole match unless you pick another clock, and players plan and deploy in turn. A match can be paused between games.' },
  { date: '2026-11-03', kind: 'fix', text: 'The Report button no longer covers the bottom of a page or a button like the League page’s “Suggest a time”: pages now leave room for it.' },
  { date: '2026-11-03', kind: 'fix', text: 'League page: on a touch screen the availability help says to tap the hours, and on a phone the “Suggest a time” box fits the screen.' },
  { date: '2026-11-03', kind: 'fix', text: 'Your profile now says when something did not work: the Friends list failing to load (with a Try again button), picking a favourite element, unlinking Discord, or a ladder that will not load.' },
  { date: '2026-11-03', kind: 'change', text: 'Tidier buttons on the Find a game screen, and on the signed-out home page the Challenge button no longer drops onto a row of its own.' },
  { date: '2026-11-03', kind: 'fix', text: 'Search boxes and form fields that showed up as white boxes now match the dark theme, helper text is a quieter grey everywhere, and keyboard focus shows a clear ring.' },
  { date: '2026-11-03', kind: 'fix', text: 'League sign-up on a phone: swiping over the hours grid scrolls the page again, and a tap marks or clears one hour. The grid also works from the keyboard: Tab to it, move with the arrow keys, press Space to mark.' },
  { date: '2026-11-03', kind: 'change', text: 'Giving up a weekly challenge run, or dropping a finished run you have not submitted, now asks you to press again first.' },
  { date: '2026-11-03', kind: 'fix', text: 'Custom rules on the home page work again: banning cards, the + and − steppers, Simple cards only and the Beginner preset had stopped doing anything. Banned cards now sit in a tidy row instead of piling on top of each other.' },
  { date: '2026-11-03', kind: 'fix', text: 'Find a game is one clean card again instead of a box hanging out of another box, and the Accept button no longer misses a click when the countdown ticks. The countdown no longer jumps ahead after you accept.' },
  { date: '2026-11-03', kind: 'fix', text: 'The home page no longer wipes what you are typing (your name, a room code, a deck link or list) when someone joins the queue, and signed-in players no longer see “Playing signed out” flash up while the page loads.' },
  { date: '2026-11-03', kind: 'fix', text: 'Watching a replay, typing in the judge or report box no longer pauses or steps the game, and Escape closes the box instead of leaving the replay.' },
  { date: '2026-11-03', kind: 'fix', text: 'Hovering a card on your deck page, in the card search or on the metagame pages shows its text again. Return to Lobby works when you opened your decks from a waiting room.' },
  { date: '2026-11-03', kind: 'fix', text: 'Deck names are big and bold again at the top of the deck page, and card names in the list view are bold. The ladder and the Link Discord button now say when something went wrong instead of showing nothing.' },
  { date: '2026-11-01', kind: 'change', text: 'When a card has each player choose (General Smof, Perish, Rockfall…), the player with initiative now always picks first. A unit they pick is marked for the other player before their turn to pick; a card picked from a hand stays secret.' },
  { date: '2026-11-01', kind: 'fix', text: 'Glowing card outlines are no longer cut off at the edge of the hand, the play area and the resource row.' },
  { date: '2026-11-01', kind: 'fix', text: 'Card text when you hover or zoom a unit keeps the card’s own line breaks, so a second ability starts on its own line again.' },
  { date: '2026-11-01', kind: 'fix', text: 'Abduct and Gravitational Correction on the stack now say how much the opponent has to pay, e.g. “unless Gember pays 5”.' },
  { date: '2026-11-01', kind: 'fix', text: 'An opponent’s unit carrying several mods no longer jumps to the far left of their side on some screen sizes. It stays where their units start, and you click it where you see it.' },
  { date: '2026-11-01', kind: 'change', text: 'Weekly challenges: debt now counts. Debt you still owe when you meet the goal adds the turns it would take to pay off, so borrowing your way to a turn-2 finish no longer pays. Past runs have been re-scored.' },
  { date: '2026-11-01', kind: 'new', text: 'Every card now has a link of its own. Pin a card in the card search and press “copy link”; the link opens the search with that card pinned, and shows the card in a Discord preview.' },
  { date: '2026-11-01', kind: 'new', text: 'You can now read the full comprehensive rules in How to play, under the new Comprehensive rules tab. A link can also take someone straight to a single rule.' },
  { date: '2026-11-01', kind: 'new', text: 'When you paste a link to the site into Discord, the preview now matches the page: the league, this week’s challenge, the card search, a deck, a card, a rule or a game invite, each with its own picture and description.' },
  { date: '2026-11-01', kind: 'fix', text: 'The judge now remembers the conversation, so a follow-up question like "and what if it has Flying?" is answered with your earlier questions in mind.' },
  { date: '2026-11-01', kind: 'fix', text: 'Gravitational Correction and Divine Intervention can now move a target onto themselves as they resolve: point a Null Drone at the Correction and it negates nothing. An effect still can never target itself.' },
  { date: '2026-11-01', kind: 'change', text: 'A trigger that reads a spell’s cost, like Death Greeter’s, now names that spell on the stack too: “costing 2 or less (Squish)”.' },
  { date: '2026-11-01', kind: 'new', text: 'The League page has a Discord time code maker: pick a time in your own zone and copy a code that shows it in each reader’s zone when you paste it into Discord.' },
  { date: '2026-11-01', kind: 'new', text: "Sign-ups are open for the November league: casual constructed. Bring any deck, and change it every game if you like. Week 1 starts Sunday 8 November." },
  { date: '2026-11-01', kind: 'change', text: 'While the October final is on, the home page and the League page show it next to the November sign-ups, so finalists can play the final and sign up in the same week.' },
  { date: '2026-11-01', kind: 'fix', text: 'Stasis Sentry no longer forces an X spell to X = 3 or more. You choose X freely, and an X of 3 or less costs 3 to play during battle: Torrential Reclamation for X = 2 takes two targets and costs 3.' },
  { date: '2026-11-01', kind: 'change', text: "Death Greeter's trigger on the stack now says how cheap the sacrificed unit must be, such as 'a unit costing 4 or less', even after the spell that set it off has left the stack." },
  { date: '2026-11-01', kind: 'fix', text: 'A unit that is erased when it dies (an Unstable unit, or one carrying a mod) is no longer trashed. It still dies, but cards that care about trashing no longer see it.' },
  { date: '2026-11-01', kind: 'new', text: 'You can change your password from your profile page.' },
  { date: '2026-10-29', kind: 'new', text: 'A bigger table. Your resources, the phase, your bin and cache and your life now sit on one line just above your hand, the side panel is a slim toolbar on the right, and the gaps between the boxes are thinner.' },
  { date: '2026-10-29', kind: 'change', text: "Hover or tap a player's name to see how many cards are in their hand, deck, recycle pile, bin and cache. Hover or tap the phase icons by your hand to see the phase, step and turn." },
  { date: '2026-10-29', kind: 'change', text: 'The main button now says where it takes the game: To Blockers, To Damage, End Battle, End Turn and so on, with a note when your opponent can still respond.' },
  { date: '2026-10-29', kind: 'new', text: 'Hover any card to read it big, with its current text beside it: what it says right now, its attributes, its mods, and where its power and defense come from. On a tablet, press and hold a card.' },
  { date: '2026-10-29', kind: 'change', text: 'Invaders are a small pile now: hover it, or tap its count, to spread it out. Spell tokens of the same size stack under a count, biggest first, at the far end of your units. Hover them for a summary.' },
  { date: '2026-10-29', kind: 'change', text: 'The classic board is gone: everyone plays on the regions board.' },
  { date: '2026-10-27', kind: 'new', text: 'Forgot to counterattack? If you confirm your blocks with units left over and none sent, the game now asks: pick the units to send (or All), or choose No counterattack. Send while blocking, as before, and it never asks.' },
  { date: '2026-10-25', kind: 'fix', text: 'Automaton of Abundance and Cosmic Conspirator: when you make a token you now choose which applies first, so you can copy a Robot and then swap both. Automaton copies each kind of token once per effect, grafted cards included.' },
  { date: '2026-10-25', kind: 'change', text: 'If the order of two effects only changes how big a number gets (Conduit of Pain with Powerful or Arbiter of Vitality, Proliferating Slime with Counter Thief), the bigger result is a one-click default; you can still pick the other order.' },
  { date: '2026-10-25', kind: 'change', text: "When both players have effects that could change the same thing, the initiative player's now apply first and nobody is asked. With a Counter Thief on each side, the other player's thief ends up with the counters." },
  { date: '2026-10-25', kind: 'fix', text: 'Units killed by Deadly, and units sacrificed by the same card (Perish, Cull and the rest), now die at the same moment as the others, so cards that react to deaths see all of them.' },
  { date: '2026-10-25', kind: 'change', text: 'If one card drops your opponent to 0 and also makes you draw from an empty deck, the game now waits for the card to finish, and then the higher life total wins.' },
  { date: '2026-10-25', kind: 'change', text: 'A Virus played by Tides of the Cosmos can now go onto a spell on the stack or a spell token in play, just like a Virus played from your hand.' },
  { date: '2026-10-25', kind: 'fix', text: 'Biomass Devourer, Cthyrian Rector and Murkdrop Distiller no longer lose track of their card when another copy of it leaves the bin first.' },
  { date: '2026-10-25', kind: 'fix', text: "The line under a spell on the stack now counts Arbiter of Vitality, Flux Resonator, Proliferating Slime and damage shields. On a touch screen, a bin card's Play button now works on the first tap." },
  { date: '2026-10-25', kind: 'fix', text: "Watching a game, the top player's hand no longer disappears when they have a lot of resources, and it is drawn bigger on smaller screens." },
  { date: '2026-10-25', kind: 'new', text: "The Learn to Play tutorial now ends with links to buy Algomancy or its print-and-play edition from the creator's shop." },
  { date: '2026-10-25', kind: 'fix', text: 'Torrential Reclamation now shows its current card text and image: for each ally recalled, each player sacrifices a unit and you lose 1 life. How it plays has not changed.' },
  { date: '2026-10-25', kind: 'change', text: 'If one effect drops both players to 0 life, the higher life total wins, even below 0. On an exact tie the player with initiative loses.' },
  { date: '2026-10-25', kind: 'change', text: 'Running out of cards now ends the game. In constructed, the player who has to draw from an empty deck and recycle pile loses. In live draft the game ends and the higher life total wins.' },
  { date: '2026-10-25', kind: 'fix', text: 'Inverted now reverses base stat changes too: a 7/5 made a 3/3 by Aberrant Statweaver is an 11/7 while Inverted. Ruinbringer and the other "delete all" cards now delete everything at once, so death triggers hear every unit.' },
  { date: '2026-10-25', kind: 'change', text: "In battle you can now apply a Virus to a spell token in play, yours or your opponent's. Giving a unit Sluggish after Swift damage now opens a chance to respond before its Sluggish strike." },
  { date: '2026-10-25', kind: 'change', text: 'In a draft you can now recycle a card for, or turn a Prismite into, a resource of any element. The elements outside your draft are under "more…".' },
  { date: '2026-10-25', kind: 'new', text: 'While you declare blockers, a card placed where it cannot block (a Feeble unit, a non-flyer against a flyer, an unmet Alluring duty) now shows a red (!), and the bar says why.' },
  { date: '2026-10-25', kind: 'change', text: 'On a touch screen, tapping your own spell token or a resource now shows the card first. Tap the Cast or Activate button that appears to use it.' },
  { date: '2026-10-25', kind: 'fix', text: "Clicking a card in your hand that you can't play now says why, and on the classic board hovering does too. The damage a spell on the stack says now counts Conduit of Pain and a Vulnerable target." },
  { date: '2026-10-25', kind: 'fix', text: 'Report works during a draft pick, a big counterattack no longer stretches the classic board, a second quick play flies from your hand, and a spectated top hand shows whole cards. Rewinding to the step before really goes back a step.' },
  { date: '2026-10-25', kind: 'fix', text: "League: sitting out a week now takes two presses, so a stray tap can't take you out of it. Sat out a week by mistake and its pairings are already up? The organizer can put you back in." },
  { date: '2026-10-25', kind: 'fix', text: "Proph and Stalwart Sentinel now trigger when you play a unit, not when it enters play. Their ability resolves before the unit arrives, and still happens if the unit is negated." },
  { date: '2026-10-25', kind: 'fix', text: "The deployment stack now resolves in the same order as the battle stack. An ability you activate goes on it like a card you play, so anything it triggers (a unit sacrificed to pay for it, say) resolves first." },
  { date: '2026-10-24', kind: 'new', text: "League achievements: play in a league season to earn League Regular (with rungs for 3 and 6 seasons), and win one for League Champion. They unlock when the season closes." },
  { date: '2026-10-24', kind: 'fix', text: "Playing without an account? When a game ends you can sign up right there and keep that game as your first. A name typed into a game no longer puts it on someone else's profile." },
  { date: '2026-10-24', kind: 'fix', text: "On a touch screen, tapping a card in your bin now just shows it instead of playing it. To use it, open your bin and tap the button under the card." },
  { date: '2026-10-24', kind: 'fix', text: "The glossary now explains Electric, Glimpse, Graft and Pure the way the game plays them: Electric excess is never lost, an expired glimpse can't be modded, and Pure switches off Tough, Balanced, Inverted and Unaware." },
  { date: '2026-10-24', kind: 'fix', text: 'Torrential Reclamation no longer makes anyone sacrifice a unit when it recalls nothing.' },
  { date: '2026-10-24', kind: 'fix', text: 'Balanced now always applies after Tough, whatever gave each one, so a Balanced unit always has equal power and defense. A 3/8 given a Balanced augment and then a Tough one is now 16/16, not 8/16.' },
  { date: '2026-10-24', kind: 'fix', text: 'The Everywhere names a card, and a token is not a card: Unit Tokens, Robots, Wisps and other tokens are no longer on its list.' },
  { date: '2026-10-24', kind: 'new', text: 'Finished a league season? Your place (Champion, Finalist or Participant) now shows as a trophy on your profile, and the final standings mark the champion and finalist.' },
  { date: '2026-10-24', kind: 'fix', text: 'Weekly challenges: a run whose last action both meets the goal and ends the game now counts, instead of failing to submit.' },
  { date: '2026-10-24', kind: 'new', text: "Hover or tap a card in your hand that you can't play and it now says why: not enough mana, the wrong step, or nothing to aim it at." },
  { date: '2026-10-24', kind: 'fix', text: 'A spell on the stack now shows the damage it will really deal, so a Powerful Fireball shows the doubled number.' },
  { date: '2026-10-24', kind: 'change', text: "When every unit an \"up to one\" ability can hit is your own, like Minor Kraken's recall, the game now asks before you pick one." },
  { date: '2026-10-24', kind: 'fix', text: 'Opening the link of a finished game now says the game is over and who won, instead of claiming there is no such game.' },
  { date: '2026-10-24', kind: 'fix', text: "Ancient One now borrows only the augment text of a neighbour's mod, and keeps its neighbours' \"when I leave\" abilities when it is recalled, cached or dies alongside them." },
  { date: '2026-10-24', kind: 'new', text: 'Card search now has is:bounded and is:unbounded, to find just the once-per-turn grafts or just the unlimited ones.' },
  { date: '2026-10-23', kind: 'change', text: 'Weekly challenges now have three leaderboards, each with its own winner: Fastest (fewest turns), Leanest (fewest cards) and Purest (fewest elements), plus an Overall view. Skill is gone.' },
  { date: '2026-10-23', kind: 'fix', text: "Ancient One beside Echo of Despair now makes copies of Ancient One. It also borrows its neighbours' grafted and granted abilities, two Ancient Ones side by side share everything, and a dying one has its neighbours' when-I-die abilities." },
  { date: '2026-10-23', kind: 'fix', text: "Paying X life is now one loss of X life, not X losses of 1. Life Plant with Flesh Tithe for 29 makes 29 units, not 1, and the same goes for Torrential Reclamation's life loss." },
  { date: '2026-10-23', kind: 'new', text: "A bug report sent from a weekly challenge or Learn to Play now includes your game, so we can replay exactly what happened." },
  { date: '2026-10-23', kind: 'new', text: "Watch on a closed challenge week now says whether the rules have changed since the run was played. A run that would no longer play out the same is marked \"played on older rules\"; its score and rank stand." },
  { date: '2026-10-23', kind: 'fix', text: "Vroot, Flowstone Arcanite and Blightmound now trigger on all combat damage their column deals, including damage that goes into Oorblak instead of the player." },
  { date: '2026-10-23', kind: 'fix', text: "Card Stats now count cards played from the cache, and mods applied from it." },
  { date: '2026-10-23', kind: 'new', text: "In battle you can now keep priority after you act and do something else before your opponent can answer: hold Ctrl as you play, or turn on the new Hold priority button next to Pass. Nobody can hold priority in deployment." },
  { date: '2026-10-23', kind: 'fix', text: "Wake the Dead now plays its units onto the stack, where they can be answered, and a spell unit casts its spell first. The Bonesculptor and Gridxlan simply let you play a unit from your bin, with nothing on the stack." },
  { date: '2026-10-23', kind: 'change', text: "Pure now ignores all other attributes, as printed: Tough, Balanced, Inverted and Unaware do not apply on a Pure unit, or on a unit in a fight or damage exchange with one. That includes a hit redirected into Oorblak." },
  { date: '2026-10-23', kind: 'fix', text: "A Lethal attack that goes entirely into Oorblak no longer kills the player, and a Thieving column draws nothing from it. Damage that gets past Oorblak still counts." },
  { date: '2026-10-23', kind: 'fix', text: "Gatekeeper of Souls only forces targets during a battle in its own region, and a Virus applied in that battle has to go on it too." },
  { date: '2026-10-23', kind: 'change', text: "Each region now has its own stack: an effect in one region can no longer answer a spell in the other region, or reach the bin of a player who is not there." },
  { date: '2026-10-23', kind: 'fix', text: "Blockers on either side of an unblocked column are no longer neighbours. A lone Hooba that dies before its attack trigger resolves still puts its unit into its formation." },
  { date: '2026-10-23', kind: 'fix', text: "An Ambush now pays costs other cards add to plays, like Arbiter of Armistice's life and Vengeance's sacrifice. A card played for free in the middle of an effect pays its own extra costs and debt too." },
  { date: '2026-10-23', kind: 'fix', text: "Copies of a unit, and Ancient One, now get a once-a-turn use for each ability they copy or borrow. A Prismite can be exchanged into a Shard, and tokens no longer appear on the erased pile." },
  { date: '2026-10-23', kind: 'fix', text: "Two copies of the same once-per-turn ability on one unit now each work once a turn. A Jollyglop wearing another Jollyglop makes units from both when it is dealt damage." },
  { date: '2026-10-21', kind: 'new', text: "Build on the table: a deck builder page with your cards in piles, and a challenge deck as a row in deal order. Drag cards from a binder of every card, around or back out. On a tablet, hold a card to lift it, or tap it, then where it goes." },
  { date: '2026-10-21', kind: 'new', text: "Weekly challenges: a new puzzle every Sunday. Build a deck in the exact order you want it dealt, reach the goal with as few cards, elements and turns as you can, and climb the leaderboard. Last week's decks open when the week ends." },
  { date: '2026-10-21', kind: 'fix', text: "Watching a game or a replay no longer shows the player's draw-phase prompt over the replay controls." },
  { date: '2026-10-21', kind: 'fix', text: "Tides of the Cosmos and Big Glimpse Card now shuffle your recycled cards in when the deck is short, so you see the full number of cards. Anything that reaches the bottom of your deck does the same." },
  { date: '2026-10-21', kind: 'fix', text: "A card played for free in the middle of an effect, as with Tides of the Cosmos, now asks for every target it needs, just as from hand. Tidal Reversion takes one unit of each player." },
  { date: '2026-10-21', kind: 'fix', text: "When the player with the initiative attacks or blocks and that sets off one of their own abilities, they now get to act first." },
  { date: '2026-10-21', kind: 'change', text: "Void Mandible, Eldritch Dreamtender and Cthyrian Rector are now sacrificed as their ability resolves, not when it goes on the stack. Kill one in response and its ability does nothing." },
  { date: '2026-10-21', kind: 'fix', text: "Enigmatic Warder, Gravitational Correction and Divine Intervention can now redirect a Virus being applied. Aimed at an effect with no targets, the two spells ask first; Warder only aims where it could be a target." },
  { date: '2026-10-21', kind: 'change', text: "Abilities that say you may target something now offer No targets at the first choice, instead of making you pick a target and decline later." },
  { date: '2026-10-21', kind: 'new', text: "Pressing Done in deployment or the haste step now asks first if you have not played anything but could have." },
  { date: '2026-10-21', kind: 'new', text: "Finished games have a Dispute game button next to Rematch, for when a bug decided the result. It files a report and tags the game; in a league, the organizer sees it." },
  { date: '2026-10-21', kind: 'change', text: "When you propose a take-back, each option now says what it takes back, and nothing is picked for you. In a hidden step you can only take back your own moves." },
  { date: '2026-10-21', kind: 'fix', text: "The card panel no longer crosses out an attribute a unit still has, such as Piercing gained after Transmogrifant started applying." },
  { date: '2026-10-18', kind: 'fix', text: "Scrapyard Custodian now draws when you create a Robot. Anything that arrives with counters counts as having them put on it, so Pestilent Mycelion triggers too, and in battle a Counter Thief takes them." },
  { date: '2026-10-18', kind: 'new', text: "Cards revealed to you now stay on screen until you close them or something new is revealed, and they no longer cover your hand. Right-click the table (or tap ☰) for Past reveals." },
  { date: '2026-10-18', kind: 'change', text: "In planning, drafting, choosing cards for the bottom and recycling no longer swap the card in the right-hand panel. Cards you play still show there." },
  { date: '2026-10-18', kind: 'fix', text: "The rot and debt counters next to a player's life are plain words now, without the little icons." },
  { date: '2026-10-18', kind: 'new', text: "League news now arrives in the bell: pairings, results, an opponent waiting. On the League page, suggest a time for a match; your opponent sees it in their own time zone, and you both get a reminder 15 minutes before." },
  { date: '2026-10-18', kind: 'new', text: "Invite your friends to a game. Make a room and your friends are listed under the room code, online ones first. Click one and they get a popup that takes them straight to your table. The new bell holds invites and friend requests." },
  { date: '2026-10-18', kind: 'change', text: "Augmented and grafted units now show each mod peeking out underneath, like on a real table, so you can see a mod land without hovering. Click the unit to see its mods' names; hover a name to see the card." },
  { date: '2026-10-18', kind: 'fix', text: "Meteor Shower now plays as its current card: it costs two Earth, and when you play it, it copies itself twice, so three separate Meteor Showers fall one after another." },
  { date: '2026-10-17', kind: 'new', text: "Beta: if the game gets something wrong, propose a fix from the table menu. When your opponent agrees you can set a life total, draw a missed card, move a card, or rewind a few actions." },
  { date: '2026-10-17', kind: 'change', text: "Units and spell tokens you send to counterattack now have to go: there is no \"Don't attack\" in a counterattack, and a lone unit forms by itself. If every attacker is gone before blocks, nothing can block, but you can still counterattack." },
  { date: '2026-10-17', kind: 'fix', text: "An Ambush is no longer treated as a spell: Cosmic Reversal, Dreadwave Devourer and other spell-only effects leave it alone, and Nothyr can now negate one." },
  { date: '2026-10-17', kind: 'fix', text: "Cards that say \"target\" now need their targets: Tilling the Graves needs two units in your bin, and X spells like Blight's End only let you pick an X you can fill." },
  { date: '2026-10-17', kind: 'new', text: "Ordering triggers: each pick shows its number, click one to take it back or Start over, then Confirm. Casting a group of spell tokens has an Undo last pick button." },
  { date: '2026-10-17', kind: 'fix', text: "When Tides of the Cosmos or Big Glimpse Card reveals cards, the other player now sees the cards themselves, not just a line in the log." },
  { date: '2026-10-17', kind: 'fix', text: "The Play button on the home page's league banner opens your match even if you haven't visited the League page. If the match can't start, the League page opens and says why." },
  { date: '2026-10-16', kind: 'new', text: 'Prediction Prophet\'s prediction now shows on the card, for both players.' },
  { date: '2026-10-16', kind: 'fix', text: 'Vroot\'s stack shows its own column\'s damage, not the whole attack\'s. A zoomed card greys only its type bar when attributes are off, and only its text box when abilities are off.' },
  { date: '2026-10-16', kind: 'fix', text: 'When nothing is picked yet for an "up to" target, the button reads "No targets" and is a normal button. An "up to" choice ends by itself once you have picked the most it allows.' },
  { date: '2026-10-16', kind: 'fix', text: 'Typing in the Report form no longer reaches the game: Enter, Ctrl+Z and Ctrl stay in the form, and the board waits a moment after you send.' },
  { date: '2026-10-16', kind: 'fix', text: '"Yes, activate?" now waits for an answer: only clicking the same unit again, Yes or Enter confirms, and other clicks do nothing. Discard and sacrifice costs skip the question and go straight to the pick.' },
  { date: '2026-10-16', kind: 'change', text: 'When several replacement effects apply at once they all apply, one after another, and when the order matters (two Oorblaks, two Counter Thieves) you choose it. Oorblak always takes a hit before Blightsea Polyp can turn it into rot.' },
  { date: '2026-10-16', kind: 'change', text: 'Wraiths choose which ally to shrink or augment as each one resolves, so a pile of Wraiths no longer fizzles while you still have an ally.' },
  { date: '2026-10-16', kind: 'fix', text: 'A unit that loses its abilities to Transmogrifant, Monke or The Everywhere now stops giving its other effects too. With two Transmogrifants in play, only the newer one works.' },
  { date: '2026-10-16', kind: 'fix', text: 'Automaton of Abundance copies a 3/3 or X/X token at its full size instead of as a 1/1, and two Automatons each add a copy.' },
  { date: '2026-10-16', kind: 'fix', text: 'Poisonous combat damage now counts as counters you put, so Wandering Blightshell draws. Removing counters no longer counts as putting them on.' },
  { date: '2026-10-16', kind: 'fix', text: 'Abduct can be played in battle against units that cost 1 or more, and its X menu offers only values that can take something.' },
  { date: '2026-10-13', kind: 'fix', text: 'Counter Thief is printed "Counter Theif": a deck or search using that spelling now finds the card, and so do saved decks, custom games and card stats.' },
  { date: '2026-10-12', kind: 'change', text: 'The game log and card details no longer show internal ruling numbers, and the About page now describes the comprehensive rules the client follows.' },
  { date: '2026-10-12', kind: 'new', text: 'The judge now answers from the full rules document as well, says when an answer rests on an unofficial ruling or on how the online client plays, and lists its sources under each answer with a link to the rule it rests on.' },
  { date: '2026-10-11', kind: 'change', text: 'In a battle the units grow into the room there is and stand in the middle of the fight, which widens only when a big attack needs it. Units waiting to block match the size of their slots, and on a small screen every rank now fits.' },
  { date: '2026-10-11', kind: 'fix', text: 'Life gained or lost from a trigger, such as Iyngstra\'s, now shows and sounds when the trigger resolves on the stack, not the moment you play the card.' },
  { date: '2026-10-11', kind: 'change', text: 'The game toggles (auto-pass, bluff haste, motion, board, sound) now sit behind "⋯ more" on a computer too, as they already did on a tablet. Rules and the judge stay where they were.' },
  { date: '2026-10-11', kind: 'fix', text: 'The tilted dice and chips on a zoomed card no longer have their corners cut off.' },
  { date: '2026-10-11', kind: 'fix', text: 'A card never triggers on its own play: Stalwart Sentinel and Proph played from your cache, bin or deck, and Bloomcaster or Void Mandible brought back by Wake the Dead, no longer count themselves.' },
  { date: '2026-10-10', kind: 'fix', text: 'Casting a spell token such as a Fireball now counts as playing a spell from outside your hand, so Stalwart Sentinel and Proph trigger on it.' },
  { date: '2026-10-10', kind: 'change', text: 'Piercing is a choice outside combat too: when a Piercing unit deals damage through Squish, Fight, Battle or an ability, its controller may keep the excess on the unit instead of sending it to the player.' },
  { date: '2026-10-10', kind: 'fix', text: 'Borrower of Forms now gets the augments of the unit it copies: a copied virus or other augment works on the copy, not just in its text.' },
  { date: '2026-10-10', kind: 'fix', text: 'Side-blocks can now be placed to the left of the attack as well as the right, and placement buttons number columns the same way the board does.' },
  { date: '2026-10-10', kind: 'new', text: 'Side-blocks: you can block where no attacker stands, with any number of units, each as its own column. A unit played in front of an unblocked attacker after blocks now blocks it.' },
  { date: '2026-10-10', kind: 'change', text: 'Piercing is now a choice: when your Piercing unit is blocked you split its damage yourself, and may keep the excess on the blocker instead of sending it to the player.' },
  { date: '2026-10-10', kind: 'fix', text: 'Resonant now deals damage, so Conduit of Pain and Powerful apply to it and Crevice Lurker taxes it. Conduit of Pain adds its 1 before Powerful doubles.' },
  { date: '2026-10-10', kind: 'change', text: 'A unit\'s effect still resolves after the unit dies, using how it last was: Bellowing Boulder stays Deadly, Flamebreath Initiate still makes a Fireball, and the Hoobas remember their formation.' },
  { date: '2026-10-10', kind: 'change', text: 'Ability stripping (Monke, Transmogrifant, Suppression Field, Formless) removes what a unit has when it applies; anything it gains afterwards still works. Suppression Field takes the whole column.' },
  { date: '2026-10-10', kind: 'fix', text: 'A spell needs every target it asks for before you can cast it (Fight, Tidal Reversion), and a target that stops being legal before it resolves is skipped.' },
  { date: '2026-10-10', kind: 'change', text: 'Tides of the Cosmos can play a card as a Virus, an Ambush or a Prophecy, and a card played mid-spell pays its extra costs. Under Stasis Sentry, X spells start at X = 3.' },
  { date: '2026-10-10', kind: 'fix', text: 'Copies such as Borrower of Forms use the copied card\'s cost and grafts and are not Unstable. A grafted cost can no longer be declined. Reconfigure keeps a once-per-turn ability used.' },
  { date: '2026-10-10', kind: 'change', text: 'On a phone or tablet, tapping a card in your hand now just shows it, so you can read it without playing it. Drag the card onto the table to play it.' },
  { date: '2026-10-10', kind: 'change', text: 'The deployment recap now waits for you: it stops after your opponent\'s moves and again after the end of turn. Press Space or Continue to go on; Skip jumps to the next stop. The haste step works the same way.' },
  { date: '2026-10-10', kind: 'fix', text: 'Twin Flame and other spells with two targets can now hit Gatekeeper of Souls and something else. Before, Gatekeeper of Souls took the only target.' },
  { date: '2026-10-10', kind: 'fix', text: 'While your opponent builds a counterattack, their units show at a readable size instead of squeezed and cut off at the edge of the fight.' },
  { date: '2026-10-06', kind: 'fix', text: 'You can counterattack with any number of units: the counterattack box wraps onto more rows instead of running off the edge, and Counterattack with the rest sends every unit you have left in one click.' },
  { date: '2026-10-06', kind: 'fix', text: 'A unit that drops to 0 defense outside combat now dies straight away. Dreadspawn Horror could sit at 0 defense after the turn\'s draw and survive the whole turn.' },
  { date: '2026-10-04', kind: 'change', text: 'The league banner is shorter: its How it works list folds away, and starts folded once you have joined.' },
  { date: '2026-10-04', kind: 'change', text: 'The league is a button away: look for League on the home page and on your profile, even with the league banner folded.' },
  { date: '2026-10-04', kind: 'new', text: 'The October League is open! Sign up from the home page, mark when you can play, and this week play anyone free when you are. Weekly pairings start Sunday 11 October, with a final in November.' },
  { date: '2026-10-04', kind: 'fix', text: 'Cached cards now work exactly like cards in your hand: a cached Virus can be applied in battle, and a cached Ambush card can ambush.' },
  { date: '2026-10-04', kind: 'change', text: 'A Glimpse during deployment or the haste step stays hidden from your opponent until the recap, where it pops up. Once a Glimpse has shown you cards, undo cannot take it back.' },
  { date: '2026-10-04', kind: 'change', text: 'Activating an ability no longer asks you to confirm while you can still undo it (planning, haste and deployment). In battle it still asks.' },
  { date: '2026-10-04', kind: 'change', text: 'The deployment recap now pauses a moment before the next turn starts.' },
  { date: '2026-10-04', kind: 'fix', text: 'A server update no longer warns that your game was restored onto changed rules when nothing changed.' },
  { date: '2026-10-04', kind: 'fix', text: 'Unstable Apparition now makes its Fireball when you play an X spell, sized to the X you paid. It used to count the spell as costing 0, make nothing, and still use up its once-per-turn trigger.' },
  { date: '2026-10-04', kind: 'new', text: 'Spells on the stack now show their attributes as chips, the way units do, including ones another card gives them, like the Powerful your Fireballs get from Emberflame Enlightener.' },
  { date: '2026-10-04', kind: 'fix', text: 'A spell that removes its own target and is still resolving, like Celestial Purge mid-Glimpse, no longer says its target is gone.' },
  { date: '2026-10-04', kind: 'fix', text: 'Constructed games now show the elements each side played, yours first, instead of always reading fire, water and earth.' },
  { date: '2026-10-04', kind: 'change', text: 'The clock setting moved off the top of the home page: it is under Custom rules on Live draft and under Options on Constructed. Changing it does not make a game custom.' },
  { date: '2026-10-04', kind: 'change', text: 'Games nobody is in now close on their own: an hour after the last move if fewer than five moves were made, otherwise twelve hours. A closed game has no winner and is not rated.' },
  { date: '2026-10-03', kind: 'new', text: 'No more pop-up list of your opponent\'s deployment: their moves now play back on the board one at a time, then the end of turn does the same. Your clock is paused while it plays, and Space skips it.' },
  { date: '2026-10-03', kind: 'fix', text: 'A card you play now makes one smooth trip, from your hand to the stack and then onto the board, and tokens fly out of the card that made them. No more copies flickering in two places, and the stack window stays put.' },
  { date: '2026-10-01', kind: 'new', text: 'Casting a group of Burst tokens lets you choose their order: click the one that should resolve first and aim it, then the next. The first one you pick resolves first.' },
  { date: '2026-10-01', kind: 'change', text: 'Spell tokens show their X as a big die face on the card, so a Fireball 3 and a Fireball 5 are easy to tell apart.' },
  { date: '2026-10-01', kind: 'change', text: 'The cache is redone: each cached card shows on the table with a chip that says where it stands, such as a prophecy count that ticks up, "free" once fulfilled, or "turn" for a glimpse.' },
  { date: '2026-10-01', kind: 'fix', text: 'Your cache shows a whole card again beside your bin instead of a sliver, and the dimmed background behind a window no longer leaves a bright strip beside the side panel.' },
  { date: '2026-10-01', kind: 'change', text: 'Interdiction Rift now says plainly that you target an opponent, who then chooses which of their own effects is negated.' },
  { date: '2026-10-01', kind: 'fix', text: 'A card you glimpsed can now be prophesied from your cache during deployment, just as it could from your hand.' },
  { date: '2026-09-30', kind: 'fix', text: 'The card you are playing now waits beside the stack, over the region not in use, and neither it nor the stack window sits on top of units or labels any more: each takes the nearest empty spot.' },
  { date: '2026-09-30', kind: 'new', text: 'Building a counterattack has its own layout: the units you sent wait full-size beside the fight, every slot is drawn, and "One column" or "Pairs" builds a shape in one click.' },
  { date: '2026-09-30', kind: 'fix', text: 'Divine Intervention, Gravitational Correction and Hexbane Shiitake can no longer aim two targets of one spell at the same unit, and each new target must be one that spell could have chosen.' },
  { date: '2026-09-30', kind: 'fix', text: 'A column whose blocker was removed now says "blocker gone" instead of "unblocked". It always stayed blocked; the board just said otherwise.' },
  { date: '2026-09-30', kind: 'fix', text: 'An opponent\'s revealed hand stays on screen during a battle, over the region not being fought in.' },
  { date: '2026-09-30', kind: 'change', text: 'While the report form is open, nothing passes for you, so the moment you are reporting stays put. An extra sacrifice cost now says it is a cost, not a target.' },
  { date: '2026-09-30', kind: 'change', text: 'The card you are playing now waits at the bottom-left of the table while you make its choices, with its arrows coming from it, instead of vanishing from your hand. Cancel and it goes back.' },
  { date: '2026-09-30', kind: 'change', text: 'You now choose by clicking the card or player on the table: targets, sacrifices, discards, a mod to erase. The bar keeps plain buttons, and pictures only for cards not in play. A glowing card says "Keep" or "Discard" when it matters.' },
  { date: '2026-09-30', kind: 'new', text: 'The stack now says what each spell and ability will do, in one short line with the real names: "Negate Twin Flame. Rashi draws a card." Amounts show as a number, or as "X (currently 4)" when checked on resolve.' },
  { date: '2026-09-30', kind: 'change', text: 'The stack speaks in fewer colours: yours, theirs, grey for anything that fizzled, and red for an effect whose target has gone. Hovering a stack card now shows what it does and when it resolves.' },
  { date: '2026-09-30', kind: 'change', text: 'Abilities on the stack no longer look like cards: they are shorter, with a printed-style name bar, and a grafted or augmented ability shows the text it is carrying. Reconfigure, Fight and friends now say which target does what.' },
  { date: '2026-09-28', kind: 'change', text: 'Spell tokens now count as spells you play: The Silent and Tranquility make them cost more, Stasis Sentry makes them cost 3 in battle, and casting one counts toward spells played this battle.' },
  { date: '2026-09-28', kind: 'change', text: 'A token dying is no longer a card being trashed. Dropslime, Splort, Muck Rummager and the other trash cards count only real cards now.' },
  { date: '2026-09-28', kind: 'new', text: 'Wake the Dead and Tides of the Cosmos open a picker: their bin and yours side by side, click up to two cards, and the mana left is shown as you go.' },
  { date: '2026-09-28', kind: 'fix', text: 'While you have Pass all on, your clock no longer runs. When one card triggers several times in a row, the triggers now resolve three times as fast.' },
  { date: '2026-09-28', kind: 'change', text: 'Unit power and defence now sit in the top-right corner, as on the printed cards. The prompt bar, the waiting line and the erased cards window say much less, and the catching-up counter is gone.' },
  { date: '2026-09-28', kind: 'fix', text: 'After a game ends, the last attack stays on the board, so you can see how it finished. Inexorable Miasma no longer asks when no unit has a -1/-1 counter, and Cosmic Conspirator shows the kept token as a card.' },
  { date: '2026-09-28', kind: 'fix', text: 'Format Fluent now asks for the two formats you can actually play: live draft and constructed.' },
  { date: '2026-09-27', kind: 'new', text: 'Metagame has a Card Stats tab: win rates in hand, in the opening hand and when played, pick rates, how often each card is main-decked, and how every element and colour pair is doing — from every game played here.' },
  { date: '2026-09-27', kind: 'new', text: 'You can now drag cards: drag a card from your hand onto the table to play it, onto a unit to augment or graft it, or onto a formation slot to build an attack or blocks. Clicking works as before.' },
  { date: '2026-09-27', kind: 'new', text: 'On a tablet or phone, press and hold any card to read it up close. Letting go does nothing, so you can look without playing.' },
  { date: '2026-09-27', kind: 'change', text: 'Better on tablets and foldables: on a narrow screen the side panel slides in from a ☰ button, buttons are easier to tap, and the long how-to sentences are gone from the prompt bar.' },
  { date: '2026-09-27', kind: 'change', text: 'On a tablet or phone the side panel is compact: table, report and undo are icons, and the rules, the judge and the game settings are behind a "more" button. Computers keep the full panel.' },
  { date: '2026-09-27', kind: 'change', text: 'The draft step and choosing cards to put on the bottom now open in their own window. Press "look at the board" to check the table, and "back to the draft" to carry on.' },
  { date: '2026-09-27', kind: 'new', text: 'Building an attack or blocks? Click a unit, then press a number key to put it in that column: the front if it is free, otherwise the back.' },
  { date: '2026-09-27', kind: 'fix', text: 'A spell or ability that targets a formation now points its arrow at that formation in the battle, not at the player\'s side of the board.' },
  { date: '2026-09-27', kind: 'new', text: 'A unit whose abilities or attributes have been switched off now shows it: a ⊘ marker on the card, and when you zoom in, its rules are greyed out with a note saying what turned them off.' },
  { date: '2026-09-27', kind: 'change', text: 'Keyword reminders like Unaware, Feeble and Sneaky now use the short sentence printed on the cards. The full explanation stays in the rules reference.' },
  { date: '2026-09-27', kind: 'change', text: 'Face-down cards, like your opponent\'s hand, now show the real Algomancy card back.' },
  { date: '2026-09-27', kind: 'fix', text: 'Cards in your hand that can be used more than one way have a single green border again, and their label says play instead of cast.' },
  { date: '2026-09-27', kind: 'change', text: 'In a battle, spell tokens and other invaders now stand small down the right of the fight instead of in a row above it, so the columns get more room. Columns sit closer together, and the bin no longer runs into its border.' },
  { date: '2026-09-27', kind: 'fix', text: 'Cards like Soul Siphon now show a single X on your hand card: the best you can get right now. The side panel lists each option and keeps it up to date, so it no longer sticks at 0.' },
  { date: '2026-09-27', kind: 'change', text: 'Clicking a dormant resource to activate it no longer puts its card in the side panel.' },
  { date: '2026-09-27', kind: 'fix', text: 'Debt Blep is a Virus card, as its printed card shows, so it can now be played as a virus.' },
  { date: '2026-09-27', kind: 'fix', text: 'On a zoomed card with a Virus, Battle or Haste symbol by its name, the live power and defense now sit over the printed numbers instead of covering the symbol.' },
  { date: '2026-09-26', kind: 'change', text: 'The regions board is now the default for everyone. Prefer the original layout? The ▦ board button in the side panel switches back to classic, and remembers your choice.' },
  { date: '2026-09-26', kind: 'fix', text: 'A unit whose only ability is Unaware now shows a one-line reminder instead of a whole paragraph. The full explanation is in the rules reference.' },
  { date: '2026-09-26', kind: 'change', text: 'On the new board layout, the bar with your prompt and buttons is only as tall as it needs to be, so a battle gets its room back.' },
  { date: '2026-09-26', kind: 'change', text: 'On the new board layout, the glowing border takes you into your opponent\'s region only once you attack, not while you are still choosing attackers. When you commit, it grows to take you in.' },
  { date: '2026-09-26', kind: 'change', text: 'On the new board layout, names and life totals stay put in their corners. Resources have clear edges and counts, hovering them shows your mana at a glance, and dormant ones spread out when you can activate them.' },
  { date: '2026-09-26', kind: 'fix', text: 'A mod tucked under a card now shows the right slice on cards with a light text box, like Murkstalker, Proph and Flzzz. Some showed a line that does not transfer, or missed the symbol entirely.' },
  { date: '2026-09-26', kind: 'change', text: 'On the new board layout, a zoomed card now shows its mods underneath, its counters as dice, and its live power/defense where the card prints it. It keeps its highlight, and stays put while its menu is open.' },
  { date: '2026-09-25', kind: 'fix', text: 'A mod tucked under a unit now shows exactly the part it gives. Cards that give their attributes from the type line, like Resonant Form, used to have that line cut off.' },
  { date: '2026-09-25', kind: 'fix', text: 'Gublin, Its Dark Bubb and Just a Unit now give their attribute when you augment with them, as printed. They gave nothing before.' },
  { date: '2026-09-25', kind: 'fix', text: 'Hooba-Nan now also makes a 1/1 in the empty column past each end of your line. On the edge it makes two, and on its own it makes three.' },
  { date: '2026-09-25', kind: 'change', text: 'While you set up an attack or block, you can put a unit in a back slot before the front one is filled. If the front is still empty when you confirm, it moves up.' },
  { date: '2026-09-24', kind: 'new', text: 'This list. Every update to the site adds a line here, and the lines added since your last visit are marked.' },
  { date: '2026-09-23', kind: 'new', text: 'Watch a finished game back, one action at a time. Press ▶ on any game in your match history or on a deck’s games.' },
  { date: '2026-09-23', kind: 'new', text: 'Try the new regions board: ▦ in the side rail switches layouts. Each player’s region gets its own colour. The classic board is still the default.' },
  { date: '2026-09-23', kind: 'change', text: '“Local hotseat” is gone from the home screen. It was a test rig, not a way to play.' },
  { date: '2026-09-21', kind: 'fix', text: 'Caught up with Caleb’s errata to ten Light & Dark cards, including Deathcoil Construct, Blob of the Dark Order, Greed Angel and Tithe Enforcer.' },
  { date: '2026-09-20', kind: 'change', text: 'Life totals are bigger and flash red or green, with the amount, every time they change.' },
  { date: '2026-09-20', kind: 'fix', text: 'An expired glimpse is gone for good: a cached card can no longer be grafted or augmented after its window closes.' },
  { date: '2026-09-20', kind: 'fix', text: 'Eleven Light & Dark cards had lost affinity pips from their alternative costs, and two had lost the cost altogether. Fixed from the card scans.' },
  { date: '2026-09-20', kind: 'fix', text: 'Bin and cache abilities no longer fire while the card is on the battlefield. Cinder Scuttler can’t return itself from a fight it died in.' },
  { date: '2026-09-20', kind: 'change', text: 'Card panels show one short sentence per keyword. The full rule is in the Rules reference.' },
  { date: '2026-09-20', kind: 'new', text: 'New decks are shared by default. The Metagame list shows legal decks that people have actually played, and a deck exports as a full file with its description and cover.' },
  { date: '2026-09-20', kind: 'change', text: 'Deck builder tidy-up: Play and settings buttons at the side, fewer banners, and pressing ? while writing a description no longer erases it.' },
  { date: '2026-09-19', kind: 'new', text: 'You can recycle for a Prismite and choose its element later. Recycling for a Shard is at the bottom of “more…”.' },
  { date: '2026-09-18', kind: 'new', text: 'Single Card Duel: each player blind-picks one card and plays thirty copies of it. Find it under Constructed, and see which cards win on the Metagame page’s card ladder.' },
  { date: '2026-09-18', kind: 'new', text: 'Learn to Play: a guided game against a tutorial bot, with a short lesson each time something new comes up. Under “On your own” on the home page.' },
  { date: '2026-09-17', kind: 'fix', text: 'Light and Dark Resource cards show their official art and turn up in card search.' },
  { date: '2026-09-16', kind: 'change', text: 'Recycled cards now go past a mark at the bottom of your deck and are shuffled back in when the deck runs out. The deck counter shows how many.' },
  { date: '2026-09-16', kind: 'fix', text: 'Three bugs you reported: Sluggish now holds its triggers between split damage steps, units in a column share its attributes for effect damage, and Formless strips the whole column.' },
  { date: '2026-09-15', kind: 'new', text: 'How to play and the full Rulebook open from the home page, and the footer links the Algomancy Discord. A background tab’s title flashes when a match is found or it’s your move.' },
  { date: '2026-09-14', kind: 'new', text: 'Custom rules for live drafts: pack size, number of elements, Simple cards only, bans, starting life, hand size and draws. Custom games are kept out of your stats.' },
  { date: '2026-09-14', kind: 'change', text: 'The site moved to algomancy.online. Old links, room links included, redirect here.' },
  { date: '2026-09-05', kind: 'change', text: 'Better on an iPad: no hover popup after a tap, card menus in the side rail, and Pass and Confirm at the bottom of the screen for everyone.' },
  { date: '2026-09-05', kind: 'new', text: 'Choose your favourite element on your stats tab. It shows as its icon on your profile and friends list.' },
  { date: '2026-09-05', kind: 'change', text: 'A turn-1 concede no longer counts as a game, and a concede by turn 2 moves ratings by half.' },
  { date: '2026-09-05', kind: 'change', text: 'The opponent’s turn summary reads like a sentence: “played Flesh Tithe (X = 11), lost 11 life”, not a log.' },
  { date: '2026-09-05', kind: 'new', text: 'The Rules reference reads like the printed rules: the help cards, the manual and the card reminders, with a search box.' },
  { date: '2026-09-05', kind: 'new', text: 'The Report button is on every page. Pick bug, UX issue or feature request, say how bad it is, and add a note.' },
  { date: '2026-09-05', kind: 'new', text: 'Algomancy Online opens to players: live drafts, constructed games, accounts and stats.' },
];

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "23 Sep" */
export function updateDay(iso: string): string {
  const [, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[(m ?? 1) - 1]}`;
}

/*
 * NEW SINCE YOU LAST LOOKED. The browser keeps how many entries it had shown
 * (`SEEN_KEY`); the ones above that count are new. A COUNT, not a date: two
 * pushes on one day are two lines, and a date would call the second one seen.
 * The list only ever grows at the top, so the count is exact.
 *
 * Since 2026-11-03 (docs/24) the list is behind a button, so "seen" means the
 * list was OPENED (`markUpdatesSeen`), not that the home page loaded — until
 * then the first home paint of each page load advanced it. A first visit
 * (nothing stored) badges nothing, since everything is new to them, and
 * records today's count, so the NEXT entry is the first one badged.
 *
 * The open list marks the rows that were new when it was first opened in
 * this page load (`markedFrom`), so opening it does not wipe the marks off
 * the very list being read; the badge, read from storage, clears at once.
 */
const SEEN_KEY = 'algoUpdatesSeen';

/** the count stored, or null on a first visit (or with storage blocked) */
function storedSeen(): number | null {
  try {
    const raw = localStorage.getItem(SEEN_KEY);
    return raw !== null && /^\d+$/.test(raw) ? Number(raw) : null;
  } catch { return null; }
}
function storeSeen(n: number): void {
  try { localStorage.setItem(SEEN_KEY, String(n)); } catch { /* storage blocked, or no DOM: nothing remembered */ }
}

/** what the stored count was when the list was first opened this page load; undefined = not opened yet */
let markedFrom: number | null | undefined;

/** How many entries are newer than the last time the list was opened: the
 * Updates button's badge. 0 on a first visit, which records the count. */
export function updatesUnseen(list: readonly Update[] = UPDATES): number {
  const seen = storedSeen();
  if (seen === null) { storeSeen(list.length); return 0; }
  return Math.max(0, list.length - seen);
}

/** The list was opened: everything in it is seen now. */
export function markUpdatesSeen(list: readonly Update[] = UPDATES): void {
  if (markedFrom === undefined) markedFrom = storedSeen();
  storeSeen(list.length);
}

/** the count the drawn list marks rows from (null: mark nothing) */
const seenForList = (): number | null => (markedFrom !== undefined ? markedFrom : storedSeen());

/** one row; `showDate` is false for a second entry on the same day */
function rowHtml(u: Update, showDate: boolean, unseen: boolean): string {
  return `<li class="upd ${u.kind}${unseen ? ' unseen' : ''}">
      <time datetime="${u.date}">${showDate ? updateDay(u.date) : ''}</time>
      <span class="updkind">${KIND_LABEL[u.kind]}</span>
      <p>${esc(u.text)}</p>
    </li>`;
}

/** `unseen` rows are marked; `from` is the first row's index in the whole list */
function listHtml(list: readonly Update[], prevDate: string | null, unseen: number, from = 0): string {
  return list.map((u, i) => rowHtml(u, u.date !== (i ? list[i - 1]!.date : prevDate), from + i < unseen)).join('');
}

/** whether "Older updates" is open — kept across home repaints, which rebuild it */
let olderOpen = false;

const unseenOf = (list: readonly Update[], seen: number | null): number =>
  (seen === null ? 0 : Math.max(0, list.length - seen));

/**
 * The list alone — the newest SHOWN_UPDATES open, the rest under "Older
 * updates (n)" — for a sheet with its own heading. Empty when there is
 * nothing to say. `seen` as for updatesHtml.
 */
export function updatesListHtml(list: readonly Update[] = UPDATES, seen: number | null = seenForList()): string {
  if (!list.length) return '';
  const unseen = unseenOf(list, seen);
  const shown = list.slice(0, SHOWN_UPDATES);
  const older = list.slice(SHOWN_UPDATES);
  return `<ol class="updlist">${listHtml(shown, null, unseen)}</ol>
    ${older.length ? `<details class="updolder"${olderOpen ? ' open' : ''}>
      <summary>Older updates (${older.length})</summary>
      <ol class="updlist">${listHtml(older, shown[shown.length - 1]!.date, unseen, SHOWN_UPDATES)}</ol>
    </details>` : ''}`;
}

/**
 * The band: the heading, its "N new" note and the list. Empty when there is
 * nothing to say. `seen` is how many entries this browser had already seen
 * (null: a first visit) — by default the count when the list was opened.
 */
export function updatesHtml(list: readonly Update[] = UPDATES, seen: number | null = seenForList()): string {
  if (!list.length) return '';
  const unseen = unseenOf(list, seen);
  return `<section class="updates" aria-labelledby="upd-h">
    <h2 id="upd-h">Recent updates${unseen ? `<span class="updnew">${unseen} new since your last visit</span>` : ''}</h2>
    ${updatesListHtml(list, seen)}
  </section>`;
}

/** after a paint that drew the list: remember the disclosure, since the next paint rebuilds it */
export function wireUpdates(): void {
  const d = document.querySelector?.('.updolder') as HTMLDetailsElement | null;
  d?.addEventListener?.('toggle', () => { olderOpen = d.open; });
}
