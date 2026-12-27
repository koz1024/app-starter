export class Timezone {
  private readonly value: string;

  private constructor(value: string) {
    this.value = value;
  }

  static create(raw: string): Timezone {
    const tz = Timezone.tryCreate(raw);
    if (!tz) throw new Error(`Unknown timezone: ${raw}`);
    return tz;
  }

  /** `null` for anything that is not a usable IANA zone name. */
  static tryCreate(raw: unknown): Timezone | null {
    if (typeof raw !== 'string') return null;
    // Node also accepts offsets such as `+05:30`, which are not IANA names.
    if (!/^[A-Za-z]/.test(raw)) return null;
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: raw });
    } catch {
      return null;
    }
    // Stored as given: `resolvedOptions()` would turn `Europe/Kyiv` into `Europe/Kiev`.
    return new Timezone(raw);
  }

  static fromExisting(raw: string): Timezone {
    return new Timezone(raw);
  }

  /** Zone names for a picker: the built-in list plus `UTC` and the current value (it lacks both `UTC` and `Europe/Kyiv`). */
  static names(current: string | null): string[] {
    const set = new Set<string>(Intl.supportedValuesOf('timeZone'));
    set.add('UTC');
    if (current) set.add(current);
    return [...set].sort();
  }

  toString(): string {
    return this.value;
  }
}
