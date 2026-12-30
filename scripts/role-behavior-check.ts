/** Role geometry, tactical modifiers, and phase regression. */
import { createMatch, demoTeams, formationTarget, RNG, runToEnd, setDualFormation, setFormation, setTacticRole, startMatch, substitute, syncPhase } from '../src/engine/engine';
import { tacMods } from '../src/engine/tactics';
import { effectiveRoleMods, ROLE_GROUP_INFO, validRoleChoice } from '../src/engine/roles';
import { CENTER_Y } from '../src/engine/consts';
import { toLocal, toWorld } from '../src/engine/geom';
import { updateMovement } from '../src/engine/movement';
import type { MatchState, Player, Side, TacticRoleId } from '../src/engine/types';

let checks = 0;
function assert(condition: boolean, message: string): void {
  checks++;
  if (!condition) throw Error(message);
}

function roleAs(player: Player, tacticRole: TacticRoleId, duty = player.duty): Player {
  return {
    ...player,
    tacticRole,
    duty,
    roleMods: effectiveRoleMods(player.roleGroup, tacticRole, duty, player.slotRole),
  };
}

function setScenario(s: MatchState, side: Side, half: 1 | 2, attacking: boolean): void {
  s.half = half;
  s.dir = half === 1 ? [1, -1] : [-1, 1];
  s.phase = 'play';
  s.possSide = attacking ? side : (1 - side) as Side;
  [s.ball.x, s.ball.y] = toWorld(s, side, 66, CENTER_Y);
}

function localTarget(s: MatchState, player: Player): [number, number] {
  const target = formationTarget(s, player, 94, tacMods(s, player.side));
  return toLocal(s, player.side, target[0], target[1]);
}

const teams = demoTeams(new RNG(20261224));
assert(ROLE_GROUP_INFO.FB.roles.includes('IWB'), 'FB group must offer IWB');
assert(ROLE_GROUP_INFO.WB.roles.includes('IWB'), 'WB group must offer IWB');
assert(ROLE_GROUP_INFO.CB.roles.includes('WCB'), 'CB group must offer WCB');
assert(validRoleChoice('FB', 'IWB', 'support'), 'FB IWB support must be valid');
assert(validRoleChoice('WB', 'IWB', 'support'), 'WB IWB support must be valid');
assert(validRoleChoice('CB', 'WCB', 'defend'), 'CB WCB defend must be valid');

for (const side of [0, 1] as Side[]) {
  for (const half of [1, 2] as const) {
    const s = createMatch(teams, 8200 + side * 10 + half, undefined, side);
    setScenario(s, side, half, true);
    const fullbacks = s.players.filter(
      (p) => p.side === side && p.onPitch && p.roleGroup === 'FB' && Math.abs(p.slotW - CENTER_Y) > 10,
    );
    assert(fullbacks.length >= 2, `expected two wide fullbacks for side ${side}, half ${half}`);
    for (const player of fullbacks) {
      const [baseU, baseW] = localTarget(s, player);
      const [iwbU, iwbW] = localTarget(s, roleAs(player, 'IWB'));
      assert(
        Math.abs(iwbW - CENTER_Y) + 8 < Math.abs(baseW - CENTER_Y),
        `IWB must move into the half-space in possession, side ${side}, half ${half}`,
      );
      assert(
        iwbU >= 35 && iwbU <= 53,
        `IWB must occupy a midfield depth in possession, side ${side}, half ${half}, base ${baseU.toFixed(1)}, target ${iwbU.toFixed(1)}`,
      );
      const [defendU] = localTarget(s, roleAs(player, 'IWB', 'defend'));
      const [attackU] = localTarget(s, roleAs(player, 'IWB', 'attack'));
      assert(defendU < iwbU && iwbU < attackU, 'IWB duty must control how aggressively it advances');

      setScenario(s, side, half, false);
      const [defBaseU, defBaseW] = localTarget(s, player);
      const [defIwbU, defIwbW] = localTarget(s, roleAs(player, 'IWB'));
      assert(
        Math.hypot(defIwbU - defBaseU, defIwbW - defBaseW) < 1e-8,
        `IWB must return to the ordinary fullback line without possession, side ${side}, half ${half}`,
      );
      setScenario(s, side, half, true);
    }
  }
}

for (const formation of ['4-3-3', '3-5-2']) {
  for (const side of [0, 1] as Side[]) {
    for (const half of [1, 2] as const) {
      const s = createMatch(teams, 9300 + side * 10 + half, undefined, side);
      assert(setFormation(s, side, formation), `could not set ${formation}`);
      setScenario(s, side, half, true);
      const outerCbs = s.players
        .filter((p) => p.side === side && p.onPitch && p.roleGroup === 'CB')
        .filter((p) => Math.abs(p.slotW - CENTER_Y) > 4);
      assert(outerCbs.length >= 2, `${formation} must have two outer centre-backs`);
      for (const player of outerCbs) {
        const [baseU, baseW] = localTarget(s, player);
        const [wcbU, wcbW] = localTarget(s, roleAs(player, 'WCB'));
        assert(
          Math.abs(wcbW - CENTER_Y) > Math.abs(baseW - CENTER_Y) + 5,
          `WCB must widen the possession shape in ${formation}, side ${side}, half ${half}`,
        );
        assert(Math.sign(wcbW - CENTER_Y) === Math.sign(player.slotW - CENTER_Y), 'WCB must stay on its assigned side');
        assert(wcbU > baseU + 1, `WCB must offer a higher progression point in ${formation}`);

        setScenario(s, side, half, false);
        const [, defBaseW] = localTarget(s, player);
        const [, defWcbW] = localTarget(s, roleAs(player, 'WCB'));
        assert(
          Math.abs(defWcbW - CENTER_Y) > Math.abs(defBaseW - CENTER_Y),
          `WCB must retain a modestly wider defensive starting position in ${formation}`,
        );
        setScenario(s, side, half, true);
      }
    }
  }
}

// Existing roles must retain visible, role-appropriate movement on the pitch.
const movementRoles = [
  { group: 'FB', role: 'WB', formation: '4-3-3', change: 'forward' },
  { group: 'CM', role: 'B2B', formation: '4-3-3', change: 'forward' },
  { group: 'WIDE', role: 'IF', formation: '4-3-3', change: 'inward' },
  { group: 'ST', role: 'TM', formation: '4-3-3', change: 'deeper' },
] as const;
for (const spec of movementRoles) {
  for (const side of [0, 1] as Side[]) {
    for (const half of [1, 2] as const) {
      const s = createMatch(teams, 9900 + checks, undefined, side);
      assert(setFormation(s, side, spec.formation), `could not set ${spec.formation} for ${spec.role}`);
      setScenario(s, side, half, true);
      const player = s.players.find((p) => p.side === side && p.onPitch && p.roleGroup === spec.group);
      assert(!!player, `${spec.formation} must include ${spec.group} for ${spec.role}`);
      const [baseU, baseW] = localTarget(s, player!);
      const [roleU, roleW] = localTarget(s, roleAs(player!, spec.role));
      if (spec.change === 'forward') {
        assert(roleU > baseU + 0.25, `${spec.role} must offer a higher position, side ${side}, half ${half}`);
      } else if (spec.change === 'inward') {
        assert(
          Math.abs(roleW - CENTER_Y) + 1 < Math.abs(baseW - CENTER_Y),
          `IF must move inside the wide role, side ${side}, half ${half}`,
        );
      } else {
        assert(roleU < baseU - 0.5, `TM must drop deeper than ST, side ${side}, half ${half}`);
      }
    }
  }
}

// Paired role studies showed the old wingback width modifier had only a sub-metre effect,
// while the DLP advanced slightly instead of holding a deeper organizing position.
for (const side of [0, 1] as Side[]) {
  for (const half of [1, 2] as const) {
    const s = createMatch(teams, 10800 + side * 10 + half, undefined, side);
    assert(setFormation(s, side, '4-3-3'), 'WB/DLP fixture must accept 4-3-3');
    setScenario(s, side, half, true);
    const fullback = s.players.find((p) => p.side === side && p.onPitch && p.roleGroup === 'FB' && Math.abs(p.slotW - CENTER_Y) > 10);
    const dm = s.players.find((p) => p.side === side && p.onPitch && p.roleGroup === 'DM');
    assert(!!fullback && !!dm, 'WB/DLP fixture must include a wide fullback and defensive midfielder');
    const [, baseW] = localTarget(s, fullback!);
    const [, wingbackW] = localTarget(s, roleAs(fullback!, 'WB'));
    assert(Math.abs(wingbackW - CENTER_Y) > Math.abs(baseW - CENTER_Y) + 2, 'WB must hold a visibly wider possession position');
    const [baseDmU] = localTarget(s, dm!);
    const [dlpU] = localTarget(s, roleAs(dm!, 'DLP'));
    assert(dlpU < baseDmU - 1, 'DLP must hold a deeper position than the standard DM while organizing possession');

    const amMatch = createMatch(teams, 10900 + side * 10 + half, undefined, side);
    assert(setFormation(amMatch, side, '4-2-3-1'), 'AP fixture must accept 4-2-3-1');
    setScenario(amMatch, side, half, true);
    const am = amMatch.players.find((p) => p.side === side && p.onPitch && p.roleGroup === 'AM');
    assert(!!am, '4-2-3-1 fixture must include an attacking midfielder');
    const [baseAmU] = localTarget(amMatch, am!);
    const [apU] = localTarget(amMatch, roleAs(am!, 'AP'));
    assert(apU < baseAmU - 1, 'AP must hold a deeper position than the standard attacking midfielder');
  }
}

// Roles that act through decisions and run probabilities must expose the intended modifier.
const modifierCases = [
  ['CB', 'CB_BALL', 'progBias'],
  ['FB', 'WB', 'crossBias'],
  ['DM', 'DLP', 'progBias'],
  ['CM', 'B2B', 'runThird'],
  ['AM', 'AP', 'progBias'],
  ['WIDE', 'IF', 'dribbleBias'],
  ['ST', 'TM', 'dropRun'],
  ['GK', 'GKS', 'sweep'],
] as const;
for (const [group, role, field] of modifierCases) {
  const spec = ROLE_GROUP_INFO[group];
  const mods = effectiveRoleMods(group, role, spec.defaultDuty, 'MID');
  assert(mods[field] > 0, `${role} must increase its ${field} behavior`);
}
assert(effectiveRoleMods('AM', 'AP', 'attack', 'MID').dropRun > 0, 'AP must create a specific drop-to-receive behavior');

// GKS should cover central through balls beyond the box while a standard
// goalkeeper stays within the ordinary area. Wide passes and shots remain out.
for (const side of [0, 1] as Side[]) {
  for (const half of [1, 2] as const) {
    const keeperChases = (role: 'GK' | 'GKS', targetU: number, targetW = CENTER_Y, action: 'control' | 'shot' = 'control',
      scenario: 'clear' | 'late' | 'opponent' | 'covered' | 'retreat' | 'loose' | 'marked' | 'looseMarked' = 'clear') => {
      const s = createMatch(teams, 10800 + side * 10 + half, undefined, side);
      startMatch(s);
      s.half = half;
      s.dir = half === 1 ? [1, -1] : [-1, 1];
      s.phase = 'play';
      s.possSide = (1 - side) as Side;
      s.restart = null;
      s.t = 100;
      const keeper = s.players.find((p) => p.side === side && p.onPitch && p.roleGroup === 'GK')!;
      keeper.attr = {...keeper.attr,pace:10,anticipation:10};
      [keeper.x, keeper.y] = toWorld(s,side,12,CENTER_Y);
      for(const p of s.players) if(p.onPitch && p.id!==keeper.id) {
        [p.x,p.y] = toWorld(s,side,p.side===side?34:45,CENTER_Y+5);
      }
      if (scenario==='retreat') keeper.vx = -s.dir[side]*6;
      keeper.intentKind = '';
      keeper.intentUntil = 0;
      if (role === 'GKS') setTacticRole(s, keeper.id, 'GKS', 'defend');
      const passer = s.players.find((p) => p.side !== side && p.onPitch && p.role !== 'GK')!;
      const [tx, ty] = toWorld(s, side, targetU, targetW);
      const rival = s.players.find(p=>p.onPitch && p.side!==side && p.role!=='GK' && p.id!==passer.id)!;
      if(scenario==='opponent') [rival.x,rival.y]=[tx,ty];
      if(scenario==='covered'){
        const defender=s.players.find(p=>p.onPitch && p.side===side && p.slotRole==='DEF')!;
        [defender.x,defender.y]=toWorld(s,side,15,CENTER_Y+15);
      }
      if(scenario==='marked'||scenario==='looseMarked'){
        const defender=s.players.find(p=>p.onPitch && p.side===side && p.slotRole==='DEF')!;
        [defender.x,defender.y]=toWorld(s,side,Math.max(1,targetU-.6),targetW+.7);
      }
      s.ball.mode = 'flight';
      s.ball.owner = -1;
      s.ball.x = tx;
      s.ball.y = ty;
      s.ball.flight = {
        kind: 'ground', t0: s.t, T: scenario==='late' ? 0.5 : 2.05,
        x0: passer.x, y0: passer.y, z0: 0, x1: tx, y1: ty, z1: 0, apex: 0,
        action, actor: passer.id, passKind: 'ground', from: passer.id, to: rival.id,
        flagged: false, miscontrol: false, corner: false, shot: null,
      };
      if (scenario==='loose'||scenario==='looseMarked') { s.ball.mode='loose'; s.ball.flight=null; }
      updateMovement(s);
      return Math.hypot(keeper.tx - tx, keeper.ty - ty) < 0.05;
    };
    for(const scenario of ['late','opponent','covered','retreat'] as const)
      assert(!keeperChases('GKS',24,CENTER_Y,'control',scenario), 'GKS must decline '+scenario+' '+side+'/'+half);
    assert(!keeperChases('GK',20,CENTER_Y,'control','loose'), 'GK cannot chase a loose ball outside');
    assert(keeperChases('GKS',20,CENTER_Y,'control','loose'), 'GKS can win an uncontested loose ball outside');
    assert(keeperChases('GK', 14), `standard keeper must claim a central pass in the box, side ${side}, half ${half}`);
    assert(!keeperChases('GK', 14, CENTER_Y, 'control', 'marked'), `GK must not rush a box pass already covered by a defender, side ${side}, half ${half}`);
    assert(!keeperChases('GKS', 14, CENTER_Y, 'control', 'marked'), `GKS must not rush a box pass already covered by a defender, side ${side}, half ${half}`);
    assert(!keeperChases('GK', 14, CENTER_Y, 'control', 'looseMarked'), `GK must not chase a loose box ball when a defender is already on it, side ${side}, half ${half}`);
    assert(!keeperChases('GK', 17), `standard keeper must stay inside the box on a central pass, side ${side}, half ${half}`);
    assert(!keeperChases('GK', 24), `standard keeper must hold back from an out-of-box pass, side ${side}, half ${half}`);
    assert(keeperChases('GKS', 24), `GKS must sweep for a central pass behind the line, side ${side}, half ${half}`);
    assert(!keeperChases('GKS', 24, CENTER_Y + 16), `GKS must not chase a wide pass outside the box, side ${side}, half ${half}`);
    assert(!keeperChases('GKS', 24, CENTER_Y, 'shot'), `GKS movement must not chase a shot as a pass, side ${side}, half ${half}`);
  }
}

// A held ball in the box with a covering defender must not pull the keeper off his line as far.
for (const side of [0, 1] as Side[]) {
  const keeperDepth = (marked: boolean) => {
    const s = createMatch(teams, 10840 + side, undefined, side);
    startMatch(s);
    s.half = 1;
    s.dir = [1, -1];
    s.phase = 'play';
    s.possSide = (1 - side) as Side;
    s.restart = null;
    s.t = 100;
    const keeper = s.players.find((p) => p.side === side && p.onPitch && p.roleGroup === 'GK')!;
    for (const p of s.players) if (p.onPitch && p.id !== keeper.id) [p.x, p.y] = toWorld(s, side, p.side === side ? 34 : 45, CENTER_Y + 5);
    const carrier = s.players.find((p) => p.side !== side && p.onPitch && p.role !== 'GK')!;
    [carrier.x, carrier.y] = toWorld(s, side, 14, CENTER_Y);
    if (marked) {
      const defender = s.players.find((p) => p.side === side && p.onPitch && p.slotRole === 'DEF')!;
      [defender.x, defender.y] = toWorld(s, side, 13.3, CENTER_Y + .5);
    }
    keeper.intentKind = '';
    keeper.intentUntil = 0;
    s.ball.mode = 'held'; s.ball.owner = carrier.id; s.ball.x = carrier.x; s.ball.y = carrier.y;
    updateMovement(s);
    return toLocal(s, side, keeper.tx, keeper.ty)[0];
  };
  assert(keeperDepth(true) < keeperDepth(false) - .3, 'covering defender must keep the keeper closer to his line, side ' + side);
}

// A role shared by two groups should survive dual-shape mirroring when the player maps between them.
{
  const s = createMatch(teams, 10666, undefined, 0);
  assert(setFormation(s, 0, '3-5-2'), 'IWB dual-shape fixture must accept the wingback formation');
  const wingbacks = s.players.filter((p) => p.side === 0 && p.onPitch && p.roleGroup === 'WB');
  assert(wingbacks.length === 2, 'dual-shape fixture must have two wingbacks');
  for (const wingback of wingbacks) {
    assert(setTacticRole(s, wingback.id, 'IF', 'attack'), 'IF must be assignable to a wingback');
  }
  assert(setDualFormation(s, 0, '4-3-3'), 'IWB dual-shape configuration must succeed');
  const wingback = wingbacks.find((p) => s.offSlots[0][p.id]?.roleGroup === 'WIDE');
  assert(!!wingback, 'dual shape should map a wingback into a wide role group');
  const offSnapshot = s.offSlots[0][wingback!.id];
  assert(offSnapshot?.tacticRole === 'IF', 'compatible IF choice should survive the WB-to-WIDE phase mapping');
  s.possSide = 1;
  syncPhase(s);
  assert(wingback!.roleGroup === 'WIDE' && wingback!.tacticRole === 'IF', 'IF must remain active in the WIDE phase');
  s.possSide = 0;
  syncPhase(s);
  assert(wingback!.roleGroup === 'WB' && wingback!.tacticRole === 'IF', 'IF must remain active in the WB phase');
}

// Direct formation changes apply the same compatibility rule as dual formations.
{
  const s = createMatch(teams, 10667, undefined, 0);
  assert(setFormation(s, 0, '3-5-2'), 'formation-change fixture must start in 3-5-2');
  const wingbacks = s.players.filter((p) => p.side === 0 && p.onPitch && p.roleGroup === 'WB');
  for (const wingback of wingbacks) {
    assert(setTacticRole(s, wingback.id, 'IF', 'attack'), 'IF must be selectable before changing formation');
  }
  assert(setFormation(s, 0, '4-3-3'), 'compatible role formation change must succeed');
  const moved = wingbacks.find((p) => p.roleGroup === 'WIDE');
  assert(!!moved && moved.tacticRole === 'IF', 'direct formation change must preserve IF when the new group allows it');
}

for (const [group, role] of [['FB', 'IWB'], ['CB', 'WCB']] as const) {
  const s = createMatch(teams, 10400 + checks, undefined, 0);
  const outgoing = s.players.find((p) => p.side === 0 && p.onPitch && p.roleGroup === group);
  const incoming = s.players.find((p) => p.side === 0 && !p.onPitch && p.role !== 'GK');
  assert(!!outgoing && !!incoming, `${role} substitution fixture must have active and reserve players`);
  assert(setTacticRole(s, outgoing!.id, role, group === 'FB' ? 'support' : 'defend'), `${role} must be selectable in-match`);
  startMatch(s);
  assert(substitute(s, outgoing!.id, incoming!.id, 'role regression'), `${role} slot substitution must succeed`);
  assert(
    incoming!.roleGroup === outgoing!.roleGroup && incoming!.tacticRole === role &&
      incoming!.duty === outgoing!.duty && JSON.stringify(incoming!.roleMods) === JSON.stringify(outgoing!.roleMods),
    `${role} role and duty must transfer to a substitute`,
  );
}

{
  const s = createMatch(teams, 10777, undefined, 0);
  startMatch(s);
  runToEnd(s);
  assert(s.done, 'pass accounting fixture must finish');
  for (const side of [0, 1] as Side[]) {
    const players = s.players.filter((p) => p.side === side);
    const playerPassMetres = players.reduce((sum, p) => sum + p.st.passMetres, 0);
    const playerProgressivePasses = players.reduce((sum, p) => sum + p.st.progressivePasses, 0);
    assert(Math.abs(playerPassMetres - s.stats[side].passMetres) < 1e-8, `player pass metres must sum to team total for side ${side}`);
    assert(playerProgressivePasses === s.stats[side].directPasses, `player progressive passes must equal team direct passes for side ${side}`);
  }
}

console.log(`role behavior checks: ${checks}, IWB phases: 16, WCB formations: 2, existing role movement cases: ${movementRoles.length * 4}, modifier cases: ${modifierCases.length}, role substitutions: 2, pass-accounting invariants: 2, failures: 0`);
