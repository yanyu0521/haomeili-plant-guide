import { padButton, type PlantFightPlayer } from './plantFightData';

const faceLabels = ['A／×', 'B／○', 'X／□', 'Y／△', 'LB／L1', 'RB／R1'];
const directions = ['↑', '↓', '←', '→'];
export function padLabel(button: number, standard: boolean): string {
  if (button >= padButton.up && button <= padButton.right) return directions[button - padButton.up];
  if (standard && button === padButton.start) return 'Start／Options';
  return (standard && faceLabels[button]) || `鍵 ${button + 1}`;
}

function readButtons(pad: Gamepad, previous: Set<number>): Set<number> {
  const down = new Set<number>();
  pad.buttons.forEach((button, index) => { if (button.pressed) down.add(index); });
  function tilt(button: number, value: number) {
    // Separate engage and release thresholds keep stick noise from causing a double-tap dash.
    if (value >= (previous.has(button) ? .32 : .55)) down.add(button);
  }
  const [x = 0, y = 0] = pad.axes;
  tilt(padButton.left, -x);
  tilt(padButton.right, x);
  tilt(padButton.up, -y);
  tilt(padButton.down, y);
  return down;
}

interface PadSlot {
  index: number;
  id: string;
  player: PlantFightPlayer;
  standard: boolean;
  down: Set<number>;
}

type PadEdge = { player: PlantFightPlayer; button: number; pressed: boolean };

export class FightGamepads {
  private readonly slots = new Map<number, PadSlot>();
  private remembered: Partial<Record<PlantFightPlayer, Pick<Gamepad, 'index' | 'id'>>> = {};

  get count() { return this.slots.size; }

  forPlayer(player: PlantFightPlayer) {
    return [...this.slots.values()].find(slot => slot.player === player);
  }

  swapPlayers() {
    this.remembered = { p1: this.remembered.p2, p2: this.remembered.p1 };
    for (const slot of this.slots.values()) {
      slot.player = slot.player === 'p1' ? 'p2' : 'p1';
    }
  }

  sample(devices: readonly (Gamepad | null)[], syncOnly: boolean) {
    const lost: PlantFightPlayer[] = [];
    const edges: PadEdge[] = [];
    let changed = false;
    for (const [index, slot] of this.slots) {
      const device = devices[index];
      if (device?.connected && device.id === slot.id) continue;
      this.slots.delete(index);
      lost.push(slot.player);
      changed = true;
    }
    for (const device of devices) {
      if (!device?.connected) continue;
      let slot = this.slots.get(device.index);
      if (!slot) {
        if (this.count >= 2) continue;
        const free = (['p1', 'p2'] as const).filter(player => !this.forPlayer(player));
        const known = free.filter(player => this.remembered[player]?.id === device.id);
        const player = known.find(player => this.remembered[player]?.index === device.index) ?? known[0] ?? free[0];
        slot = { index: device.index, id: device.id, player, standard: device.mapping === 'standard', down: readButtons(device, new Set()) };
        this.slots.set(device.index, slot);
        this.remembered[player] = { index: device.index, id: device.id };
        changed = true;
        continue; // The button that exposes a controller to the browser only joins it.
      }
      const next = readButtons(device, slot.down);
      if (!syncOnly) {
        for (const button of slot.down) if (!next.has(button)) edges.push({ player: slot.player, button, pressed: false });
        for (const button of next) if (!slot.down.has(button)) edges.push({ player: slot.player, button, pressed: true });
      }
      slot.down = next;
    }
    return { edges, lost, changed };
  }
}
