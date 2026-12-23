/** Rules engine primitives: presets, normalisation and validation. No UI copy here. */

export type GameMode = 'secret_santa' | 'all_to_all' | 'custom' | 'birthday_pot' | 'blind_bag';
export type Topology = 'one_to_one' | 'all_to_all' | 'many_to_one' | 'directed' | 'unassigned';
export type ParticipantUnit = 'individual' | 'subgroup';
export type AccountingScope = 'per_gift' | 'per_relation' | 'per_giver' | 'per_recipient' | 'per_relation_fixed';
export type AmountMode = 'range' | 'fixed' | 'equal_pot' | 'open';
export type GiftCountMode = 'exact' | 'range' | 'unlimited';
export type GiftCountUnit = 'per_subgroup' | 'per_recipient_member';
export type SubgroupMultiplier = 'per_emitter_member' | 'per_recipient_member';
export type SplitMode = 'even' | 'wallet' | 'custom';
export type VisibilityMode = 'visual' | 'hidden';
export type WishlistMode = 'strict_list' | 'flexible' | 'free_ideas';
/**
 * Qué regala un colectivo al colectivo que le toca en el amigo invisible por colectivos:
 *  - `per_member`  un regalo para cada miembro del colectivo asignado (sus listas, una a una);
 *  - `collective`  un único regalo colectivo (un present) para todo el colectivo asignado.
 */
export type TeamGiftMode = 'per_member' | 'collective';
/**
 * What the amount in `maxBudgetCents` is measured against — the anchor of the money rule:
 *
 *  - `gift`      the price of one present (5 € per gift);
 *  - `person`    what one giver spends in total (15 € per giver);
 *  - `recipient` the pot for one person (50 € per recipient).
 *
 * They stop being interchangeable as soon as a group allows more than one gift per giver: a 5 €
 * per-gift limit with 3 gifts is a 15 € giver limit. That multiplier is why the gift count is
 * edited next to the anchor, and why `estimateBudget()` exists (docs/RULES-ENGINE.md §1.1).
 * `gift` and `person` are the two values groups stored before the third anchor existed.
 */
export type BudgetScope = 'gift' | 'person' | 'recipient';
/**
 * `flexible` is the default on purpose: before this field existed nothing blocked a
 * reservation, so making it strict by default would silently start refusing gifts that
 * groups used to allow. `strict` is an explicit tightening, chosen by the admin.
 */
export type BudgetMode = 'strict' | 'flexible';

export type GroupSettings = {
  mode: GameMode;
  /** Canonical dimensions; `budgetScope` remains the legacy UI/storage alias until T70. */
  topology: Topology;
  participantUnit: ParticipantUnit;
  accountingScope: AccountingScope;
  amountMode: AmountMode;
  giftCountMode: GiftCountMode;
  giftCountUnit: GiftCountUnit | null;
  subgroupMultiplier: SubgroupMultiplier | null;
  splitMode: SplitMode;
  potTargetCents: number | null;
  activeParticipantCount: number | null;
  maxGifts: number | null;
  minGifts: number | null;
  maxBudgetCents: number | null;
  minBudgetCents: number | null;
  budgetScope: BudgetScope;
  budgetMode: BudgetMode;
  /**
   * Optional brake on top of the anchor: a ceiling on what one giver spends in total, whatever
   * the per-gift or per-recipient rule allows. Null when the anchor is `person`, where it would
   * only repeat the anchor.
   */
  maxSpendPerGiverCents: number | null;
  enableMoneyTracking: boolean;
  allowCollaborations: boolean;
  maxCollaboratorsPerGift: number | null;
  /**
   * Subgroups and hand-made associations ("Partner Exchange"). They need directed edges — a team
   * that gives to another team — so the switch only exists in the `directed` topology and is
   * forced off everywhere else: a mode with no source/target has nothing to attach them to.
   * Present in the presets (on for `custom`, off for the rest) so a group created before the
   * field existed keeps the tab it already had.
   */
  enableAssociations: boolean;
  /**
   * La sala secreta por persona y los comentarios de coordinación en cada regalo. Solo tiene
   * sentido cuando se coordina hacia un destinatario (todos a todos, Reyes, cumpleaños): en un
   * amigo invisible el reparto es secreto y la sala se oculta y se desactiva.
   */
  enableCoordination: boolean;
  /**
   * Permite que cada miembro elija un único alias anónimo por grupo para las salas secretas
   * (`aliasSecreto` en su membresía). Si se apaga, se usan los alias automáticos
   * (`Comprador #1`, `Comprador #2`…). Depende de `enableCoordination`.
   */
  allowSecretAliases: boolean;
  /** Solo en amigo invisible por colectivos; fuera de él se fuerza `per_member`. */
  teamGiftMode: TeamGiftMode;
  visibilityMode: VisibilityMode;
  wishlistMode: WishlistMode;
  /** Recordatorio opcional de la apertura de regalos (epoch ms). No bloquea abrir antes. */
  openingAt: number | null;
  /** Elección explícita de ceremonia (owner/admin); null = automático según el modo del grupo. */
  ceremonyMode: 'reyes' | 'amigo_invisible' | null;
};

export const DEFAULT_PRESETS: Record<GameMode, GroupSettings> = {
  secret_santa: {
    mode: 'secret_santa',
    topology: 'one_to_one',
    participantUnit: 'individual',
    accountingScope: 'per_giver',
    amountMode: 'range',
    giftCountMode: 'exact',
    giftCountUnit: null,
    subgroupMultiplier: null,
    splitMode: 'wallet',
    potTargetCents: null,
    activeParticipantCount: null,
    maxGifts: 1,
    minGifts: 1,
    maxBudgetCents: null,
    minBudgetCents: null,
    // One present each: a per-giver amount and a per-gift amount are the same money here, and the
    // per-giver one is what people say out loud ("pon 15-20 €").
    budgetScope: 'person',
    budgetMode: 'flexible',
    maxSpendPerGiverCents: null,
    enableMoneyTracking: true,
    allowCollaborations: false,
    maxCollaboratorsPerGift: 1,
    enableAssociations: false,
    enableCoordination: false,
    allowSecretAliases: false,
    teamGiftMode: 'per_member',
    visibilityMode: 'hidden',
    wishlistMode: 'flexible', openingAt: null, ceremonyMode: null,
  },
  all_to_all: {
    mode: 'all_to_all',
    topology: 'all_to_all',
    participantUnit: 'individual',
    accountingScope: 'per_gift',
    amountMode: 'range',
    giftCountMode: 'unlimited',
    giftCountUnit: null,
    subgroupMultiplier: null,
    splitMode: 'wallet',
    potTargetCents: null,
    activeParticipantCount: null,
    maxGifts: null,
    minGifts: null,
    maxBudgetCents: null,
    minBudgetCents: null,
    budgetScope: 'gift',
    budgetMode: 'flexible',
    maxSpendPerGiverCents: null,
    enableMoneyTracking: true,
    allowCollaborations: true,
    maxCollaboratorsPerGift: null,
    enableAssociations: false,
    enableCoordination: true,
    allowSecretAliases: true,
    teamGiftMode: 'per_member',
    visibilityMode: 'visual',
    wishlistMode: 'flexible', openingAt: null, ceremonyMode: null,
  },
  custom: {
    mode: 'custom',
    topology: 'directed',
    participantUnit: 'individual',
    accountingScope: 'per_gift',
    amountMode: 'range',
    giftCountMode: 'unlimited',
    giftCountUnit: null,
    subgroupMultiplier: null,
    splitMode: 'wallet',
    potTargetCents: null,
    activeParticipantCount: null,
    maxGifts: null,
    minGifts: null,
    maxBudgetCents: null,
    minBudgetCents: null,
    budgetScope: 'gift',
    budgetMode: 'flexible',
    maxSpendPerGiverCents: null,
    enableMoneyTracking: false,
    allowCollaborations: true,
    maxCollaboratorsPerGift: 2,
    enableAssociations: true,
    enableCoordination: true,
    allowSecretAliases: true,
    teamGiftMode: 'per_member',
    visibilityMode: 'visual',
    wishlistMode: 'flexible', openingAt: null, ceremonyMode: null,
  },
  birthday_pot: {
    mode: 'birthday_pot', topology: 'many_to_one', participantUnit: 'individual',
    accountingScope: 'per_recipient', amountMode: 'equal_pot', giftCountMode: 'unlimited',
    giftCountUnit: null, subgroupMultiplier: null, splitMode: 'even', potTargetCents: null,
    activeParticipantCount: null, maxGifts: null, minGifts: null, maxBudgetCents: null,
    minBudgetCents: null, budgetScope: 'recipient', budgetMode: 'flexible',
    maxSpendPerGiverCents: null, enableMoneyTracking: true, allowCollaborations: true,
    maxCollaboratorsPerGift: null, enableAssociations: false, enableCoordination: true,
    allowSecretAliases: true, teamGiftMode: 'per_member', visibilityMode: 'visual', wishlistMode: 'flexible', openingAt: null, ceremonyMode: null,
  },
  blind_bag: {
    mode: 'blind_bag', topology: 'unassigned', participantUnit: 'individual',
    accountingScope: 'per_gift', amountMode: 'open', giftCountMode: 'unlimited',
    giftCountUnit: null, subgroupMultiplier: null, splitMode: 'wallet', potTargetCents: null,
    activeParticipantCount: null, maxGifts: null, minGifts: null, maxBudgetCents: null,
    minBudgetCents: null, budgetScope: 'gift', budgetMode: 'flexible',
    maxSpendPerGiverCents: null, enableMoneyTracking: false, allowCollaborations: true,
    maxCollaboratorsPerGift: null, enableAssociations: false, enableCoordination: true,
    allowSecretAliases: true, teamGiftMode: 'per_member', visibilityMode: 'visual', wishlistMode: 'free_ideas', openingAt: null, ceremonyMode: null,
  },
};

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/**
 * The gift systems the settings screen offers (the stored `topology`), in display order.
 * `directed` is the free one ("Personalizado"): directed edges, teams and associations.
 */
export const GIFT_SYSTEMS: readonly Topology[] = [
  'one_to_one',
  'all_to_all',
  'many_to_one',
  'directed',
  'unassigned',
];

/** The preset that teaches the defaults of each gift system. */
export const SYSTEM_PRESET: Record<Topology, GameMode> = {
  one_to_one: 'secret_santa',
  all_to_all: 'all_to_all',
  many_to_one: 'birthday_pot',
  directed: 'custom',
  unassigned: 'blind_bag',
};

/** Which gift system a preset fixes. `custom` is the free one (directed by default). */
export function presetSystem(mode: GameMode): Topology {
  switch (mode) {
    case 'secret_santa':
      return 'one_to_one';
    case 'all_to_all':
      return 'all_to_all';
    case 'birthday_pot':
      return 'many_to_one';
    case 'blind_bag':
      return 'unassigned';
    case 'custom':
    default:
      return 'directed';
  }
}

/** Money the group already typed survives a preset change: the preset decides the structure. */
function withCurrentMoney(base: GroupSettings, current: GroupSettings): Partial<GroupSettings> {
  return {
    ...base,
    enableMoneyTracking: current.enableMoneyTracking,
    minBudgetCents: current.minBudgetCents,
    maxBudgetCents: current.maxBudgetCents,
    budgetMode: current.budgetMode,
    maxSpendPerGiverCents: current.maxSpendPerGiverCents,
  };
}

/**
 * Load a preset: its structural defaults replace the current ones (system, gift count, teams,
 * coordination, wishlist mode), while the amounts the group already typed are kept.
 */
export function applyPreset(current: GroupSettings, mode: GameMode): GroupSettings {
  return normalizeSettings(withCurrentMoney(DEFAULT_PRESETS[mode], current));
}

/**
 * Pick a gift system by hand. The preset stops describing the group — it becomes `custom`
 * ("Personalizado") — while the system brings its own coherent defaults (collaborations,
 * coordination, gift count, budget scope) and the typed amounts stay.
 */
export function changeGiftSystem(current: GroupSettings, topology: Topology): GroupSettings {
  const base = DEFAULT_PRESETS[SYSTEM_PRESET[topology]];
  return normalizeSettings({
    ...withCurrentMoney(base, current),
    topology,
    mode: 'custom',
  });
}

const BUDGET_SCOPES: readonly BudgetScope[] = ['gift', 'person', 'recipient'];
const ACCOUNTING_SCOPES: readonly AccountingScope[] = [
  'per_gift', 'per_relation', 'per_giver', 'per_recipient', 'per_relation_fixed',
];
const TOPOLOGIES: readonly Topology[] = ['one_to_one', 'all_to_all', 'many_to_one', 'directed', 'unassigned'];
const AMOUNT_MODES: readonly AmountMode[] = ['range', 'fixed', 'equal_pot', 'open'];
const GIFT_COUNT_MODES: readonly GiftCountMode[] = ['exact', 'range', 'unlimited'];
const GIFT_COUNT_UNITS: readonly GiftCountUnit[] = ['per_subgroup', 'per_recipient_member'];
const SUBGROUP_MULTIPLIERS: readonly SubgroupMultiplier[] = ['per_emitter_member', 'per_recipient_member'];
const PARTICIPANT_UNITS: readonly ParticipantUnit[] = ['individual', 'subgroup'];
const TEAM_GIFT_MODES: readonly TeamGiftMode[] = ['per_member', 'collective'];
const SPLIT_MODES: readonly SplitMode[] = ['even', 'wallet', 'custom'];
const GAME_MODES: readonly GameMode[] = ['secret_santa', 'all_to_all', 'custom', 'birthday_pot', 'blind_bag'];
/** Same ceiling `firestore.rules` enforces: a gift count outside it is refused on save. */
export const MAX_GIFTS_PER_GIVER = 50;
const MAX_CENTS = 100_000_000;
const MAX_ACTIVE_PARTICIPANTS = 100;

function normaliseCents(value: number | null): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  return clamp(Math.round(value), 0, MAX_CENTS);
}

function normaliseParticipantCount(value: number | null): number | null {
  if (value === null || !Number.isFinite(value) || value < 1) return null;
  return clamp(Math.round(value), 1, MAX_ACTIVE_PARTICIPANTS);
}

function normaliseGifts(value: number | null): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  return clamp(Math.round(value), 0, MAX_GIFTS_PER_GIVER);
}

/** Makes illegal combinations unrepresentable instead of merely discouraged. */
export function normalizeSettings(input: Partial<GroupSettings>): GroupSettings {
  const requestedMode = input.mode;
  const mode = requestedMode && GAME_MODES.includes(requestedMode) ? requestedMode : 'custom';
  const base = DEFAULT_PRESETS[mode];
  const settings: GroupSettings = { ...base, ...input, mode };
  if (
    typeof settings.openingAt !== 'number' ||
    !Number.isFinite(settings.openingAt) ||
    settings.openingAt <= 0
  ) {
    settings.openingAt = null;
  }
  if (settings.ceremonyMode !== 'reyes' && settings.ceremonyMode !== 'amigo_invisible') {
    settings.ceremonyMode = null;
  }

  // Backfill the v2 dimensions once at the read/write boundary. Legacy groups retain the
  // semantics of their old budgetScope; new presets use their canonical topology defaults.
  const legacyScope: AccountingScope = settings.budgetScope === 'person'
    ? 'per_giver'
    : settings.budgetScope === 'recipient' ? 'per_recipient' : 'per_gift';
  if (!input.accountingScope || !ACCOUNTING_SCOPES.includes(input.accountingScope)) {
    settings.accountingScope = legacyScope;
  }
  if (!input.topology || !TOPOLOGIES.includes(input.topology)) settings.topology = base.topology;
  // Subgroups and associations only exist where the topology has edges to point at: a team gives
  // to a team. Everywhere else the switch is forced off instead of being stored and ignored, so
  // the tab cannot reappear by editing the map by hand. Inside `directed` the default is on, which
  // is what keeps a group created before the field existed showing the tab it already had.
  if (typeof settings.enableAssociations !== 'boolean') settings.enableAssociations = base.enableAssociations;
  if (settings.topology !== 'directed') settings.enableAssociations = false;
  // La sala secreta coordina hacia un destinatario; en un amigo invisible no se ofrece y se fuerza
  // off aunque el mapa guardado diga lo contrario. El alias personalizado cuelga de la sala: sin
  // coordinación no hay dónde usarlo.
  if (typeof settings.enableCoordination !== 'boolean') settings.enableCoordination = base.enableCoordination;
  // Uno a uno sin colectivos: solo la persona asignada ve la lista, así que no hay sala de
  // coordinación que ofrecer. Con «regalos colectivos» el colectivo coordina y sí la hay.
  if (settings.topology === 'one_to_one' && !settings.allowCollaborations) {
    settings.enableCoordination = false;
  }
  if (typeof settings.allowSecretAliases !== 'boolean') settings.allowSecretAliases = base.allowSecretAliases;
  if (!settings.enableCoordination) settings.allowSecretAliases = false;
  if (!input.participantUnit || !PARTICIPANT_UNITS.includes(input.participantUnit)) {
    settings.participantUnit = base.participantUnit;
  }
  /**
   * Amigo invisible por colectivos = uno a uno + regalos colectivos. El participante mínimo es el
   * colectivo (`subgroup`); sin regalos colectivos vuelve a ser persona a persona.
   */
  const teamDraw = settings.topology === 'one_to_one' && settings.allowCollaborations;
  if (settings.topology === 'one_to_one') {
    settings.participantUnit = teamDraw ? 'subgroup' : 'individual';
  }
  // El tipo de regalo entre colectivos solo existe en el sorteo por colectivos; fuera se queda
  // en «un regalo a cada miembro».
  if (!TEAM_GIFT_MODES.includes(settings.teamGiftMode) || !teamDraw) {
    settings.teamGiftMode = 'per_member';
  }
  if (!input.amountMode || !AMOUNT_MODES.includes(input.amountMode)) {
    settings.amountMode = settings.maxBudgetCents === null && settings.minBudgetCents === null ? 'open' : 'range';
  }
  if (!input.giftCountMode || !GIFT_COUNT_MODES.includes(input.giftCountMode)) {
    settings.giftCountMode = settings.maxGifts === null && settings.minGifts === null
      ? 'unlimited'
      : settings.maxGifts !== null && settings.maxGifts === settings.minGifts ? 'exact' : 'range';
  }
  if (settings.giftCountUnit !== null && !GIFT_COUNT_UNITS.includes(settings.giftCountUnit)) {
    settings.giftCountUnit = base.giftCountUnit;
  }
  if (settings.subgroupMultiplier !== null && !SUBGROUP_MULTIPLIERS.includes(settings.subgroupMultiplier)) {
    settings.subgroupMultiplier = base.subgroupMultiplier;
  }
  if (!SPLIT_MODES.includes(settings.splitMode)) settings.splitMode = base.splitMode;
  settings.potTargetCents = normaliseCents(settings.potTargetCents);
  settings.activeParticipantCount = normaliseParticipantCount(settings.activeParticipantCount);

  // A group written before this setting existed has no `budgetMode`; it must keep behaving
  // as it did (nothing blocked), which is what `flexible` means.
  if (settings.budgetMode !== 'strict' && settings.budgetMode !== 'flexible') {
    settings.budgetMode = base.budgetMode;
  }
  // Same for the anchor: an unknown value (or none at all) falls back instead of flowing into
  // every screen as if it were one of the three.
  if (!BUDGET_SCOPES.includes(settings.budgetScope)) {
    settings.budgetScope = base.budgetScope;
  }
  if (!settings.enableMoneyTracking) {
    settings.maxBudgetCents = null;
    settings.minBudgetCents = null;
    settings.maxSpendPerGiverCents = null;
  }
  settings.maxBudgetCents = normaliseCents(settings.maxBudgetCents);
  settings.minBudgetCents = normaliseCents(settings.minBudgetCents);
  settings.maxSpendPerGiverCents = normaliseCents(settings.maxSpendPerGiverCents);
  // The brake would only repeat the anchor when the anchor is already the giver's total, and a
  // zero ceiling means "nobody may spend anything", which is not a rule a group can mean.
  if (settings.budgetScope === 'person' || settings.maxSpendPerGiverCents === 0) {
    settings.maxSpendPerGiverCents = null;
  }
  if (!settings.allowCollaborations) {
    settings.maxCollaboratorsPerGift = 1;
  } else if (settings.maxCollaboratorsPerGift !== null) {
    settings.maxCollaboratorsPerGift = clamp(Math.round(settings.maxCollaboratorsPerGift), 1, 20);
  }
  if (settings.mode === 'secret_santa' && !teamDraw) {
    settings.maxGifts = 1;
  }
  if (teamDraw && settings.mode === 'secret_santa' && settings.maxGifts === 1) {
    settings.maxGifts = null;
    settings.minGifts = null;
    settings.giftCountMode = 'unlimited';
  }
  // En el sorteo por colectivos cada miembro puede comprar varios regalos (los del colectivo
  // asignado) y repartirlos entre los suyos: el tope de uno por persona es del reparto individual.
  if (teamDraw && settings.maxCollaboratorsPerGift === 1) {
    settings.maxCollaboratorsPerGift = null;
  }
  settings.maxGifts = normaliseGifts(settings.maxGifts);
  settings.minGifts = normaliseGifts(settings.minGifts);
  if (
    settings.maxBudgetCents !== null &&
    settings.minBudgetCents !== null &&
    settings.minBudgetCents > settings.maxBudgetCents
  ) {
    const swap = settings.minBudgetCents;
    settings.minBudgetCents = settings.maxBudgetCents;
    settings.maxBudgetCents = swap;
  }
  if (
    settings.maxGifts !== null &&
    settings.minGifts !== null &&
    settings.minGifts > settings.maxGifts
  ) {
    settings.minGifts = settings.maxGifts;
  }
  return settings;
}

/**
 * A soft ceiling is the rule unless the group chose `strict`. Reading it this way also keeps
 * groups stored before the field existed on their old behaviour (nothing blocked).
 */
export function isBudgetFlexible(settings: GroupSettings): boolean {
  return settings.budgetMode !== 'strict';
}

export type ValidationIssue = { code: string; detail?: Record<string, number> };
export function validateSettings(
  settings: GroupSettings,
  memberCount: number,
): { ok: boolean; issues: ValidationIssue[]; settings: GroupSettings } {
  const normalized = normalizeSettings(settings);
  const issues: ValidationIssue[] = [];
  const rawParticipantCount = settings.activeParticipantCount;
  if (
    rawParticipantCount !== null && rawParticipantCount !== undefined &&
    (!Number.isSafeInteger(rawParticipantCount) || rawParticipantCount < 1 || rawParticipantCount > MAX_ACTIVE_PARTICIPANTS)
  ) {
    issues.push({ code: 'active_participant_count_invalid' });
  }

  if (normalized.participantUnit === 'individual' && normalized.accountingScope === 'per_relation_fixed') {
    issues.push({ code: 'fixed_relation_requires_subgroups' });
  }
  if (
    normalized.participantUnit === 'individual' &&
    (normalized.giftCountUnit !== null || normalized.subgroupMultiplier !== null)
  ) {
    issues.push({ code: 'subgroup_options_require_subgroups' });
  }
  if (normalized.amountMode === 'fixed' && normalized.maxBudgetCents !== normalized.minBudgetCents) {
    issues.push({ code: 'fixed_amount_requires_equal_bounds' });
  }
  if (normalized.amountMode === 'equal_pot' && normalized.accountingScope !== 'per_recipient') {
    issues.push({ code: 'equal_pot_requires_recipient_scope' });
  }
  if (normalized.activeParticipantCount !== null && normalized.activeParticipantCount < 1) {
    issues.push({ code: 'equal_pot_requires_active_participants' });
  }
  if (normalized.giftCountMode === 'exact' && normalized.maxGifts !== normalized.minGifts) {
    issues.push({ code: 'exact_gift_count_requires_equal_bounds' });
  }
  if (
    normalized.topology === 'unassigned' &&
    ['per_relation', 'per_relation_fixed', 'per_recipient'].includes(normalized.accountingScope)
  ) {
    issues.push({ code: 'unassigned_scope_incompatible' });
  }
  if (normalized.topology === 'many_to_one' && normalized.accountingScope === 'per_relation') {
    issues.push({ code: 'many_to_one_scope_incompatible' });
  }

  if (normalized.mode === 'secret_santa' && memberCount < 2) {
    issues.push({ code: 'too_few_members', detail: { min: 2, current: memberCount } });
  }
  if (
    normalized.maxCollaboratorsPerGift !== null &&
    normalized.maxCollaboratorsPerGift > Math.max(memberCount - 1, 1)
  ) {
    issues.push({
      code: 'collaborators_exceed_members',
      detail: { max: Math.max(memberCount - 1, 1) },
    });
  }
  if (
    normalized.wishlistMode === 'strict_list' &&
    normalized.minGifts !== null &&
    normalized.minGifts > 0
  ) {
    issues.push({ code: 'strict_list_needs_own_wishes' });
  }

  // The brake against the anchor: two numbers that cannot both hold are worth saying out loud
  // before the group saves them, in the same red the simulator paints.
  const cap = normalized.maxSpendPerGiverCents;
  if (cap !== null && normalized.enableMoneyTracking) {
    const gifts = giftsPerGiver(normalized);
    if (normalized.minBudgetCents !== null && normalized.minBudgetCents * gifts > cap) {
      issues.push({
        code: 'cap_below_minimum',
        detail: { cap, needed: normalized.minBudgetCents * gifts, gifts },
      });
    }
    if (
      normalized.budgetScope === 'gift' &&
      normalized.maxBudgetCents !== null &&
      normalized.maxBudgetCents > cap
    ) {
      issues.push({ code: 'cap_below_gift', detail: { cap, max: normalized.maxBudgetCents } });
    }
  }

  return { ok: issues.length === 0, issues, settings: normalized };
}

/** How many presents one giver buys under these rules: the multiplier of every estimate. */
export function giftsPerGiver(settings: GroupSettings): number {
  if (settings.maxGifts === null) return 1;
  return Math.max(1, Math.round(settings.maxGifts));
}

export type BudgetEstimate = {
  scope: BudgetScope;
  giftsPerGiver: number;
  /** What one present may cost. Null when the group set no amount. */
  perGiftCents: number | null;
  /** What one recipient's pot may hold. Null unless the anchor is the recipient. */
  perRecipientCents: number | null;
  /** What one giver would spend with no brake. */
  perGiverCents: number | null;
  capCents: number | null;
  /** `perGiverCents` after the brake: what the group actually commits to. */
  effectivePerGiverCents: number | null;
  capped: boolean;
};

/**
 * The simulator behind the settings screen: the anchor in money, multiplied by the gift count.
 *
 * Pure, and it needs no participants: a 5 € gift limit with three gifts is 15 € for the giver
 * however many people are in the group. The amount used is the ceiling of the range
 * (`maxBudgetCents`, falling back to the minimum when only that one was set), because "how much
 * can this cost me" is the question the screen answers.
 */
export function estimateBudget(settings: GroupSettings): BudgetEstimate {
  const normalized = normalizeSettings(settings);
  const gifts = giftsPerGiver(normalized);
  const ceiling = normalized.maxBudgetCents ?? normalized.minBudgetCents;
  const cap = normalized.maxSpendPerGiverCents;

  let perGift: number | null = null;
  let perRecipient: number | null = null;
  let perGiver: number | null = null;

  if (ceiling !== null) {
    if (normalized.budgetScope === 'gift') {
      perGift = ceiling;
      perGiver = ceiling * gifts;
    } else if (normalized.budgetScope === 'recipient') {
      perRecipient = ceiling;
      perGift = ceiling;
      perGiver = ceiling * gifts;
    } else {
      perGiver = ceiling;
      perGift = Math.floor(ceiling / gifts);
    }
  }

  const effective = cap !== null && perGiver !== null ? Math.min(cap, perGiver) : perGiver;

  return {
    scope: normalized.budgetScope,
    giftsPerGiver: gifts,
    perGiftCents: perGift,
    perRecipientCents: perRecipient,
    perGiverCents: perGiver,
    capCents: cap,
    effectivePerGiverCents: effective,
    capped: cap !== null && perGiver !== null && cap < perGiver,
  };
}
