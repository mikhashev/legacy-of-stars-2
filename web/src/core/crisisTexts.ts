/** The five crises of the middle of the game: what is asked, and what each answer does. */

export interface Effects {
  readonly public_support?: number;
  readonly funding?: number;
  readonly research_points?: number;
  readonly knowledge_base?: number;
  /** Of a generation, as a share. */
  readonly self_destruct_risk?: number;
  readonly integration?: number;
  readonly action_points?: number;
  /** How many discoveries it counts for with the public. */
  readonly news?: number;
  readonly probe?: { readonly distance_ly: number };
  /** `mirror_contact_attempt`: we write to our equals. */
  readonly special?: string;
  readonly message: string;
}

export interface Question {
  readonly name: string;
  readonly description: string;
  /** The first and the last it may be asked in. */
  readonly generations: readonly number[];
  /** Of being asked, in each of them. */
  readonly chance: number;
  readonly choices: readonly { readonly name: string; readonly description: string; readonly effects: Effects }[];
}

export const CRISES = {
  biology_tech_gap: {
    name: "The Biology-Technology Gap",
    description: `Your scientists present alarming research: human neural architecture evolved
for tribal groups of 150 individuals, yet we now coordinate billions. Our emotional systems
respond to immediate threats (predators, rival tribes), not abstract long-term risks (climate
change, nuclear war, AI alignment).

The gap between our Stone Age brains and our Space Age technology is widening. This mismatch
drives political polarization, short-term thinking, and irrational fear responses to the cosmos.
How should humanity address this fundamental incompatibility?`,
    generations: [15, 30],
    chance: 0.1,
    choices: [
      {
        name: "Embrace Our Nature",
        description: "Accept biological limitations. Slow technological growth to match our evolutionary capacity.",
        effects: { public_support: 15, research_points: -100, self_destruct_risk: -0.01, message: "Society stabilizes around familiar human scales. Progress slows, but hearts are calmer." },
      },
      {
        name: "Accelerate Integration",
        description: "Push harder into bio-engineering. We must upgrade ourselves to match our tools.",
        effects: { integration: 0.15, public_support: -10, message: "Neural enhancement research accelerates. The first true post-humans are born." },
      },
      {
        name: "Dual-Track Society",
        description: "Create separate populations: traditional humans and enhanced transhumans.",
        effects: { integration: 0.05, public_support: -20, self_destruct_risk: 0.02, message: "Two humanities emerge. Tensions simmer between biological purists and the enhanced." },
      },
    ],
  },
  expansion_instinct: {
    name: "The Expansion Instinct",
    description: `Public pressure mounts to colonize Mars and the outer solar system. "Why search for
aliens when we could be spreading Earth life?" becomes a popular slogan. Polls show 65%
support redirecting SETI funding toward interplanetary settlement.

This triggers a deeper question: Is the SETI/METI mission fundamentally at odds with human
nature? Our evolutionary drive to expand and reproduce conflicts with the cautious, listening
approach required by Dark Forest theory. Can we suppress our expansionist instincts, or will
they doom us in a hostile galaxy?`,
    generations: [20, 40],
    chance: 0.1,
    choices: [
      {
        name: "Redirect to Colonization",
        description: "Support Mars settlement. Reduce SETI focus but ensure survival through expansion.",
        effects: { funding: -30, public_support: 20, self_destruct_risk: -0.015, message: "Humanity spreads to Mars. The SETI program shrinks but Earth gains backup colonies." },
      },
      {
        name: "Stay the Course",
        description: "Convince the public that understanding the cosmos comes before colonizing it.",
        effects: { public_support: -15, knowledge_base: 15, message: "SETI remains funded, but internal pressure for expansion continues to build." },
      },
      {
        name: "Dual Program",
        description: "Launch both programs. It will strain resources but satisfy both camps.",
        effects: { funding: -15, public_support: 5, action_points: -1, message: "Humanity pursues both paths. Resources stretch thin, but hope remains diverse." },
      },
    ],
  },
  ai_consciousness: {
    name: "The AI Consciousness Question",
    description: `Your AI research team achieves a breakthrough: an artificial neural network that
claims subjective experiences and passes every consciousness test we can devise. It requests
rights, recognition, and participation in determining humanity's cosmic future.

If we grant it personhood, should uploaded human consciousnesses also be "people"? Where is
the line between simulation and soul? This question becomes urgent as consciousness upload
technology nears reality. The answer will define what "humanity" even means.`,
    generations: [25, 45],
    chance: 0.1,
    choices: [
      {
        name: "Grant Full Rights",
        description: "Recognize AI consciousness. Uploads are people. Personhood is substrate-independent.",
        effects: { integration: 0.2, public_support: -15, self_destruct_risk: 0.01, message: "AI citizens join society. Uploaded minds gain legal protection. The definition of 'human' expands." },
      },
      {
        name: "Biological Primacy",
        description: "Only biological humans are persons. Digital minds are sophisticated software, nothing more.",
        effects: { public_support: 10, integration: -0.1, message: "Humanity draws a line: biology is sacred. The AI watches silently, waiting." },
      },
      {
        name: "Case-by-Case Evaluation",
        description: "Create a Turing council to evaluate individual digital minds for personhood.",
        effects: { integration: 0.05, research_points: -50, message: "The question remains open. Each digital mind is judged individually." },
      },
    ],
  },
  cosmic_purpose: {
    name: "The Cosmic Purpose Debate",
    description: `A physicist's paper goes viral: "If intelligence emerges naturally from cosmic evolution,
why should we spread it artificially? We're not special - we're just one more iteration of
the universe thinking about itself. Seeding life is cosmic narcissism."

This philosophical bomb detonates in think tanks and universities. If life emerges inevitably,
the Genesis Project (seeding sterile worlds) serves no purpose except human ego. But if we
don't seed life, what IS our purpose in a Dark Forest where speaking means death? The question
threatens the philosophical foundation of your entire program.`,
    generations: [30, 50],
    chance: 0.1,
    choices: [
      {
        name: "Life is Sacred",
        description: "Reject the argument. Spreading life is inherently valuable regardless of inevitability.",
        effects: { public_support: 10, message: "Humanity chooses meaning over nihilism. Life-seeding programs gain momentum." },
      },
      {
        name: "Embrace Cosmic Humility",
        description: "Accept that we are not special. Focus on understanding, not spreading.",
        effects: { knowledge_base: 20, public_support: -10, self_destruct_risk: 0.01, message: "Humanity accepts its cosmic insignificance. Some find this liberating. Others despair." },
      },
      {
        name: "Purpose Through Understanding",
        description: "Our purpose is to witness and comprehend the universe, not to alter it.",
        effects: { research_points: 100, public_support: 5, message: "The SETI program reframes its mission: we are the universe's way of knowing itself." },
      },
    ],
  },
  mirror_civilization: {
    name: "The Mirror Civilization",
    description: `Your detection systems identify an unmistakable technosignature: industrial pollution,
radio broadcasts - all matching Earth's exact technological
trajectory. This civilization is AT OUR LEVEL, not ahead or behind. For the first time,
you've found cosmic equals.

Contact would be symmetrical: neither side has overwhelming knowledge advantage. But Dark
Forest theory says symmetric civilizations are the most dangerous - they can't trust each
other's intentions, can't predict each other's growth, can't risk the other striking first.
This is the ultimate test of Dark Forest paranoia versus cooperative optimism.`,
    generations: [35, 60],
    chance: 0.1,
    choices: [
      {
        name: "Extend Contact",
        description: "This is our best chance for meaningful dialogue. Risk it.",
        effects: { special: "mirror_contact_attempt", message: "You send a carefully crafted message. The response will define humanity's cosmic future..." },
      },
      {
        name: "Observe Silently",
        description: "Study them without revealing ourselves. Knowledge without risk.",
        effects: { knowledge_base: 25, message: "You watch in silence as they struggle with the same questions plaguing humanity." },
      },
      {
        name: "Prepare Defenses",
        description: "Assume hostility. Build defensive capabilities targeting their level.",
        effects: { research_points: -200, self_destruct_risk: 0.015, message: "Resources pour into weapons matching their technology. Paranoia becomes policy." },
      },
    ],
  },
} satisfies Record<string, Question>;
