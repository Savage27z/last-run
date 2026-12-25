import type { Persona } from './engine';

export type Cue =
  | 'arrive' | 'pickUp' | 'spin' | 'raise' | 'falter' | 'relief' | 'pass'
  | 'watchPick' | 'watchRaise' | 'watchClick' | 'waiting' | 'tunnel' | 'late' | 'after';

export const LINES: Record<Persona, Record<Cue, string[]>> = {
  gambler: {
    arrive: ['Good table. Bad odds. Sit.', 'I had a feeling someone would take that chair.'],
    pickUp: ['My deal.', 'There she is.', 'Warm. You were holding on tight.'],
    spin: ['Round and round.', 'Listen to that. Beautiful.', 'I never watch where it stops.'],
    raise: ['House rules.', 'Somebody hold my drink.', 'I have had worse hands.'],
    falter: ['No. Again.'],
    relief: ['Ha. Pays every time.', 'Still here. Imagine that.', 'I felt that one in my teeth.'],
    pass: ['Your turn to be lucky.', 'Go on. It does not bite. Much.'],
    watchPick: ['Take it like you mean it.', 'Heavier than it looks.'],
    watchRaise: ['Do not think. Thinking is how you lose.', 'Look at me. Not at it.'],
    watchClick: ['See? Nothing to it.', 'You have a gambler\u2019s face. Shame.'],
    waiting: ['The gun will not come to you.', 'I have all night. So does the train.', 'Every second you wait costs the same.'],
    tunnel: ['I do like a tunnel.', 'Where were we?'],
    late: ['Getting cold. That means we are close.', 'I used to know the name of the last stop.'],
    after: ['The house always gets one.', 'Shame. I had money on them.'],
  },
  widow: {
    arrive: ['You are in my husband\u2019s seat.', 'Please. Do not get up.'],
    pickUp: ['We have met before, this and I.', 'So light, for what it does.'],
    spin: ['He used to spin it twice.', 'Hush. Let it finish.'],
    raise: ['I am not afraid of the quiet.', 'Wait for me, then.', 'I have already done the hard part.'],
    falter: ['Not yet.'],
    relief: ['Not tonight, it seems.', 'He never did like to be early.', 'How disappointing.'],
    pass: ['Yours, I believe.', 'Be gentle with it.'],
    watchPick: ['Your hands are shaking.', 'Hold it properly. It is only polite.'],
    watchRaise: ['Close your eyes, if it helps. It did not help him.', 'I will remember your face.'],
    watchClick: ['You breathed out. I heard you.', 'There. Now you know.'],
    waiting: ['He waited, too.', 'It is rude to keep the table waiting.', 'Take your time. I am used to it.'],
    tunnel: ['Did someone touch my hand?', 'It is darker each time.'],
    late: ['Do you see the frost? It starts at the edges.', 'We are nearly there, my love.'],
    after: ['I will take the ticket.', 'They always look surprised.'],
  },
  kid: {
    arrive: ['Is this... are you all serious?', 'I just wanted a coffee.'],
    pickUp: ['Okay. Okay, okay.', 'Why is it wet? Oh. That is me.'],
    spin: ['Come on. Come on.', 'Is that enough? Should I do it again?'],
    raise: ['Do not look at me.', 'If I count, it is easier. One...', 'My sister thinks I am at work.'],
    falter: ['Wait. Wait, wait. Sorry.', 'I can do it. Just... one second.'],
    relief: ['Oh. Oh, thank you. Thank you.', 'I am alive. I am actually alive.', 'Take it. Somebody take it.'],
    pass: ['Here. Please. Here.', 'Your go. Sorry.'],
    watchPick: ['You do not have to. Do you?', 'Is it still warm?'],
    watchRaise: ['I cannot watch this.', 'Please be empty. Please be empty.'],
    watchClick: ['How are you so calm?', 'We could just get off. Next station. Right?'],
    waiting: ['We could just... not?', 'Maybe the train stops. Maybe we wait it out.'],
    tunnel: ['Who moved? Somebody moved.', 'I hate the tunnels.'],
    late: ['Why is it so cold in here?', 'There are no lights out there any more.'],
    after: ['They were just talking. They were just talking.', 'Can we stop now?'],
  },
};

export const STATIONS = [
  'Harrow Vale', 'Saint Orlan', 'Cold Ferry', 'Millwater', 'Ash Crossing', 'The Narrows', 'Widow\u2019s Halt', 'Lantern Hill', 'Greymouth Road',
  'No Man\u2019s Cutting', 'Pale Junction', 'Hollow Bridge', 'Winterbourne', 'Last Light',
];

/** Hands out lines without repeating one until its pool is empty. */
export class Script {
  private used = new Set<string>();

  constructor(private random: () => number) {}

  pick(persona: Persona, cue: Cue): string {
    const pool = LINES[persona][cue];
    let fresh = pool.filter((line) => !this.used.has(line));
    if (fresh.length === 0) {
      for (const line of pool) this.used.delete(line);
      fresh = pool;
    }
    const line = fresh[Math.floor(this.random() * fresh.length)]!;
    this.used.add(line);
    return line;
  }
}
