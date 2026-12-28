// One-time help: each tip appears the first time it matters, for a few seconds, and never again once it was read or used.
const SHOW_MS = 6000, GAP_MS = 1500;

export class Coach {
  /** seen: live array of tip ids (kept in the preferences); save() is called when it grows. */
  constructor(seen, save = () => {}) { Object.assign(this, { seen, save, id: null, spent: {}, quietUntil: 0, last: 0 }); }

  /** list: tips that matter right now, most important first, as [{ id, text, ... }]. Returns the one to show, or null. */
  pick(list, t) {
    const dt = Math.min(200, Math.max(0, t - this.last));
    this.last = t;
    if (this.id) this.spent[this.id] = (this.spent[this.id] ?? 0) + dt;
    if (this.spent[this.id] >= SHOW_MS) this.learned(this.id, t);
    let tip = list.find(q => q.id === this.id);
    if (!tip && t >= this.quietUntil) tip = list.find(q => !this.seen.includes(q.id));
    this.id = tip?.id ?? null;
    return tip ?? null;
  }

  /** The player did it without (further) help. */
  learned(id, t = this.last) {
    if (this.seen.includes(id)) return;
    this.seen.push(id);
    if (this.id === id) { this.id = null; this.quietUntil = t + GAP_MS; }
    this.save();
  }
}
