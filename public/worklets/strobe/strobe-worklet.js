// OpenStand's strobe tuner: the AudioWorklet module behind the tuner's Strobe display and its
// tenth-of-a-cent reading. Plain JavaScript with no imports: src/audio/strobe.js loads this file as
// it is with audioWorklet.addModule(), and tests/strobe-dsp.test.mjs imports the same file to drive
// StrobeAnalyser with synthetic tones.
//
// How it works. For each band k (the note's first four partials) the input is multiplied by a
// complex oscillator at k times the target pitch and low-passed. What is left of the k-th partial
// turns at its distance from k × target: one way when the note is sharp, the other way when it is
// flat, and not at all when it is on pitch. That angle, divided by k, moves the band's wave on screen, so
// a note's harmonics move all the bands together, while a string's slightly sharp upper partials
// move the upper bands a little faster, as on a mechanical strobe.
//
// Speed. Close to pitch the waves follow the measured angle exactly, scaled so that one cent off
// moves them one wave a second whatever the note (a tenth of a cent is a slow creep). Further off
// the speed levels out at six waves a second, so a fast drift never strobes backwards on screen.
//
// The reading. Each band sums its angle over 10 ms segments, and its reading is the median of the
// last quarter second's segments. A system that drops or repeats a block of audio makes the input
// jump, and each band's narrow filter carries a jump for about 35 periods of the note. Above 300 Hz
// that is a few segments, which the median leaves out; at a low note it is most of a second (at B0),
// and the reading would be tens of cents off all that time. There the jump is repaired instead (see
// "Jumps"), so that the filters never carry it. While a repair is under way a band's reading leaves
// out the segments the jump may have touched, and stays where it was while fewer than ten are left;
// once the repair is made those segments are dropped, and if it is given up they count again, unless
// the band holds its reading (see "Holding"). A band that had paused before the burst (see "Stops")
// leaves none out: the note it read had stopped, so no repair can keep its reading, and when the
// string is plucked again at a new pitch the new note's segments soon outvote the old ones, as with
// no repair. The waves are not held back meanwhile: they move as the band's angle swings with the
// jump, and once the repair is made they carry on from where that left them, without the rest of the
// jump's swing.
//
// Stops. When a note stops, its bands take 0.2 to 0.5 s to fall silent (a bass's low E up to a
// second), and what they turn by meanwhile is their filters ringing down and the room. Read as the
// note, that would pull the number off, and the meter holds its last number until the tail ends. So a
// band whose input falls fast, to under a third of its recent level, pauses: its wave stops, and
// its reading stays. If most of that level comes back at once (two strings beating, a tremolo), the
// band goes on from there. If not, it measures afresh, but its wave stays still until that much is
// back or its segments agree (loosely will do if it is not far fainter): what is left may be only its
// filter, still ringing, or the room. While it waits so and another band goes on, it is as dark as
// noise: lit and still, it would look in tune. A room that rings on lets a note die more slowly than
// that; the wave then goes on with the sound, but a full reading is held in the same way. And while
// any band's input has just fallen, the number comes from the band it came from before, or from none.
// A jump can make a band's input dip for a moment too, as the old waveform and the new cancel in its
// filter: the band pauses, and goes on once the repair has given its filter back the level it had.
//
// Besides, a reading always needs segments that agree: a note's do, noise's seldom, so a note that
// fades into the noise ends on its last steady number. A band that has given a reading keeps its
// agreement while a repair leaves its newest segments out, or has dropped so many of them that too
// few are left to tell, as it keeps its number.
//
// Jumps. A note's waveform repeats every period, so the input less itself one period back is nearly
// nothing, and that difference less itself one period back is nearer still, even for a note well off
// the target's pitch. A jump shows as a burst in this second difference, two periods long and well
// above where it stood over the 40 ms before (a mains hum waxes and wanes over that time). Two and a
// half periods after it the analyser finds where, in the input from before the jump, the new waveform
// lines up with the old (to a fraction of a sample), and how far each partial has turned against the
// old over the last two of those periods (a string's upper partials are a little sharp, so each turns
// its own way). The filter state each band had there, turned by the band's oscillator over the same
// time and by its partial's turn, is the state it would have now had the input always been the jumped
// one: the band is given that state, and its filter carries on as if nothing had happened. More jumps
// while one is being repaired (blocks are often dropped a few at a time) are lined up with the input
// from before the first. A burst that is not a jump either does not line up closely (a noise, a hum,
// a string plucked again) or leaves the note repeating itself less closely than before the first
// jump (a note that started or changed pitch). Then the next stretch is tried, and after three the
// repair is given up: the bands read the new note just as they would have with no repair (unless
// they hold, see "Holding"), and a later repair starts only from filter states that have settled
// since.
//
// Holding. A string plucked again while it still rings makes a burst like a jump's, but a new
// attack seldom lines up with the old one, so its repair is given up, and at a low note the filters
// carry the pluck for most of a second, tens of cents off at B0. So when the repair is given up, a
// band whose partial lies under 140 Hz may hold the reading it had before the burst (its wave moves
// on as ever): for two and a half of its filter's settling times (about a second at B0, 0.38 s at
// E2) from the latest burst given up (plucks in quick succession are given up as one burst), and
// then until ten of its segments, as many as a reading needs, started after that; a burst repaired
// while a hold runs lengthens it in the same way (a string plucked again may line up, and its filter
// is then left a little of the attack to settle from). The filters lag the note, so whether it may
// hold is decided against the input itself: over the two periods before the burst (ending 5 ms
// before where the detector found it, which may lie a little way into an attack that does not start
// at once), and again over the last two when the repair is given up, each band's partial is
// measured directly, by how far it turns in a period. A band may hold only if, before the burst, its
// reading and what a hold would show (the median of its last ten segments) were both within half a
// cent of the note, and if at the give-up the note has kept its pitch: over its last period it
// repeats itself one of its own periods on (the period it had before the burst) about as closely as
// it did then, once the input a period back is scaled to match it (a note dying away repeats itself
// as closely as a steady one), its power has not fallen below a sixteenth of what it was (a damped
// string dies away repeating itself closely), and the reading to be held is within half a cent of
// the note now, or two and a half cents after a single pluck, whose pitch is still settling back from
// its attack. Where the last periods before the give-up are not clear of the burst (a give-up that
// comes early, for want of kept input or of settled filter states, or soon after the last of plucks
// too close together to hear the note between them), only a hold already under way, one after a
// single pluck, or one where the note's last two periods came after the latest pluck and repeat
// themselves as above, goes on what the band agreed before the burst, until the first check heard
// the note. Give-ups of bursts that began while a hold ran (a string plucked over and over) make a
// run, and their holds follow on from one another while each finds the note where the hold has it
// (or follows it, below), but never past two holds from the run's first burst: from then on the
// reading follows its segments, whatever comes meanwhile, and holds again only after a burst that
// comes once the band's segments have caught up with the last one (its settling time and a quarter
// of a second).
//
// A hold follows the note as the input has it. Each time the note is heard while a hold runs (from
// the periods just before a burst, at a give-up, and at the checks every 40 ms), if it repeats itself
// one of its own periods on at the pitch heard as closely as a note that kept its pitch must (above),
// the reading held becomes the pitch heard, provided that is within half a cent of the reading or of
// the pitch heard the time before. So a hold shows the note's own pitch, and a note retuned or
// sliding while it is plucked over and over is followed within a hearing or two rather than held
// through. Such a note heard further than that from both is heard once more before the hold lets go:
// one hearing of a note whose level swings fast can be off by more. Otherwise a hold keeps its
// reading while the note is heard within half a cent of it (two and a half after a single pluck,
// shrinking from one check to the next), and a note that changed pitch is not held: a hold under way
// is let go as soon as a stretch tried for the repair finds that the note no longer repeats itself
// as it did, or the note is heard further from the reading held, and the reading follows the note
// as it would with no repair. Nor is a note's start held, before its band has given a reading.
//
// Where nothing is repaired. A burst that cannot be lined up closely enough, or a jump that cannot be
// seen at all, is left as it is: in noise worse than about 20 dB under the note, with mains hum above
// about 5 to 10% of a low fundamental, with another note ringing, in a note dying away in under about
// a second at B0 (half a second at E1 and A1), and in the first half second or so of a low note,
// before the detector knows how closely the note repeats itself. There the reading behaves as it did
// before jumps were repaired, off for as long as the filters carry the jump, except where a repair was
// tried and given up while the note kept its pitch and the band's reading agreed with it: a band
// under 140 Hz then holds its reading, as after a pluck.
//
// Cost. A repair is worked out within the one call of process() where it falls due, so its work is
// bounded rather than spread, whatever the note and the sample rate (22.05 to 192 kHz): the lining up
// compares at most 65 lags across a period (twice as many at 96 kHz and four times at 192 kHz), each
// over at most 48 samples spread through the stretch, then at most two passes of up to 23 lags around
// the best, and the best and its two neighbours once more, each over at most 4,096 samples; where the
// best is the period's first lag, the later half of the period is looked through once more in the
// same way, which at most doubles that. The match the repair makes is measured over every sample of
// two periods, and the other checks look at no more than 1,024 samples each. Each partial's turn, and
// the note's own pitch at a burst, a give-up and a check, is measured from 256 sums that between them
// take in every sample of two periods (every second one at 96 kHz, every fourth at 192 kHz): about
// 3,100 samples at B0, 5,900 at C0. In all, no block read more than about 230,000 samples, counted
// over storms of jumps and fast re-plucks at every rate and note (the most at C0 and 192 kHz).
// Measured on a desktop computer with other work running, once the engine has compiled it, a block
// takes 10 to 13 µs on average at 192 kHz (2% of its 0.67 ms) and 13 to 16 µs at 48 kHz (of 2.7 ms),
// and the longest, where a repair fell due, about a millisecond: 0.9 to 1.2 ms at most at 192 kHz
// (up to 2 ms where much other work kept the machine busy), which the output's buffer of several
// blocks takes in. In the first ten seconds of a session, while the engine compiles, a block takes
// up to 1.5 to 4 ms at either rate; while the rehearsal plays (see Rehearsal), about 20 to 30 µs
// more on average than after it, the longest up to 2 ms on the app's engine and, once or twice, up
// to 5 ms on the test runner's.
//
// Allocation. The garbage collector must not stop the audio thread, so once the engine has compiled
// it the audio path allocates nothing while a note plays: the analyser's work is kept in typed arrays
// made up front, and results pass back in fields rather than as return values (which the engine
// boxes whenever a call is not inlined). A position is a double that is never one of the engine's
// small integers (see ORIGIN); the counts of samples passed from one method to another (until(), the
// repair's lags and strides) are small integers, which the engine passes as they are. Every field
// that holds a position or a measured number starts as a double (−0, or a fraction for the
// report's), so that no value stored long into a run (the first jump's share) changes the kind of
// number the field holds and makes the engine throw away the code that uses it; and every number and
// flag field is written a second time when the analyser is made (see loosen()), since the engine
// also throws away code that took a field written only once for a constant, the first time the field
// changes. report() fills one of two objects it keeps, one for a reading and one for none, so that
// each field keeps one kind; the processor posts it, and the message is a copy. A caller that keeps a
// report must copy it too, since the next call overwrites it. Code the engine has not compiled with
// its top compiler boxes numbers as it runs, and compiled code is thrown away the first time
// it takes a branch it has never seen taken. So attend() calls each of the repair's steps for every
// chunk, and each returns at once when it has nothing due; a branch that a step seldom takes is a
// step of its own (doubt()) or sets a flag for one (giveUp()); a choice made only now and then is
// worked out every time and stored as one of two values, and a test that runs only at a jump is
// written out where it is used rather than made a method of its own (see giveUp()); the repair's
// loops live in small methods that run often (look(), search(), mismatch(), differ(), phasors() and
// the rest), and a second look made only now and then goes through the same call as the first (see
// repair()); and the rehearsal (see Rehearsal) takes every seldom-taken path in the processor's first
// 90 seconds, so that a session's first jumps, plucks and falls, however late they come, find them
// compiled. Checked with the engine's own count of the runs of each block of code, at nine rates from
// 22.05 to 192 kHz: what the rehearsal leaves unrun at any of them only reads or stores a local, takes
// a constant, goes on to a loop's next turn or returns (a fall to a tenth, as it had before, often
// took no band to the end of its wait, and the first note to die away in a room that rings on then
// allocated megabytes). A count shows only that a block ran, and the engine keeps what a function
// has taken only after its first few calls, so the deopt traces below are what settle it. A new
// target runs the detector's start (comb() and resum()), which only target changes call, so long
// into a session the engine may still run it with its baseline or middle compiler. Either way a new
// target takes little more than the bands' new filters, 5 to 8 KB (see comb()): at the baseline
// tier the loops run in code the engine compiled for them as they ran, and kept. A limit: a full
// collection throws that kept code away (code compiled for a whole method it keeps). The next new
// target, or the next repair while differ() is still at that tier, then allocates up to a few MB,
// once (0.6 to 2.7 MB measured, at 96 and 192 kHz), until the engine has compiled the loop again.
// After the rehearsal comb() and resum() were often still at that tier, and differ() now and then
// (on the app's engine, at 44.1 and 96 kHz). No full collection came in runs of five minutes; what
// makes the app's audio thread run one was not measured.
// Measured over six minutes of storms of jumps, fast re-plucks or both, at rates from 22.05 to
// 192 kHz, and of notes another sound takes over, a mains hum stands in for or that die away in a
// room that rings on (at seven rates), on the app's engine and the test runner's, with full
// collections forced at two and four minutes: from the third minute on no minute allocated more than
// 11 KB (48 runs of 54 under 6 KB; the most where the engine compiled a method again with its top
// compiler), from the fourth none more than 5 KB, and the engine threw away no compiled code of the
// analyser's (every deopt traced), also where the first jump, or the first such note, came only
// then. The rehearsal's first minute allocates 34 to 98 MB and its second up to 3 MB (most under
// 1 MB), which the young generation's collections take in; without it, a first jump in the third
// minute allocated 18 to 41 MB in that minute, and compiled code was thrown away 20 to 23 times, in
// 9 to 11 methods.

// Writes each number or flag field of `fields` once more, to another value of the same kind and then
// back (see the analyser's constructor).
function loosen(fields) {
  for (const key of Object.keys(fields)) {
    const value = fields[key];
    if (typeof value === "number") {
      fields[key] = value === 1 ? 2 : 1;
      fields[key] = value;
    } else if (typeof value === "boolean") {
      fields[key] = !value;
      fields[key] = value;
    }
  }
}

export const STROBE_PARTIALS = 4;
export const PERIODS_PER_CENT = 1; // waves a second for each cent off, close to pitch
export const MAX_PERIODS = 6; // waves a second, far from pitch
export const PROCESSOR_NAME = "openstand-strobe";

const TWO_PI = 2 * Math.PI;
const HALF_PI = Math.PI / 2;
const PI_LOW = 1.2246467991473532e-16; // what π has beyond Math.PI (see hear())
// Infinity and NaN, as the module's own constants: the methods name these, never the global
// Infinity and NaN. Where a variable may hold either one of those globals or a number worked out, the
// engine's optimising compilers box the number (allocate) every time; these they take as numbers,
// except in a method the first of them has built into another: there a choice of one of these or a
// number worked out is boxed too, so such a choice is written as two stores (see echoes()), or as a
// choice of index (see hear()), wherever the method may be built into another (see "Allocation").
const INFINITE = Infinity;
const NOT_A_NUMBER = NaN;
const SUB = 16; // samples between two readings of each band's angle
// Band k is low-passed at CUTOFF × k × target. That passes a note ±65 cents from the target
// (the meter keeps a target until the note heard is 65 cents away) and keeps the neighbouring
// partials, one target-pitch away, at least 40 dB down.
const CUTOFF = 0.08;
const BUTTERWORTH_Q = [0.5411961, 1.3065630]; // a 4th-order Butterworth low-pass as two biquads
const SETTLE = 1; // after a new target, a band waits 1/cutoff seconds before it moves or reads
const LEVEL_TAU = 0.05; // seconds: how fast a band brightens and dims
const RATE_TAU = 0.08; // seconds: the speed that decides how far a band's motion is levelled off
const SEGMENT = 0.01; // seconds of a band's angle summed into one segment of its reading
const SEGMENTS = 25; // the reading is the median of the last 25 segments: a quarter of a second
const MIN_SEGMENTS = 10; // the fewest a reading takes: a tenth of a second (twice a low band's lag: 0.16 s at E1)
const READ_SHARE = 0.25; // the reading's band is at least a quarter as bright as the strongest
const AGREE = 8; // cents: a full reading's segments agree if half of them are this close to the one LAG later
const LOOSE = 3; // times as far apart they agree loosely (as in a singer's wide vibrato)
const LAG = 0.25; // of 1/cutoff, in whole segments (1 to MIN_SEGMENTS): any sooner, a band's noise has hardly changed
const DROP = 1 / 3; // a band pauses when its input is under this share of its recent level; its full reading
// is held when its input is under this share of its level
const BACK = 2 / 3; // of the level before a fall or silence: a band this loud again goes on
const RING = 0.4; // of 1/cutoff: how fast a band's filter rings down, and how fast its recent level follows,
const RECENT_TAU = 0.02; // though never faster than this (seconds), or a hand's slower damping would go unseen
const DROP_WAIT = 0.15; // seconds a band's reading stays after a fall, or 2/cutoff if that is longer
const TAKEN = 20; // cents: a band this far from the one the last number came from may be on another sound
const ALIKE = 8; // cents: bands whose numbers are this close give one number
const MAINS = [50, 60]; // Hz: a hum's number is that of an overtone of either
const MAINS_CENTS = 3; // or this close to it
const MAINS_OVERTONES = 8; // the first ones, counted from the mains itself: higher ones are weak
export const ABS_GATE = 1e-4; // a band this faint (about −74 dBFS) is silence
export const REL_GATE = 0.08; // a band under 8% of the strongest one (−22 dB) is noise
const NYQUIST_SHARE = 0.45; // a band above 45% of the sample rate is never analysed
// The jump repair (see "Jumps" above).
const CHUNK = 512; // samples looked at for jumps at a time, before the bands analyse them
const LEVEL_STEP = 128; // samples (an AudioWorklet's block) from one update of the strongest level to the next
const HISTORY = 0.6; // seconds of input kept (rounded up to a power of two samples)
const RECENT = 0.2; // seconds of the jump detector's workings kept, the same way
// Seconds of each band's filter state kept, one state per reading (one every second reading at
// 96 kHz, every fourth at 192 kHz, as many a second as at SUM_RATE): enough for a few jumps in a row,
// each lined up with the input before the first.
const SAVED = 0.5;
// Above 300 Hz a jump passes through the filters within 0.12 s, which the median leaves out.
const REPAIR_MAX = 300;
// Periods of the input after a jump that are lined up with the input before it, and the last ones,
// a period on from the jump, that must match it closely: over them each partial's angle is measured,
// and the note is checked to have kept its pitch.
const WAIT = 2.5;
// Where the detector finds a burst beginning may lie a few milliseconds into an attack that does not
// start at once (a pluck's), and a hearing of the note that takes in a millisecond of the attack is
// cents off: the input before a burst is taken to end ONSET seconds before that.
const ONSET = 0.005;
const MATCHED = 2;
const JUMP_FLOOR = 1e-3; // a jump's burst is at least 0.1% of the input's power (a turn of 0.03 radian)
const JUMP_RATIO = 6; // and six times the most the difference reached in the periods before:
const LOOK_BACK = 0.04; // four periods, and at least 40 ms, two periods of a mains hum's wax and wane
const TRIES = 3; // a stretch that does not line up is followed by the next, three stretches in all
// After a jump the input differs from itself one period back no more than four times as much as
// before it, give or take 0.1% of its power: a note 6 cents or more from where it was is a new one.
const PITCH_RATIO = 4;
const PITCH_FLOOR = 1e-3;
// A jump's new waveform lines up with the old to a tenth of its burst (a burst in a noisy input that
// lines up no better is no jump) and to 3% of the input's power (a hum that loud would mislead the
// lining up).
const MATCH_BURST = 0.1;
const MATCH_CAP = 0.03;
// The hold after a give-up (see "Holding" above). A band whose partial lies under HOLD_MAX_HZ holds
// its reading for HOLD_SETTLES of its filter's settling times: about a second at B0, 0.38 s at E2.
// Above that the filters settle within the quarter second the median spans. Later give-ups carry a
// hold on, but from HOLD_CAP holds after the run's first burst the reading follows its segments
// again. A band holds only a reading within HOLD_AGREE cents of the note as the input has it, before
// the burst and at the give-up; at the give-up after a single pluck (a run no longer than SINGLE
// periods, a burst and the check the detector makes a period after it) HOLD_SETTLE cents, as the
// attack's sharpness dies away. Nor does a note whose power fell below HOLD_FALL of what it was
// before the burst count as having kept its pitch.
const HOLD_SETTLES = 2.5;
const HOLD_MAX_HZ = 140;
const HOLD_CAP = 2;
const HOLD_AGREE = 0.5;
const HOLD_SETTLE = 2.5;
const SINGLE = 11;
const HOLD_FALL = 1 / 16;
// While a band holds, the note is heard again every HOLD_CHECK seconds, as the input had it up to a
// period before (by then the detector has found any burst in it), once that input has been calm for
// the three periods hearing it takes, and the hold lets go once the note is more than HOLD_AGREE cents
// from the reading held. After a single pluck the note may still be heard sharp by more than that, as
// a hard attack settles back, but what it is heard sharp by beyond HOLD_AGREE must shrink to
// HOLD_SHRINK of what it was, or less, from one check to the next: a note that stays sharp was
// retuned. An attack is never flat.
const HOLD_CHECK = 0.04;
const HOLD_SHRINK = 0.92;
// The repair's work is bounded whatever the note and the sample rate. The lining up tries at most
// LAGS + 1 lags across a period (twice as many at 96 kHz and four times at 192 kHz, where a period
// has that many more samples), each compared over at most SEARCH_SAMPLES samples spread over the
// stretch, then a few lags around the best, in two passes at most, over every sample of the stretch
// up to FINE_SAMPLES (spread over it where it has more: past 48 kHz at B0). Where the best is the
// period's first lag, its later half is looked through once more in the same way (see repair), so a
// try compares at most twice that (see "Cost"). The other checks look at most at CHECK_SAMPLES
// samples spread over what they check, and each partial is measured from ALIGN_SAMPLES sums of
// neighbouring samples (see phasors), taken from every second sample at 96 kHz and every fourth at
// 192 kHz: as many as at SUM_RATE.
const LAGS = 64;
const SEARCH_SAMPLES = 48;
const FINE_SAMPLES = 4096;
const CHECK_SAMPLES = 1024;
const ALIGN_SAMPLES = 256;
const SUM_RATE = 48000;
const SILENT = 1e-12; // input power (a sample) under which nothing is compared
const RESUM = 16383; // the sums are summed afresh every 16384 samples
// Where the count of the input's samples starts (times keepEvery: see the constructor). Counted from
// 0, a position would be one of the engine's small integers until it passed 2^30 or 2^31 (by the
// engine), after 93 minutes at 192 kHz or six hours at 48 kHz, and the engine would throw away there
// every method it had compiled for small integers, and box positions passed from one method to
// another from then on (see "Allocation"). Counted from here, a position is never a small integer. A
// multiple of every ring's length and of the steps positions are counted in (SUB, LEVEL_STEP, RESUM
// and the kept states'), so that each stays in the same phase as from 0. A position this large keeps a
// fraction only to about a millionth of a sample, so none is ever added to one (see restore()).
const ORIGIN = 2 ** 32;
const JUMP = 0; // the kinds of event the detector passes to the bands: a jump found,
const AGAIN = 1; // another jump while the last one was still passing through
// Events kept for the bands to reach. After each one the detector waits three periods, and it runs
// at most CHUNK samples ahead of the bands, so no more than three ever wait at once.
const EVENTS = 8;

// A low-pass biquad (Robert Bristow-Johnson's cookbook), normalised. 1 − cos w is written as
// 2 sin²(w/2): a cutoff of a few Hz at 48 kHz would lose most of its digits the other way.
function lowpass(cutoff, sampleRate, q) {
  const w = (TWO_PI * cutoff) / sampleRate;
  const alpha = Math.sin(w) / (2 * q);
  const oneMinusCos = 2 * Math.sin(w / 2) ** 2;
  const a0 = 1 + alpha;
  return {
    b0: oneMinusCos / 2 / a0,
    b1: oneMinusCos / a0,
    b2: oneMinusCos / 2 / a0,
    a1: (-2 * Math.cos(w)) / a0,
    a2: (1 - alpha) / a0,
  };
}

// Whether a pitch is where a mains hum has an overtone. (A loop rather than a function handed to
// some(), which report() would make anew at every call: see "Allocation" above.)
function onMains(hz) {
  let on = false;
  for (let m = 0; m < MAINS.length; m++) {
    const overtone = Math.round(hz / MAINS[m]);
    const near = Math.abs(1200 * Math.log2(hz / (overtone * MAINS[m]))) <= MAINS_CENTS;
    if (overtone <= MAINS_OVERTONES && near) on = true;
  }
  return on;
}

// What report() returns: one of two objects kept for it, one while a band gives a reading and one
// while none does, with every number field a double from the start (see "Allocation" above) and the
// bands' values in arrays of doubles. Each is made by a constructor of its own, so that the two never
// share a layout: the one without a reading holds null where the other holds numbers, and a shared
// layout would make each reading stored in the other a new number object. Both take plain objects'
// prototype, and their fields come in the order they always have: whoever gets one gets a plain
// object, as before.
function ReadingReport(partials) {
  reportFields(this, partials, true);
}
function IdleReport(partials) {
  reportFields(this, partials, false);
}
ReadingReport.prototype = IdleReport.prototype = Object.prototype;

// The bands' numbers in a report are kept in arrays that carry a hidden mark (a property no listing of
// the array shows and no copy of it keeps), which gives them a layout no other array has. The engine
// turns an array of doubles that some code reads alongside arrays of other values into an array of
// general values, the next time that code runs, if they share a layout (a deep comparison of a report
// with a plain one does it); after that each number stored into it is a new number object, here at
// every report. An array with a layout of its own is never turned.
const OWN = Symbol("strobe report numbers");
function reportFields(report, partials, reading) {
  const numbers = () => {
    const list = Array.from({ length: partials }, () => 0.5);
    Object.defineProperty(list, OWN, { value: true });
    return list;
  };
  report.target = 0.5;
  report.listening = false;
  report.signal = false;
  report.cents = reading ? 0.5 : null;
  report.band = reading ? 0 : null;
  report.broke = false;
  report.confirmed = false;
  report.level = 0.5;
  report.offsets = numbers();
  report.rates = numbers();
  report.levels = numbers();
  report.moving = Array.from({ length: partials }, () => false);
  report.target = 0;
  report.level = 0;
  if (reading) report.cents = 0;
  for (let b = 0; b < partials; b++) report.offsets[b] = report.rates[b] = report.levels[b] = 0;
  // Each number and flag report() writes is written once more here (see loosen()), so that a first
  // reading, or a first break, late in a session changes no field's kind.
  loosen(report);
}

export class StrobeAnalyser {
  constructor(sampleRate, { partials = STROBE_PARTIALS } = {}) {
    this.sampleRate = sampleRate;
    this.readRate = sampleRate / SUB; // band readings a second
    const alpha = (tau) => 1 - Math.exp(-1 / (tau * this.readRate));
    this.levelAlpha = alpha(LEVEL_TAU);
    this.rateAlpha = alpha(RATE_TAU);
    this.segmentReads = Math.max(1, Math.round(SEGMENT * this.readRate)); // band readings a segment
    this.count = -0; // samples into the current reading (a double: see "Allocation")
    this.position = -0; // where the input analysed so far ends (see ORIGIN; set below)
    // Where the detector next trusts the shares, set with each target.
    this.trustFrom = -0;
    // Fields that hold measured numbers start as −0, a double (see "Allocation"); the two a report
    // shows are then set to 0, so that it never shows −0.
    this.target = -0; // Hz; 0 leaves every band idle
    this.target = 0;
    this.listening = false; // false freezes the bands: no note is being played
    this.gain = -0; // waves a second for each Hz the fundamental is off
    this.passHz = -0; // the furthest (Hz) a reading can put the fundamental off: the filters' edge
    this.agreeHz = -0; // HOLD_AGREE and HOLD_SETTLE cents at the target, in Hz
    this.settleHz = -0;
    this.maxLevel = -0;
    this.maxLevel = 0;
    this.readFrom = -1; // the band the last reading came from
    this.gate = ABS_GATE; // a band fainter than this is silence, for the block being analysed
    // For the jump repair: the input's recent history and the detector's workings, each kept by
    // position in a power of two samples, and each band's filter state at every reading (or every
    // second or fourth, see SAVED) of the last SAVED seconds.
    const ring = (seconds) => 2 ** Math.ceil(Math.log2(seconds * sampleRate));
    this.history = new Float32Array(ring(HISTORY));
    this.mask = this.history.length - 1;
    this.firsts = new Float32Array(ring(RECENT)); // the input less the input one period back
    this.seconds = new Float32Array(this.firsts.length); // that difference less itself one period back
    this.shares = new Float32Array(this.firsts.length); // the second difference's share of the power
    this.recent = this.firsts.length - 1;
    this.thin = Math.max(1, Math.round(sampleRate / SUM_RATE)); // samples a step in phasors()'s sums
    this.saveReads = Math.ceil((SAVED * sampleRate) / SUB); // readings back that a repair may reach
    this.keepEvery = this.thin; // readings between two kept states
    this.saveSlots = Math.ceil(this.saveReads / this.keepEvery) + 1; // states kept
    this.position = ORIGIN * this.keepEvery; // (keepEvery may be odd)
    this.scratch = new Float64Array(16);
    this.rounded = new Float32Array(1); // rounds a number to 32 bits, as Math.fround does
    this.sorted = new Float64Array(SEGMENTS); // a band's segments, put in order for their median
    this.gaps = new Float64Array(SEGMENTS); // how far each segment is from the one a lag later (see apart)
    this.spread = -0; // what spread() found
    this.turns = new Float64Array(partials); // each band's own turn at a repair (see align)
    this.nows = new Float64Array(ALIGN_SAMPLES); // phasors()'s sums of the input now and a lag before
    this.thens = new Float64Array(ALIGN_SAMPLES);
    this.crossRes = new Float64Array(partials); // and each band's partial now against then
    this.crossIms = new Float64Array(partials);
    this.heards = new Float64Array(partials); // Hz each band's partial puts the note off (see hear)
    // What the detector found, for the bands to act on once they reach it: a ring of the events'
    // kinds, the positions where they were found and (for a jump) where it began.
    this.eventKinds = new Uint8Array(EVENTS);
    this.eventAts = new Float64Array(EVENTS);
    this.eventBegans = new Float64Array(EVENTS);
    this.eventFirst = 0;
    this.eventCount = 0;
    // What search(), mismatch(), align(), repeats(), echoes() and median() found.
    this.best = 0; // a lag in whole samples, a small integer
    this.least = -0; // the least sum search() has found so far
    this.lag = -0;
    this.sum = -0;
    this.unlike = -0;
    this.loud = -0;
    this.repeated = -0;
    this.power = -0; // the input's power (a sample's worth) over what echoes() looked at
    this.middle = -0;
    this.heldSteady = false; // see hear()
    // The period echoes() measures against, in samples: set by its caller, since a fraction passed
    // as an argument is boxed (see "Allocation").
    this.echoPeriod = -0;
    // The jump detector's running sums and where it next looks (see setTarget).
    this.powerSum = -0;
    this.diffSum = -0;
    this.usual = -0;
    this.quietUntil = -0;
    this.burstFrom = -0;
    this.chained = false;
    // The repair under way. Each stretch of input since the last jump (from `start` to `at`) is lined
    // up with input before `from`, where no jump had yet touched the bands; `since` is where the
    // bands' readings may first have been touched, `calm` where the input itself was last untouched,
    // `repaired` where the last repair was made.
    this.watch = {
      active: false,
      from: -0,
      start: -0,
      at: INFINITE,
      burst: -0,
      since: -0,
      calm: -0, // where the input before the burst ends (see note())
      last: -0, // where the latest burst of this repair began
      own: -0, // the note's period (samples) as the input had it before the burst; 0 if no band may hold
      before: -0, // how closely the note repeated itself over that period then (see echoes)
      power: -0, // and its power then
      tries: 0,
      repaired: -INFINITE,
      quit: false, // a give-up is due (see attend)
      doubt: false, // a try has failed while a hold may be under way (see doubt)
    };
    this.period = -0; // samples in a period of the target; 0 where jumps are not repaired
    this.window = 0; // the period in whole samples, and the samples from a jump found to its repair
    this.wait = 0;
    this.looks = 0; // periods the detector looks back at
    // Where the holds under way are next checked against the note (0 for no check; see check()), and
    // the samples from one check to the next.
    this.checkAt = -0;
    this.checkGap = Math.round(HOLD_CHECK * sampleRate);
    this.onset = Math.round(ONSET * sampleRate);
    // Each band's fields are all here, of the kind they keep (see "Allocation"); those set where the
    // band is tuned are set there.
    this.bands = Array.from({ length: partials }, (_, i) => ({
      partial: i + 1,
      enabled: false,
      step: -0,
      phase: -0,
      re: -0,
      im: -0,
      cw: -0,
      sw: -0,
      filters: null,
      offset: -0,
      angle: -0,
      level: -0,
      on: false,
      reads: -0, // a count that may pass 2^30 in a day (see "Allocation")
      rate: -0,
      settleReads: 0,
      settle: 0,
      anew: false,
      turned: -0,
      segmentReads: 0,
      drift: -0,
      agreed: false,
      proven: false,
      // When the note stops (see "Stops" above): how fast `recent` follows, the readings a band's
      // reading stays after a fall, and the lag and the closeness its segments are compared by.
      recentAlpha: -0,
      dropWait: 0,
      lag: 0,
      agree: -0,
      recent: -0,
      dropped: -0,
      paused: 0,
      fell: -0,
      stays: 0,
      // 1 if the band had paused, or held its reading after a fall, since before the burst being
      // repaired began; else 0 (see note()).
      lapsed: 0,
      saved: new Float64Array(this.saveSlots * 9), // 8 filter state values and the oscillator's phase
      state: new Float64Array(8),
      // The last SEGMENTS segments, oldest first from `first`, in a ring: Hz the fundamental is off by
      // each, and the position (in samples) where each ended.
      segments: new Float64Array(SEGMENTS),
      ends: new Float64Array(SEGMENTS),
      first: 0,
      size: 0,
      savedFrom: -0,
      // The hold after a give-up (see "Holding" above), in samples. While `holdTo` is set the reading
      // keeps to the segments that ended by `holdFrom`, until MIN_SEGMENTS of those the band keeps
      // started at `holdTo` or later while no repair leaves any out, or one has ended at `capTo`; no
      // hold starts before `quietFrom`, by when the bursts the band was not repaired from have left
      // its median. The lengths are set where the band is tuned.
      holdLength: 0,
      catchUp: 0,
      holdFrom: -0,
      holdTo: -0,
      capTo: -0,
      quietFrom: -0,
      // Whether the band may hold the reading it had before the burst being repaired: it had given
      // one, and that reading agreed with the note as the input had it then (see note()).
      holdable: false,
      // While it holds after a single pluck, how far (Hz) beyond HOLD_AGREE the next check may hear
      // the note sharp of the reading held, as the attack settles (see check()).
      excess: -0,
      // While it holds: whether the reading held is the pitch last heard (`drift`, see check()) rather
      // than the median of the segments before the hold; the pitch (Hz off the target) heard the last
      // time (NaN for none); and whether the last hearing found the note away from both.
      anchored: false,
      heard: NOT_A_NUMBER,
      away: false,
      I: -0, // the filter's output and the position at the last reading, for read()
      Q: -0,
      at: -0,
    }));
    this.reading = new ReadingReport(partials); // report()'s result while a band gives a reading
    this.idle = new IdleReport(partials); // and while none does
    for (let b = 0; b < partials; b++) {
      this.bands[b].offset = 0; // shown in a report: never −0
      this.tune(this.bands[b]);
    }
    // Every number and flag the analyser, the watch and the bands keep is written once more, to
    // another value and back: the engine treats a field that has only ever been written once as a
    // constant and builds its value into the code it compiles, code it must throw away when the
    // field first changes, perhaps long into a session (see "Allocation").
    loosen(this);
    loosen(this.watch);
    for (let b = 0; b < partials; b++) loosen(this.bands[b]);
    // The first analyser made in a scope plays the rehearsal (see Rehearsal) beside its own input.
    this.rehearsal = null;
    if (!rehearsed) {
      rehearsed = true;
      this.rehearsal = new Rehearsal(sampleRate);
    }
  }

  // The pitch to turn against (Hz; 0 for none) and whether a note is being played. A new target
  // starts the bands' filters afresh; their waves stay where they were.
  setTarget(hz, listening = true) {
    const target = Number.isFinite(hz) && hz > 0 ? hz : 0;
    this.listening = Boolean(listening) && target > 0;
    if (target === this.target) return;
    this.target = target;
    // One cent is target × ln2/1200 Hz; PERIODS_PER_CENT waves a second for each.
    this.gain = target ? PERIODS_PER_CENT / ((target * Math.LN2) / 1200) : 0;
    this.passHz = CUTOFF * target;
    this.agreeHz = (HOLD_AGREE * target * Math.LN2) / 1200; // HOLD_AGREE cents, in Hz
    this.settleHz = (HOLD_SETTLE * target * Math.LN2) / 1200;
    this.maxLevel = 0;
    this.gate = ABS_GATE;
    this.readFrom = -1;
    for (let b = 0; b < this.bands.length; b++) this.tune(this.bands[b]);
    // The jump detector starts afresh too. A jump is repaired only where the history reaches back
    // the seven periods a first repair looks at, the kept filter states the four and a half it
    // uses, and the detector's workings the five periods (and 40 ms more) it uses.
    const period = target ? this.sampleRate / target : 0;
    const fits =
      7 * period + CHUNK + 4 * SUB < this.history.length &&
      4.5 * period + (3 + this.keepEvery) * SUB < this.saveReads * SUB &&
      Math.max(5 * period, LOOK_BACK * this.sampleRate + period) + CHUNK < this.shares.length;
    this.period = target && target <= REPAIR_MAX && fits ? period : 0;
    this.eventCount = 0;
    this.watch.active = false;
    this.watch.quit = false;
    this.watch.doubt = false;
    this.checkAt = 0; // the bands hold nothing now
    if (!this.period) return;
    this.window = Math.round(this.period);
    this.wait = Math.ceil(WAIT * this.period) + SUB; // samples from a jump found to its repair
    this.looks = Math.max(4, Math.ceil((LOOK_BACK * this.sampleRate) / this.window)); // periods looked back at
    // No jump is looked for before the sums settle, and no share from before this target is looked
    // back at.
    this.quietUntil = this.burstFrom = this.position + 5 * this.window;
    this.trustFrom = this.position;
    this.chained = false; // true while a jump's burst may hide another
    this.usual = 0; // the share before the last burst
    // The detector's two differences for the last two periods, from the history; from here on they
    // and the sums are kept up sample by sample. Each loop is a method of its own (see "Allocation").
    this.comb(2 * this.window + 4, this.history, this.mask, this.firsts);
    this.comb(this.window, this.firsts, this.recent, this.seconds);
    this.resum();
  }

  // The detector's difference of `signal`, kept in a ring of `mask` + 1, for each of the `back`
  // samples before the bands' position, into `into`: a signal kept by position (the input, or its
  // difference from one period back) less itself one period earlier (between two samples, by a
  // straight line), rounded to 32 bits by the array it is kept in, as in listen(). (Math.fround
  // rounds the same way, but the test runner's engine, until it compiles this with its top
  // compiler, calls it as a function and boxes a number for every sample: tens to hundreds of KB
  // at a session's first few new targets.) Given a count back, not a position, which would box
  // (see "Allocation").
  comb(back, signal, mask, into) {
    const whole = Math.floor(this.period), part = this.period - whole;
    for (let at = this.position - back; at < this.position; at++) {
      const then = signal[(at - whole) & mask];
      into[at & this.recent] = signal[at & mask] - then - part * (signal[(at - whole - 1) & mask] - then);
    }
  }

  // Sums afresh, over the last period's worth of samples, the input's power and its second
  // difference's.
  resum() {
    const h = this.history, d = this.seconds;
    let power = 0, diff = 0;
    this.powerSum = 0;
    this.diffSum = 0;
    for (let at = this.position - this.window; at < this.position; at++) {
      power += h[at & this.mask] ** 2;
      diff += d[at & this.recent] ** 2;
      this.powerSum = power; // as the loop goes, the last thing the method does (see "Allocation")
      this.diffSum = diff;
    }
  }

  tune(band) {
    const hz = band.partial * this.target;
    band.enabled = hz > 0 && hz < NYQUIST_SHARE * this.sampleRate;
    band.step = hz / this.sampleRate; // oscillator cycles a sample
    // The oscillator is at phase 0 now, `count` samples into a reading: the reading started
    // count × step cycles earlier, and each reading re-anchors from its start.
    band.phase = -this.count * band.step;
    band.phase -= Math.floor(band.phase);
    band.re = 1;
    band.im = 0;
    band.cw = Math.cos(TWO_PI * band.step);
    band.sw = Math.sin(TWO_PI * band.step);
    const cutoff = CUTOFF * hz;
    band.filters = band.enabled ? BUTTERWORTH_Q.map((q) => lowpass(cutoff, this.sampleRate, q)) : null;
    // How long the band holds its reading after a give-up (0: it never does), and how long its segments
    // take to catch up with a new pitch: the filter's settling time, then a median's worth of them.
    band.holdLength = band.enabled && hz < HOLD_MAX_HZ ? Math.round((HOLD_SETTLES / cutoff) * this.sampleRate) : 0;
    band.catchUp = band.enabled ? Math.round((SETTLE / cutoff + SEGMENTS * SEGMENT) * this.sampleRate) : 0;
    band.state.fill(0);
    band.settleReads = band.enabled ? Math.ceil((SETTLE / cutoff) * this.readRate) : 0;
    band.settle = band.settleReads; // readings still to wait
    const recentTau = RING / cutoff > RECENT_TAU ? RING / cutoff : RECENT_TAU;
    band.recentAlpha = band.enabled ? 1 - Math.exp(-1 / (recentTau * this.readRate)) : 0;
    band.dropWait = band.enabled ? Math.ceil(Math.max(DROP_WAIT, 2 / cutoff) * this.readRate) : 0;
    band.lag = band.enabled ? Math.min(MIN_SEGMENTS, Math.max(1, Math.round(LAG / (cutoff * SEGMENT)))) : 1;
    // A wide band's noise averages out within each segment, so its segments must agree more closely.
    band.agree = AGREE / Math.sqrt(Math.max(1, cutoff * SEGMENT));
    band.angle = 0;
    band.level = 0;
    band.recent = 0; // its level as fast as its filter rings down, which a drop is measured against
    band.dropped = 0; // after a drop, the level it had; in silence, at least the gate's; else 0
    // The first reading whose kept state a repair may start from: one kept since this target,
    // and settled after anything that was not repaired.
    band.savedFrom = Math.floor(this.position / SUB) + 1;
    band.anew = false; // true after a repair: the next reading only takes up the band's angle
    this.restart(band);
  }

  // A band starts afresh: a new target, silence, or a drop whose level did not come back.
  restart(band) {
    this.stop(band);
    band.paused = 0; // readings its reading stays for after a drop
    this.measure(band);
  }

  // A band whose input fell fast pauses: its wave stops, and its reading stays for a moment, while
  // most of the level it had may come back.
  pause(band) {
    this.stop(band);
    band.dropped = band.recent;
    band.paused = band.dropWait;
  }

  // A band's wave stops; its reading stays.
  stop(band) {
    band.on = false;
    band.reads = 0; // readings since the band started afresh or went on
    band.rate = 0; // waves a second, before levelling off
  }

  // A band's reading starts afresh.
  measure(band) {
    band.fell = 0; // while its reading is held, its level before its input fell; else 0
    band.stays = 0; // readings it is held for yet
    band.agreed = false; // whether its segments agree (see apart)
    band.turned = 0; // the angle turned so far in this segment
    band.segmentReads = 0;
    band.first = 0;
    band.size = 0; // segments kept
    band.drift = 0; // their median
    band.proven = false; // true once the band has given a reading: a repair's gap then keeps it
    band.holdFrom = 0; // no hold
    band.holdTo = 0;
    band.capTo = 0;
    band.quietFrom = 0;
    band.excess = 0;
    band.anchored = false;
  }

  // Analyses one block of samples (any length): CHUNK samples at a time, each one first kept in the
  // history and looked at for jumps, then analysed by the bands, which stop wherever the jump
  // repair has something to do, so that it happens at the same sample whatever the blocks.
  process(input) {
    const n = input.length;
    for (let done = 0; done < n; ) {
      const end = Math.min(n, done + CHUNK);
      this.listen(input, done, end);
      for (let from = done; from < end; ) {
        this.attend();
        let to = from + this.until(end - from);
        // The strongest level and the gate are brought up to date every LEVEL_STEP samples of the
        // input, wherever the blocks end, so that any blocks give what 128-sample ones give.
        const edge = from + ((LEVEL_STEP - (this.position % LEVEL_STEP)) | 0);
        if (edge < to) to = edge;
        this.analyse(input, from, to);
        from = to;
        if (this.position % LEVEL_STEP === 0) this.gauge();
      }
      done = end;
    }
    this.attend();
    // The rehearsal, while it plays (see Rehearsal). The analyser keeps it to the end: once nothing
    // refers to an object of a kind, the engine throws away all the code it compiled that took one in
    // (this method's among them), at its next full collection, perhaps minutes later (see
    // "Allocation").
    const rehearsal = this.rehearsal;
    if (rehearsal !== null && rehearsal.left > 0) rehearsal.play(n);
  }

  // The strongest band's level, and from it the gate (written out: Math.max boxes its result wherever
  // the call is not inlined), each kept in its field as it is found (see "Allocation").
  gauge() {
    if (this.target) {
      this.maxLevel = 0;
      for (let b = 0; b < this.bands.length; b++) {
        const band = this.bands[b];
        if (band.enabled && band.level > this.maxLevel) this.maxLevel = band.level;
      }
    }
    this.gate = REL_GATE * this.maxLevel;
    if (this.gate < ABS_GATE) this.gate = ABS_GATE;
  }

  analyse(input, from, to) {
    if (this.target) {
      for (let b = 0; b < this.bands.length; b++) if (this.bands[b].enabled) this.run(this.bands[b], input, from, to);
    }
    this.count = (this.count + to - from) % SUB;
    this.position += to - from;
  }

  run(band, input, from, to) {
    const f1 = band.filters[0], f2 = band.filters[1];
    const s = band.state;
    let i1 = s[0], i2 = s[1], i3 = s[2], i4 = s[3], q1 = s[4], q2 = s[5], q3 = s[6], q4 = s[7];
    let re = band.re, im = band.im, count = this.count, I = 0, Q = 0;
    const { cw, sw, saved } = band;
    const keep = this.period > 0, keepEvery = this.keepEvery, saveSlots = this.saveSlots;
    const first = this.position - from; // position of input[0]
    for (let i = from; i < to; i++) {
      const x = input[i];
      const mi = x * re;
      const mq = -x * im;
      // Transposed direct form II, two sections per channel.
      let y = f1.b0 * mi + i1;
      i1 = f1.b1 * mi - f1.a1 * y + i2;
      i2 = f1.b2 * mi - f1.a2 * y;
      I = f2.b0 * y + i3;
      i3 = f2.b1 * y - f2.a1 * I + i4;
      i4 = f2.b2 * y - f2.a2 * I;
      y = f1.b0 * mq + q1;
      q1 = f1.b1 * mq - f1.a1 * y + q2;
      q2 = f1.b2 * mq - f1.a2 * y;
      Q = f2.b0 * y + q3;
      q3 = f2.b1 * y - f2.a1 * Q + q4;
      q4 = f2.b2 * y - f2.a2 * Q;
      if (++count === SUB) {
        count = 0;
        band.phase += band.step * SUB;
        band.phase -= Math.floor(band.phase);
        re = Math.cos(TWO_PI * band.phase);
        im = Math.sin(TWO_PI * band.phase);
        const at = first + i + 1; // the position after this sample: a multiple of SUB
        const read = at / SUB;
        if (keep && read % keepEvery === 0) {
          // Kept for the jump repair: the filter's state now, and the oscillator's phase for the next
          // sample.
          const k = ((read / keepEvery) % saveSlots) * 9;
          saved[k] = i1; saved[k + 1] = i2; saved[k + 2] = i3; saved[k + 3] = i4;
          saved[k + 4] = q1; saved[k + 5] = q2; saved[k + 6] = q3; saved[k + 7] = q4;
          saved[k + 8] = band.phase;
        }
        band.I = I;
        band.Q = Q;
        band.at = at;
        this.read(band);
      } else {
        const r = re * cw - im * sw;
        im = re * sw + im * cw;
        re = r;
      }
    }
    s[0] = i1; s[1] = i2; s[2] = i3; s[3] = i4; s[4] = q1; s[5] = q2; s[6] = q3; s[7] = q4;
    band.re = re;
    band.im = im;
  }

  // One reading of a band's angle, from the filter's output (band.I, band.Q) at band.at samples into
  // the input.
  read(band) {
    const I = band.I, Q = band.Q;
    // The output's size, worked out as Math.hypot(I, Q) does it (both parts scaled by the larger), to
    // the last bit for any finite output: Math.hypot allocates on every call.
    const a = Math.abs(I), b = Math.abs(Q), max = a > b ? a : b;
    let size = 0;
    if (max > 0) {
      const p = a / max, q = b / max;
      size = Math.sqrt(p * p + q * q) * max;
    }
    band.level += (size - band.level) * this.levelAlpha;
    band.recent += (size - band.recent) * band.recentAlpha;
    const angle = Math.atan2(Q, I);
    let turn = angle - band.angle;
    band.angle = angle;
    if (band.settle > 0) {
      band.settle--;
      return;
    }
    // A repair moved the band's angle in one step: that step is no turn of the note.
    if (band.anew) {
      band.anew = false;
      return;
    }
    turn -= TWO_PI * Math.round(turn / TWO_PI);
    const gate = this.gate;
    if (!this.listening || band.level < gate) {
      if (band.reads || band.size) this.restart(band);
      if (!this.listening) band.dropped = 0;
      else if (band.dropped < gate) band.dropped = gate;
      return;
    }
    // A band whose input falls fast pauses, and goes on if most of its level comes back; if not, it
    // measures afresh (see "Stops" above).
    if (band.dropped && size >= BACK * band.dropped) {
      band.dropped = 0;
      band.paused = 0;
    } else if (band.paused) {
      if (--band.paused === 0) this.restart(band);
      return;
    } else if (!band.dropped && band.size >= MIN_SEGMENTS && size < DROP * band.recent) {
      this.pause(band);
      return;
    }
    // How far the fundamental is off, in Hz, by this band over this reading.
    const hz = (turn / (TWO_PI * band.partial)) * this.readRate;
    // Faster than the band's filter lets anything through: no note does that. The input jumped (the
    // system dropped or repeated a block of audio), so this reading moves nothing and counts for
    // nothing. Nor does one whose input is silent already, though the band's level is not yet.
    if (size < gate || Math.abs(hz) > this.passHz) return;
    const rate = hz * this.gain; // waves a second, before levelling off
    band.reads++;
    // A band that has just started averages everything it has so far, then settles into its
    // usual averaging time.
    const fresh = 1 / band.reads;
    band.rate += (rate - band.rate) * (fresh > this.rateAlpha ? fresh : this.rateAlpha);
    // A band whose input falls under DROP of its level, though more slowly, holds its full reading
    // (a room ringing on), and measures afresh if the level has not come back by the time it waits.
    if (band.fell && size >= BACK * band.fell) {
      band.fell = 0;
      band.stays = 0;
    } else if (band.stays) {
      if (--band.stays === 0) this.measure(band);
    } else if (band.size === SEGMENTS && size < DROP * band.level) {
      band.fell = band.level;
      band.stays = band.dropWait;
    }
    if (!band.stays) {
      band.turned += turn;
      if (++band.segmentReads === this.segmentReads) {
        // Kept in the ring, in place of the oldest once it is full.
        const k = (band.first + band.size) % SEGMENTS;
        band.segments[k] = (band.turned / (TWO_PI * band.partial)) * (this.readRate / this.segmentReads);
        band.ends[k] = band.at;
        if (band.size < SEGMENTS) band.size++;
        else band.first = (band.first + 1) % SEGMENTS;
        band.turned = 0;
        band.segmentReads = 0;
        this.reckon(band);
      }
    }
    if (band.dropped) return; // what the drop left may be no note
    band.on = true;
    // Levelled off so that MAX_PERIODS is never passed: 1 close to pitch, falling further off.
    const r = Math.abs(band.rate);
    band.offset += (rate / this.readRate) * (r > 1e-9 ? (MAX_PERIODS * Math.tanh(r / MAX_PERIODS)) / r : 1);
  }

  // A band's reading: the median of its segments. Once it has given a reading, a band leaves out
  // those that a jump being repaired may have touched, until the repair is made (and they go) or
  // given up (and they count again), unless it had paused before the burst (see note()), and while
  // fewer than MIN_SEGMENTS are left its reading stays where it was. While it holds after a give-up
  // (see "Holding" above), it counts only the segments that ended before the run's first burst, until
  // MIN_SEGMENTS of those it keeps started after the hold (as many as a reading needs) while no repair
  // leaves any out, or the hold's cap has come.
  reckon(band) {
    let to = band.size; // the oldest `to` segments count
    if (band.proven) {
      const watch = this.watch;
      if (watch.active && watch.at < INFINITE && band.lapsed === 0) {
        while (to > 0 && band.ends[(band.first + to - 1) % SEGMENTS] > watch.since) to--;
      }
      if (band.holdTo > 0) {
        let fresh = to; // the segments from `fresh` on started at holdTo or later
        const length = this.segmentReads * SUB;
        while (fresh > 0 && band.ends[(band.first + fresh - 1) % SEGMENTS] - length >= band.holdTo) fresh--;
        const newest = band.size > 0 ? band.ends[(band.first + band.size - 1) % SEGMENTS] : 0;
        // Each comparison is made every time (see "Allocation").
        const enough = to - fresh >= MIN_SEGMENTS, whole = to === band.size;
        const capped = newest >= band.capTo;
        if ((enough && whole) || capped) {
          band.holdTo = 0;
          band.holdFrom = 0;
          band.anchored = false;
        } else if (band.anchored) {
          return;
        } else {
          while (to > 0 && band.ends[(band.first + to - 1) % SEGMENTS] > band.holdFrom) to--;
        }
      }
      if (to < MIN_SEGMENTS) return;
    }
    if (to > 0) {
      this.median(band, 0, to);
      band.drift = this.middle;
      // A reading needs segments that agree (see "Stops" above). Whether they do is decided over all
      // the band keeps: while a repair or a hold leaves some out, or a repair has dropped so many that
      // too few are left to tell, a band that has given a reading keeps the agreement it had, as it
      // keeps its number while too few are left for that. A band that waits after a drop goes on once
      // its segments agree, or agree loosely and it is not far fainter than before.
      if (to < band.size || (band.proven && to < 2 * band.lag)) return;
      this.spreadOf(band, to);
      const spread = this.spread;
      band.agreed = spread <= 1;
      if (band.agreed) band.proven = true;
      // (A paused band adds no segments, and goes on only once its level comes back.)
      if (!band.paused && (band.agreed || (spread <= LOOSE && band.level >= REL_GATE * band.dropped))) band.dropped = 0;
    }
  }

  // How far apart the oldest `count` of a band's segments are, kept in `spread`: each is compared with
  // the one `lag` later, and up to 1 they agree; Infinity is too few for a reading. The fewer there
  // are, the closer they must be: a few of noise's agree by chance more often than many. The band's
  // own `agree` and `lag` (see tune) say how close and how far apart.
  spreadOf(band, count) {
    const segments = band.segments, ring = segments.length, first = band.first | 0, lag = band.lag;
    if (count < MIN_SEGMENTS || count < 2 * lag) {
      this.spread = INFINITE;
      return;
    }
    const gaps = this.gaps, n = count - lag;
    for (let i = 0; i < n; i++) {
      const gap = segments[(first + i + lag) % ring] - segments[(first + i) % ring];
      // Put in order as it is found (see median).
      const value = gap < 0 ? -gap : gap;
      let j = i;
      for (; j > 0 && gaps[j - 1] > value; j--) gaps[j] = gaps[j - 1];
      gaps[j] = value;
    }
    const middle = n >> 1;
    const hz = n % 2 ? gaps[middle] : (gaps[middle - 1] + gaps[middle]) / 2;
    this.spread = (hz * this.gain) / (band.agree * PERIODS_PER_CENT * Math.sqrt(count / SEGMENTS));
  }

  // The same for any set of segments in order, {segments, lag, agree}, returned (for the tests).
  apart(set) {
    this.spreadOf(set, set.segments.length);
    return this.spread;
  }

  // The median of a band's segments `from` to `to` (oldest first), put in order in place in
  // `sorted`, kept in `middle`.
  median(band, from, to) {
    const sorted = this.sorted, segments = band.segments, n = to - from;
    for (let i = 0; i < n; i++) {
      const value = segments[(band.first + from + i) % SEGMENTS];
      let j = i;
      for (; j > 0 && sorted[j - 1] > value; j--) sorted[j] = sorted[j - 1];
      sorted[j] = value;
    }
    const middle = n >> 1;
    this.middle = n % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
  }

  // Each band's partial as the input has it over the two periods that end `ago` samples before the
  // bands' position: its phase there against the same stretch a period earlier, less what the band's
  // oscillator turns in that time, as Hz the fundamental is off; kept in `heards` (NaN for a band with
  // nothing to measure). Unlike a band's reading this does not lag the note.
  // Then, in `heldSteady`, whether the note, over the period that ends there, repeats itself one
  // period on at the pitch the lowest band that holds heard about as closely as it did before the
  // burst, and its power has not fallen below HOLD_FALL of what it was (false where no band holds).
  // Every caller asks both; in one method, the engine has compiled the test before a session's first
  // jumps, which a method of its own, run only while a band holds, would not be (see "Allocation").
  hear(ago) {
    const back = this.window;
    this.phasors(ago, back);
    for (let b = 0; b < this.bands.length; b++) {
      const band = this.bands[b];
      const re = this.crossRes[b], im = this.crossIms[b];
      if (!band.enabled || !(Math.abs(re) + Math.abs(im) > 0)) {
        this.heards[b] = NOT_A_NUMBER;
        continue;
      }
      // The angle, Math.atan2(im, re) worked out from Math.atan as the engine's own atan2 works it
      // (the same to the last bit, but for a case or two in a million). The jump repair's methods
      // run seldom, and until the engine's second optimising compiler takes them over, the code they
      // run in calls Math.atan2 and Math.sqrt as functions that box their arguments and results (48
      // and 32 bytes a call), but builds Math.atan and ** in (see "Allocation").
      // On the imaginary axis (re 0, im not) z is a quarter turn exactly, as Math.atan2 gives there.
      // The signs, and each quadrant's angle, are worked out every time, and the signs only choose
      // among the angles: which quadrants come up depends on the note and the rate, and compiled code
      // is thrown away the first time it meets a comparison it has never made (see "Allocation").
      const z = Math.atan(Math.abs(im / re)), right = re >= 0, below = im < 0;
      const minus = -z, back2 = z - PI_LOW - Math.PI, back3 = Math.PI - (z - PI_LOW);
      // (Constants, not variables added to: see align().)
      const turned = (right ? (below ? minus : z) : below ? back2 : back3) - TWO_PI * band.step * back;
      const turn = turned - TWO_PI * Math.round(turned / TWO_PI);
      this.heards[b] = (turn * this.sampleRate) / (TWO_PI * back * band.partial);
    }
    let lowest = 0;
    while (lowest < this.bands.length && !(this.bands[lowest].holdTo > 0)) lowest++;
    const watch = this.watch, held = lowest < this.bands.length;
    const heard = this.heards[held ? lowest : 0]; // (unused where no band holds: see INFINITE)
    const own = watch.own > 0, passes = Math.abs(heard) <= this.passHz;
    let steady = false;
    if (held && own && passes) {
      this.echoPeriod = this.sampleRate / (this.target + heard);
      this.echoes(ago, this.window);
      const repeats = this.repeated <= PITCH_RATIO * watch.before + PITCH_FLOOR;
      const loud = this.power >= HOLD_FALL * watch.power;
      steady = repeats && loud;
    }
    this.heldSteady = steady;
  }

  // Every hold under way lets go, and the bands read the note as they would with no repair.
  letGo() {
    for (let b = 0; b < this.bands.length; b++) {
      const band = this.bands[b];
      if (!(band.holdTo > 0)) continue;
      band.holdTo = 0;
      band.holdFrom = 0;
      band.excess = 0;
      band.anchored = false;
      this.reckon(band);
    }
  }

  // The holds under way, checked against the note (see HOLD_CHECK). The detector finds a burst within
  // a period of its start (see listen), so the input is heard as it was up to a period ago, where
  // any burst has been found by now: once that has been calm for the three periods hear() takes in,
  // and a period more, each holding band's partial is heard, and a band whose reading held the note
  // has left lets go and reads the note as it would with no repair; a band that hears the note clean
  // takes the pitch heard instead (see "Holding"). Until no band holds, the next check comes
  // HOLD_CHECK seconds on. Returns whether a check was due (see attend).
  check() {
    if (!(this.checkAt > 0 && this.checkAt <= this.position)) return false;
    const watch = this.watch, w = this.window;
    this.checkAt = 0;
    let held = false;
    for (let b = 0; b < this.bands.length; b++) if (this.bands[b].holdTo > 0) held = true;
    if (!held || !this.listening) return true;
    // From here hear() takes in nothing of the latest burst: its three periods start a period after
    // the burst began, past the pluck's own onset.
    const calm = watch.last + 5 * w;
    const pending = watch.active && watch.at < INFINITE; // (a repair made leaves the watch active)
    if (pending || this.position < calm) {
      // A burst is being repaired (whose give-up, if it comes, checks the note itself), or the input
      // has not been calm for long enough since the last one.
      this.checkAt = pending ? this.position + this.checkGap : calm;
      return true;
    }
    this.hear(w);
    const steady = this.heldSteady;
    held = false;
    for (let b = 0; b < this.bands.length; b++) {
      const band = this.bands[b];
      if (!(band.holdTo > 0)) continue;
      // Hz the note is heard sharp of the reading held, and how far beyond HOLD_AGREE it may be.
      const heard = this.heards[b], off = heard - band.drift, excess = band.excess, away = band.away;
      // Every comparison the choice below may need is made every time (see "Allocation").
      const near = Math.abs(off) <= this.agreeHz, again = Math.abs(heard - band.heard) <= this.agreeHz;
      const passes = Math.abs(heard) <= this.passHz, sharp = off > this.agreeHz, allowed = off - this.agreeHz <= excess;
      band.heard = heard;
      // Heard clean, near the reading held or where it was heard last: the reading takes it. Heard
      // clean but away from both: once more. Otherwise as the reading held allows.
      let stillAway = away; // stored once, below, wherever the hold goes on (see "Allocation")
      let more = excess; // and so is how far beyond HOLD_AGREE it may be
      const shrunk = HOLD_SHRINK * (off - this.agreeHz);
      if (steady && passes && (near || again)) {
        band.drift = heard;
        band.anchored = true;
        more = 0;
        stillAway = false;
      } else if (near) {
        more = 0;
        stillAway = false;
      } else if (sharp && allowed) {
        more = shrunk;
      } else if (steady && !away) {
        stillAway = true;
      } else {
        band.holdTo = 0;
        band.holdFrom = 0;
        band.excess = 0;
        band.anchored = false;
        this.reckon(band);
        continue;
      }
      band.away = stillAway;
      band.excess = more;
      held = true;
    }
    if (held) this.checkAt = this.position + this.checkGap;
    return true;
  }

  // The repair is given up: every segment counts again, unless the band holds (see "Holding" above).
  // Whatever the burst was (a note starting or changing pitch, a string plucked again, a jump that
  // would not line up), each band's filter carries it until it has settled, and no later repair
  // starts from a state kept before then. Runs once repair() has asked for it (see attend), and
  // returns whether it did.
  giveUp() {
    const watch = this.watch;
    if (!watch.quit) return false;
    watch.quit = false;
    watch.active = false;
    // Whether the note has kept its pitch through the burst being repaired: it repeats itself one of
    // its own periods on (as the input had it before the burst) about as closely as it did then, and
    // its power has not fallen below HOLD_FALL of what it was (a damped string dies away repeating
    // itself closely). Against the note's own period any change of pitch of a few cents shows,
    // towards the target or away from it. Written out here and in doubt(), not as a method of its
    // own: called only now and then, the engine would leave such a method uncompiled for minutes,
    // allocating every time (see "Allocation").
    let steady = false;
    if (watch.own > 0) {
      this.echoPeriod = watch.own;
      this.echoes(0, this.window);
      const repeats = this.repeated <= PITCH_RATIO * watch.before + PITCH_FLOOR;
      const loud = this.power >= HOLD_FALL * watch.power;
      steady = repeats && loud;
    }
    // Where the burst given up began, and where the latest burst in it did (plucks in quick
    // succession are given up as one burst).
    const since = watch.since, last = watch.last, read = Math.floor(since / SUB);
    // The note's pitch now, where the last two periods and the one before them all came after the
    // latest burst (a give-up that came sooner, for want of kept input or settled states, cannot
    // tell, and then only a hold under way, or one after a single pluck, goes on what the bands
    // agreed before the burst, until the first check).
    const calm = this.position - 3 * this.window >= last;
    const clean = steady && calm;
    if (calm) this.hear(0);
    const follows = calm && this.heldSteady; // whether a hold under way may follow the note heard
    const single = this.position - since <= SINGLE * this.period;
    // Whether the note kept its pitch by the test above where that looked only at input after the
    // latest burst (its last period and the one before): plucks too close together to hear the note
    // between them, given up as one burst, then start a hold as a single pluck does.
    const after = steady && this.position - 2 * this.window >= last;
    let held = false;
    for (let b = 0; b < this.bands.length; b++) {
      const band = this.bands[b];
      if (!band.enabled) continue;
      if (read + band.settleReads > band.savedFrom) band.savedFrom = read + band.settleReads;
      if (band.holdLength > 0) {
        let keeps = band.holdable;
        const off = this.heards[b] - band.drift; // Hz the note is heard sharp of the reading, if clean
        // A hold under way when the burst began follows the note heard clean (see check()). (Both
        // comparisons made every time: see "Allocation".)
        const holding = band.holdTo > 0, within = since < band.holdTo, under = holding && within;
        const passes = Math.abs(this.heards[b]) <= this.passHz;
        // Heard near the reading held, or where it was heard last: the reading takes it. Heard away
        // from both: the hold goes on, once (see check()). Worked out for every band, and stored as a
        // choice between the new value and the old, so that no part of it runs only now and then: the
        // engine throws compiled code away the first time it meets a step it has never taken (see
        // "Allocation"), and at some rates the rehearsal does not bring this case about.
        const heard = this.heards[b], was = band.away;
        const near = Math.abs(heard - band.drift) <= this.agreeHz, again = Math.abs(heard - band.heard) <= this.agreeHz;
        const tracks = under && follows && passes, close = tracks && (near || again);
        band.drift = close ? heard : band.drift;
        band.anchored = close || band.anchored;
        band.excess = close ? 0 : band.excess;
        band.away = tracks ? !close : was;
        band.heard = tracks ? heard : band.heard;
        const follow = tracks && (close || !was);
        if (follow) {
          keeps = true;
        } else if (keeps && clean) {
          // The note within HOLD_AGREE of the reading held either way, or after a single pluck up to
          // HOLD_SETTLE sharp of it, as the attack's sharpness dies away (an attack is never flat).
          // What the next check may allow (see check()) is set here, and dropped below if no hold
          // goes on.
          keeps = Math.abs(off) <= this.agreeHz || (single && off > 0 && off <= this.settleHz);
          if (off > this.agreeHz) band.excess = HOLD_SHRINK * (off - this.agreeHz);
          else band.excess = 0;
        } else if (keeps && (single || (after && !holding))) {
          // The attack could not be heard yet (a single pluck, or the last of a run that left the
          // note no time to be heard): the first check allows what this give-up would have.
          band.excess = this.settleHz - this.agreeHz;
        } else if (keeps && !holding) {
          keeps = false;
        }
        if ((!steady && !follow) || !keeps) {
          // A new pitch, or a reading the note has left: a hold under way lets go, and the reading
          // follows the note.
          band.holdTo = 0;
          band.holdFrom = 0;
        } else if (band.holdTo > 0 && since < band.holdTo) {
          // A hold under way goes on through this burst too, until the band's filter has settled from
          // the latest burst in it, but no further than its cap.
          if (last + band.holdLength > band.holdTo) band.holdTo = last + band.holdLength;
        } else if (band.proven && since >= band.quietFrom) {
          // A new hold, or one whose burst had settled carrying on with a cap of its own.
          if (!(band.holdTo > 0)) {
            band.holdFrom = since;
            band.heard = calm ? this.heards[b] : NOT_A_NUMBER;
            band.away = false;
          }
          band.holdTo = last + band.holdLength;
          band.capTo = since + HOLD_CAP * band.holdLength;
        } else {
          band.holdTo = 0;
          band.holdFrom = 0;
        }
        if (!(band.holdTo > 0)) {
          band.excess = 0;
          band.anchored = false;
        }
        // The band's filter carries this burst until it has settled, and its median a quarter second
        // more: no hold starts from a reading taken before then.
        if (last + band.catchUp > band.quietFrom) band.quietFrom = last + band.catchUp;
      }
      this.reckon(band);
      if (band.holdTo > 0) held = true;
    }
    // The holds are checked against the note from here on (see check()): from the input HOLD_CHECK
    // seconds on from what this give-up heard, or, where it could not hear the note, as soon as the
    // input has been calm long enough.
    if (held) this.checkAt = clean ? this.position + this.checkGap + this.window : last + 5 * this.window;
    return true;
  }

  // Keeps input[from..to) in the history and looks for jumps in it. The input less itself one
  // period back is nearly nothing for a steady note, and that difference less itself one period
  // back is nearer still (a note off the target's pitch leaves a difference that repeats, and so
  // cancels). Summed over the last period against the input's power, this second difference makes
  // a share that a steady note keeps near nothing and a noise or a hum keeps wandering about its
  // level; a jump is a burst in it for two periods, many times the most it reached in the four
  // periods before. While a burst passes no other jump is looked for, but once its second
  // differences are over, the rest of the period is checked for another one.
  listen(input, from, to) {
    const h = this.history, mask = this.mask;
    let at = this.position;
    if (!this.period) {
      for (let i = from; i < to; i++) h[at++ & mask] = input[i];
      return;
    }
    const firsts = this.firsts, seconds = this.seconds, shares = this.shares, recent = this.recent;
    const w = this.window, whole = Math.floor(this.period), part = this.period - whole;
    let power = this.powerSum, diff = this.diffSum;
    for (let i = from; i < to; i++, at++) {
      h[at & mask] = input[i];
      const x = h[at & mask];
      // Each difference is rounded to 32 bits by the array it is kept in, and read back so.
      let back = h[(at - whole) & mask];
      firsts[at & recent] = x - back - part * (h[(at - whole - 1) & mask] - back);
      const e = firsts[at & recent];
      back = firsts[(at - whole) & recent];
      seconds[at & recent] = e - back - part * (firsts[(at - whole - 1) & recent] - back);
      const e2 = seconds[at & recent];
      const old = h[(at - w) & mask], oldDiff = seconds[(at - w) & recent];
      power += x * x - old * old;
      diff += e2 * e2 - oldDiff * oldDiff;
      if ((at & RESUM) === RESUM) {
        // Now and then summed afresh, so that rounding never builds up.
        power = 0;
        diff = 0;
        for (let j = at - w + 1; j <= at; j++) {
          power += h[j & mask] ** 2;
          diff += seconds[j & recent] ** 2;
        }
      }
      const share = power > SILENT * w ? diff / power : 0;
      shares[at & recent] = share;
      if (at < this.quietUntil) continue;
      if (this.chained) {
        // The last period of a burst's hold-off, after its second differences: another jump in
        // the meantime shows here. So does a note that started or changed pitch, whose difference
        // stays where the burst left it: its level becomes the usual one, and the shares from
        // before the burst are no longer looked back at, so that it shows here only once.
        this.chained = false;
        let late = 0, latePower = 0;
        for (let m = this.quietUntil - w; m < at; m++) {
          late += seconds[m & recent] ** 2;
          latePower += h[m & mask] ** 2;
        }
        const floor = JUMP_RATIO * this.usual;
        if (late > (floor > JUMP_FLOOR ? floor * latePower : JUMP_FLOOR * latePower)) {
          // An event for the bands to act on once they reach `at` (see EVENTS: the ring never fills).
          // (This and the hold below are written out here and for a jump, not as methods of their
          // own: a position passed to a method is boxed, see "Allocation".)
          if (this.listening && this.eventCount < EVENTS) {
            const k = (this.eventFirst + this.eventCount) % EVENTS;
            this.eventKinds[k] = AGAIN;
            this.eventAts[k] = at;
            this.eventBegans[k] = at;
            this.eventCount++;
          }
          this.usual = late / latePower;
          this.trustFrom = at;
          // No jump is looked for until a burst that began by `at` has passed: two periods of second
          // differences, then a period for the sums to forget them.
          this.quietUntil = at + 2 * Math.ceil(this.period) + 4 + this.window;
          this.chained = true;
          continue;
        }
      }
      if (share <= JUMP_FLOOR || !this.listening) continue;
      // The usual share, from the periods looked back at, leaving out the last burst (and any before
      // it that they still reach); with none of them, the one found at the last burst. Both start as
      // doubles, as the shares that replace them are, and the last burst's is read every time: a
      // number that changes kind, or a field first read long into a run, would make the engine throw
      // away this loop's compiled code (see "Allocation").
      let usual = -INFINITE;
      const before = this.usual;
      for (let j = 1; j <= this.looks; j++) {
        const then = at - j * w;
        if (then < this.trustFrom) break;
        if ((then < this.burstFrom || then >= this.quietUntil) && shares[then & recent] > usual) usual = shares[then & recent];
      }
      if (usual < 0) usual = before;
      if (share <= JUMP_RATIO * usual) continue;
      // Where the jump began: the first sample in the period before whose second difference stands
      // well out of the usual (the share alone can find a jump late, when the burst's waveform starts
      // near zero).
      const loud = (10 * usual > 1e-6 ? 10 * usual : 1e-6) * (power / w);
      let began = at;
      for (let m = at - whole; m < at; m++) {
        if (seconds[m & recent] ** 2 > loud) {
          began = m;
          break;
        }
      }
      // The jump, for the bands to act on (as above).
      if (this.eventCount < EVENTS) {
        const k = (this.eventFirst + this.eventCount) % EVENTS;
        this.eventKinds[k] = JUMP;
        this.eventAts[k] = at;
        this.eventBegans[k] = began;
        this.eventCount++;
      }
      this.usual = usual;
      // From here on the shares left out run from this burst's start to its end, or from the last
      // burst's start while the periods looked back at still reach it (or it would hide the next).
      if (at - this.looks * w >= this.quietUntil) this.burstFrom = at;
      this.quietUntil = at + 2 * Math.ceil(this.period) + 4 + this.window; // (as above)
      this.chained = true;
    }
    this.powerSum = power;
    this.diffSum = diff;
  }

  // How many samples (`room` at most) the bands may analyse before they must stop for the jump
  // repair: up to the next event, the next position a repair is due or the next check of a hold.
  // Always a small integer (see "Allocation"): positions are doubles, and a double returned here would
  // box, and would make the engine throw away the code that counts samples with it.
  until(room) {
    let gap = room;
    if (this.eventCount && this.eventAts[this.eventFirst] - this.position < gap) {
      gap = (this.eventAts[this.eventFirst] - this.position) | 0;
    }
    if (this.watch.active && this.watch.at - this.position < gap) gap = (this.watch.at - this.position) | 0;
    if (this.checkAt > 0 && this.checkAt - this.position < gap) gap = (this.checkAt - this.position) | 0;
    return gap;
  }

  // Acts on everything the jump repair has due by now, in order. Every step is called for every chunk
  // and returns at once, false, when it has nothing due (see "Allocation"): one that acts returns
  // true, and the steps are tried again from the first.
  attend() {
    while (this.doubt() || this.giveUp() || this.note() || this.repair() || this.check()) {
      // one step may make another due at the same position
    }
  }

  // A jump found, or another one while the last was passing (the detector's event in slot `k`, see
  // queue()): its repair waits for a stretch of the input after it. A jump soon after a repair is lined
  // up with the input before the first one (the bands' states in between still carry it); otherwise
  // it starts a repair of its own. Returns whether an event was due (see attend).
  note() {
    const watch = this.watch, k = this.eventFirst;
    if (!(this.eventCount && this.eventAts[k] <= this.position && (!watch.active || this.eventAts[k] <= watch.at))) {
      return false;
    }
    this.eventFirst = (k + 1) % EVENTS;
    this.eventCount--;
    const kind = this.eventKinds[k], at = this.eventAts[k], began = this.eventBegans[k];
    if (kind === JUMP) {
      const clear = at - 2 * Math.ceil(this.period) - SUB >= watch.repaired;
      if (!watch.active || (watch.repaired > -INFINITE && clear)) {
        // Which bands may hold, should this repair be given up (see below): measured against the
        // note as the input had it just before the burst (up to ONSET before where it was found to
        // begin). A band with no reading yet is hearing the note start, which no hold should keep
        // from it.
        const since = began - SUB - this.onset, ago = (this.position - since) | 0;
        this.hear(ago);
        // A hold under way takes the note as heard here, clean, where that input came after the last
        // burst, and a band whose reading it confirms may hold again (see "Holding").
        const follows = since - 3 * this.window >= watch.last && this.heldSteady;
        for (let b = 0; b < this.bands.length; b++) {
          const band = this.bands[b];
          // Whether the band may hold its reading through this burst (see "Holding" above): it has
          // given one, and its reading and what a hold would show (the median of its newest
          // MIN_SEGMENTS segments that ended by the burst) both lie within HOLD_AGREE cents of its
          // partial as the input had it just before (in `heards`, see hear()). For a band already
          // holding, what it holds must. (Written out here, not as a method: see the note on the
          // steadiness test in giveUp().)
          const before = this.heards[band.partial - 1];
          const proven = band.proven, long = band.holdLength !== 0, near = Math.abs(band.drift - before) <= this.agreeHz;
          const agreed = band.enabled && proven && long && near;
          let holdable = agreed && band.holdTo > 0;
          if (agreed && !holdable) {
            let to = band.size;
            while (to > 0 && band.ends[(band.first + to - 1) % SEGMENTS] > since) to--;
            if (to >= MIN_SEGMENTS) {
              this.median(band, to - MIN_SEGMENTS, to);
              holdable = Math.abs(this.middle - before) <= this.agreeHz;
            }
          }
          band.holdable = holdable;
          // A band whose input fell fast before the burst (a string damped) paused, or holds its
          // reading after a slower fall (see "Stops" above), and goes on from the segments it has if
          // its level comes back, as it does when the string is plucked again. Those segments read
          // the note that stopped, which no repair can give back, so such a band leaves none of its
          // segments out for this repair (see reckon()): a new note's soon outvote the old ones, as
          // with no repair. Where it paused, by its count of readings left; worked out, and both
          // comparisons made, whatever the band does (see "Allocation").
          const left = band.paused > band.stays ? band.paused : band.stays;
          const from = this.position - (band.dropWait - left) * SUB;
          band.lapsed = (left > 0) & (from <= since);
          if (band.holdTo > 0 && follows && Math.abs(this.heards[b]) <= this.passHz) {
            const heard = this.heards[b], again = Math.abs(heard - band.heard) <= this.agreeHz;
            if (band.holdable || again) {
              band.drift = heard;
              band.anchored = true;
              band.away = false;
              band.holdable = true;
            }
            band.heard = heard;
          }
        }
        watch.active = true;
        watch.from = at;
        watch.since = watch.last = began - SUB;
        watch.calm = since; // where the input before the burst ends, as above
        watch.repaired = -INFINITE;
        watch.own = -1; // measured below
      } else {
        const since = began - SUB; // stored either way (see "Allocation")
        watch.since = since < watch.since ? since : watch.since;
      }
    } else if (!watch.active) {
      return true;
    }
    if (began - SUB > watch.last) watch.last = began - SUB;
    watch.start = at;
    watch.at = at + this.wait;
    watch.tries = 0;
    watch.burst = -1; // not yet measured
    for (let b = 0; b < this.bands.length; b++) if (this.bands[b].enabled) this.reckon(this.bands[b]);
    if (watch.own < 0) {
      // The note's own period as the input had it before the burst, by the first band that may hold
      // and is bright enough to give the reading, and how closely the note repeated itself over it
      // then, and how loud it was: a give-up checks the note against all three.
      watch.own = 0;
      for (let b = 0; b < this.bands.length; b++) {
        const band = this.bands[b];
        if (band.holdable && band.level >= READ_SHARE * this.maxLevel) {
          watch.own = this.sampleRate / (this.target + this.heards[b]);
          break;
        }
      }
      if (watch.own > 0) {
        this.echoPeriod = watch.own;
        this.echoes((this.position - watch.calm) | 0, 2 * this.window);
        watch.before = this.repeated;
        watch.power = this.power;
      }
    }
    return true;
  }

  // Repairs the jump being watched, at the position it was due. The input since the last jump is
  // lined up with a period's worth of stretches before the first one: first every few samples, then
  // more finely around the best, sample by sample, then between samples by a parabola through the
  // three best.
  // Unless the match is close, either this was no jump (a note starting or changing, a noise, a hum)
  // or another jump came meanwhile: the next stretch of input is tried, and after TRIES the repair
  // is given up. Returns whether a repair was due (see attend); a give-up, and the check of a hold
  // that follows a failed try, are steps of their own.
  repair() {
    const watch = this.watch;
    if (!(watch.active && watch.at <= this.position)) return false;
    if (!this.listening) {
      watch.quit = true;
      return true;
    }
    const h = this.history, period = this.period;
    const at = this.position, start = watch.start;
    // The lags that reach back before the jump. They, and the other counts of samples passed on from
    // here, are small integers (see "Allocation").
    const whole = Math.ceil(period) | 0, lo = ((at - watch.from) | 0) + whole, hi = lo + whole;
    // The earliest kept state a repair may need (states are kept every keepEvery readings).
    let earliest = Math.floor((at - hi - 1) / SUB);
    earliest -= earliest % this.keepEvery;
    let settled = true;
    for (let b = 0; b < this.bands.length; b++) {
      if (this.bands[b].enabled && earliest < this.bands[b].savedFrom) settled = false;
    }
    if (at - start + hi + 2 + CHUNK >= h.length || hi + (1 + this.keepEvery) * SUB >= this.saveReads * SUB || !settled) {
      watch.quit = true; // too far back for what is kept, or for what has settled
      return true;
    }
    const span = (at - start) | 0;
    const stride = Math.ceil(period / (LAGS * this.thin)) | 0, spread = Math.ceil(span / SEARCH_SAMPLES) | 0;
    const every = Math.ceil(span / FINE_SAMPLES) | 0; // samples a step in each comparison from here on
    // A best lag at the period's first is the edge of a valley that goes on before it. That valley
    // comes again a period on, near the period's end, so the later half is looked through once more,
    // and its best is taken unless it matches more than 1% less closely. That second look comes only
    // now and then, so both are made by the one call below, and every comparison either needs, and
    // every store but those to the loop's own locals, is made on the first look as well (see
    // "Allocation").
    const half = (lo + (whole >> 1)) | 0;
    let from = lo, edge = 0, second = false;
    for (;;) {
      this.look(from, hi, stride, spread, every);
      const found = this.best, smallest = this.least;
      const atEdge = found === lo, closer = smallest <= 1.01 * edge;
      const worse = second && !closer; // the second look's best, matching more than 1% less closely
      this.best = worse ? lo : found;
      this.least = worse ? edge : smallest;
      if (second || !atEdge) break;
      second = true;
      edge = smallest;
      from = half;
    }
    const best = this.best;
    this.mismatch(best, every);
    const least = this.sum;
    this.mismatch(best - 1, every);
    const below = this.sum;
    this.mismatch(best + 1, every);
    const above = this.sum;
    const curve = below - 2 * least + above;
    let shift = 0;
    if (curve > 0) {
      shift = (below - above) / (2 * curve);
      if (shift > 0.5) shift = 0.5;
      else if (shift < -0.5) shift = -0.5;
    }
    this.lag = best + shift;
    if (watch.burst < 0) this.loudest(); // how close the match must be, against the burst
    // A jump also moves the note in time, not in pitch: a period after it, the input repeats itself a
    // period on about as closely as it did before the first jump. A note that changed pitch suddenly
    // does not, and lining it up with the old one would hold the reading at the old pitch. Nor does a
    // stretch that another jump cut short (the match above misses one that falls near its start).
    const w = this.window;
    this.align();
    let kept = this.unlike < MATCH_CAP && this.unlike < MATCH_BURST * watch.burst;
    if (kept) {
      this.repeats((at - watch.calm) | 0, 2 * w);
      const before = this.repeated;
      this.repeats(0, w);
      kept = this.repeated <= PITCH_RATIO * before + PITCH_FLOOR;
    }
    if (!kept) {
      if (++watch.tries < TRIES) {
        watch.start = at;
        watch.at = at + this.wait;
        watch.doubt = true;
      } else {
        watch.quit = true;
      }
      return true;
    }
    for (let b = 0; b < this.bands.length; b++) if (this.bands[b].enabled) this.restore(this.bands[b]);
    // A hold under way goes on until the band's filter has settled from the latest burst repaired too,
    // as from one given up, but no further than its cap: a string plucked again may line up, and its
    // filter is then left a little of the attack to settle from. (Worked out for every band, and
    // stored as a choice: see giveUp().)
    for (let b = 0; b < this.bands.length; b++) {
      const band = this.bands[b], to = watch.last + band.holdLength;
      band.holdTo = band.holdTo > 0 && to > band.holdTo ? to : band.holdTo;
    }
    watch.repaired = at;
    watch.since = at;
    watch.at = INFINITE; // done, unless another jump came meanwhile
    for (let b = 0; b < this.bands.length; b++) if (this.bands[b].enabled) this.reckon(this.bands[b]);
    return true;
  }

  // After a failed try, a hold under way lets go as soon as a stretch finds the note changed (see
  // "Holding"). A step of its own (see attend), so that repair() has no branch it seldom takes.
  doubt() {
    const watch = this.watch;
    if (!watch.doubt) return false;
    watch.doubt = false;
    let held = false;
    for (let b = 0; b < this.bands.length; b++) if (this.bands[b].holdTo > 0) held = true;
    if (!held) return true;
    // Whether the note has kept its pitch, as in giveUp().
    let steady = false;
    if (watch.own > 0) {
      this.echoPeriod = watch.own;
      this.echoes(0, this.window);
      const repeats = this.repeated <= PITCH_RATIO * watch.before + PITCH_FLOOR;
      const loud = this.power >= HOLD_FALL * watch.power;
      steady = repeats && loud;
    }
    if (!steady) this.letGo();
    return true;
  }

  // The lag from `first` to `last` that matches best, kept in `best`: every `stride`th compared over
  // samples `spread` apart, then the lags around the best ever closer, over samples `every` apart,
  // until neighbouring lags have been tried.
  look(first, last, stride, spread, every) {
    this.search(first, last, stride, spread);
    while (stride > 1) {
      const wide = stride, best = this.best;
      stride = (stride / 6) | 0;
      if (stride < 1) stride = 1;
      this.search(best - wide > first ? best - wide : first, best + wide < last ? best + wide : last, stride, every);
    }
  }

  // The lags from `first` to `last`, `stride` apart, each tried (see mismatch): the one that matches
  // best is kept in `best`. The repair's loops live in this and the other small methods it calls,
  // which run often enough to be compiled soon and have no path that is seldom taken (see
  // "Allocation").
  search(first, last, stride, every) {
    this.mismatch(first, every);
    this.least = this.sum;
    let best = first;
    let lag = first + stride;
    for (; lag <= last; lag += stride) {
      this.mismatch(lag, every);
      if (this.sum < this.least) {
        this.least = this.sum;
        best = lag;
      }
    }
    this.best = best;
  }

  // The burst a repair's match is measured against: the largest share of the second difference (see
  // listen) since the last jump, from at most CHECK_SAMPLES spread over it, kept in watch.burst.
  loudest() {
    const shares = this.shares, recent = this.recent, at = this.position, watch = this.watch, from = watch.start;
    const every = Math.ceil((at - from) / CHECK_SAMPLES);
    watch.burst = 0;
    for (let m = from; m < at; m += every) {
      const share = shares[m & recent];
      if (share > watch.burst) watch.burst = share;
    }
  }

  // How far the input since the last jump (to now) differs from the input `lag` samples before it:
  // the sum of the squared differences at every `every`th sample, kept in `sum`.
  mismatch(lag, every) {
    const h = this.history, mask = this.mask, at = this.position;
    let sum = 0;
    for (let m = this.watch.start; m < at; m += every) {
      const d = h[m & mask] - h[(m - lag) & mask];
      sum += d * d;
    }
    this.sum = sum;
  }

  // How far the input over the `length` samples that end `ago` samples before the bands' position
  // differs from itself one period back, as a share of its power (Infinity for silence), kept in
  // `repeated`.
  repeats(ago, length) {
    const h = this.history, mask = this.mask, whole = Math.floor(this.period), part = this.period - whole;
    const to = this.position - ago, every = Math.ceil(length / CHECK_SAMPLES);
    let power = 0, diff = 0, count = 0;
    for (let m = to - length; m < to; m += every, count++) {
      power += h[m & mask] ** 2;
      // As comb() works it out, written out here.
      const back = h[(m - whole) & mask];
      this.rounded[0] = h[m & mask] - back - part * (h[(m - whole - 1) & mask] - back);
      diff += this.rounded[0] ** 2;
    }
    // Infinite where the input is silent. (Two stores, not a choice: see INFINITE.)
    this.repeated = INFINITE;
    if (power > SILENT * count) this.repeated = diff / power;
  }

  // How far the input over the `length` samples that end `ago` samples before the bands' position is
  // from repeating itself `echoPeriod` samples on (the note's own period before the burst, watch.own,
  // or that of the pitch heard), as a share of its power, once the input a period back is scaled to
  // match it as closely as it can be: a note dying away repeats itself as closely as a steady one,
  // and only a change of pitch counts. Kept in `repeated` (Infinity for silence), and the input's
  // power over those samples, a sample's worth, in `power`.
  echoes(ago, length) {
    const h = this.history, mask = this.mask, period = this.echoPeriod;
    const whole = Math.floor(period), part = period - whole;
    const to = this.position - ago, every = Math.ceil(length / CHECK_SAMPLES);
    let now = 0, then = 0, both = 0, count = 0;
    for (let m = to - length; m < to; m += every, count++) {
      const x = h[m & mask], back = h[(m - whole) & mask];
      const y = back + part * (h[(m - whole - 1) & mask] - back);
      now += x * x;
      then += y * y;
      both += x * y;
    }
    this.power = now / count;
    // Infinite where either stretch is silent. (Two stores, not a choice of infinity or a number: in
    // a method built into another, the engine's first optimising compiler boxes such a choice.)
    const left = 1 - (both * both) / (now * then), loud = now > SILENT * count && then > SILENT * count;
    this.repeated = INFINITE;
    if (loud) this.repeated = left > 0 ? left : 0;
  }

  // The sums phasors() works from: `count` sums of `size` samples `thin` apart, from `ago` samples
  // before the bands' position on (a count back, not a position, which would box: see "Allocation"),
  // of the input and of the input `back` samples earlier, into nows and thens. The loop is the last
  // thing the method does (see "Allocation").
  sumUp(ago, count, size, back) {
    const h = this.history, mask = this.mask, thin = this.thin, nows = this.nows, thens = this.thens;
    for (let j = 0, m = this.position - ago; j < count; j++) {
      let x = 0, y = 0;
      for (let i = 0; i < size; i++, m += thin) {
        x += h[m & mask];
        y += h[(m - back) & mask];
      }
      nows[j] = x;
      thens[j] = y;
    }
  }

  // Each band's partial over the MATCHED periods that end `ago` samples before the bands' position,
  // and the same partial `back` samples earlier, by the band's oscillator frequency: the one against
  // the other (now times then's conjugate) goes in crossRes and crossIms. Each is measured from sums of `size` neighbouring
  // samples (every `thin`th above SUM_RATE), which keep a partial as it is (all four lie far below
  // the rate of the sums), while what lies at multiples of that rate, which taking every `size`th
  // sample alone would fold down onto the partials, cancels out in them. A sum shrinks a partial a
  // little and delays it by half its length, the same for every sum, and that is undone, at the
  // band's frequency, so that the sums and the samples the stretch's length does not fill a sum with
  // (taken one by one) measure the partial as every sample of the stretch would.
  phasors(ago, back) {
    const h = this.history, mask = this.mask, w = MATCHED * this.window, at = this.position - ago;
    const thin = this.thin, size = Math.ceil(w / (ALIGN_SAMPLES * thin)), span = size * thin;
    const sums = Math.floor(w / span), left = w - sums * span;
    const nows = this.nows, thens = this.thens;
    this.sumUp(ago + w - left, sums, size, back);
    for (let b = 0; b < this.bands.length; b++) {
      const band = this.bands[b];
      if (!band.enabled) continue;
      const step = TWO_PI * band.step;
      // The samples before the first sum, one by one, then the sums, each turned by the oscillator's
      // phase where it starts.
      let c = Math.cos(step), sn = Math.sin(step);
      let re = 1, im = 0, nowRe = 0, nowIm = 0, thenRe = 0, thenIm = 0;
      for (let m = at - w; m < at - w + left; m++) {
        const x = h[m & mask], y = h[(m - back) & mask];
        nowRe += x * re;
        nowIm -= x * im;
        thenRe += y * re;
        thenIm -= y * im;
        const r = re * c - im * sn;
        im = re * sn + im * c;
        re = r;
      }
      c = Math.cos(step * span);
      sn = Math.sin(step * span);
      let sumNowRe = 0, sumNowIm = 0, sumThenRe = 0, sumThenIm = 0;
      for (let j = 0; j < sums; j++) {
        const x = nows[j], y = thens[j];
        sumNowRe += x * re;
        sumNowIm -= x * im;
        sumThenRe += y * re;
        sumThenIm -= y * im;
        const r = re * c - im * sn;
        im = re * sn + im * c;
        re = r;
      }
      // A sum of `size` samples `thin` apart keeps the partial at `gain` of its size, delayed by
      // `delay` radians; each stands for `span` samples.
      const half = (step * thin) / 2;
      const gain = size > 1 ? Math.sin(size * half) / (size * Math.sin(half)) : 1;
      const delay = (size - 1) * half;
      const kRe = (thin / gain) * Math.cos(delay), kIm = -(thin / gain) * Math.sin(delay);
      nowRe += kRe * sumNowRe - kIm * sumNowIm;
      nowIm += kRe * sumNowIm + kIm * sumNowRe;
      thenRe += kRe * sumThenRe - kIm * sumThenIm;
      thenIm += kRe * sumThenIm + kIm * sumThenRe;
      this.crossRes[b] = nowRe * thenRe + nowIm * thenIm;
      this.crossIms[b] = nowIm * thenRe - nowRe * thenIm;
    }
  }

  // Each band's partial may not line up exactly where the waveform as a whole does: a string's upper
  // partials are a little sharp, so its waveform never quite repeats. Over the last MATCHED periods
  // before the bands' position, each band's partial is compared with the same partial `lag` samples
  // earlier, and the angle by which it now leads is kept in `turns` (radians, either way up to half a
  // turn). How unlike the two stretches are once each band's partial is turned by its angle, as a
  // share of the input's power over them (Infinity for silence), goes in `unlike`. The lag is the
  // repair's, in `lag`.
  align() {
    const lag = this.lag, back = Math.round(lag), w = MATCHED * this.window;
    // The stretches' difference and power, a sample's worth on average, from every sample of the two
    // periods. What turning the partials takes away from the difference (below) is measured from all
    // of them, and the little that is left of it after a close match is a small part of the whole:
    // taken from fewer samples, the difference would be off by more than that part.
    this.differ(back, w);
    const power = this.loud / w; // each a sample's worth
    let unlike = this.unlike / w;
    if (!(power > SILENT)) {
      // Silence (a note just starting): nothing to line up.
      this.unlike = INFINITE;
      return;
    }
    this.phasors(0, back);
    // The part of the two stretches' difference (a sample's worth) that turning each partial by its
    // angle takes away.
    const scale = 4 / (w * w);
    for (let b = 0; b < this.bands.length; b++) {
      const band = this.bands[b];
      if (!band.enabled) continue;
      const crossRe = this.crossRes[b], crossIm = this.crossIms[b];
      // The cross product's length, as Math.hypot works it out (see read()), and its angle as
      // Math.atan2 does (see hear(): ** 0.5 is Math.sqrt to the last bit).
      const a = Math.abs(crossRe), z = Math.abs(crossIm), max = a > z ? a : z;
      let length = 0;
      if (max > 0) {
        const p = a / max, q = z / max;
        length = (p * p + q * q) ** 0.5 * max;
      }
      unlike -= scale * (length - crossRe);
      // On the imaginary axis z / a is infinite and t a quarter turn exactly (as HALF_PI is): t is
      // taken there rather than the constant, which would make the engine box every angle here.
      const t = Math.atan(z / a);
      // (The signs and every quadrant's angle worked out, as in hear().)
      const right = crossRe >= 0, below = crossIm < 0, above = crossIm > 0;
      const minus = -t, up = above ? t : 0, back2 = t - PI_LOW - Math.PI, back3 = Math.PI - (t - PI_LOW);
      // One expression: with the angle first kept in a variable and then added to, the engine's first
      // optimising compiler boxes it (allocates) every time (see "Allocation").
      const turn = (right ? (below ? minus : up) : below ? back2 : back3) + TWO_PI * band.step * (lag - back);
      this.turns[band.partial - 1] = turn - TWO_PI * Math.round(turn / TWO_PI);
    }
    this.unlike = (unlike > 0 ? unlike : 0) / power;
  }

  // How far the last `length` samples differ from those `back` samples before them, and their power:
  // the sums of the squares, kept in `unlike` and `loud` as the loop goes, the last thing the method
  // does (see "Allocation"). (A loop of its own, as the repair's others are: see search().)
  differ(back, length) {
    const h = this.history, mask = this.mask, at = this.position;
    let power = 0, unlike = 0;
    this.loud = 0;
    this.unlike = 0;
    for (let m = at - length; m < at; m++) {
      const x = h[m & mask], d = x - h[(m - back) & mask];
      power += x * x;
      unlike += d * d;
      this.loud = power;
      this.unlike = unlike;
    }
  }

  // Gives a band the filter state it had `lag` samples ago, turned by its oscillator's angle over
  // that time and by its own turn (see align): the state it would have now had the input always been
  // the jumped one. The segments that ended after watch.since (the jump may have touched them) are
  // left out of its reading.
  restore(band) {
    const at = this.position, since = this.watch.since;
    // `whole`, the sample at or before `past` (`lag` samples ago), and how far past it lies: from the
    // lag alone, since a fraction added to a position keeps fewer of its digits (see ORIGIN).
    const lag = this.lag, back = Math.ceil(lag), whole = at - back, part = back - lag;
    let read = Math.floor(whole / SUB);
    read -= read % this.keepEvery; // the last reading at or before `whole` whose state was kept
    const newest = Math.floor(at / SUB);
    if (read < band.savedFrom || newest - (newest % this.keepEvery) - read >= (this.saveSlots - 1) * this.keepEvery) return;
    // From the state kept at that reading, the filter is run on over the kept input to `whole`
    // and one sample more; the state at `past` lies between the two.
    const s = this.scratch, k = ((read / this.keepEvery) % this.saveSlots) * 9, saved = band.saved;
    for (let j = 0; j < 8; j++) s[j] = saved[k + j];
    const f1 = band.filters[0], f2 = band.filters[1], h = this.history, mask = this.mask;
    let phase = saved[k + 8];
    for (let m = read * SUB; m <= whole; m++) {
      if (m === whole) for (let j = 0; j < 8; j++) s[8 + j] = s[j];
      const x = h[m & mask], angle = TWO_PI * phase;
      // One sample through the band's filter, both channels, as run() does it: s[0..3] for the
      // in-phase channel, s[4..7] for the quadrature one.
      const mi = x * Math.cos(angle), mq = -x * Math.sin(angle);
      let y = f1.b0 * mi + s[0];
      s[0] = f1.b1 * mi - f1.a1 * y + s[1];
      s[1] = f1.b2 * mi - f1.a2 * y;
      let out = f2.b0 * y + s[2];
      s[2] = f2.b1 * y - f2.a1 * out + s[3];
      s[3] = f2.b2 * y - f2.a2 * out;
      y = f1.b0 * mq + s[4];
      s[4] = f1.b1 * mq - f1.a1 * y + s[5];
      s[5] = f1.b2 * mq - f1.a2 * y;
      out = f2.b0 * y + s[6];
      s[6] = f2.b1 * y - f2.a1 * out + s[7];
      s[7] = f2.b2 * y - f2.a2 * out;
      phase += band.step;
    }
    let turn = band.step * lag;
    turn = -TWO_PI * (turn - Math.floor(turn)) + this.turns[band.partial - 1];
    const c = Math.cos(turn), sn = Math.sin(turn), state = band.state;
    for (let j = 0; j < 4; j++) {
      const i = s[8 + j] + part * (s[j] - s[8 + j]);
      const q = s[12 + j] + part * (s[4 + j] - s[12 + j]);
      state[j] = i * c - q * sn;
      state[4 + j] = i * sn + q * c;
    }
    band.anew = true;
    while (band.size > 0 && band.ends[(band.first + band.size - 1) % SEGMENTS] > since) band.size--;
    band.turned = 0;
    band.segmentReads = 0;
  }

  // What the display and the reading need, about 60 times a second: each band's position (in
  // waves; it only ever adds up), speed (waves a second, levelled off), brightness (0–1,
  // against the strongest band) and whether it is moving; the note's distance from the target in
  // cents (the last steady one while its band pauses; null while no band has a reading or, as a note
  // stops, the band it came from has none), the band it comes from, whether it has broken off and
  // whether two more bands confirm it; and whether any band is moving. The object returned is one of
  // two kept for this (see "Allocation" above): the next call overwrites it.
  report() {
    const bands = this.bands, from = this.readFrom;
    // The reading follows the lowest partial that is clearly there: the fundamental on most
    // instruments, the octave above where a phone's microphone loses a bass's fundamental. That
    // is the band to stop; a string's sharper upper partials would pull an average up. As a note
    // stops, its bands fall silent one after the other, and meanwhile the reading keeps to its band.
    // (A target's first reading may come from a band that has just paused: a very short note's.)
    // A band that has given a reading goes on giving it while a repair's gap refills.
    // (Every comparison here is made on every call, whatever the bands do: the engine throws away
    // compiled code the first time it reaches one it has never made; see "Allocation" above.)
    let waiting = false, signal = false;
    for (let b = 0; b < bands.length; b++) {
      const band = bands[b];
      if (band.paused > 0 || band.stays > 0) waiting = true;
      if (band.on) signal = true;
    }
    const falling = from >= 0 && waiting;
    let read = -1;
    for (let b = 0; b < bands.length; b++) {
      const band = bands[b];
      const mine = b === from, bright = band.level >= READ_SHARE * this.maxLevel;
      if (band.agreed && (falling ? mine : bright)) {
        read = b;
        break;
      }
    }
    const out = read < 0 ? this.idle : this.reading;
    out.target = this.target;
    out.listening = this.listening;
    out.signal = signal;
    // The number breaks off when its band falls silent, pauses or is held: what comes after may not be
    // the note. A target's first number counts as such too. So does one from another band that is far
    // from the last number's: as a note dies away, a mains hum or another string may outlast it there.
    // One lost only because the pitch moves too fast to read, as when a peg is turned, goes on when it
    // comes back, from whichever band has it first. On one string, too, some of what is compared can
    // be far apart: numbers lag behind a turning peg, and the speed of a partial that beats swings as
    // it dips. Another sound is far off by all of it: number and number, number and speed, speed and
    // speed. (Each distance is worked out on every call with a number, as each comparison above is on
    // every call.)
    const last = bands[from >= 0 ? from : 0];
    const gone = !last.on || last.stays > 0;
    let broke = from >= 0 ? gone : read >= 0;
    let confirmed = false;
    if (read >= 0) {
      const band = bands[read];
      const cents = 1200 * Math.log2(1 + band.drift / this.target);
      const was = 1200 * Math.log2(1 + last.drift / this.target); // the last band's number now
      const speed = band.rate / PERIODS_PER_CENT, lastSpeed = last.rate / PERIODS_PER_CENT; // cents
      const numbers = Math.abs(cents - was) > TAKEN;
      const number = Math.abs(cents - lastSpeed) > TAKEN;
      const speeds = Math.abs(speed - lastSpeed) > TAKEN;
      if (from >= 0 && numbers && number && speeds) broke = true;
      // Three bands that give one number confirm it: a string whose peg is turned moves all its
      // partials alike, while the room seldom puts three of them at one distance from the note. A
      // mains hum's overtones can, 50 Hz at G and D, 60 Hz at B and D: a band whose number is where
      // those are counts for nothing. (Each one's, not only the reading's: as a hum outlasts the note,
      // the reading may still be on its way to it.) So can a string an octave lower that rings on: the
      // app goes by the level too.
      let agree = 0, own = false;
      for (let b = 0; b < bands.length; b++) {
        const other = bands[b];
        const alike = Math.abs(1200 * Math.log2(1 + other.drift / this.target) - cents) <= ALIKE;
        const hum = onMains(this.target + other.drift);
        if (other.agreed && alike && !hum) {
          agree++;
          if (b === read) own = true;
        }
      }
      confirmed = agree > 2 && own;
      out.cents = cents;
      out.band = read;
      this.readFrom = read;
    }
    out.broke = broke;
    out.confirmed = confirmed;
    out.level = this.maxLevel;
    for (let b = 0; b < bands.length; b++) {
      const band = bands[b];
      out.offsets[b] = band.offset;
      // The speed levelled off as read() levels it.
      let rate = 0;
      if (band.on) {
        const r = Math.abs(band.rate);
        rate = band.rate * (r > 1e-9 ? (MAX_PERIODS * Math.tanh(r / MAX_PERIODS)) / r : 1);
      }
      out.rates[b] = rate;
      // A band that waits (after a drop, for more than a moment) while another goes on is as dark as
      // noise: lit and still, it would look in tune. (A level that could be REL_GATE itself would be a
      // number object each time: see "Allocation".)
      let level = 0;
      if (band.enabled && this.maxLevel > 0) {
        level = band.level / this.maxLevel;
        if (level > 1) level = 1;
        if (signal && band.dropped && !band.paused) level = Math.min(level, REL_GATE);
      }
      out.levels[b] = level;
      out.moving[b] = band.on;
    }
    return out;
  }
}

// The rehearsal's script (see Rehearsal): one cycle of events, each [seconds into the cycle, kind,
// value, seconds it takes], played at each of REHEARSAL_NOTES in turn.
//   PLUCK   the note starts afresh, `value` cents off the target;
//   JUMPED  the input moves on by `value` samples (a block dropped, or repeated if negative);
//   LEVEL   the note's level moves to `value` of a pluck's, exponentially, in about the time given;
//   GLIDE   the note's pitch moves by `value` cents, evenly, over the time given;
//   LISTEN  the analyser stops listening (0) or listens again (1);
//   NONE    the analyser's target is taken away (0) or given back (1).
const PLUCK = 0;
const JUMPED = 1;
const LEVEL = 2;
const GLIDE = 3;
const LISTEN = 4;
const NONE = 5;
const REHEARSAL_SCRIPT = [
  [0, PLUCK, 0.3, 0],
  [0.8, JUMPED, 128, 0], // single jumps, the second soon after the first
  [0.92, JUMPED, -128, 0],
  [1.3, JUMPED, -480, 0],
  [1.6, JUMPED, 480, 0], // a short storm
  [1.65, JUMPED, -128, 0],
  [1.72, JUMPED, 128, 0],
  [1.8, JUMPED, -480, 0],
  [2.3, PLUCK, 0.3, 0], // plucked again and again at the same pitch
  [2.6, PLUCK, 0.3, 0],
  [2.75, JUMPED, 128, 0],
  [2.9, PLUCK, 1.5, 0], // a little sharp
  [3.3, LEVEL, 0.05, 0.15], // dying away
  [3.6, GLIDE, 12, 0.05], // moving off its pitch with no burst
  [4.1, PLUCK, 6, 0], // a new pitch
  [4.4, JUMPED, -128, 0],
  [4.7, LEVEL, 0.02, 0.003], // a hand damps the string and lets it go again
  [4.8, LEVEL, 1, 0.003],
  [5.0, LEVEL, 0.02, 0.003], // damped for good
  [5.4, PLUCK, 0.3, 0], // a fresh note, jumps once it has a reading, and a new pitch a second later
  [6.4, JUMPED, 128, 0],
  [6.52, JUMPED, -128, 0],
  [6.9, JUMPED, -480, 0],
  [7.9, PLUCK, 25, 0],
  [8.3, PLUCK, 250, 0], // a string far off the target (its partials' phases run past a quarter turn)
  [8.45, JUMPED, 128, 0],
  [8.6, PLUCK, -4, 0],
  [9.1, LEVEL, 0.02, 0.04], // falling more slowly than a damping, and not coming back: a band
  // holds its full reading, then measures afresh as its wait runs out (at A4, at any rate; a fall to
  // a tenth, as before, often did not take a band that far)
  [9.6, PLUCK, 0.3, 0],
  [10.0, JUMPED, 128, 0], // a long storm
  [10.07, JUMPED, -480, 0],
  [10.14, JUMPED, 480, 0],
  [10.21, JUMPED, -128, 0],
  [10.28, JUMPED, 128, 0],
  [10.35, JUMPED, -480, 0],
  [10.42, JUMPED, 128, 0],
  [10.48, LEVEL, 0, 0], // silence, at once (the input exactly zero)
  [10.7, PLUCK, 0.3, 0],
  [11.1, JUMPED, 128, 0], // a jump whose repair falls due while the analyser does not listen
  [11.13, LISTEN, 0, 0],
  [11.2, LISTEN, 1, 0],
  [11.3, NONE, 0, 0], // the target taken away and given back
  [11.4, NONE, 1, 0],
];
const REHEARSAL_CYCLE = 11.5; // seconds
// B0, all four partials under HOLD_MAX_HZ; A1, two of them; A4, above REPAIR_MAX (nothing repaired).
const REHEARSAL_NOTES = [30.8677, 55, 440];
const REHEARSAL_AMPS = [1, 0.6, 0.4, 0.3];
const REHEARSAL_TIME = 90; // seconds of the processor's input the rehearsal lasts

// A rehearsal of the jump repair and the rest of the analyser's seldom-taken paths, played by an
// analyser of its own beside the first analyser made in a scope (the processor's), as that one starts
// listening. The engine compiles a method with its optimising compilers only once it has run many
// times, and code it has not compiled boxes numbers as it runs; the repair's methods run once or twice
// a jump, so without a rehearsal the first jumps and plucks of a session, even many minutes in, run
// uncompiled and allocate several megabytes, and compiled code that meets a branch for the first time
// is thrown away and compiled again. The rehearsal plays a scripted note through every such path, as
// many samples as the analyser it plays beside takes in (in blocks of 128), for its first
// REHEARSAL_TIME seconds; the methods are shared, so that analyser, and any made after it, find them
// compiled. Its readings go nowhere and leave every other analyser's untouched.
let rehearsed = false; // whether an analyser in this scope has played the rehearsal

export class Rehearsal {
  constructor(sampleRate) {
    rehearsed = true; // (so that its own analyser plays none)
    this.sampleRate = sampleRate;
    // Let go of once the rehearsal is over (see play()). Written twice, first as nothing (see
    // loosen()), so that letting go changes nothing the engine has compiled.
    this.analyser = null;
    this.analyser = new StrobeAnalyser(sampleRate);
    this.block = new Float32Array(128);
    this.left = Math.round((REHEARSAL_TIME * sampleRate) / 128); // blocks to play
    this.owed = 0; // samples taken in by the analyser it plays beside, not yet matched
    this.every = Math.round(sampleRate / 60); // samples between reports, as the processor's
    this.since = 0;
    this.phase = new Float64Array(4);
    this.level = new Float64Array(4);
    this.decay = new Float64Array(4);
    for (let k = 0; k < 4; k++) this.decay[k] = Math.exp(-(1 + 0.4 * k) / (1.5 * sampleRate));
    // [seconds into the cycle, next event, note (index), Hz, gain, gain's goal, gain's step, seed,
    // the pitch's step a block while it glides, blocks it glides for yet]
    this.state = new Float64Array(10);
    this.state[7] = 12345;
    this.start(0);
  }

  // The cycle begins again at the next note.
  start(note) {
    const s = this.state;
    s[0] = 0;
    s[1] = 0;
    s[2] = note;
    this.analyser.setTarget(REHEARSAL_NOTES[note], true);
  }

  // A pseudo-random number in [0, 1), from the seed kept in the state.
  random() {
    const s = this.state;
    s[7] = (Math.imul(s[7], 1664525) + 1013904223) >>> 0;
    return s[7] / 4294967296;
  }

  // Acts on an event of the script.
  act(kind, value, time) {
    const s = this.state, rate = this.sampleRate, target = REHEARSAL_NOTES[s[2]];
    if (kind === PLUCK) {
      s[3] = target * 2 ** (value / 1200);
      s[9] = 0;
      for (let k = 0; k < 4; k++) {
        this.level[k] = REHEARSAL_AMPS[k];
        this.phase[k] += TWO_PI * this.random(); // a new attack, which does not line up with the old
      }
      s[4] = s[5] = 1;
    } else if (kind === JUMPED) {
      for (let k = 0; k < 4; k++) this.phase[k] += (TWO_PI * s[3] * (k + 1) * value) / rate;
    } else if (kind === LEVEL) {
      s[5] = value;
      s[6] = 1 - Math.exp(-1 / (time * rate));
    } else if (kind === GLIDE) {
      s[9] = Math.max(1, Math.round((time * rate) / 128));
      s[8] = 2 ** (value / 1200 / s[9]);
    } else if (kind === LISTEN) {
      this.analyser.setTarget(target, value > 0);
    } else if (kind === NONE) {
      this.analyser.setTarget(value > 0 ? target : 0, value > 0);
    }
  }

  // Plays as many samples as `n`, with those owed from before, in whole blocks, until the rehearsal is
  // over, and then lets go of its analyser (the rehearsal itself is kept: see process()). Returns
  // whether the rehearsal goes on. Each field is written on every call (see "Allocation").
  play(n) {
    let owed = this.owed + n;
    while (owed >= 128 && this.left > 0) {
      owed -= 128;
      this.step();
    }
    const on = this.left > 0;
    this.owed = on ? owed : 0;
    this.analyser = on ? this.analyser : null;
    return on;
  }

  // Plays one block.
  step() {
    this.left--;
    const s = this.state, block = this.block, rate = this.sampleRate;
    const at = s[0];
    while (s[1] < REHEARSAL_SCRIPT.length && REHEARSAL_SCRIPT[s[1]][0] <= at) {
      const event = REHEARSAL_SCRIPT[s[1]];
      this.act(event[1], event[2], event[3]);
      s[1]++;
    }
    if (s[9] > 0) {
      s[3] *= s[8];
      s[9]--;
    }
    const phase = this.phase, level = this.level, decay = this.decay;
    const w = (TWO_PI * s[3]) / rate, goal = s[5], step = s[6];
    let gain = s[4];
    for (let i = 0; i < block.length; i++) {
      let v = 0;
      for (let k = 0; k < 4; k++) {
        v += level[k] * Math.sin(phase[k]);
        phase[k] += w * (k + 1);
        level[k] *= decay[k];
      }
      gain += (goal - gain) * step;
      block[i] = 0.25 * gain * v;
    }
    s[4] = gain;
    for (let k = 0; k < 4; k++) phase[k] %= TWO_PI;
    this.analyser.process(block);
    this.since += block.length;
    if (this.since >= this.every) {
      this.since -= this.every;
      this.analyser.report();
    }
    s[0] = at + block.length / rate;
    if (s[0] >= REHEARSAL_CYCLE) this.start((s[2] + 1) % REHEARSAL_NOTES.length);
  }
}

// The processor itself, only where an AudioWorklet runs this file.
if (typeof registerProcessor === "function") {
  registerProcessor(
    PROCESSOR_NAME,
    class extends AudioWorkletProcessor {
      constructor() {
        super();
        this.analyser = new StrobeAnalyser(sampleRate);
        this.every = Math.round(sampleRate / 60); // samples between reports
        this.since = 0;
        this.running = true;
        this.port.onmessage = ({ data }) => {
          if (data?.type === "target") this.analyser.setTarget(data.hz, data.listening);
          else if (data?.type === "close") this.running = false;
        };
      }

      process(inputs) {
        const channel = inputs[0]?.[0];
        if (channel?.length) this.analyser.process(channel);
        this.since += channel?.length || 128;
        if (this.since >= this.every) {
          this.since = 0;
          this.port.postMessage(this.analyser.report());
        }
        return this.running;
      }
    },
  );
}
